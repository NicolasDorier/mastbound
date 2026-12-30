import { emptyState, parseDomains } from "./core.js";

const $ = selector => document.querySelector(selector);
let state = emptyState();
let dirty = false;
let locked = false;
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab) {
  for (const button of tabs) {
    const selected = button === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    document.getElementById(button.getAttribute("aria-controls")).hidden = !selected;
  }
  history.replaceState(null, "", `#${tab.id.replace(/-tab$/, "")}`);
  notice("");
}
tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", event => {
    const next = {
      ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  });
});
selectTab(tabs.find(tab => tab.id === `${location.hash.slice(1)}-tab`) || tabs[0]);

function notice(text, error = false) {
  $("#message").textContent = text;
  $("#message").className = error ? "error" : "success";
}
async function send(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(result?.error || "The background worker did not respond.");
  return result;
}
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function input(label, type, value) {
  const wrapper = element("label", label);
  const field = document.createElement("input");
  field.type = type;
  if (type === "checkbox") {
    field.checked = value;
    wrapper.className = "check";
    wrapper.prepend(field);
  } else {
    field.value = value;
    wrapper.append(field);
  }
  return [wrapper, field];
}
function setDirty(value) {
  dirty = value;
  $("#actions").hidden = !dirty;
  notice("");
}
function markDirty() { setDirty(true); }
function bind(field, fn) { field.addEventListener("input", () => { fn(); markDirty(); }); }
function listSelect(value) {
  const select = document.createElement("select");
  for (const list of state.blocklists) {
    const option = element("option", list.name);
    option.value = list.id;
    select.append(option);
  }
  select.value = value;
  return select;
}
function removeButton(fn) {
  const button = element("button", "Remove", "danger");
  button.type = "button";
  button.addEventListener("click", action(() => { collectDomains(); fn(); markDirty(); renderEditors(); }));
  return button;
}
function renderEditors() {
  $("#lists").replaceChildren();
  if (!state.blocklists.length) $("#lists").append(element("p", "Start with a list of sites you’d like a break from.", "hint"));
  for (const list of state.blocklists) {
    const card = element("div", "", "card");
    const [nameLabel, name] = input("Name", "text", list.name);
    name.maxLength = 100;
    bind(name, () => { list.name = name.value; });
    const modeLabel = element("label", "What to block");
    const mode = document.createElement("select");
    for (const [value, text] of [["domains", "Only the listed domains"], ["all", "Everything EXCEPT the listed domains"]]) {
      const option = element("option", text); option.value = value; mode.append(option);
    }
    mode.value = list.mode;
    modeLabel.append(mode);
    bind(mode, () => { list.mode = mode.value; });
    const domainsLabel = element("label", "Domains — one per line, subdomains included");
    const domains = document.createElement("textarea");
    domains.value = list.domains.join("\n");
    domains.placeholder = "youtube.com\nreddit.com";
    domains.rows = 4;
    // Keep editing text until save so partially typed domains aren't rejected.
    domains.dataset.listId = list.id;
    domains.addEventListener("input", markDirty);
    domainsLabel.append(domains);
    card.append(nameLabel, modeLabel, domainsLabel, removeButton(() => {
      state.blocklists = state.blocklists.filter(l => l.id !== list.id);
      state.schedules = state.schedules.filter(s => s.listId !== list.id);
    }));
    $("#lists").append(card);
  }
  $("#schedules").replaceChildren();
  if (!state.schedules.length) $("#schedules").append(element("p", "Protect the same hours each week, even offline.", "hint"));
  for (const schedule of state.schedules) {
    const card = element("div", "", "card");
    const row = element("div", "", "row");
    const listLabel = element("label", "Blocklist");
    const select = listSelect(schedule.listId);
    bind(select, () => { schedule.listId = select.value; });
    listLabel.append(select);
    row.append(listLabel);
    for (const [label, key] of [["From", "start"], ["Until", "end"]]) {
      const [wrapper, field] = input(label, "time", schedule[key]);
      bind(field, () => { schedule[key] = field.value; });
      row.append(wrapper);
    }
    const days = element("div", "", "days");
    for (let d = 0; d < 7; d++) {
      const [wrapper, field] = input(dayNames[d], "checkbox", schedule.days.includes(d));
      bind(field, () => { schedule.days = field.checked ? [...schedule.days, d] : schedule.days.filter(day => day !== d); });
      days.append(wrapper);
    }
    card.append(row, days);
    for (const [label, key] of [["Enabled", "enabled"], ["Lock while active", "locked"]]) {
      const [wrapper, field] = input(label, "checkbox", schedule[key]);
      field.className = "btcpay-toggle";
      bind(field, () => { schedule[key] = field.checked; });
      card.append(wrapper);
    }
    card.append(removeButton(() => { state.schedules = state.schedules.filter(s => s.id !== schedule.id); }));
    $("#schedules").append(card);
  }
  const selected = $("#timer-list").value;
  const choices = listSelect(selected || state.blocklists[0]?.id);
  const nextValue = choices.value;
  $("#timer-list").replaceChildren(...choices.childNodes);
  $("#timer-list").value = nextValue || state.blocklists[0]?.id || "";
  $("#setup").hidden = state.blocklists.length > 0;
  $("#timer").hidden = !state.blocklists.length;
  applyLock();
}
function collectDomains() {
  for (const area of document.querySelectorAll("textarea[data-list-id]")) {
    const list = state.blocklists.find(l => l.id === area.dataset.listId);
    if (list) list.domains = parseDomains(area.value);
  }
}
function applyLock() {
  $("#lock-notice").hidden = !locked;
  for (const field of document.querySelectorAll("[role=tabpanel] :is(input, select, textarea, button):not(#export), #save")) {
    field.disabled = locked;
  }
}
function updateStatus(result) {
  locked = result.active.some(p => p.locked);
  $("#status").textContent = result.active.length ? "Focus session active" : "No active session";
  $("#session-badge").textContent = locked ? "Locked" : result.active.length ? "Blocking enabled" : "Ready";
  $("#session-badge").classList.toggle("active", result.active.length > 0);
  $("#active-detail").textContent = result.active.map(p =>
    `${p.name} · ${p.source === "timer" ? "timer" : "scheduled"} · until ${new Date(p.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${p.locked ? " · locked" : ""}`
  ).join(" / ") || "Start a timer or set a weekly schedule.";
  $("#timezone").textContent = `Local timezone: ${result.timezone}`;
  $("#stop").hidden = !result.state.session;
  applyLock();
}
async function save() {
  collectDomains();
  const result = await send({ type: "save", state });
  state = result.state;
  setDirty(false);
  updateStatus(result);
  renderEditors();
  notice("Settings saved.");
}
function action(fn) {
  return async event => {
    event?.preventDefault();
    try { await fn(event); } catch (error) { notice(error.message, true); }
  };
}
$("#save").addEventListener("click", action(save));
function addList() {
  collectDomains();
  state.blocklists.push({ id: crypto.randomUUID(), name: "New blocklist", mode: "domains", domains: [] });
  markDirty(); renderEditors();
  $("#lists .card:last-child input").select();
}
$("#new-list").addEventListener("click", action(addList));
$("#first-list").addEventListener("click", action(() => {
  selectTab($("#blocklists-tab"));
  addList();
}));
$("#new-schedule").addEventListener("click", action(() => {
  collectDomains();
  if (!state.blocklists.length) throw new Error("Create a blocklist first.");
  state.schedules.push({ id: crypto.randomUUID(), listId: state.blocklists[0].id, days: [1, 2, 3, 4, 5], start: "09:00", end: "12:00", enabled: true, locked: false });
  markDirty(); renderEditors();
}));
$("#timer-form").addEventListener("submit", action(async () => {
  if (dirty) throw new Error("Save your settings before starting a timer.");
  const minutes = Number($("#minutes").value);
  const lock = $("#timer-locked").checked;
  if (lock && !confirm(`Lock settings and this timer for ${minutes} minutes? You cannot stop it through Mastbound.`)) return;
  const result = await send({ type: "start", listId: $("#timer-list").value, minutes, locked: lock });
  state = result.state; updateStatus(result); notice("Focus session started.");
}));
$("#stop").addEventListener("click", action(async () => {
  const result = await send({ type: "stop" });
  state.session = result.state.session;
  updateStatus(result); notice("Timer stopped.");
}));
$("#export").addEventListener("click", action(() => {
  if (dirty) throw new Error("Save settings before exporting.");
  const url = URL.createObjectURL(new Blob([JSON.stringify({ ...state, session: null }, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = "mastbound.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}));
$("#import-button").addEventListener("click", () => $("#import").click());
$("#import").addEventListener("change", action(async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 1024 * 1024) throw new Error("Backup must be smaller than 1 MB.");
  if (!confirm("Replace saved blocklists and schedules? Your current timer will be preserved.")) return;
  const result = await send({ type: "import", state: JSON.parse(await file.text()) });
  state = result.state; setDirty(false); renderEditors(); updateStatus(result); notice("Settings imported.");
}));
window.addEventListener("beforeunload", event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } });
await action(async () => {
  const result = await send({ type: "status" });
  state = result.state; renderEditors(); updateStatus(result);
})();
setInterval(() => action(async () => {
  const result = await send({ type: "status" });
  // Do not overwrite unsaved edits during automatic refresh.
  if (!dirty && JSON.stringify(state) !== JSON.stringify(result.state)) {
    state = result.state; renderEditors();
  }
  updateStatus(result);
})(), 15000);
