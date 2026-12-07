# Security Audit Findings

## Overview
This document tracks security findings by section as audits are completed.

---

## By Section

### Dependencies & Build
*Status: ✅ AUDITED (npm audit)*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| 🔴 CRITICAL | Handlebars 4.7.8: Multiple JS Injection/XSS (11 CVEs) | pc-server/package.json | YES | ✅ FIXED (upgraded to 4.7.10) |
| 🔴 CRITICAL | proxy-addr: IP spoofing via IPv4-mapped IPv6 | node_modules/proxy-addr | YES | ✅ FIXED (auto-patched via express upgrade) |
| 🟠 HIGH | ws 8.21.1: Memory exhaustion DoS (pong responses) | pc-server/package.json | YES | ✅ FIXED (upgraded to 8.23.1) |
| 🟠 HIGH | body-parser: DoS via trailing bytes | node_modules/body-parser | MEDIUM | ✅ FIXED (auto-patched) |
| 🟠 HIGH | brace-expansion: Multiple DoS (4 CVEs) | node_modules/brace-expansion | MEDIUM | ✅ FIXED (auto-patched) |
| 🟡 MEDIUM | minimatch: DoS via globparts amplification | node_modules/minimatch | LOW | ⚠️ REMAINING (dev dependency via nodemon) |
| 🟡 MEDIUM | moment: Path traversal via crafted locale | node_modules/moment | LOW | ✅ FIXED (auto-patched) |
| 🟡 MEDIUM | qs: Array limit bypass & DoS (3 CVEs) | node_modules/qs | LOW | ✅ FIXED (auto-patched) |

**Critical Vulnerabilities:** 0 (2 FIXED ✅)
**High Severity:** 0 (3 FIXED ✅)
**Medium Severity:** 1 remaining (minimatch - dev-only, low risk)

### Fixes Applied
- ✅ handlebars: 4.7.8 → 4.7.10 (npm audit fix)
- ✅ ws: 8.21.1 → 8.23.1 (npm audit fix)
- ✅ express: 4.22.2 → 4.22.3 (npm audit fix)
- ✅ All transitive dependencies patched (body-parser, proxy-addr, brace-expansion, moment, qs)

### Remaining Issue
- **minimatch (nodemon dev dependency):** 2 moderate DoS CVEs
  - Impact: Dev-only, doesn't affect production
  - Action: Acceptable risk for now (can be patched when nodemon fixes its dependency chain)

---

### App/Core
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

### Networking
*Status: AUDITED 2026-12-07 by code reading of `pc-server/server.js`. Nothing was exploited or run; no fixes applied yet.*

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| N1 | 🔴 CRITICAL | Command injection: request body `url` / `folderPath` is interpolated into a shell string passed to `exec()` | `server.js:2908-2926` (`/api/system/open-browser`, `/api/system/open-explorer`) | YES | Open |
| N2 | 🔴 CRITICAL | No authentication on any HTTP route while the server listens on `0.0.0.0`. `SESSION_TOKEN` is generated but never checked, and `/health` hands it to anyone | `server.js:3501`, `3032`, `3285-3302` | YES | Open |
| N3 | 🟠 HIGH | Cross-site requests are accepted: no `Origin`/`Host` validation, and `express.urlencoded` lets a plain HTML form reach every POST route without a CORS preflight | `server.js:120-121` | YES | Open |
| N4 | 🟠 HIGH | `/android` WebSocket accepts any client with no token or origin check; messages become on-stream alerts and ledger entries | `server.js:3146-3219` | YES | Open |
| N5 | 🟠 HIGH | OBS WebSocket (any path other than `/android`) sends full settings and every live payment to any client, including a web page | `server.js:3231-3243` | YES | Open |
| N6 | 🟡 MEDIUM | Unauthenticated destructive and system routes: clear/replace ledgers, change storage root (copies data to any directory), restart/stop server, edit startup registry entry, raise UAC firewall prompt | `server.js:2352, 2586, 2746, 2776, 2878, 3013, 3044` | YES (closed by N2 fix) | Open |
| N7 | 🟡 MEDIUM | Memory DoS: 50 MB JSON/urlencoded body limit and no `maxPayload` on the WebSocket server (ws default is 100 MiB) | `server.js:116, 120-121` | NO | Open |
| N8 | 🟡 MEDIUM | `GET /api/test` changes state (fires an alert; writes to goal/leaderboard when isolated mode is off) | `server.js:3106` | NO | Open |
| N9 | 🟢 LOW | TTS endpoints are an open proxy to Microsoft/Google; `/api/tts/edge` has no text length cap | `server.js:340-387` | NO | Open |
| N10 | 🟢 LOW | Information disclosure: `/health`, `/api/network-info`, `/api/system/paths`, UDP discovery reply expose hostname, IPs, filesystem paths. mDNS advertises `sessionRequired: 'true'` although nothing is required | `server.js:2731, 2824, 3285, 3316, 3430` | NO | Open |
| N11 | 🟢 LOW | `/api/system/pick-folder` writes a fixed-name `.ps1` to the temp dir and runs it with `-ExecutionPolicy Bypass` (local race) | `server.js:2928-3005` | NO | Open |
| N12 | 🟢 LOW | Dead/incorrect code: second `/api/tts/google` handler is shadowed; `/api/system/server-start` rebinds to `PORT`/2907 instead of the active fallback port | `server.js:1999, 3028` | NO | Open |

**Critical Issues Found:** 2 &nbsp; **High:** 3 &nbsp; **Medium:** 3 &nbsp; **Low:** 4

#### Fix status (2026-12-07, branch `audit/networking`)
| ID | Status | What changed |
|----|--------|--------------|
| N1 | ✅ Fixed | `open-browser` and `open-explorer` no longer use a shell. They launch `explorer.exe` with an argument array, accept only this server's own page URLs and StreamPe storage folders, and are loopback-only. |
| N3 | ✅ Fixed | `originGuard` rejects requests whose `Origin` differs from `Host`, cross-site `/api/*` fetches, and unrecognised `Host` names (DNS rebinding). `express.urlencoded` removed. LAN devices using an IP address or the machine name are unaffected. |
| N4 | 🟡 Partly fixed | Web pages can no longer connect (WebSocket `Origin` check). A device on the LAN can still send fake payments until pairing exists. |
| N5 | 🟡 Partly fixed | Same `Origin` check. LAN devices can still read the overlay feed, which is required for the two-PC overlay setup. |
| N2, N6 | 🟡 Opt-in fix | Dashboard and API stay open on the LAN by default for zero-friction setup (Decision 5). An optional dashboard password (`admin-auth.js`) now closes this for users who set one: other devices must sign in for the dashboard and every `/api/*` route except overlay reads; the server PC is never prompted. Desktop actions (open browser/explorer, folder picker, startup entry, firewall, speech settings) are loopback-only regardless. |
| N7 | 🟡 Partly fixed | WebSocket `maxPayload` set to 1 MiB. The 50 MB JSON body limit is unchanged because import needs it. |
| N8–N12 | Open | Not addressed in this pass. |

Verification: `tests/test-request-guards.js` (32 assertions), `tests/test-admin-auth.js` (47 assertions) and the full `npm test` suite pass. The password card and sign-in page have not been viewed in a browser. `tests/test-server-security.js` (58 assertions) starts the real `server.js` in test mode (`STREAMPE_TEST_MODE=1`: throwaway data folder, random port, no registry/firewall/discovery, no Explorer launches) and checks N1, N3, N4, N5, N7 and the password flow end to end, using the machine's LAN address to act as another device. The suite is not run on GitHub Actions; `scripts/package-release.js` runs it as the first step of every release build and aborts the build (before the version bump) if anything fails. Still manual: the real Explorer/browser launch in the packaged desktop app.

#### Attack chains
- **Drive-by code execution (N1 + N3).** Any web page the streamer opens can submit a hidden form to `http://127.0.0.1:2907/api/system/open-browser` with `url=" & <command> & "`. The form post is a "simple" request, so the browser sends it without a preflight, and the server runs the command as the streamer's Windows user. Fallback ports must be guessed, but the default is fixed.
- **LAN code execution (N1 + N2).** Any device on the same Wi-Fi can send the same request directly.
- **Fake donations (N4).** A LAN device, or a web page via `new WebSocket('ws://127.0.0.1:2907/android')` (WebSockets are not covered by CORS), can push arbitrary alerts on stream and into the ledger.
- **Donation data theft (N2, N5).** LAN devices can download the full ledger (`/api/donations`, `/api/donations/csv`, `/api/donations/export-zip`) and logs. A web page can read live payments and settings over the OBS WebSocket.

#### Checked and found fine
- Log routes validate `date` with `^\d{4}-\d{2}-\d{2}$` before building a path.
- Ledger paths use a regex-validated `YYYY-MM` key; the `profile` parameter is not used in ledger or metadata paths.
- The remaining `exec()` calls (startup registry, firewall, speech settings) use constants or the app's own exe path, not request data.

#### Not covered in this section
- `aliases-store.js` path handling for the `profile` parameter (Database section).
- SSML construction for Edge TTS, `update-manager.js`, `src-tauri/src/lib.rs` (App/Core section).
- Android client behaviour (Android section).

#### Proposed fixes (need a decision before implementing)
1. **N1:** replace shell `exec` with `execFile`/`spawn` and argument arrays; accept only `http://127.0.0.1:<port>/...` URLs; restrict `folderPath` to the app's own storage directories.
2. **N2/N6:** restrict the dashboard and all `/api/*` routes to loopback connections. Only `/health` and the `/android` WebSocket stay reachable from the LAN, because the phone needs them. Stop returning the session token from `/health`.
3. **N3/N5:** reject requests and WebSocket upgrades whose `Origin` or `Host` is not the local server; remove `express.urlencoded`.
4. **N4:** require a pairing token on `/android` (delivered by the QR code). This needs a matching Android app change.
5. **N7:** lower body limit for all routes except import; set `maxPayload` on the WebSocket server.

---

### UI/Overlays
*Status: Audited and fixed 2026-12-07, branch `audit/ui-overlays`*

Scope: everything under `pc-server/public` (dashboard, Code Studio, TTS studio, alert overlay, goal / list / leaderboard / recent / cycling widgets, template engine) and how payment data sent by the server is rendered in them.

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| U1 | 🟠 HIGH | Overlay, widget and dashboard pages accept `postMessage` from any origin and can be framed by any site. A web page can frame `/overlay`, post `SETTINGS_UPDATED` carrying custom JS and then `TRIGGER_TEST_ALERT`, and its script runs inside the StreamPe origin | `overlay.js`, `goal.js`, `list.js`, `leaderboard.js`, `recent.js`, `cycling-widget.js`, `config.js`, `tts-preview.html`; no framing headers in `server.js` | YES | ✅ Fixed |
| U2 | 🟠 HIGH | `TemplateEngine.render` output any value named `title`, `subtitle` or `mediaHtml` as raw HTML, including fields carried by the payment itself. A fake payment with a `title` field ran script in OBS for any template using `{{title}}`, `{{subtitle}}` or `{{mediaHtml}}` in its title/subtitle text | `public/js/template-engine.js` | YES | ✅ Fixed |
| U3 | 🟠 HIGH | Stored XSS in the dashboard ledger: transaction `id` (taken from the phone message), `date` and `time` were written into the table HTML unescaped | `public/js/config.js` (ledger table) | YES | ✅ Fixed |
| U4 | 🟡 MEDIUM | Settings values used to build HTML without escaping: cycling widget image URL and icon name, TTS voice names and ids (including inline `onclick` handlers) | `cycling-widget.js`, `tts-preview.html` | NO | ✅ Fixed |
| U5 | 🟡 MEDIUM | Third-party scripts loaded without a fixed version or integrity hash; `lucide@latest` ran whatever unpkg served, in the dashboard and in three overlays | `config.html`, `list.html`, `recent.html`, `cycling-widget.html`, `tts-preview.html` | NO | ✅ Fixed |
| U6 | 🟢 LOW | Release-notes renderer did not escape quotes, so a link URL in GitHub release notes could add attributes to the generated `<a>` tag | `config.js` `formatReleaseNotesMarkdown` | NO | ✅ Fixed |
| U7 | 🟢 LOW | Dashboard toasts used `innerHTML` with profile names, template names, file names and server error text | `config.js` `showToast` | NO | ✅ Fixed |
| U8 | 🟡 MEDIUM | Custom JS (Code Studio) is stored in settings and executed in OBS and the dashboard. Whoever can write settings can run script there. Settings are writable by any LAN device unless the dashboard password is set (N2) | `overlay.js`, `goal.js`, `list.js` (`new Function`) | NO | ✅ Fixed (feature removed) |
| U9 | 🟢 LOW | No general Content-Security-Policy. Pages rely on inline scripts, inline handlers and user-written custom JS, so a strict policy needs a redesign | all pages | NO | Open |
| U10 | 🟢 LOW | Fonts are loaded from Google Fonts on every page, including overlays (privacy / offline, not an injection risk) | all pages | NO | Open |

**Critical Issues Found:** 0 &nbsp; **High:** 3 (fixed) &nbsp; **Medium:** 3 (fixed) &nbsp; **Low:** 4 (2 fixed, 2 open)

#### What changed
| ID | Change |
|----|--------|
| U1 | Every `message` listener ignores messages whose `event.origin` is not the page's own origin. Every `postMessage` now targets the page's own origin instead of `'*'`. The server sends `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'` and `X-Content-Type-Options: nosniff` on every response (`request-guards.js` `securityHeaders`). OBS browser sources, the desktop window and the dashboard's own preview frames are same-origin or top-level, so they are unaffected. |
| U2 | `render(tpl, data, { rawHtmlKeys })`: only keys the calling code names are output unescaped. The overlay and widgets pass their own already-rendered `title` / `subtitle` / `mediaHtml`, so existing custom templates using `{{title}}` and `{{mediaHtml}}` render as before. A payment's own fields are always escaped. |
| U3 | Ledger rows escape `id`, `date` and `time`. |
| U4 | Cycling widget escapes the image URL and icon name. TTS voice list escapes every voice field and passes ids to inline handlers as escaped JSON strings. |
| U5 | lucide pinned to 1.88.0 (the version `@latest` resolved to on 2026-12-07). All 8 remaining external scripts carry `integrity="sha384-…"` and `crossorigin="anonymous"`. Stylesheets from cdnjs and Google Fonts are unchanged. |
| U6 | Quotes are escaped before the markdown is converted. |
| U7 | Toasts are built with text nodes. One leading `<i data-lucide="…"></i>` icon is still honoured; everything else is text. |
| U8 | Custom JavaScript is removed (product decision, 2026-12-07): overlays no longer execute it, Code Studio has only HTML and CSS tabs, and the schema drops any `customJS` value from older settings whenever they are loaded or saved. The CodeMirror JavaScript mode and Prettier Babel parser are no longer loaded. |

Verification: `tests/test-ui-hardening.js` (36 assertions) renders attack payloads through the template engine, runs `showToast` and `formatReleaseNotesMarkdown` lifted from `config.js` against a stub DOM, and scans every page and script for unchecked `message` listeners, wildcard `postMessage` targets, unpinned or unhashed external scripts, unescaped ledger fields and any remaining `new Function` / `customJS`; it also checks that `customJS` in older settings is stripped by the migration. `tests/test-server-security.js` (now 69 assertions) checks the framing headers on pages, scripts and API responses from the real server. Full `npm test` passes (17 suites). Not checked in a browser or OBS: that the dashboard preview frames, Code Studio preview, TTS studio and icons still behave normally after these changes.

#### Attack chains (before the fixes)
- **Drive-by script in the dashboard origin (U1).** A site the streamer visits frames `http://127.0.0.1:2907/overlay` and posts two messages. Its code then runs as a same-origin page on the server PC, which the server treats as the trusted desktop: it can read the ledger, rewrite settings (including persistent custom JS that later runs in OBS), and set or remove the dashboard password. This bypassed both the cross-site request guard (N3) and the opt-in password (N2).
- **Script on stream from a fake payment (U2, with N4).** A LAN device sends a payment whose `title` holds markup. Any alert template whose title or subtitle text uses `{{title}}` renders it as HTML in OBS. The built-in default template (`{{sender}} sent {{amount}}`) was not affected.
- **Script in the dashboard from a fake payment (U3, with N4).** A payment with markup in its `id` is stored in the ledger and runs when the streamer opens the Payments tab.

#### Checked and found fine
- Donor names, aliases, messages and provider names are escaped in every overlay row renderer and in the ledger, analytics legend and log viewer.
- The alert overlay escapes the media URL and the payment message. Title and subtitle are produced by the template engine, which escapes `{{ }}` values.
- The desktop control panel (`app.js`) shows toasts with `textContent`.
- Provider names in the analytics donut come from a fixed table, not from payment data.

#### Open items and notes
- **U9.** With custom JS gone, a real CSP now only needs the inline scripts and inline handlers moved into files. Candidate for a later release.
- **Found while testing, fixed:** a change sent to `POST /api/settings` or `POST /api/config` was not kept, because `syncDerivedMetricsToSettings` replaced the freshly patched settings with the older copy held in the profile store. Both handlers now store the patched settings in the profile store before the sync. Covered by save-and-read-back checks in `tests/test-server-security.js` (now 69 assertions), which fail without the fix.
- Transaction ids from the phone are stored as received. The dashboard now escapes them; length and character limits belong to the Database section.
- Not security, noticed while reading: widget titles in the built-in (non-custom) goal / list / leaderboard layouts are escaped twice, so a title containing `&` shows as `&amp;`.

---

### Database
*Status: Audited and fixed 2026-12-07, branch `audit/database`*

Scope: ledger CSV storage and month files, settings / profiles / metadata JSON, aliases, import / export / ZIP backup, storage-folder move, and how request parameters reach file paths (`server.js`, `aliases-store.js`, `public/js/lib/payments-csv.js`).

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| D1 | 🟠 HIGH | Storage folder can be changed by any device on the LAN. `POST /api/system/paths` accepts any path (including a network share) and, with `copyCurrentData`, copies config, ledger and logs there. After a restart the server reads its config, including the dashboard password file, from that location | `server.js` `/api/system/paths`, `migrateLocalDataIfNeeded` | YES | ✅ Fixed |
| D2 | 🟠 HIGH | Import in "replace" mode deletes every ledger file before checking that the import contains anything. An unreadable, empty or aliases-only file wipes the ledger with no backup. Any mode other than `replace` / `merge` also deletes months missing from the file | `server.js` `/api/donations/import` | YES | ✅ Fixed |
| D3 | 🟠 HIGH | Live payments are stored with the UTC date and the local time. In India, a payment between 00:00 and 05:29 is saved under the previous day, with its timestamp moved back 24 hours; on the 1st it lands in the previous month's file | `server.js` `processPaymentForGoalAndLeaderboard`, `autoMigrateInitialDonations` | YES | ✅ Fixed |
| D4 | 🟠 HIGH | Files are written in place, and a file that fails to parse is replaced by defaults. A crash or power cut during a save leaves a cut-off `profiles.json` / `settings.json` / `metadata.json`; on next start the load fails and defaults are saved over it, losing all profiles and templates | `server.js` `loadProfilesStore`, `loadSettings`, `save*`; `aliases-store.js` | YES | ✅ Fixed |
| D5 | 🟡 MEDIUM | `saveDonations` deletes every month file not in the list it is given. The legacy flat-file migration at startup passes it only that file's rows, so a `donations_*.csv` found next to an existing ledger (or a second such file) deletes the months it does not contain | `server.js` `saveDonations`, `migrateLegacyCsvDatabases` | NO | ✅ Fixed |
| D6 | 🟡 MEDIUM | Profile names are not validated. `POST /api/profiles/switch` with `"constructor"` passes the existence check, replaces the live settings with a function, and is saved as the active profile, so the breakage survives restarts. `__proto__` behaves similarly on save | `server.js` `/api/profiles/*` | NO | ✅ Fixed |
| D7 | 🟡 MEDIUM | Ledger files are rewritten while being read (startup "sanitize" and every load), with no backup. A damaged file, or one with extra columns, is silently replaced by whatever the parser made of it | `server.js` `sanitizeAllLedgerFiles`, `loadDonations` | NO | ✅ Fixed |
| D8 | 🟡 MEDIUM | CSV formula injection. Payer-controlled name and note are stored and exported unchanged; a note starting with `=`, `+`, `-` or `@` runs as a formula when the export is opened in a spreadsheet | `payments-csv.js` `formatCsvRow`; export routes | NO | ✅ Fixed |
| D9 | 🟡 MEDIUM | No type or length limits on stored payment fields (`id`, sender, message, source app, currency). Up to 1 MiB per field is written to the ledger; the last 50 payments are kept in `metadata.json` and sent to every overlay on each update | `server.js` `processPaymentForGoalAndLeaderboard`, `/api/donations/record` | NO | ✅ Fixed |
| D10 | 🟢 LOW | ZIP import inflates entries with no size cap, and does not read ZIPs that use data descriptors (they parse as empty, which feeds D2) | `server.js` `parseZipEntries` | NO | ✅ Fixed |
| D11 | 🟢 LOW | Import accepts negative amounts and impossible dates (month 13 creates `13.csv`) | `payments-csv.js` `parseCsv`, `normalizeDate` | NO | ✅ Fixed |
| D12 | 🟢 LOW | Download file names are built from the `profile` query parameter without cleaning | `server.js` CSV / ZIP export routes | NO | ✅ Fixed |
| D13 | 🟢 LOW | `processedAlertIds` grows for as long as the server runs | `server.js` | NO | ✅ Fixed |

**Critical Issues Found:** 0 &nbsp; **High:** 4 (fixed) &nbsp; **Medium:** 5 (fixed) &nbsp; **Low:** 4 (fixed)

#### How each was established
- **Confirmed by running code:** D3 (with `TZ=Asia/Kolkata`, a payment at 00:30 on 1 Dec is stored as 30 Nov in the November file, timestamp −24 h); D6 load path (`migrateProfileStore` keeps `activeProfile: "constructor"`, which resolves to a function); D8 and D11 (formula text and a negative amount pass through `formatCsvRow` / `parseCsv` unchanged).
- **From reading the code only, not exercised before fixing:** D1, D2, D4, D5, D7, D9, D10, D12, D13.
- **Correction to the first write-up of D5:** it said a `profile` value shaped like `YYYY-MM` made record / edit / delete load a single month. That was wrong; `loadDonations` ignores the profile argument. The real exposure was the legacy migration described in the table.

#### Checked and found fine
- Ledger paths are built only from digits (`YYYY/MM.csv`); no request value can leave the data folder.
- The `profile` parameter is not used in any file path. Ledger, metadata and aliases are single shared files, so the alias-store path concern carried over from Networking does not apply.
- CSV quoting round-trips commas, quotes and newlines in names and messages.
- Real payments are de-duplicated by id before being appended.

#### Notes
- All profiles share one ledger, one metadata file and one alias list. `profile` only labels responses and file names.
- `templateId` and the simulated flag are not written to the CSV; they exist only in memory until the month is reloaded.
- The ZIP writer falls back to CRC 0 when `zlib.crc32` is missing. Not checked on the packaged (Bun) runtime.

#### What changed
New module `storage-safety.js` holds the helpers; `server.js`, `aliases-store.js` and `public/js/lib/payments-csv.js` use them.

| ID | Change |
|----|--------|
| D1 | `POST /api/system/paths` is available only on the server PC. Network-share and relative paths are refused, both in the request and when `path-config.json` is read at startup. |
| D2 | Import reads and checks the whole file before touching anything. Unknown modes are refused. A "replace" needs at least one usable payment, and the current ledger is first copied to `<storage>/backups/ledger-<time>/` (newest five kept). An aliases-only file adds aliases and leaves the ledger alone. The default mode is now `merge`. |
| D3 | Date and time of a live payment come from the same local clock. Existing rows are not changed (decision: going forward only). |
| D4 | Settings, profiles, metadata, system config, path config, aliases and ledger rewrites go through a temp file and rename. A JSON file that cannot be parsed is kept as `<name>.corrupt-<time>` and reported in the log instead of being overwritten. |
| D5 | `saveDonations` only deletes missing months when the caller passes the complete ledger and asks for it. The legacy migration now adds to the existing ledger. |
| D6 | New profile names must be letters, digits (any script), space, dot, dash or underscore, up to 40 characters; `__proto__`, `constructor` and `prototype` are refused. Every profile lookup checks own properties, and an unknown profile name in a request means the active profile. A stored active profile that does not exist falls back to Default. |
| D7 | A ledger file is rewritten only when quotes are balanced and its rows could be read, and an untouched `.bak` copy is kept before the first rewrite. |
| D8 | Downloads (CSV, ZIP, aliases CSV) put a single quote before cells starting with `=`, `+`, `-`, `@`. Import removes it. The ledger on disk is unchanged. |
| D9 | Payment fields are coerced to text and capped when stored (id 128, name 120, message 500, source app 60; currency must be a 3-letter code). Applies to live payments, manual entries, edits and imports. The live alert sent to overlays is not capped here. |
| D10 | ZIP reading uses the central directory (data-descriptor archives now work), with a 100 MB inflated-size cap and at most 64 entries. |
| D11 | Import skips rows with a zero or negative amount and reports how many. Impossible dates fall back to the payment's timestamp, so no `13.csv` can be created. |
| D12 | Download file names are reduced to letters, digits, space, dot, dash and underscore. |
| D13 | The processed-id set keeps the newest 5,000 ids. |

Verification: `tests/test-storage-safety.js` (68 assertions, unit level, runs with `TZ=Asia/Kolkata` for D3) and new checks in `tests/test-server-security.js` (69 → 91 assertions) against the real server for D1, D2, D5, D6, D8, D9, D11 and D12. Full `npm test` passes (19 suites). Not exercised end to end: D4 on the real server (a crash mid-write is not simulated; the helpers are unit-tested), D7 and D10 through the server routes, D13, and the import dialog in a browser.

---

### Android
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

## Summary

| Priority | Count |
|----------|-------|
| 🔴 Critical | 2 fixed (deps), 1 fixed + 1 opt-in fix (networking) |
| 🟠 High | 3 fixed (deps), 1 fixed + 2 partly fixed (networking), 3 fixed (UI); 4 fixed (database) |
| 🟡 Medium | 2 fixed, 1 accepted (deps); 1 opt-in fix, 1 partly fixed, 1 open (networking); 3 fixed (UI); 5 fixed (database) |
| 🟢 Low | 4 open (networking); 2 fixed, 2 open (UI); 4 fixed (database) |
| **TOTAL** | **44** (see each section's status table for what remains open) |

---

## Phase 0 Fixes Applied ✅
*All critical/high blocking production release issues fixed*

- [x] ✅ Upgrade handlebars to 4.7.10+ (11 XSS/JS injection CVEs FIXED)
- [x] ✅ Upgrade ws to 8.23.1 (DoS via unbounded pong responses FIXED)
- [x] ✅ Update express to 4.22.3 (auto-fixed transitive DoS issues)
- [x] ✅ proxy-addr patch applied (IP spoofing mitigation FIXED)
