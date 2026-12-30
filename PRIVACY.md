# Mastbound privacy policy

Mastbound blocks websites during focus timers and weekly schedules you choose.
It works locally, without an account, analytics, or a developer-operated server.

## What Mastbound uses

- **Tab URLs and browsing activity.** Mastbound checks current and pending tab
  URLs against your rules. It redirects blocked pages to a local extension
  page and restores tabs when access is allowed again. It does not read the
  contents of websites or query your browser history.
- **Settings and timers.** The extension stores your list names, domains,
  schedule days and times, lock choices, and active timer details in your
  local browser profile. It uses the device clock and timezone to apply your
  schedule. The browser also stores the active blocking rules.

## Where the data goes

Mastbound does not send your settings or browsing activity to the developer,
advertisers, or analytics providers. It does not sell data or use it for ads.
Retrying or restoring a page causes your browser to visit the original URL
as it normally would.

To restore a blocked tab, Mastbound keeps its original URL, including any
query parameters, after the `#` in the local blocking page's address.
That address can appear in your browser history or saved tabs. Mastbound
does not maintain a separate browsing log.

## Your controls

Edit or remove lists and schedules in Mastbound when settings are unlocked.
Removing the extension clears its local settings. You can clear browser
history separately. If you export a backup, the JSON file contains your
lists and schedules in plain text. It remains wherever you save it until
you delete it.

Mastbound's use of information received from Chrome APIs follows the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

For questions, use the [project's issue tracker](https://github.com/NicolasDorier/mastbound/issues).
Issues are public. Please keep private URLs and backups out of reports.
