# Development

## Running and testing

Load `extension/` from your checkout using the [installation steps](../README.md#install).
After changing files, click **Reload** on Mastbound’s extension card.

From the repository root, run the tests and syntax checks with Node.js 22+.
No dependency installation or build step is required.

```sh
npm test
npm run check
```

The optional browser tests require Python Playwright and `/usr/bin/chromium`.
They load the unpacked extension in a temporary, isolated Chromium profile.

```sh
python test/browser_smoke.py
```

## Code and permissions

- [core.js](../extension/core.js) handles validation, calendar calculations,
  and rule generation without browser APIs.
- [background.js](../extension/background.js) serializes browser operations.
  It persists settings and timers in `chrome.storage.local` and uses alarms
  to check schedules and session endings.
- [options.js](../extension/options.js) and [blocked.js](../extension/blocked.js)
  drive the settings and blocking pages. See [Design](design.md) for styles,
  fonts, and icon generation.

The [manifest](../extension/manifest.json) grants HTTP/HTTPS site access and
`declarativeNetRequest` to enforce navigation rules. The `tabs` permission lets
Mastbound check open tabs, redirect them, and restore their original URLs.
The blocking page keeps the original URL, including query parameters, in its
fragment. See the [privacy policy](../PRIVACY.md) for what can appear in history.

## Timing

Schedules are checked every minute and whenever the worker or settings page
opens. Active sessions also have an end-time alarm. Browser sleep, startup, or
alarm throttling can delay transitions. Missed sessions are skipped.
Dynamic blocking rules survive browser restarts, so stale rules can briefly
apply until the worker wakes and reconciles them.

Weekly schedules follow the machine’s local time zone. For daylight saving
transitions, JavaScript moves missing times forward and uses the earlier
occurrence of repeated times. Timers use absolute timestamps.

## Blocking limits

Rules match domains and subdomains. Paths, ports, wildcards, and IPv6 literals
are unsupported. IPv4 addresses work.

Only HTTP/HTTPS page navigations are filtered. Blocked embedded frames skip
the full blocking page. Scripts, images, background requests, native apps,
and existing network connections are unaffected.

Site service workers can serve pages without hitting network rules. Tab
navigation events and periodic checks catch those top-level pages and redirect
them directly. Cached content can appear briefly before the redirect. Mastbound
leaves site service workers and offline caches intact.

Locks apply only to Mastbound’s controls. Changing the system clock, switching
profiles or browsers, or disabling the extension can bypass restrictions.
