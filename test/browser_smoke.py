"""Optional real Chromium integration test. Requires Python playwright and chromium."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import time

from playwright.sync_api import sync_playwright


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<title>Local test site</title><h1>Local test site</h1>")

    def log_message(self, *_):
        pass


extension = str(Path(__file__).resolve().parents[1] / "extension")
server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://localhost:{server.server_port}/path?q=hello"
allowed = f"http://127.0.0.1:{server.server_port}/"

with sync_playwright() as p, TemporaryDirectory(prefix="quiet-hours-", dir="/tmp/opencode") as profile:
    context = p.chromium.launch_persistent_context(
        profile, executable_path="/usr/bin/chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
    )
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    extension_id = worker.url.split("/")[2]
    options = context.new_page()
    errors = []
    options.on("pageerror", lambda error: errors.append(str(error)))
    options.goto(f"chrome-extension://{extension_id}/options.html")
    options.wait_for_function("document.querySelector('#status').textContent !== 'Checking…'")

    def request(message):
        return options.evaluate("message => chrome.runtime.sendMessage(message)", message)

    def ok(message):
        result = request(message)
        assert result["ok"], result
        return result

    # Exercise the UI, not just the worker protocol.
    options.get_by_role("button", name="+ New list").click()
    options.locator("#lists input[type=text]").fill("Local focus")
    options.locator("#lists textarea").fill("localhost")
    options.get_by_role("button", name="Save settings", exact=True).click()
    options.get_by_role("status").filter(has_text="Settings saved.").wait_for()
    state = ok({"type": "status"})["state"]
    list_id = state["blocklists"][0]["id"]
    tab = context.new_page()
    tab.goto(url)
    options.get_by_role("button", name="Start focus", exact=True).click()
    tab.wait_for_url(f"chrome-extension://{extension_id}/blocked.html#**")
    assert tab.url.endswith("#" + url), tab.url
    assert tab.locator("#domain").inner_text() == "localhost"
    assert len(ok({"type": "status"})["active"]) == 1
    # End a timer and automatically restore the original tab, including its query.
    ok({"type": "stop"})
    tab.wait_for_url(url)
    assert tab.title() == "Local test site"

    # Block-all exceptions do not override another active session.
    config = {
        "version": 1,
        "blocklists": [
            {"id": "all", "name": "All but loopback", "mode": "all", "domains": ["localhost", "127.0.0.1"]},
            {"id": "deny", "name": "No localhost", "mode": "domains", "domains": ["localhost"]},
        ],
        "schedules": [], "session": None,
    }
    ok({"type": "save", "state": config})
    ok({"type": "start", "listId": "all", "minutes": 5, "locked": False})
    tab.goto(url)
    assert tab.title() == "Local test site"
    another = context.new_page()
    another.goto(allowed)
    assert another.title() == "Local test site"
    # Inject an active weekly schedule using the actual local clock.
    now = time.localtime()
    start = (now.tm_hour * 60 + now.tm_min - 1) % 1440
    end = (start + 60) % 1440
    config["schedules"] = [{
        "id": "weekly", "listId": "deny", "days": list(range(7)),
        "start": f"{start // 60:02}:{start % 60:02}",
        "end": f"{end // 60:02}:{end % 60:02}", "enabled": True, "locked": False,
    }]
    ok({"type": "save", "state": config})
    tab.wait_for_url(f"chrome-extension://{extension_id}/blocked.html#**")
    assert another.title() == "Local test site"
    config["schedules"] = []
    ok({"type": "save", "state": config})
    tab.wait_for_url(url)
    ok({"type": "stop"})

    # Locked mode is enforced in the worker, not just by disabling UI buttons.
    ok({"type": "start", "listId": "deny", "minutes": 5, "locked": True})
    for message in [{"type": "stop"}, {"type": "save", "state": config}, {"type": "import", "state": config}]:
        assert not request(message)["ok"], message
    options.reload()
    options.wait_for_function("document.querySelector('#save').disabled")
    # Browser restart must preserve the running timer and dynamic blocking rules.
    context.close()
    context = p.chromium.launch_persistent_context(
        profile, executable_path="/usr/bin/chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
    )
    options = context.new_page()
    options.goto(f"chrome-extension://{extension_id}/options.html")
    options.wait_for_function("document.querySelector('#save').disabled")
    assert ok({"type": "status"})["state"]["session"]["locked"]
    tab = context.new_page()
    tab.goto(url)
    tab.wait_for_url(f"chrome-extension://{extension_id}/blocked.html#**")
    # Simulate expiry, then exercise the alarm path and automatic restoration.
    options.evaluate("""async () => {
      const {state} = await chrome.storage.local.get('state');
      state.session.endsAt = Date.now() - 1;
      await chrome.storage.local.set({state});
      await chrome.alarms.create('boundary', {when: Date.now() + 100});
    }""")
    tab.wait_for_url(url)
    options.reload()
    options.wait_for_function("!document.querySelector('#save').disabled")
    assert not ok({"type": "status"})["state"]["session"]
    assert not errors, errors
    context.close()
server.shutdown()
print("PASS: UI, redirect URL, restoration, weekly schedules, overlapping exceptions, worker locks, restart persistence, alarm expiry")
