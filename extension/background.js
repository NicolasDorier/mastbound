import { emptyState, validateState, activePolicies, buildRules, isBlocked } from "./core.js";

let queue = Promise.resolve();
const serialize = fn => {
  const result = queue.then(fn);
  queue = result.catch(error => console.error("Quiet Hours:", error));
  return result;
};
const read = async () => validateState((await chrome.storage.local.get("state")).state || emptyState());

async function reconcile(state) {
  const now = new Date();
  if (state.session && state.session.endsAt <= +now) {
    state.session = null;
    await chrome.storage.local.set({ state });
  }
  const policies = activePolicies(state, now);
  const rules = buildRules(policies, chrome.runtime.id);
  const previous = await chrome.declarativeNetRequest.getDynamicRules();
  const changed = JSON.stringify(previous) !== JSON.stringify(rules);
  if (changed) {
    // Atomic replacement: a failure leaves the previous restrictions intact.
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: previous.map(rule => rule.id), addRules: rules
    });
  }
  const endsAt = policies.length ? Math.min(...policies.map(p => p.endsAt)) : null;
  if (endsAt) await chrome.alarms.create("boundary", { when: endsAt });
  else await chrome.alarms.clear("boundary");
  await chrome.action.setBadgeText({ text: policies.length ? "ON" : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#45644b" });
  await chrome.action.setTitle({ title: policies.length
    ? `Quiet Hours — ${policies.map(p => p.name).join(", ")}`
    : "Quiet Hours — ready when you are" });

  // Check after rule replacement: catch existing open sites and restore pages
  // whose restrictions have ended. Never navigate arbitrary non-web protocols.
  const prefix = chrome.runtime.getURL("blocked.html#");
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    const current = tab.pendingUrl || tab.url || "";
    if (current.startsWith(prefix)) {
      const original = current.slice(prefix.length);
      if (/^https?:\/\//.test(original) && !isBlocked(original, policies)) {
        await chrome.tabs.update(tab.id, { url: original }).catch(() => {});
      }
    } else if (changed && isBlocked(current, policies)) {
      await chrome.tabs.reload(tab.id).catch(() => {});
    }
  }
  return { state, active: policies, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

async function handle(message) {
  let state = await read();
  const locked = activePolicies(state).some(p => p.locked);
  if (message.type === "status") return reconcile(state);
  if (locked) throw new Error("A locked session is active. Changes are available when it ends.");
  if (message.type === "save") {
    // Settings cannot overwrite or stop an existing timer.
    state = validateState({ ...message.state, session: state.session });
  } else if (message.type === "import") {
    // Import configuration only, never an old running timer.
    state = validateState({ ...message.state, session: state.session });
  } else if (message.type === "start") {
    if (state.session && state.session.endsAt > Date.now()) throw new Error("Stop the current timer first.");
    const list = state.blocklists.find(l => l.id === message.listId);
    if (!list) throw new Error("Choose a saved blocklist.");
    if (!Number.isInteger(message.minutes) || message.minutes < 1 || message.minutes > 10080) {
      throw new Error("Choose a duration from 1 minute to 7 days.");
    }
    if (typeof message.locked !== "boolean") throw new Error("Invalid lock setting.");
    state.session = { list, endsAt: Date.now() + message.minutes * 60000, locked: message.locked };
  } else if (message.type === "stop") {
    state.session = null;
  } else throw new Error("Unknown request.");
  // Validate and install rules before committing configuration. A DNR quota or
  // validation failure must not save a configuration that cannot be enforced.
  state = validateState(state);
  await reconcile(state);
  await chrome.storage.local.set({ state });
  return reconcile(state);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  serialize(() => handle(message)).then(
    data => respond({ ok: true, ...data }),
    error => respond({ ok: false, error: error.message })
  );
  return true;
});
const refresh = () => serialize(async () => {
  await chrome.alarms.create("tick", { periodInMinutes: 1 });
  return reconcile(await read());
});
chrome.alarms.onAlarm.addListener(() => { refresh().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { refresh().catch(() => {}); });
chrome.runtime.onInstalled.addListener(details => {
  refresh().catch(() => {});
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
// Also reconcile whenever Chromium starts a fresh service-worker instance.
refresh().catch(() => {});
