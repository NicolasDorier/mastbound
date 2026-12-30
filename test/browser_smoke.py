"""Optional real Chromium integration test. Requires Python playwright and chromium."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import time

from playwright.sync_api import sync_playwright, Error


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        if self.path == "/worker.js":
            self.send_header("Content-Type", "application/javascript")
            self.end_headers()
            self.wfile.write(b"""
              self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
              self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
              self.addEventListener('fetch', event => {
                if (event.request.mode === 'navigate') event.respondWith(
                  new Response('<title>Offline cached site</title><h1>Served by a service worker</h1>',
                    {headers: {'Content-Type': 'text/html'}}));
              });
            """)
            return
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

with sync_playwright() as p, TemporaryDirectory(prefix="mastbound-") as profile:
    context = p.chromium.launch_persistent_context(
        profile, executable_path="/usr/bin/chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
    )
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    extension_id = worker.url.split("/")[2]
    options = context.new_page()
    errors = []
    remote_requests = []
    options.on("pageerror", lambda error: errors.append(str(error)))
    options.on("request", lambda request: remote_requests.append(request.url)
               if request.url.startswith(("http://", "https://")) else None)
    # Local UI assets, including fonts, must still work without connectivity.
    context.set_offline(True)
    options.goto(f"chrome-extension://{extension_id}/options.html")
    options.wait_for_function("document.querySelector('#status').textContent !== 'Checking…'")
    options.evaluate("document.fonts.ready")
    assert options.evaluate("""() => [...document.fonts].some(font =>
      font.family === 'Open Sans' && font.status === 'loaded')""")
    options.locator("header img").evaluate("img => img.decode()")
    context.set_offline(False)

    def request(message):
        return options.evaluate("message => chrome.runtime.sendMessage(message)", message)

    def ok(message):
        result = request(message)
        assert result["ok"], result
        return result

    # Exercise the UI, not just the worker protocol.
    options.get_by_role("button", name="Create blocklist").click()
    options.locator("#lists input[type=text]").fill("Local focus")
    options.locator("#lists textarea").fill("localhost")
    # Switching panels with the keyboard must preserve in-progress edits.
    options.get_by_role("tab", name="Blocklists").press("ArrowRight")
    assert options.get_by_role("tabpanel", name="Schedules").is_visible()
    options.keyboard.press("ArrowLeft")
    assert options.locator("#lists textarea").input_value() == "localhost"
    options.get_by_role("button", name="Save settings", exact=True).click()
    options.get_by_role("status").filter(has_text="Settings saved.").wait_for()
    # Check both palettes and narrow layouts with real controls/content present.
    for theme in ("light", "dark"):
        options.emulate_media(color_scheme=theme)
        for width in (375, 1280):
            options.set_viewport_size({"width": width, "height": 900})
            assert options.evaluate("document.documentElement.scrollWidth <= innerWidth"), (theme, width)
    options.emulate_media(color_scheme="light")
    options.set_viewport_size({"width": 1280, "height": 900})
    options.get_by_role("tab", name="Backups").click()
    # Import is a keyboard-operable button, rather than an unfocusable file label.
    options.get_by_role("button", name="Import JSON", exact=True).focus()
    with options.expect_file_chooser():
        options.keyboard.press("Enter")
    options.get_by_role("tab", name="Focus").click()
    state = ok({"type": "status"})["state"]
    list_id = state["blocklists"][0]["id"]
    tab = context.new_page()
    tab.goto(url)
    # Model an installed web app such as X: navigation is answered by a service
    # worker instead of going to the network, bypassing network-only rules.
    tab.evaluate("""async () => {
      await navigator.serviceWorker.register('/worker.js');
      await navigator.serviceWorker.ready;
      const cache = await caches.open('mastbound-smoke');
      await cache.put('/saved', new Response('Keep this offline data'));
    }""")
    tab.wait_for_function("Boolean(navigator.serviceWorker.controller)")
    tab.reload()
    assert tab.title() == "Offline cached site"
    options.get_by_role("button", name="Start focus", exact=True).click()
    tab.wait_for_url(f"chrome-extension://{extension_id}/blocked.html#**")
    assert tab.url.endswith("#" + url), tab.url
    assert tab.locator("#domain").inner_text() == "localhost"
    tab.locator("header img").evaluate("img => img.decode()")
    tab.set_viewport_size({"width": 375, "height": 800})
    tab.emulate_media(color_scheme="dark")
    assert tab.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert len(ok({"type": "status"})["active"]) == 1
    # A NEW tab served by the same cached app must also be caught, even though
    # no network request reaches declarativeNetRequest and the rules are unchanged.
    cached_tab = context.new_page()
    try:
        cached_tab.goto(url, wait_until="commit")
    except Error as error:
        if "interrupted" not in str(error) and "ERR_ABORTED" not in str(error):
            raise
    cached_tab.wait_for_url(f"chrome-extension://{extension_id}/blocked.html#**")
    # End a timer and automatically restore the original tab, including its query.
    ok({"type": "stop"})
    tab.wait_for_url(url)
    assert tab.title() == "Offline cached site"
    assert tab.evaluate("""async () => {
      const response = await (await caches.open('mastbound-smoke')).match('/saved');
      return response && await response.text();
    }""") == "Keep this offline data"
    # Unregister only the synthetic worker so later cases use the plain server.
    tab.evaluate("""async () => {
      for (const registration of await navigator.serviceWorker.getRegistrations())
        await registration.unregister();
    }""")
    tab.reload()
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
    assert options.get_by_role("button", name="Stop timer").is_disabled()
    options.get_by_role("tab", name="Backups").click()
    assert options.get_by_role("button", name="Import JSON", exact=True).is_disabled()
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
    assert not remote_requests, remote_requests
    context.close()
server.shutdown()
print("PASS: offline UI/fonts, light/dark/mobile layouts, keyboard import, service-worker bypass protection, preserved offline data, redirects, restoration, schedules, overlapping exceptions, locks, restart persistence, expiry")
