<p align="center">
  <img src="extension/icons/logo.svg" width="128" height="128" alt="Mastbound logo">
</p>

# Mastbound

**Hear the Sirens. Stay the course.**

Block distracting websites in Brave and Chromium with a focus timer or weekly
schedule. Mastbound runs locally, with no account, subscription, or tracking.

| Focus | Blocklists | Weekly schedules |
| --- | --- | --- |
| [![Focus timer and active session](docs/screenshots/focus.png)](docs/screenshots/focus.png) | [![Blocklist editor](docs/screenshots/blocklists.png)](docs/screenshots/blocklists.png) | [![Weekly schedule in dark mode](docs/screenshots/schedules.png)](docs/screenshots/schedules.png) |

## Install

[Install Mastbound from the Chrome Web Store](https://chromewebstore.google.com/detail/mastbound/dljbhhikbliaomldnljhjdbclgclhmkp).

To install manually:

1. [Download Mastbound](https://github.com/NicolasDorier/mastbound/archive/refs/heads/main.zip)
   and unzip it somewhere you can keep the folder.
2. Open `brave://extensions` in Brave or `chrome://extensions` in Chromium.
3. Enable **Developer mode**, click **Load unpacked**, and select the
   `extension/` folder inside the unzipped folder.

For private windows, enable **Allow in Incognito** in Mastbound’s extension details.

## Start a focus session

Open Mastbound from the extensions menu and click **Create blocklist**. Enter
domains such as `example.com`, then click **Save settings**. Each domain covers
its subdomains. You can block the sites you list or block everything except those sites.

- **Focus:** Start a timer for 1 minute to 7 days. Editing the list later
  leaves the running timer unchanged.
- **Schedules:** Choose weekdays and times in your local time zone. For an
  overnight session, select the day it starts.

The toolbar icon turns green during a session. Mastbound blocks sites even in
open tabs and restores them when access returns. If sessions overlap, a site
stays blocked until every active session allows it.

**Lock until finished** prevents settings changes, imports, and starting or
stopping timers until all locked sessions end. You can still disable or
uninstall the extension.

## Backups and privacy

Settings stay in your browser profile and are deleted when you uninstall
Mastbound. Use **Backups** to export your blocklists and schedules as JSON.
Importing replaces both and leaves any running timer alone.

Mastbound checks tab URLs locally to block and restore pages. Blocked URLs
can appear in your browser history. See the [privacy policy](PRIVACY.md).
