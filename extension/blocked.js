const original = location.hash.slice(1);
let target;
try {
  const url = new URL(original);
  if (["https:", "http:"].includes(url.protocol)) target = url;
} catch { /* An invalid fragment is never used as a navigation target. */ }
document.querySelector("#domain").textContent = target?.hostname || "This site is taking a break.";
document.querySelector("#settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.querySelector("#retry").addEventListener("click", () => { if (target) location.replace(target.href); });
async function refresh() {
  try {
    const result = await chrome.runtime.sendMessage({ type: "status" });
    document.querySelector("#detail").textContent = result.ok
      ? result.active.map(p => `${p.name} · until ${new Date(p.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`).join(" / ")
      : result.error;
  } catch { document.querySelector("#detail").textContent = "Open Quiet Hours to check your session."; }
}
refresh();
setInterval(refresh, 15000);
