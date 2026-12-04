import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../extension/core.js";

test("a rejected browser rule update preserves saved settings and old blocking rules", async () => {
  let state = { ...emptyState(), blocklists: [{ id: "a", name: "Focus", mode: "domains", domains: ["example.com"] }] };
  let rules = [];
  let rejectUpdates = false;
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
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {}, async setTitle() {}, onClicked: event() },
    alarms: { async create() {}, async clear() {}, onAlarm: event() },
    runtime: {
      id: "test-extension", getURL: path => `chrome-extension://test-extension/${path}`,
      onMessage: { addListener(value) { listener = value; } }, onStartup: event(), onInstalled: event()
    }
  };
  const previousError = console.error;
  console.error = () => {}; // Expected injected quota failure is returned to caller.
  try {
    await import("../extension/background.js");
    const send = message => new Promise(resolve => listener(message, { id: "test-extension" }, resolve));
    assert.equal((await send({ type: "start", listId: "a", minutes: 25, locked: false })).ok, true);
    const before = structuredClone({ state, rules });
    rejectUpdates = true;
    // Removing restrictions is a rule update too; failure must not save a
    // stopped timer while Chromium still enforces its previous rules.
    const response = await send({ type: "stop" });
    assert.equal(response.ok, false);
    assert.match(response.error, /quota/);
    assert.deepEqual({ state, rules }, before);
  } finally {
    console.error = previousError;
    delete globalThis.chrome;
  }
});
