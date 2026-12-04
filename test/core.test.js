import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, validateState, parseDomains, scheduleWindow, activePolicies, isBlocked, buildRules, effectiveDomains } from "../extension/core.js";

const list = (mode = "domains", domains = ["example.com"]) => ({ id: "a", name: "Focus", mode, domains });
const schedule = overrides => ({ id: "work", listId: "a", days: [1], start: "09:00", end: "17:00", enabled: true, locked: false, ...overrides });
const date = (day, hours, minutes = 0) => new Date(2026, 10, day, hours, minutes);

test("normalizes URL hostnames, IDNs and duplicate domains without keeping paths", () => {
  assert.deepEqual(parseDomains("https://EXAMPLE.com/path\nexample.com\nbücher.de"), ["example.com", "xn--bcher-kva.de"]);
});
test("rejects malformed domains, credentials, ports and wildcard syntax", () => {
  for (const value of ["*.example.com", "a b.com", "https://user:pass@example.com", "localhost:8080", "-bad.com", "a..com", "file:///etc/passwd"]) {
    assert.throws(() => parseDomains(value), undefined, value);
  }
});
test("matches exact domains and subdomains, but not suffix lookalikes or non-web URLs", () => {
  const policies = [list()];
  assert.equal(isBlocked("https://sub.example.com/path", policies), true);
  assert.equal(isBlocked("https://notexample.com", policies), false);
  assert.equal(isBlocked("chrome://settings", [list("all", [])]), false);
  assert.equal(isBlocked("not a URL", policies), false);
});
test("schedule starts inclusively and ends exclusively on selected weekdays", () => {
  const s = schedule();
  assert.equal(scheduleWindow(s, date(2, 8, 59)), null); // Monday
  assert.ok(scheduleWindow(s, date(2, 9)));
  assert.equal(scheduleWindow(s, date(2, 17)), null);
  assert.equal(scheduleWindow(s, date(3, 10)), null);
  assert.equal(scheduleWindow({ ...s, enabled: false }, date(2, 10)), null);
});
test("overnight schedule belongs to the starting weekday, including week rollover", () => {
  const s = schedule({ days: [0], start: "23:00", end: "02:00" });
  assert.ok(scheduleWindow(s, date(1, 23, 30))); // Sunday
  assert.ok(scheduleWindow(s, date(2, 1)));
  assert.equal(scheduleWindow(s, date(2, 2)), null);
  assert.equal(scheduleWindow(s, date(2, 23)), null);
});
test("local calendar schedule respects a DST transition", () => {
  const old = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    const s = schedule({ days: [6], start: "23:00", end: "04:00" });
    const window = scheduleWindow(s, new Date(2026, 2, 8, 3, 30));
    assert.ok(window);
    assert.equal(window.end - window.start, 4 * 3600000); // Spring-forward night
  } finally {
    if (old === undefined) delete process.env.TZ; else process.env.TZ = old;
  }
});
test("expired timers disappear from active policies while schedules remain", () => {
  const state = { ...emptyState(), blocklists: [list()], schedules: [schedule()], session: { list: list(), endsAt: +date(2, 10), locked: true } };
  assert.equal(activePolicies(state, date(2, 9)).length, 2);
  assert.deepEqual(activePolicies(state, date(2, 10)).map(p => p.source), ["schedule"]);
});
test("overlapping block-all sessions intersect allowed domain trees", () => {
  const policies = [list("all", ["example.com", "other.com"]), list("all", ["docs.example.com", "third.com"]), list("domains", ["private.docs.example.com"])];
  assert.deepEqual(effectiveDomains(policies), { all: true, allowed: ["docs.example.com"], blocked: ["private.docs.example.com"] });
  assert.equal(isBlocked("https://docs.example.com", policies), false);
  assert.equal(isBlocked("https://other.com", policies), true);
  assert.equal(isBlocked("https://private.docs.example.com", policies), true);
});
test("rules preserve the entire original URL and isolate exceptions by priority", () => {
  const policies = [list("all", ["example.com"]), list("domains", ["video.example.com"])];
  const rules = buildRules(policies, "extension-id");
  const redirect = rules.find(r => r.priority === 1 && r.action.type === "redirect");
  const url = "https://video.example.com/path?q=hello#part";
  const target = url.replace(new RegExp(redirect.condition.regexFilter), match => redirect.action.redirect.regexSubstitution.replace("\\0", () => match));
  assert.equal(target, `chrome-extension://extension-id/blocked.html#${url}`);
  assert.ok(rules.some(r => r.priority === 3 && r.condition.requestDomains.includes("video.example.com")));
  assert.ok(rules.some(r => r.priority === 2 && r.action.type === "allow"));
  assert.deepEqual(buildRules([], "extension-id"), []);
});
test("invalid imports fail before saving configuration", () => {
  const state = { ...emptyState(), blocklists: [list()], schedules: [schedule()] };
  assert.deepEqual(validateState(state), state);
  for (const bad of [
    { ...state, version: 99 },
    { ...state, blocklists: [list(), list()] },
    { ...state, schedules: [schedule({ listId: "missing" })] },
    { ...state, schedules: [schedule({ start: "25:00" })] },
    { ...state, schedules: [schedule({ start: "17:00" })] },
    { ...state, session: { list: list(), endsAt: "tomorrow", locked: false } }
  ]) assert.throws(() => validateState(bad));
});
