// Pure policy logic, shared by the worker, UI and tests. No network or browser globals.
export const emptyState = () => ({ version: 1, blocklists: [], schedules: [], session: null });

export function normalizeDomain(value) {
  const input = value.trim();
  if (!input || /[\s*?#@]/.test(input)) throw new Error(`Invalid domain: ${input}`);
  let url;
  try { url = new URL(input.includes("://") ? input : `https://${input}`); }
  catch { throw new Error(`Invalid domain: ${input}`); }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!["http:", "https:"].includes(url.protocol) || url.port || !host ||
      host.includes(":") || !/^[a-z0-9.-]+$/.test(host) ||
      host.split(".").some(part => !part || part.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part))) {
    throw new Error(`Use a domain without a port or wildcard: ${input}`);
  }
  return host;
}

export function parseDomains(text) {
  return [...new Set(text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).map(normalizeDomain))].sort();
}

function assert(condition, message) { if (!condition) throw new Error(message); }
function validTime(value) { return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
export function validateState(input) {
  assert(input && input.version === 1, "Unsupported backup format.");
  assert(Array.isArray(input.blocklists) && input.blocklists.length <= 100, "At most 100 blocklists.");
  assert(Array.isArray(input.schedules) && input.schedules.length <= 100, "At most 100 schedules.");
  const ids = new Set();
  const blocklists = input.blocklists.map(list => {
    assert(typeof list.id === "string" && list.id.length > 0 && !ids.has(list.id), "Invalid or duplicate blocklist ID.");
    ids.add(list.id);
    assert(typeof list.name === "string" && list.name.trim().length > 0 && list.name.length <= 100, "Give each blocklist a name (up to 100 characters).");
    assert(["domains", "all"].includes(list.mode), "Invalid blocklist mode.");
    assert(Array.isArray(list.domains) && list.domains.length <= 1000 && list.domains.every(d => typeof d === "string"), "At most 1,000 domains per list.");
    const domains = [...new Set(list.domains.map(normalizeDomain))].sort();
    assert(list.mode === "all" || domains.length > 0, "Add at least one blocked domain.");
    return { id: list.id, name: list.name.trim(), mode: list.mode, domains };
  });
  const scheduleIds = new Set();
  const schedules = input.schedules.map(s => {
    assert(typeof s.id === "string" && s.id && !scheduleIds.has(s.id), "Invalid or duplicate schedule ID.");
    scheduleIds.add(s.id);
    assert(ids.has(s.listId), "A schedule refers to a missing blocklist.");
    assert(Array.isArray(s.days) && s.days.length > 0 && s.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6), "Choose at least one weekday.");
    assert(validTime(s.start) && validTime(s.end) && s.start !== s.end, "Choose different valid start and end times.");
    assert(typeof s.enabled === "boolean" && typeof s.locked === "boolean", "Invalid schedule flags.");
    return { id: s.id, listId: s.listId, days: [...new Set(s.days)].sort(), start: s.start, end: s.end, enabled: s.enabled, locked: s.locked };
  });
  let session = null;
  if (input.session != null) {
    const s = input.session;
    assert(Number.isSafeInteger(s.endsAt) && s.endsAt > 0 && typeof s.locked === "boolean", "Invalid timed session.");
    // Snapshot the list, so later configuration changes cannot silently alter a session.
    const list = validateState({ version: 1, blocklists: [s.list], schedules: [], session: null }).blocklists[0];
    session = { list, endsAt: s.endsAt, locked: s.locked };
  }
  return { version: 1, blocklists, schedules, session };
}

const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// Overnight schedules belong to the weekday on which they START.
// Date's calendar setters intentionally follow the machine's local timezone/DST.
export function scheduleWindow(schedule, now) {
  for (const offset of [-1, 0]) {
    const start = new Date(now);
    start.setDate(start.getDate() + offset);
    if (!schedule.enabled || !schedule.days.includes(start.getDay())) continue;
    const end = new Date(start);
    start.setHours(...schedule.start.split(":").map(Number), 0, 0);
    if (minute(schedule.end) < minute(schedule.start)) end.setDate(end.getDate() + 1);
    end.setHours(...schedule.end.split(":").map(Number), 0, 0);
    if (now >= start && now < end) return { start: +start, end: +end };
  }
  return null;
}

export function activePolicies(state, now = new Date()) {
  const active = [];
  if (state.session && state.session.endsAt > +now) {
    active.push({ ...state.session.list, locked: state.session.locked, endsAt: state.session.endsAt, source: "timer" });
  }
  for (const schedule of state.schedules) {
    const window = scheduleWindow(schedule, now);
    const list = state.blocklists.find(l => l.id === schedule.listId);
    if (window && list) active.push({ ...list, locked: schedule.locked, endsAt: window.end, source: "schedule" });
  }
  return active;
}

const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export function isBlocked(url, policies) {
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (!["http:", "https:"].includes(parsed.protocol)) return false;
  return policies.some(p => p.mode === "all"
    ? !p.domains.some(d => within(parsed.hostname, d))
    : p.domains.some(d => within(parsed.hostname, d)));
}

// All active restrictions apply. An allowlist must never override another session.
export function effectiveDomains(policies) {
  const all = policies.filter(p => p.mode === "all");
  const blocked = [...new Set(policies.filter(p => p.mode === "domains").flatMap(p => p.domains))].sort();
  let allowed = all[0]?.domains || [];
  for (const p of all.slice(1)) {
    allowed = [...new Set(allowed.flatMap(a => p.domains.flatMap(b =>
      within(a, b) ? [a] : within(b, a) ? [b] : [])))];
  }
  return { all: all.length > 0, allowed: allowed.sort(), blocked };
}

export function buildRules(policies, extensionId) {
  const effective = effectiveDomains(policies);
  const rules = [];
  let id = 1;
  function deny(domains, priority) {
    const condition = { regexFilter: "^https?://.*", ...(domains ? { requestDomains: domains } : {}) };
    rules.push({
      id: id++, priority,
      action: { type: "redirect", redirect: { regexSubstitution: `chrome-extension://${extensionId}/blocked.html#\\0` } },
      condition: { ...condition, resourceTypes: ["main_frame"] }
    }, {
      id: id++, priority, action: { type: "block" },
      condition: { ...condition, resourceTypes: ["sub_frame"] }
    });
  }
  if (effective.all) {
    deny(null, 1);
    if (effective.allowed.length) rules.push({
      id: id++, priority: 2, action: { type: "allow" },
      condition: { regexFilter: "^https?://", requestDomains: effective.allowed, resourceTypes: ["main_frame", "sub_frame"] }
    });
  }
  if (effective.blocked.length) deny(effective.blocked, 3);
  return rules;
}
