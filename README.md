<p align="center">
  <img src="extension/icons/logo.svg" width="128" height="128" alt="Mastbound logo">
</p>

# Mastbound

**Hear the Sirens. Stay the course.** Block distracting websites in Brave and
Chromium with a focus timer or weekly schedule. Everything runs locally,
without an account, subscription, backend or telemetry.

| Focus | Blocklists | Weekly schedules |
| --- | --- | --- |
| [![Focus timer and active session](docs/screenshots/focus.png)](docs/screenshots/focus.png) | [![Blocklist editor](docs/screenshots/blocklists.png)](docs/screenshots/blocklists.png) | [![Weekly schedule in dark mode](docs/screenshots/schedules.png)](docs/screenshots/schedules.png) |

## Install in Brave

[Download and unzip Mastbound](https://github.com/NicolasDorier/mastbound/archive/refs/heads/main.zip)
or clone this repository. Keep the unpacked folder in a permanent location.

1. Open `brave://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select this repository's `extension/` directory.
3. Open Mastbound from the extensions menu. Click **Create blocklist**, enter
   the sites you want to block, then click **Save settings**.
4. Start a timer in **Focus** or set up a weekly routine in **Schedules**.

The toolbar icon is in color while a timer or schedule is active and gray otherwise.

To cover private windows, enable **Allow in Incognito** in the extension's details.
After updating the checkout, click **Reload** on the extension card.

## What it does

- Blocks listed domains and their subdomains, or everything except listed domains.
- Runs weekly schedules in the machine's current local timezone, including
  overnight schedules. Selected weekdays are the days a session **starts**.
- Runs timed sessions lasting 1 minute to 7 days. A running timer snapshots its
  blocklist, so subsequent edits don't change it.
- Combines overlapping sessions: every restriction applies; one session's
  exceptions cannot bypass another session's restrictions.
- Offers locked sessions that prevent settings changes, imports, new timers
  and stopping a timer while any locked session is active.
- Redirects blocked pages to a bundled local page, catches already-open blocked
  sites and service-worker-served navigations, and restores tabs once allowed.
- Exports/imports configuration as JSON in **Backups**. Backups omit running timers; imports
  preserve an existing timer. Store backups somewhere safe if you need them.

Everything is stored in this browser profile's `chrome.storage.local`, not browser
sync. Removing the extension removes its stored settings.

## Limits and timing

**This is a focus aid, not a security boundary.** You can disable/uninstall the
extension, use another profile/browser, or change the system clock. Locked mode
only protects the app's own controls.

Schedules are checked every minute and whenever the worker or settings page
opens. Active sessions also have an end-time alarm. Browser sleep, startup, or
alarm throttling can delay transitions; a missed session isn't replayed.
Dynamic blocking rules survive browser restarts and are reconciled when the
worker wakes, so stale rules can briefly apply during startup.

Timezone changes affect weekly schedules; timers use absolute timestamps.
Daylight-saving changes follow JavaScript's local calendar behavior (missing
clock times move forward; repeated times use the earlier occurrence).

Only HTTP/HTTPS page navigation is filtered. Embedded frames are blocked without
showing the full blocking page. This does not filter individual scripts, images,
background fetches, native apps, or existing network connections. Service-worker
responses can bypass network rules, so tab navigation events and periodic checks
also redirect blocked top-level pages directly. Cached content can appear briefly
before that redirect. Site service workers and offline caches are not deleted.
Domains are the unit of blocking, not URL paths; ports and wildcard
syntax aren't accepted. IPv4 works; IPv6 literals aren't supported.

## Permissions and privacy

Read the [Mastbound privacy policy](PRIVACY.md) for details on how the extension handles URLs, settings, and backups.

- **Site access:** matches destinations and redirects blocked navigations.
- **Declarative Net Request:** installs browser-enforced rules.
- **Tabs:** redirects blocked tabs and restores their original URLs.
- **Storage:** persists configuration locally.
- **Alarms:** wakes the worker to evaluate schedules and session endings.

The original URL stays in the local blocking page's fragment, including any
query parameters. It is not sent to a server, but remains visible in local
browser history. There are no external fonts, scripts, or network calls.

## Development

Node.js 22+; no dependency installation or build step:

```sh
npm test
npm run check
```

Optional integration tests run the unpacked extension in a temporary, isolated
Chromium profile (never your real Brave profile). With Python Playwright and
`/usr/bin/chromium` available:

```sh
python test/browser_smoke.py
```

`extension/core.js` contains pure validation, calendar and rule-generation logic.
`extension/background.js` owns storage and serialized browser operations.
`extension/options.js` and `extension/blocked.js` provide the two local pages.

## Design

The UI follows the [BTCPay Server Design System](https://github.com/btcpayserver/btcpayserver-design):
Open Sans, its green primary actions, neutral light/dark surfaces, spacing,
form controls and card styles.

`extension/icons/logo.svg` is the source for the bundled browser icons.
To regenerate them with `rsvg-convert` and ImageMagick:

```sh
for size in 16 32 48 128; do
  rsvg-convert -w "$size" -o "extension/icons/icon-$size.png" extension/icons/logo.svg
done
for size in 16 32; do
  magick "extension/icons/icon-$size.png" -colorspace Gray -colorspace sRGB -strip "PNG32:extension/icons/idle-$size.png"
done
```

`extension/vendor/btcpay-tokens.css` adapts the needed tokens from upstream
commit `7ab2b7179474a439c0166fa3ff9bbe8333069775` (MIT); the full Bootstrap
bundle is not needed. The toggle styles are in `extension/vendor/btcpay-toggle.css`.
`extension/style.css` implements the other components.
Open Sans Latin weights 400/600/700 are bundled from
[`@fontsource/open-sans@5.2.7`](https://www.npmjs.com/package/@fontsource/open-sans/v/5.2.7)
under the SIL Open Font License. Licenses are included alongside the assets.
Fonts and styles load locally, including on the blocking page.
