import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../extension/core.js";

async function setup(t) {
  let state = { ...emptyState(), blocklists: [{ id: "a", name: "Focus", mode: "domains", domains: ["example.com"] }] };
  let rules = [];
  let rejectUpdates = false;
  const toolbar = { badge: "ON" };
  let listener;
  const event = () => ({ addListener() {} });
  globalThis.chrome = {
    storage: { local: {
      async get() { return { state: structuredClone(state) }; },
      async set(value) { state = structuredClone(value.state); }
    } },
    declarativeNetRequest: {
      async getDynamicRules() { return structuredClone(rules); },
      async updateDynamicRules(value) {
        if (rejectUpdates) throw new Error("Rule quota exceeded");
        rules = structuredClone(value.addRules || []);
      }
    },
    tabs: { async query() { return []; }, onUpdated: event() },
    action: {
      async setBadgeText({ text }) { toolbar.badge = text; },
      async setIcon({ path }) { toolbar.icon = path; },
      async setTitle() {}, onClicked: event()
    },
    alarms: { async create() {}, async clear() {}, onAlarm: event() },
    runtime: {
      id: "test-extension", getURL: path => `chrome-extension://test-extension/${path}`,
      onMessage: { addListener(value) { listener = value; } }, onStartup: event(), onInstalled: event()
    }
  };
  t.after(() => { delete globalThis.chrome; });
  await import(`../extension/background.js?${encodeURIComponent(t.name)}`);
  const send = message => new Promise(resolve => listener(message, { id: "test-extension" }, resolve));
  return { send, toolbar, snapshot: () => structuredClone({ state, rules }), reject: () => { rejectUpdates = true; } };
}

test("the toolbar switches icons without a badge and returns to idle when blocking stops", async t => {
  const { send, toolbar } = await setup(t);
  await send({ type: "status" });
  const idle = toolbar.icon;
  assert.ok(idle);
  assert.equal(toolbar.badge, "");
  assert.equal((await send({ type: "start", listId: "a", minutes: 25, locked: false })).ok, true);
  assert.notDeepEqual(toolbar.icon, idle);
  assert.equal(toolbar.badge, "");
  assert.equal((await send({ type: "stop" })).ok, true);
  assert.deepEqual(toolbar.icon, idle);
});

test("a rejected browser rule update preserves saved settings and old blocking rules", async t => {
  const { send, snapshot, reject } = await setup(t);
  const previousError = console.error;
  console.error = () => {}; // Expected injected quota failure is returned to caller.
  try {
    assert.equal((await send({ type: "start", listId: "a", minutes: 25, locked: false })).ok, true);
    const before = snapshot();
    reject();
    // Removing restrictions is a rule update too; failure must not save a
    // stopped timer while Chromium still enforces its previous rules.
    const response = await send({ type: "stop" });
    assert.equal(response.ok, false);
    assert.match(response.error, /quota/);
    assert.deepEqual(snapshot(), before);
  } finally {
    console.error = previousError;
  }
});
