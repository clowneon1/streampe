# Security Audit Findings

## Overview
This document tracks security findings by section as audits are completed.

---

## Still open
Nothing. Every finding is fixed, or accepted on purpose (marked ⚪ Accepted in its section). Limits that remain inside a fix are written next to that fix.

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
*Status: Audited and fixed 2026-12-07, branch `audit/app-core`*

Scope: update checker (`update-manager.js`), desktop shell (`src-tauri/`), speech synthesis routes, logging, the Windows commands the server runs (startup registry, firewall, folder picker), process-level error handling and the build scripts.

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| A1 | 🟡 MEDIUM | `POST /api/system/restart`, `/server-stop` and `/server-start` are open to any LAN device and used by no page. Restart exits the server; the desktop shell then quits the whole app, so one request stops StreamPe mid-stream | `server.js` | NO | ✅ Fixed |
| A2 | 🟡 MEDIUM | Edge speech route puts the `voice` query value into the SSML unescaped, with no limits on rate or pitch. The route is public even with a dashboard password, and every call opens a connection to Microsoft with no limit on how many run at once | `server.js` `synthesizeEdgeSpeech`, `/api/tts/edge` | NO | ✅ Fixed |
| A3 | 🟡 MEDIUM | Notifications that are not payments are logged with their full title and text. Logs are kept 7 days and are readable at `/api/logs` from the LAN | `server.js` `parsePayment`, `/android` socket | NO | ✅ Fixed |
| A4 | 🟢 LOW | The desktop shell grants pages permissions nothing uses (run programs, open URLs, read and write the clipboard, autostart) and exposes the global Tauri API | `src-tauri/capabilities/default.json`, `tauri.conf.json` | NO | ✅ Fixed |
| A5 | 🟢 LOW | The "session token" is built from the clock and process id, sent in the window URL, saved to disk and returned by `/health` to any LAN device. Nothing checks it | `server.js` `/health`, `lib.rs` | NO | ✅ Fixed |
| A6 | 🟢 LOW | Update check follows a redirect to any address with no size or time limit; a non-https redirect throws inside the callback and the request never ends. `?force=true` lets any LAN device use up GitHub's hourly limit. Download links from the response are not checked | `update-manager.js` | NO | ✅ Fixed |
| A7 | 🟢 LOW | If the server's startup line is not seen within 3 seconds, the shell shows whatever answers on port 2907. A missing or crashed server closes the app with no message | `src-tauri/src/lib.rs` | NO | ✅ Fixed |
| A8 | 🟢 LOW | Uncaught errors and rejected promises go only to the console, which is hidden in release builds | `server.js` | NO | ✅ Fixed |
| A9 | 🟢 LOW | Registry and folder-picker commands are built as shell strings from file paths (a path containing `%` is expanded by the shell). The folder-picker script uses a fixed temp file name | `server.js` startup and `/api/system/pick-folder` | NO | ✅ Fixed |
| A10 | 🟢 LOW | `/api/tts/google` is defined twice; the second copy is unreachable and has no length limit | `server.js` | NO | ✅ Fixed |
| A11 | 🟢 LOW (build) | `download-bun.ps1` fetches the latest Bun with no pinned version or hash check; Bun compiles the server that ships to users. The release zip has no published checksum | `scripts/download-bun.ps1`, `scripts/package-release.js` | NO | ✅ Fixed |
| A12 | 🟢 LOW | The live log view reads the whole day's log file on every poll. The daily file has no size cap and debug logging is always on | `server.js` `/api/logs/live` | NO | ✅ Fixed |

**Critical Issues Found:** 0 &nbsp; **High:** 0 &nbsp; **Medium:** 3 (fixed) &nbsp; **Low:** 9 (fixed)

#### How each was established
All twelve come from reading the code. None was exploited or reproduced before fixing.

#### Checked and found fine
- The updater never downloads or runs anything; it only shows links for the user to open.
- No page uses the Tauri API, and the capability file has no `remote` entry, so pages served from `http://127.0.0.1` had no desktop access even before A4 (reading of Tauri 2's rules, not tested).
- The tray's "copy IP" toast is built only from the local IP and port.
- The log viewer escapes every line before display.
- Remaining shell-string commands in `server.js` are constant text plus, in one case, a port number that is now forced to an integer.

#### What changed
New module `core-safety.js` holds the server-side helpers.

| ID | Change |
|----|--------|
| A1 | The three routes are removed. `GET /api/system/server-status` stays. |
| A2 | The voice must look like `en-IN-NeerjaNeural` (letters, digits and dashes, 3 to 5 parts) or the default voice is used. Rate is clamped to 0.5–2 and pitch to ±50 Hz. At most 4 syntheses run at once; further requests get 429. A short binary frame from the speech service is ignored instead of throwing. |
| A3 | An ignored notification is logged as app name and character count only. |
| A4 | Pages hold only `core:default`. `withGlobalTauri` is off and the unused `plugins.shell.open` setting is removed. Tray, clipboard, notifications and the sidecar are driven from Rust and need no page permission. |
| A5 | The token is removed. The server no longer creates, prints or saves one, and the desktop shell no longer passes one in the window URL. Phone pairing (see N4) is what now decides who may send payments. |
| A6 | Requests and redirects go only to `api.github.com` / `github.com` over https, with at most 2 redirects, a 10 s timeout and a 1 MB limit. Release and download links are passed on only if they are `https://github.com/…`. GitHub is contacted at most once a minute, forced or not. Pre-release numbers compare as numbers (`beta.10` > `beta.2`). |
| A7 | The shell waits 15 seconds for the server's own startup line. Only then does it ask port 2907, and it accepts the answer only if `/health` identifies itself as StreamPe. A missing, unstartable or crashed server shows a notification before the app closes. |
| A8 | Both handlers write to the log file with the stack trace. The process still keeps running, so an error does not end a stream. |
| A9 | `reg query` / `reg add` and the folder picker run through `execFile` with argument lists. The picker script gets a random file name. |
| A10 | The second route is deleted. |
| A11 | Bun is pinned to 1.3.14 (the version in use) and checked against the SHA-256 published in that release's `SHASUMS256.txt`; a mismatch aborts. The release build writes a `SHA256SUMS` file next to the zip. |
| A12 | The live view reads only the last 512 KB of the newest file. One log file stops at 10 MB; the logger then starts a numbered part (`.log.1`, `.log.2`), and the download, live view and clear button handle every part of a day. Logs older than 7 days are still deleted. Debug logging is left on for support, and there is no limit on how many parts one day can produce. |

This also closes Networking N12 (duplicate speech route, `server-start` binding the wrong port).

Verification: new `tests/test-core-safety.js` (39 assertions; the update checker is tested against a fake HTTPS call) and new checks in `tests/test-server-security.js` (91 → 96 assertions) against the real server for A1, A3 and A5. Full `npm test` passes (20 suites). `cargo check` passes for the shell changes. A dev run of the desktop app (`npm run app:dev`, with port 2907 already taken) confirmed: the server started on a fallback port and the shell followed its startup line there (A7), the window was created with the trimmed permissions (A4), killing the server closed the app with the "stopped unexpectedly" message (A7), and the startup registry entry was rewritten correctly through the new argument-list call (A9). Not verified: anything that needs eyes on the app (tray menu, "copy IP", the notification actually appearing, the window contents); the speech route against the live Microsoft service; the folder picker; the pinned Bun download script and the `SHA256SUMS` step, which only run in a release build.

---

### Networking
*Status: AUDITED 2026-12-07 by code reading of `pc-server/server.js`. Fixes are listed under "Fix status" below. "Accepted" means the behaviour is kept on purpose; the reason is in the fix table.*

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| N1 | 🔴 CRITICAL | Command injection: request body `url` / `folderPath` is interpolated into a shell string passed to `exec()` | `server.js:2908-2926` (`/api/system/open-browser`, `/api/system/open-explorer`) | YES | ✅ Fixed |
| N2 | 🔴 CRITICAL | No authentication on any HTTP route while the server listens on `0.0.0.0`. `SESSION_TOKEN` is generated but never checked, and `/health` hands it to anyone | `server.js:3501`, `3032`, `3285-3302` | YES | ⚪ Accepted |
| N3 | 🟠 HIGH | Cross-site requests are accepted: no `Origin`/`Host` validation, and `express.urlencoded` lets a plain HTML form reach every POST route without a CORS preflight | `server.js:120-121` | YES | ✅ Fixed |
| N4 | 🟠 HIGH | `/android` WebSocket accepts any client with no token or origin check; messages become on-stream alerts and ledger entries | `server.js:3146-3219` | YES | ✅ Fixed |
| N5 | 🟠 HIGH | OBS WebSocket (any path other than `/android`) sends full settings and every live payment to any client, including a web page | `server.js:3231-3243` | YES | ⚪ Accepted |
| N6 | 🟡 MEDIUM | Unauthenticated destructive and system routes: clear/replace ledgers, change storage root (copies data to any directory), restart/stop server, edit startup registry entry, raise UAC firewall prompt | `server.js:2352, 2586, 2746, 2776, 2878, 3013, 3044` | YES (closed by N2 fix) | ⚪ Accepted |
| N7 | 🟡 MEDIUM | Memory DoS: 50 MB JSON/urlencoded body limit and no `maxPayload` on the WebSocket server (ws default is 100 MiB) | `server.js:116, 120-121` | NO | ✅ Fixed |
| N8 | 🟡 MEDIUM | `GET /api/test` changes state (fires an alert; writes to goal/leaderboard when isolated mode is off) | `server.js:3106` | NO | ✅ Fixed |
| N9 | 🟢 LOW | TTS endpoints are an open proxy to Microsoft/Google; `/api/tts/edge` has no text length cap | `server.js:340-387` | NO | ✅ Fixed |
| N10 | 🟢 LOW | Information disclosure: `/health`, `/api/network-info`, `/api/system/paths`, UDP discovery reply expose hostname, IPs, filesystem paths. mDNS advertises `sessionRequired: 'true'` although nothing is required | `server.js:2731, 2824, 3285, 3316, 3430` | NO | ✅ Fixed |
| N11 | 🟢 LOW | `/api/system/pick-folder` writes a fixed-name `.ps1` to the temp dir and runs it with `-ExecutionPolicy Bypass` (local race) | `server.js:2928-3005` | NO | ✅ Fixed |
| N12 | 🟢 LOW | Dead/incorrect code: second `/api/tts/google` handler is shadowed; `/api/system/server-start` rebinds to `PORT`/2907 instead of the active fallback port | `server.js:1999, 3028` | NO | ✅ Fixed (App/Core A1, A10) |

**Critical Issues Found:** 2 (1 fixed, 1 accepted) &nbsp; **High:** 3 (2 fixed, 1 accepted) &nbsp; **Medium:** 3 (2 fixed, 1 accepted) &nbsp; **Low:** 4 (fixed)

#### Fix status (2026-12-07, branch `audit/networking`)
| ID | Status | What changed |
|----|--------|--------------|
| N1 | ✅ Fixed | `open-browser` and `open-explorer` no longer use a shell. They launch `explorer.exe` with an argument array, accept only this server's own page URLs and StreamPe storage folders, and are loopback-only. |
| N3 | ✅ Fixed | `originGuard` rejects requests whose `Origin` differs from `Host`, cross-site `/api/*` fetches, and unrecognised `Host` names (DNS rebinding). `express.urlencoded` removed. LAN devices using an IP address or the machine name are unaffected. |
| N4 | ✅ Fixed | Web pages cannot connect (WebSocket `Origin` check), and only a paired phone can send payments (`pairing.js`). The first phone to connect is paired automatically and given a key. Any later phone has to be allowed in the StreamPe window on the PC. On every connection the phone and the PC each prove they hold the key before a payment is accepted. A phone app from before pairing is ignored and the window shows an update notice. Only the server PC can allow, deny or remove phones. **Limits:** the key crosses the LAN once, unencrypted, when a phone is paired, so someone recording the network at that moment could copy it; and on a PC where no phone is paired yet, the first device to ask is the one that gets paired. |
| N5 | ⚪ Accepted | Web pages can no longer connect (WebSocket `Origin` check). Devices on the LAN can still read the overlay feed. This is kept on purpose: overlays must load from any device on the network (second streaming PC, server on a Raspberry Pi). |
| N2, N6 | ⚪ Accepted (opt-in fix) | Dashboard and API stay open on the LAN by default for zero-friction setup (Decision 5). An optional dashboard password (`admin-auth.js`) now closes this for users who set one: other devices must sign in for the dashboard and every `/api/*` route except overlay reads; the server PC is never prompted. Desktop actions (open browser/explorer, folder picker, startup entry, firewall, speech settings) are loopback-only regardless. |
| N7 | ✅ Fixed | WebSocket `maxPayload` is 1 MiB. Request bodies are limited to 1 MB, except on the five routes that carry settings (which embed images and sounds) or a ledger import, which keep 50 MB: `/api/settings`, `/api/config`, `/api/profiles/save`, `/api/donations/import`, `/api/test`. |
| N8 | ✅ Fixed | `GET /api/test` is removed. The dashboard test buttons already use `POST`. |
| N9 | ✅ Fixed | Done in App/Core (A2): the speech routes validate the voice, clamp rate and pitch, cap text length and run at most 4 at once. They still relay to the speech services, which is their job. |
| N10 | ✅ Fixed | `/health` returns only the app name, version, PC name, port and WebSocket path. It no longer returns the address or how many devices are connected, and it stopped returning the session token in App/Core (A5). `/api/network-info` no longer lists every network adapter. `/api/system/paths` is limited to the server PC (Database D1). The mDNS record drops the operating system and the false `sessionRequired` flag. The PC name stays in discovery replies so the phone can show which PC it found. |
| N11 | ✅ Fixed | Done in App/Core: the folder picker script gets a random file name and is started with an argument list, not a shell string. |
| N12 | ✅ Fixed | Done in App/Core (A1, A10). |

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
| U9 | 🟢 LOW | No general Content-Security-Policy. Pages rely on inline scripts, inline handlers and user-written custom JS, so a strict policy needs a redesign | all pages | NO | ✅ Fixed |
| U10 | 🟢 LOW | Fonts are loaded from Google Fonts on every page, including overlays (privacy / offline, not an injection risk) | all pages | NO | ✅ Fixed |

**Critical Issues Found:** 0 &nbsp; **High:** 3 (fixed) &nbsp; **Medium:** 3 (fixed) &nbsp; **Low:** 4 (fixed)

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
- **U9, fixed later.** Every page is now sent with a Content-Security-Policy. Scripts run only from the StreamPe server: the four inline script blocks and the 26 inline handlers of the speech preview page moved into files, and lucide, CodeMirror and Prettier ship inside the app at the same pinned versions (their hashes are recorded in `public/js/vendor/VENDORED.json` and checked by a test). Two limits: `script-src` keeps `'unsafe-eval'` because Handlebars compiles overlay templates at run time, and styles, images, sounds and fonts stay open (`'unsafe-inline'`, any host) because a user's own overlay template may point anywhere. So the policy stops injected scripts, not injected styling.
- **U10, fixed later.** The seven font families (Inter, Montserrat, Outfit, Poppins, Roboto, Geist, Fira Code) ship in `public/fonts` and no page contacts Google Fonts or a CDN. Overlays and the dashboard work with no internet connection. A user template that names some other web font still loads it from wherever the template points.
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
*Status: Audited and fixed 2026-12-07, branch `audit/android`*

Scope: the companion app in `android-app/`: manifest and exported components, notification listener, accessibility reader, WebSocket connection, server discovery, update check, alert history and build configuration.

| ID | Severity | Issue | Location | Phase 0? | Status |
|----|----------|-------|----------|----------|--------|
| AN1 | 🟠 HIGH | With WhatsApp ticked as the test app, every WhatsApp notification (contact name and message text) is forwarded in full and shown as a test alert. Leaving it ticked puts private chats on stream | `NotificationService.kt`, `PaymentAccessibilityService.kt` | YES | ✅ Fixed |
| AN2 | 🟠 HIGH | The accessibility reader reacts to notification-shade changes but then reads every open window. Text in any app that names a payment app and reads like a payment can fire an alert | `PaymentAccessibilityService.kt` `handleShadeEvent` | YES | ✅ Fixed |
| AN3 | 🟡 MEDIUM | Likely double counting with accessibility on: the listener and the reader each send the same payment under a different id, and the reader re-sends a row still in the shade after 2 seconds. The server only de-duplicates by id | both services | NO | ✅ Fixed |
| AN4 | 🟡 MEDIUM | The phone trusts any server: discovery lists anything that answers `/health` with success, a UDP reply can name any address, and a `network_changed` message makes the phone switch to and save any address | `HealthCheck.kt`, `ServerDiscoveryManager.kt`, `WebSocketManager.kt` | NO | ✅ Fixed |
| AN5 | 🟡 MEDIUM | The Gradle release build type is signed with the debug key | `app/build.gradle` | NO | ⚪ Accepted |
| AN6 | 🟢 LOW | Each payment is sent with far more than the server uses (all text lines, ticker text, action labels, notification keys), unencrypted on the LAN and passed on to overlays | `NotificationService.kt` | NO | ✅ Fixed |
| AN7 | 🟢 LOW | Filtered, non-payment notifications are written to the system log with their title and text | both services | NO | ✅ Fixed |
| AN8 | 🟢 LOW | The update link from GitHub is opened without checking where it points | `UpdateChecker.kt` | NO | ✅ Fixed |
| AN9 | 🟢 LOW | The alert history keeps the full raw payload of the last 200 notifications | `AlertLog.kt` | NO | ✅ Fixed (by AN6) |

**Critical Issues Found:** 0 &nbsp; **High:** 2 (fixed) &nbsp; **Medium:** 3 (2 fixed, 1 accepted) &nbsp; **Low:** 4 (fixed)

#### How each was established
All from reading the code. Nothing was run on a device. AN3 in particular is a reading of two code paths, not an observed double count.

A tenth item in the first write-up (the app's version constant being out of step with the PC app) was withdrawn: the constant matches the Gradle `versionName`, so it is a release step, not a defect.

#### Checked and found fine
- Exported components are the launcher activity, the two system-bound services (each behind its system `BIND_*` permission) and the boot receiver, which checks the action and only restarts the app's own service.
- Pending intents are immutable. `allowBackup` is off.
- Except for WhatsApp (AN1), the phone already dropped non-payment notifications before sending.
- Cleartext traffic is allowed for all hosts because the server address is a LAN IP that cannot be listed in advance; the update check itself uses https.

#### What changed
New file `ForwardingSafety.kt` holds the rules, free of Android classes so they can be unit tested.

| ID | Change |
|----|--------|
| AN1 | A notification is forwarded only when it parses as a payment, for every app. WhatsApp stays available as a test app: a message worded like a payment sends an alert, always marked simulated so it can never be recorded as income. |
| AN2 | Each window's package is checked and only the system notification shade is read. |
| AN3 | Before sending, each path claims the payment (app, payer, amount). The second path within 15 seconds is dropped, and the shade reader does not send a payment that either path already sent in the last 5 minutes. Two notifications from the listener are always two payments. |
| AN4 | The phone sends payments only after the PC has proved it holds the pairing key. A new PC can be paired only when the user taps Connect for it; a PC met through discovery, a reconnect or a `network_changed` message must be one the phone is already paired with. The earlier checks stay: `/health` must answer as StreamPe, and a discovery reply or `network_changed` may only name a private LAN address. |
| AN5 | Accepted, not changed. Releases are signed in Android Studio with the maintainer's own keystore; the Gradle setting only affects command-line release builds. |
| AN6 | The payload is limited to id, source, simulated flag, package, app name, payer, amount, message, time, title, big title, text, big text and sub text. |
| AN7 | Log lines carry the app's package name only. |
| AN8 | The link is opened only if it starts with `https://github.com/`; otherwise the releases page is used. |
| AN9 | The stored payload is now the trimmed one from AN6. |

#### Trade-off to know about (AN3)
For an app that only the accessibility reader can read (in practice Amazon Pay on Android 15), the same person paying the same amount twice within 5 minutes is counted once. This is accepted: Amazon Pay is not a recommended app. PhonePe and Google Pay are read by the notification listener, where every notification counts. Before this change the reader could count one payment several times.

Verification: new `ForwardingSafetyTest.kt` (13 tests); the whole Android unit suite passes (47 tests, `gradlew testDebugUnitTest`, which also compiles the app). These are Gradle tests, so they are not part of `npm test`. Not verified: anything on a device. A real payment notification, the accessibility reader on Android 15, server discovery, and following the PC to a new address all need a phone.

---

## Summary

| Priority | Count |
|----------|-------|
| 🔴 Critical | 2 fixed (deps); 1 fixed, 1 accepted (networking) |
| 🟠 High | 3 fixed (deps); 2 fixed, 1 accepted (networking); 3 fixed (UI); 4 fixed (database); 2 fixed (android) |
| 🟡 Medium | 2 fixed, 1 accepted (deps); 2 fixed, 1 accepted (networking); 3 fixed (UI); 5 fixed (database); 3 fixed (app/core); 2 fixed, 1 accepted (android) |
| 🟢 Low | 4 fixed (networking); 4 fixed (UI); 4 fixed (database); 9 fixed (app/core); 4 fixed (android) |
| **TOTAL** | **65** (none open; 5 accepted on purpose) |

---

## Phase 0 Fixes Applied ✅
*All critical/high blocking production release issues fixed*

- [x] ✅ Upgrade handlebars to 4.7.10+ (11 XSS/JS injection CVEs FIXED)
- [x] ✅ Upgrade ws to 8.23.1 (DoS via unbounded pong responses FIXED)
- [x] ✅ Update express to 4.22.3 (auto-fixed transitive DoS issues)
- [x] ✅ proxy-addr patch applied (IP spoofing mitigation FIXED)
