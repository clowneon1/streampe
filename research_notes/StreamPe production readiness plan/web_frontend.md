# Web Frontend (Dashboard, OBS Overlays, docs/ site): Production Readiness Audit

Scope: `pc-server/public/**` and `docs/**` on branch `feat/hyperswarm-p2p-sync`. The main evidence is the repository source. Links are repo-relative paths with line anchors. Line counts come from `wc -l`: config.html 3338, js/config.js 5058 (215 KB), css/config.css 2691, tts-preview.html 1952, lib/config-schema.js 1104, lib/payments-csv.js 881, overlay.js 510. External fetches were limited by the session network allowlist: cheatsheetseries.owasp.org and alpinejs.dev did not resolve. Statements that rest on OWASP or Alpine guidance are therefore marked as general knowledge or listed as gaps.

Severity scale: CRITICAL = remote code execution in the dashboard/overlay origin, or data loss reachable from the network or the web. HIGH = likely production incident or security weakness. MEDIUM = correctness or maintainability risk. LOW = polish.

---

## 1. Security: XSS, script execution, CSP, and how overlays authenticate

### Takeaway
Donor fields are mostly escaped correctly: Handlebars `{{}}` plus explicit `escapeHtml` in the built-in renderers. The "remove custom JS" refactor did **not** remove script execution, though. User "Custom HTML" is still written with `innerHTML`, so `<img onerror=…>` runs. Overlays accept unauthenticated config over `postMessage` from any origin and over the `/obs` WebSocket. No page has CSP, frame-ancestors or SRI. Together these give a CRITICAL chain: a malicious website the streamer visits can frame `http://localhost:2907/overlay.html` and run arbitrary JS in the StreamPe origin. That origin has full, unauthenticated `/api/*` access.

### Cited Findings
- **[CRITICAL] postMessage with no origin check leads to customHTML via innerHTML, which leads to JS in the localhost origin.** The overlay's `message` listener accepts `SETTINGS_UPDATED`/`config` from any sender and calls `applySettings`. When the page is framed (`isIframePreview` is true whenever `window.parent !== window`), it then calls `renderPersistentPreview()`. That calls `displayAlert`, which does `container.innerHTML = TemplateEngine.render(customHTML, …)`. Sources: [overlay.js:481-488](pc-server/public/js/overlay.js#L481), [overlay.js:430](pc-server/public/js/overlay.js#L430), [overlay.js:326-337](pc-server/public/js/overlay.js#L326). Handlebars escapes only interpolated values, not the template itself, so attacker-supplied `customHTML` such as `<img src=x onerror="fetch('/api/…')">` executes. The same unchecked `message` listeners exist in [goal.js:166](pc-server/public/js/goal.js#L166), [recent.js:174](pc-server/public/js/recent.js#L174), list/leaderboard/cycling, and the unused [widget-runtime.js:139-158](pc-server/public/js/lib/widget-runtime.js#L139). Their customHTML paths also use `innerHTML`: [goal.js:123-124](pc-server/public/js/goal.js#L123), [leaderboard.js:107](pc-server/public/js/leaderboard.js#L107), [list.js:196](pc-server/public/js/list.js#L196), [recent.js:102](pc-server/public/js/recent.js#L102), [cycling-widget.js:178-189](pc-server/public/js/cycling-widget.js#L178).
  - Preconditions for exploitation from the web: the server listens on a fixed default port 2907 ([constants.js:5](pc-server/constants.js#L5)) on `0.0.0.0` ([server.js:3094](pc-server/server.js#L3094), [server.js:3500](pc-server/server.js#L3500)). It sends no `X-Frame-Options`/CSP frame-ancestors (no header code found by grep in server.js; `express.static` at [server.js:119](pc-server/server.js#L119) adds none). The framed page is same-origin with `/api/*`, which has no auth (e.g. `/api/donations/clear` [server.js:2574](pc-server/server.js#L2574), `/api/system/paths` [server.js:2802](pc-server/server.js#L2802), `/api/system/firewall` [server.js:3106](pc-server/server.js#L3106)).
  - Note: browser handling of public-site-to-localhost requests (Private Network Access) may block or prompt for the iframe load in recent Chrome. I could not verify the current enforcement status (see Gaps). Same-LAN attackers are unaffected either way.
- **[CRITICAL] CSRF and unauthenticated WebSocket mean config injection from any LAN host or web page.** `express.urlencoded({extended:true})` ([server.js:118](pc-server/server.js#L118)) lets a plain cross-site HTML form POST nested objects. `/api/test` takes `body.settings` and calls `broadcastSettings(body.settings)` ([server.js:3182-3188](pc-server/server.js#L3182)), which pushes to every OBS overlay. Combined with the customHTML sink, this is stored XSS inside OBS. The `/obs` and `/android` WebSocket paths do no Origin or token check ([server.js:3268-3272](pc-server/server.js#L3268)), and `wss` is created without `verifyClient` ([server.js:113](pc-server/server.js#L113)). Any `/android` client can inject payment notifications (`handleIncomingPaymentNotification`, [server.js:3324](pc-server/server.js#L3324)). A `SESSION_TOKEN` exists ([server.js:3432](pc-server/server.js#L3432)) but is used only for instance metadata, not request auth.
- **[HIGH] Dashboard XSS via device name.** Android-supplied `clientDeviceName` is stored with no auth ([server.js:3306-3307](pc-server/server.js#L3306)). The device table escapes it into `data-device-name` ([config.js:2116](pc-server/public/js/config.js#L2116)). On revoke, the decoded value is interpolated into `showToast(\`…Device "${deviceName}" revoked…\`)` ([config.js:2147](pc-server/public/js/config.js#L2147)), and `showToast` writes `toast.innerHTML = message` ([config.js:164-167](pc-server/public/js/config.js#L164)). The same toast sink receives `file.name` ([config.js:1675](pc-server/public/js/config.js#L1675), [2589](pc-server/public/js/config.js#L2589), [4647](pc-server/public/js/config.js#L4647)), server `err.message`/`data.error` strings, and profile names ([config.js:3105](pc-server/public/js/config.js#L3105), [4659](pc-server/public/js/config.js#L4659)). Note that `AppModal` correctly uses `textContent` ([config.js:188-191](pc-server/public/js/config.js#L188)).
- **[HIGH] `title`/`subtitle` are forced to raw HTML.** `TemplateEngine.render` wraps the keys `mediaHtml`, `title` and `subtitle` in `SafeString` for every render ([template-engine.js:216-228](pc-server/public/js/template-engine.js#L216)). But the server forwards the raw Android notification `title` in the payment payload ([server.js:3213](pc-server/server.js#L3213), [server.js:3231](pc-server/server.js#L3231), [server.js:3239](pc-server/server.js#L3239)). Any title/subtitle/TTS template that references `{{title}}` therefore emits attacker-controllable notification text unescaped into `alertBox.innerHTML` ([overlay.js:319-350](pc-server/public/js/overlay.js#L319)). The config UI even offers a `{{title}}` variable pill ([config.html:851](pc-server/public/config.html#L851), [config.html:1265](pc-server/public/config.html#L1265)). The default customHTML is safe only because `title` is overwritten with the escaped rendered `titleText` before render ([overlay.js:332-337](pc-server/public/js/overlay.js#L332)).
- **[HIGH] Unpinned third-party scripts with no SRI, loaded in the privileged dashboard and in OBS overlays.** `https://unpkg.com/lucide@latest` is loaded in [config.html:18](pc-server/public/config.html#L18), [list.html:11](pc-server/public/list.html#L11), [recent.html:13](pc-server/public/recent.html#L13) and [tts-preview.html:12](pc-server/public/tts-preview.html#L12). CodeMirror 5.65.13 (cdnjs) and Prettier 2.8.8 (unpkg) are loaded in [config.html:3311-3319](pc-server/public/config.html#L3311). Zero `integrity=` attributes exist in any HTML (grep count 0). `@latest` means any upstream publish (or compromise) runs inside a same-origin page that has full API access. It also breaks icons and the code editor offline, and pulls Google Fonts into OBS sources (e.g. [cycling-widget.html:10](pc-server/public/cycling-widget.html#L10)).
- **[MEDIUM] Release-notes Markdown renderer allows attribute injection.** `formatReleaseNotesMarkdown` escapes `& < >` but not `"`. The link regex `\((https?:\/\/[^\s)]+)\)` allows `"` and emits `<a href="$2" target="_blank">` with no `rel="noopener"` ([config.js:1842-1863](pc-server/public/js/config.js#L1842)), and the result is assigned to `innerHTML` ([config.js:1935](pc-server/public/js/config.js#L1935)). The source is GitHub release text, so this needs compromise of the release feed.
- **[MEDIUM] Other unescaped interpolations.**
  - Voice names go to `<option>` unescaped ([config.js:741](pc-server/public/js/config.js#L741)).
  - Transaction `tx.date`/`tx.time`, which can come from imported CSV, are unescaped ([config.js:4048-4049](pc-server/public/js/config.js#L4048)).
  - Cycling item `data-type="${item.type}"` is unescaped ([config.js:1609](pc-server/public/js/config.js#L1609)).
  - Log viewer lines *are* escaped ([config.js:3421-3461](pc-server/public/js/config.js#L3421)), and so are donor names in the transactions table, leaderboard rows and recent rows ([leaderboard.js:157](pc-server/public/js/leaderboard.js#L157), [recent.js:151](pc-server/public/js/recent.js#L151), [list.js:254](pc-server/public/js/list.js#L254), [list.js:270](pc-server/public/js/list.js#L270)).
- **[MEDIUM] No CSP anywhere, and the current stack blocks adopting a strict one.**
  - No `<meta http-equiv>` CSP exists in any HTML (grep empty). Tauri has `"csp": null` ([src-tauri/tauri.conf.json:28-29](pc-server/src-tauri/tauri.conf.json#L28)).
  - config.html has 23 `<script>` tags including inline ones, and tts-preview.html has 25 inline `on*=` handlers (grep counts).
  - Alpine (standard build, [config.html:3331](pc-server/public/config.html#L3331)) with 121 `x-*`/`@click` directives, and runtime `Handlebars.compile` ([template-engine.js:38](pc-server/public/js/template-engine.js#L38)), both generate code at runtime. The standard Alpine build and Handlebars runtime compilation are widely documented to need `'unsafe-eval'`. I could not fetch the alpinejs.dev CSP page to quote it (see Gaps).
- **[LOW] "Custom code" isolation is cosmetic.** `setCustomCodeIsolation` only disables the base stylesheet ([widget-runtime.js:114-132](pc-server/public/js/lib/widget-runtime.js#L114)). It is not a sandbox. Custom CSS is injected via `textContent` ([overlay.js:63-71](pc-server/public/js/overlay.js#L63)), which is fine for CSS, but CSS can still exfiltrate data via `url()` if a CSP is ever added without `img-src` limits.
- **OBS context.** The OBS browser source exposes a `window.obsstudio` API gated by per-source permission levels. Level 5 (ALL) allows `startStreaming`/`stopStreaming`/`startRecording`, level 4 allows `setCurrentScene`, and level 2 allows reading scenes — [obsproject/obs-browser README](https://github.com/obsproject/obs-browser). Script injected into an overlay therefore inherits whatever level the streamer granted. Per the search snippet, one third-party write-up claims new sources default to level 1, and the official KB does not state a default — [OBS KB: Browser Source](https://obsproject.com/kb/browser-source); [lilting.ch write-up](https://lilting.ch/en/articles/obs-browser-source-page-permission-cef-sandbox) (unverified).

### Inferences
- The highest-leverage fixes are server-side gates that the frontend then depends on:
  - per-install token in overlay URLs (`/overlay.html?k=…`) checked on `/obs` and `/api/settings`
  - Origin allowlist on WS upgrade and on state-changing POSTs
  - remove `express.urlencoded`
  - `frame-ancestors 'self'`
  - `event.origin === location.origin` and `event.source === window.parent` checks in every `message` listener
- Custom HTML needs a sanitizer pass, e.g. vendored DOMPurify with `FORBID_ATTR` for `on*` and no `<script>`/`<iframe>`. Alternatively, render the overlay inside a `sandbox` iframe without `allow-scripts`. Either one makes "no custom JS" actually true.
- Remove `title`/`subtitle` from the forced-SafeString list. Instead, pass the pre-rendered strings under reserved names (`renderedTitle`), and ship a precompiled-template build to allow a CSP without `unsafe-eval` (`Handlebars.precompile` at save time or on the server).

### Gaps
- I could not fetch the OWASP XSS Prevention Cheat Sheet or the Alpine CSP docs, because the hosts are blocked in this sandbox. Citations to those were omitted.
- I did not verify current Chrome/CEF Private Network Access enforcement for public-site-to-`localhost` iframes, which affects exploitability from the internet versus the LAN only.
- The default OBS browser-source page-permission level is unconfirmed.

---

## 2. Robustness in OBS browser sources (multi-hour streams)

### Takeaway
There is no alert queue. A second donation that arrives during an alert silently replaces the first, and async Edge-TTS prefetch creates races that can show alerts out of order and revoke a playing audio blob. Each of the six widgets plus the dashboard reimplements its WebSocket client with a fixed 3 s retry. The shared `widget-runtime.js`, which has backoff, is loaded but its WS code is never initialized. Timers are mostly bounded. The main long-run risks are unbounded polling in the dashboard and full-config broadcast on every update.

### Cited Findings
- **[HIGH] No alert queue, so alerts are dropped or clobbered.** `displayAlert` immediately clears `container.innerHTML`, clears the previous timeout and calls `stopTTS()` ([overlay.js:307-309](pc-server/public/js/overlay.js#L307)). Two donations a few seconds apart means the first is cut off mid-animation and mid-TTS. Dedup exists, keyed by alertId for 6 s or a content signature for 1.5 s ([overlay.js:234-249](pc-server/public/js/overlay.js#L234)), but there is no FIFO.
- **[HIGH] TTS prefetch race.** `triggerAlert` awaits `downloadNeuralTTSAudio` (up to a 6 s abort, [overlay.js:164](pc-server/public/js/overlay.js#L164)) before display ([overlay.js:283-295](pc-server/public/js/overlay.js#L283)). A later non-TTS or faster alert can display first and then be replaced by the older one. Each download also revokes the previous `activeTTSBlobUrl` ([overlay.js:182-186](pc-server/public/js/overlay.js#L182)), which can break audio that is still playing.
- **[MEDIUM] TTS and audio failure handling partly exists.** It falls back to `speechSynthesis` when the Edge fetch fails or `play()` rejects ([overlay.js:288-290](pc-server/public/js/overlay.js#L288), [overlay.js:374-377](pc-server/public/js/overlay.js#L374)), and extends display time to the TTS duration ([overlay.js:389-396](pc-server/public/js/overlay.js#L389)). However, the metadata wait is capped at a 500 ms `setTimeout(finish, 500)` ([overlay.js:190-203](pc-server/public/js/overlay.js#L190)). If duration is not known by then, the alert can end before speech does. Also, `getVoices()` is read synchronously ([overlay.js:137](pc-server/public/js/overlay.js#L137)) and is often empty on first call, with no `voiceschanged` wait.
- **[MEDIUM] Each widget implements its own WebSocket with naive reconnect.** Fixed `setTimeout(connectWebSocket, 3000)` appears in [overlay.js:458-461](pc-server/public/js/overlay.js#L458), [goal.js:163](pc-server/public/js/goal.js#L163), [leaderboard.js:177](pc-server/public/js/leaderboard.js#L177), [list.js:290](pc-server/public/js/list.js#L290), [recent.js:171](pc-server/public/js/recent.js#L171), [cycling-widget.js:253](pc-server/public/js/cycling-widget.js#L253) and the dashboard at [config.js:3381](pc-server/public/js/config.js#L3381).
  - There is no jitter or backoff, no client heartbeat or stale-socket detection, and no re-fetch of state after reconnect (only the server's on-connect push, [server.js:3364-3365](pc-server/server.js#L3364)).
  - [widget-runtime.js:161-206](pc-server/public/js/lib/widget-runtime.js#L161) has exponential backoff, but `WidgetRuntime.init()` is never called. Only `setCustomCodeIsolation` is used (grep shows callers only at goal/leaderboard/recent/cycling/overlay `:66-74`), so roughly 200 lines are dead code.
  - The server pings every 15 s ([server.js:3388-3400](pc-server/server.js#L3388)), which covers server-side cleanup.
- **[MEDIUM] Dashboard counted as an OBS client.** config.js connects to `/obs` ([config.js:3358](pc-server/public/js/config.js#L3358)), so `obsClientsCount` ([server.js:2898](pc-server/server.js#L2898)) is inflated. A user can see "overlay connected" when OBS is not.
- **[MEDIUM] Dashboard polling never stops.** These intervals run regardless of `document.visibilityState`, and `clearInterval` appears 0 times in config.js:
  - `setInterval(fetchNetworkInfo…, 4000)` ([config.js:3524](pc-server/public/js/config.js#L3524))
  - `setInterval(fetchLiveLogs, 4000)` ([config.js:3615](pc-server/public/js/config.js#L3615)), which re-renders up to 250 lines via `innerHTML` every 4 s ([config.js:3509-3510](pc-server/public/js/config.js#L3509))
- **[LOW] Leaks and timers.**
  - The audio unlock creates a new `AudioContext` per first event of each of 4 types and never closes it ([overlay.js:94-107](pc-server/public/js/overlay.js#L94), duplicated in [widget-runtime.js:210-227](pc-server/public/js/lib/widget-runtime.js#L210)).
  - The fade-out `setInterval` is not tracked, so a new alert during a fade leaves two intervals mutating `activeAudio` ([overlay.js:403-412](pc-server/public/js/overlay.js#L403)).
  - The cycling timer is cleared correctly on restart ([cycling-widget.js:229-240](pc-server/public/js/cycling-widget.js#L229)).
  - `recentAlertIds` entries self-expire ([overlay.js:241](pc-server/public/js/overlay.js#L241)).
  - Every console.log line includes emoji and full payloads ([overlay.js:263](pc-server/public/js/overlay.js#L263)), which is noise in OBS's CEF log over long streams.
- **[MEDIUM] Missing stylesheet and a failing test.** All 7 overlay HTMLs link `/css/baseline.css` (e.g. [overlay.html:8](pc-server/public/overlay.html#L8)), but the file does not exist and is not tracked (`git ls-files pc-server/public/css` lists 7 files, none of them baseline.css). As a result `tests/test-ui-dom-contract.js` fails at Test 5 ("baseline.css must exist", [test-ui-dom-contract.js:103-104](pc-server/tests/test-ui-dom-contract.js#L103)), and `run-all-tests.js` aborts on first failure ([run-all-tests.js:29-37](pc-server/tests/run-all-tests.js#L29)). When custom code is active the base stylesheet, which holds `background: transparent !important` ([css/overlay.css:37](pc-server/public/css/overlay.css#L37)), is disabled with no baseline replacement.
- **[MEDIUM] External fonts and icons in overlays.** Google Fonts and unpkg lucide are fetched at OBS source load ([list.html:11](pc-server/public/list.html#L11), [recent.html:13](pc-server/public/recent.html#L13)). If the network is offline or slow, OBS shows fallback fonts and missing icons with no retry.

### Inferences
- Implement a single `AlertQueue` with a per-alert lifecycle: prefetch TTS, show, wait for max(display, TTS end), exit, next. It should have a max queue length and a "skip below amount X" setting, and should key Blob URL revocation per alert. This is the most visible production bug for streamers.
- Make `WidgetRuntime` the one WS/postMessage client (with backoff, jitter, origin checks and token), and delete the six copies.
- Pause polling on `visibilitychange`, and move logs and network info to WS push.

### Gaps
- I did not run an actual multi-hour OBS/CEF soak test, so heap growth was not measured.
- I did not verify whether OBS's CEF launches with an autoplay policy that makes the unlock code moot.

---

## 3. Maintainability: monoliths, duplication, tooling, refactor path

### Takeaway
The frontend is about 20.6 k lines of hand-written globals-and-IIFE JavaScript, HTML and CSS, with no bundler, linter, formatter or type checker. One 5 k-line `config.js` closure (79 top-level functions, 46 `innerHTML` writes) and a 3.3 k-line `config.html` carry most of the risk. Logic such as WS clients, hexToRgb, currency formatting and audio unlock is duplicated across widgets. An incremental path is feasible because the libs already use a UMD pattern shared with Node tests.

### Cited Findings
- **Sizes:** config.js 5058 lines / 215 KB, config.html 3338 lines / 192 KB, config.css 2691 lines, tts-preview.html 1952 lines with inline script and handlers (`wc -l`/`wc -c`).
- **No tooling.** `package.json` scripts include only start/dev/test/build ([package.json:7-22](pc-server/package.json#L7)). There is no eslint, prettier, TypeScript or jsconfig file anywhere in the repo (find returned nothing). The Handlebars runtime is vendored at `lib/handlebars.min.js` (v4.7.8 header) and also pulled from npm `^4.7.8` ([package.json:28](pc-server/package.json#L28)), so the two can drift.
- **Duplication.**
  - `hexToRgb` appears in [overlay.js:16](pc-server/public/js/overlay.js#L16) and [widget-runtime.js:19](pc-server/public/js/lib/widget-runtime.js#L19).
  - Layout CSS-var code is duplicated between [overlay.js:44-52](pc-server/public/js/overlay.js#L44) and [widget-runtime.js:89-103](pc-server/public/js/lib/widget-runtime.js#L89).
  - The WS client is copied 7 times (section 2).
  - `` `₹${x.toLocaleString('en-IN')}` `` is repeated per widget ([recent.js:146](pc-server/public/js/recent.js#L146), [leaderboard.js:153](pc-server/public/js/leaderboard.js#L153)).
  - `docs/app.html` diverges from `pc-server/public/app.html` (427-line whitespace-insensitive diff).
- **Double-escaping bug from mixed escaping conventions.** goal, leaderboard, list and recent call `escapeHtml(TemplateEngine.render(...))`, which escapes output Handlebars already escaped ([goal.js:135-136](pc-server/public/js/goal.js#L135), [leaderboard.js:127](pc-server/public/js/leaderboard.js#L127), [list.js:222](pc-server/public/js/list.js#L222), [recent.js:123](pc-server/public/js/recent.js#L123)). Cycling pre-escapes values and then renders them through `{{}}` again ([cycling-widget.js:178-183](pc-server/public/js/cycling-widget.js#L178)). A name like "Tom & Jerry" displays as `Tom &amp; Jerry`. Severity: MEDIUM, a visible on-stream defect.
- **Error handling hides failures.** `TemplateEngine.render` returns the raw template string on error ([template-engine.js:231-236](pc-server/public/js/template-engine.js#L231)), and compile errors fall back to the raw template ([template-engine.js:39-42](pc-server/public/js/template-engine.js#L39)), so `{{sender}` typos appear on stream. The dashboard WS handler has an empty `catch (e) { }` ([config.js:3380](pc-server/public/js/config.js#L3380)).

### Inferences (pragmatic refactor path, no big-bang rewrite)
1. **Week 0 (tooling only):**
   - Add ESLint (flat config, `no-unsanitized` plugin to flag `innerHTML`, `no-implicit-globals`) and Prettier.
   - Add `// @ts-check` plus a `jsconfig.json` with `checkJs` for `js/lib/*` first, since those modules are already UMD and Node-tested.
   - Add a `globals.d.ts` for `TemplateEngine`, `StorageHelper` and `ConfigSchema`.
   - Run all of these in CI next to `npm test`.
2. **Vendor and pin** lucide, CodeMirror, Prettier and fonts into `public/vendor/`, with SRI if a CDN is kept. Lazy-load Prettier and CodeMirror only when Code Studio opens.
3. **Extract shared runtime.** Make `WidgetRuntime` the only WS/postMessage/audio layer, plus `formatMoney(amount, currency, locale)`, plus a single `safeHtml` tagged-template helper. Convert widgets one at a time.
4. **Split config.js by tab** (alerts, goal, lists, cycling, earnings/analytics, devices/P2P, logs, system/updates, code studio) into native ES modules via `<script type="module">`. No build step is needed initially. Introduce Vite later only for bundling, hashing and a TypeScript migration. Move the inline scripts and handlers in config.html and tts-preview.html into modules, which is also a CSP prerequisite.
5. **Add browser-level tests.** Use Playwright against `overlay.html?preview=true` for the alert queue, escaping and reconnect, plus a jsdom smoke test per widget.

### Gaps
- I did not measure how much of config.js is dead code beyond widget-runtime (no coverage tooling run).

---

## 4. Config schema and migrations

### Takeaway
The migration design normalizes any generation (v0/v1/v2) to v2 and is idempotent for well-formed v2. The main problem is that `upgradeLegacyTokens` runs on **every** load and save and silently rewrites legitimate user choices. Version detection has no forward path, and tests cover only 5 happy-path scenarios.

### Cited Findings
- `migrate()` is called on every server load, import and save ([server.js:1082](pc-server/server.js#L1082), [1096](pc-server/server.js#L1096), [1124](pc-server/server.js#L1124), [2669](pc-server/server.js#L2669)) and in the client ([storage.js:28](pc-server/public/js/storage.js#L28)).
- **[HIGH] Destructive "legacy token" rewrite on every save.** `upgradeLegacyTokens` performs global string replaces over the `JSON.stringify` of the whole config ([config-migration.js:275-286](pc-server/public/js/lib/config-migration.js#L275)). It turns any `#00e5ff`, `#0a0e17` and similar values, including inside user customCSS, customHTML and messages, into the new brand colors. It also resets user values: alert, cycling or template `borderRadius === 14` becomes 8, leaderboard or recent `16` becomes 8, and goal `barRoundness === 40` becomes 6 ([config-migration.js:288-308](pc-server/public/js/lib/config-migration.js#L288)). A user who deliberately picks radius 14 is reverted on next save. It also forces the default template's `gifUrl`/`soundUrl` back on when the user empties them ([config-migration.js:310-319](pc-server/public/js/lib/config-migration.js#L310)), so a streamer **cannot remove sound or GIF from the default template**. These rules should run once, gated on `version < N`.
- **[MEDIUM] No forward-version chain.** `isVersion2` returns true for `version >= CONFIG_VERSION` or any object with `alertTemplates` ([config-migration.js:36-38](pc-server/public/js/lib/config-migration.js#L36); `CONFIG_VERSION = 2` at [config-schema.js:13](pc-server/public/js/lib/config-schema.js#L13)). A v3 file opened by an older build is "normalized" as v2, which can strip unknown fields. A future v3 needs an ordered `migrations[]` list rather than a three-way branch.
- **[LOW] v0 brace conversion double-wraps.** `toMustache` replaces every `{` with `{{` ([config-migration.js:46-48](pc-server/public/js/lib/config-migration.js#L46)). A legacy line already containing `{{sender}}` becomes `{{{{sender}}}}`, which is a Handlebars compile error, and the raw template is then shown on stream (see 3).
- **Test coverage.** [test-config-schema-migration.js](pc-server/tests/test-config-schema-migration.js) has 160 lines covering 5 tests: defaults, v0, v1, v2 idempotence, null input (sections at lines 35, 51, 79, 117, 140). All 5 pass locally. There are no tests for the following:
  - user value preservation through `upgradeLegacyTokens` (the bug above would be caught)
  - future versions
  - `migrateProfileStore` with a bad `activeProfile`
  - malformed templates
  - size or prototype-pollution keys (`__proto__` in imported JSON)

  [test-ui-dom-contract.js](pc-server/tests/test-ui-dom-contract.js) (126 lines) checks only that IDs referenced in JS exist in the HTML. It currently **fails** on the missing baseline.css (section 2).

### Inferences
- Add `schemaVersion` with ordered, single-run migrations and a `migratedAt` stamp. Make `upgradeLegacyTokens` a one-time v1-to-v2 step that targets specific default-valued fields, not a JSON string replace.
- Add property-based round-trip tests (`migrate(migrate(x))` deep-equals `migrate(x)`, plus user-set values preserved), and fixture files for real v0/v1 exports.

### Gaps
- I did not review all of `config-schema.js` `normalizeWidget` clamping rules for numeric bounds and enum validation, beyond the migration interplay.

---

## 5. Accessibility, i18n (currency/locale), and UX gaps

### Takeaway
The dashboard has zero ARIA attributes and zero `role` attributes. Forms have 158 `<label>` elements for 216 inputs, selects and textareas, so some controls are unlabeled. Currency is hard-coded to INR/`en-IN` throughout, even though transactions carry a `currency` field. There is no `prefers-reduced-motion` handling.

### Cited Findings
- **[MEDIUM] Accessibility.**
  - `grep -c "aria-"` gives 0 in config.html and app.html, and `role="` gives 0 in config.html.
  - Labels: 158 vs 216 form controls in config.html.
  - Icon-only buttons rely on `title` (e.g. [config.js:1615](pc-server/public/js/config.js#L1615)).
  - Toasts are injected without an `aria-live` region ([config.js:164-170](pc-server/public/js/config.js#L164)).
  - `prefers-reduced-motion` appears 0 times across all CSS files.
  - `lang="en"` is set (e.g. [config.html:2](pc-server/public/config.html#L2)).
- **[MEDIUM] Currency and locale are hard-coded.**
  - `en-IN` appears in 11 places in config.js and in every widget. The literal `₹` appears 28 times in config.js, 10 in config-schema.js and 7 in template-engine.js (grep counts).
  - `formatAmount` always prefixes `₹` and only passes through strings that start with `₹$€£¥` ([template-engine.js:51-59](pc-server/public/js/template-engine.js#L51)).
  - The transactions table reads `tx.currency || 'INR'` ([config.js:4040](pc-server/public/js/config.js#L4040)), but widgets ignore it ([recent.js:146](pc-server/public/js/recent.js#L146), [leaderboard.js:153](pc-server/public/js/leaderboard.js#L153)).
  - Default templates embed `₹` ([config-schema.js:524](pc-server/public/js/lib/config-schema.js#L524) `'Target: ₹{{targetAmount}}'`).
  - Amounts are rounded to integers (`Math.round`, [template-engine.js:150-156](pc-server/public/js/template-engine.js#L150), [205-213](pc-server/public/js/template-engine.js#L205)), which loses paise.
  - The default TTS voice is `en-IN-NeerjaNeural` ([overlay.js:155](pc-server/public/js/overlay.js#L155)).
  - Dates use the browser default locale (`[]`) ([template-engine.js:69-72](pc-server/public/js/template-engine.js#L69)), so OBS's CEF locale may differ from the dashboard's.
  - This is acceptable for an India-first UPI product, but it should be one `Intl.NumberFormat(locale, {style:'currency', currency})` helper driven by config.
- **[LOW] Sender extraction heuristic is English-only.** It uses `from|by` and a capitalized ASCII name of at most 25 chars, falling back to "Someone" ([template-engine.js:159-165](pc-server/public/js/template-engine.js#L159)). Devanagari or other non-Latin donor names fall back unless the server already parsed them.
- **[LOW] UX.**
  - Template errors show the raw template on stream instead of the dashboard flagging them (section 3).
  - No indication when an OBS source is disconnected or failing (WS errors only go to `console.error`, [overlay.js:462](pc-server/public/js/overlay.js#L462)).
  - The OBS-connected count is inflated by the dashboard (section 2).
- **docs/ site.**
  - It is static, served by GitHub Pages from `docs/` (`.github/workflows/static.yml`, `path: 'docs/'`) with CNAME `streampe.codepenguin.in`.
  - [docs/app.js](docs/app.js) fetches GitHub releases and writes via `textContent`/`href` only (safe).
  - Google Fonts are external ([docs/app.html:9-11](docs/app.html#L9)).
  - The dev server [docs/serve.js:23-30](docs/serve.js#L23) uses a `startsWith(DOCS_DIR)` prefix check without a trailing separator and binds `0.0.0.0` ([docs/serve.js:57](docs/serve.js#L57)). This is low risk because it is dev only.
  - index.html has 10 `<img>` elements with 10 `alt=` attributes, plus OG meta tags.

### Inferences
- Before release, run an axe-core pass in Playwright on config.html, add an `aria-live="polite"` toast region, labels for icon buttons, and a reduced-motion CSS block for overlays (some streamers need it for viewers too).

### Gaps
- No screen-reader or keyboard-only manual test was done. No Lighthouse or axe run was done (no headless browser run here).

---

## Prioritized fix list (all items above, ordered)

| # | Sev | Fix | Evidence |
|---|-----|-----|----------|
| 1 | CRITICAL | Check `event.origin === location.origin` (and `event.source === window.parent`) in every `message` listener. Send preview messages with `targetOrigin = location.origin`, not `'*'`. | overlay.js:481, goal.js:166, recent.js:174, widget-runtime.js:139, config.js:781/5048, config.js:1583-1589 |
| 2 | CRITICAL | Sanitize customHTML (vendored DOMPurify: strip `on*`, `script`, `iframe`, `javascript:` URLs) before `innerHTML` in all 6 renderers, or render in a `sandbox` iframe. | overlay.js:332, goal.js:123, leaderboard.js:107, list.js:196, recent.js:102, cycling-widget.js:189 |
| 3 | CRITICAL (server-coupled) | Per-install token for overlay URLs and dashboard, checked on `/obs` and `/android` WS upgrade and on `/api/*`. Origin allowlist. Drop `express.urlencoded`. `frame-ancestors 'self'` / `X-Frame-Options`. Bind to 127.0.0.1 unless the LAN Android path is needed. | server.js:113,118,119,3094,3182-3188,3268 |
| 4 | HIGH | Remove `title`/`subtitle` from the forced-SafeString list. Pass pre-rendered strings under reserved keys. Stop forwarding the raw notification `title` to overlays, or rename it `notificationTitle`. | template-engine.js:216-228, server.js:3231 |
| 5 | HIGH | `showToast` should use `textContent` plus a separate icon param. Fix device-name, filename and error-string sinks. | config.js:164-167, 2147, 1675, 2589, 4647 |
| 6 | HIGH | Implement an alert FIFO queue with per-alert TTS prefetch and per-alert Blob URL lifecycle. | overlay.js:182-186, 283-295, 307-309 |
| 7 | HIGH | Vendor and pin lucide (no `@latest`), CodeMirror, Prettier and fonts, or add SRI. Lazy-load the editor libraries. | config.html:18, 3311-3319; list.html:11; recent.html:13; tts-preview.html:12 |
| 8 | HIGH | Make `upgradeLegacyTokens` a one-time, version-gated migration. Stop resetting borderRadius 14/16 and re-adding the default sound/GIF. Add tests. | config-migration.js:275-319, server.js:2669 |
| 9 | MEDIUM | Add the missing `css/baseline.css` (with `body.custom-code-active` reset) so overlays stop 404ing and `npm test` passes. | overlay.html:8, test-ui-dom-contract.js:103 |
| 10 | MEDIUM | Consolidate on `WidgetRuntime` (backoff with jitter, heartbeat, state re-fetch on reconnect). Delete the 7 copies. Use a separate `/dashboard` WS path so the OBS count is accurate. | goal.js:163 etc., widget-runtime.js:161-206, config.js:3358 |
| 11 | MEDIUM | Fix double-escaping in goal, leaderboard, list, recent and cycling titles and cycling customHTML values. | goal.js:135, leaderboard.js:127, list.js:222, recent.js:123, cycling-widget.js:178-183 |
| 12 | MEDIUM | Add a CSP roadmap: move inline scripts and handlers out of config.html and tts-preview.html, switch to the Alpine CSP build or drop Alpine, precompile Handlebars, then set a CSP header (including Tauri `csp`). | config.html:3331, template-engine.js:38, tauri.conf.json:28 |
| 13 | MEDIUM | Add a forward-version migration chain and test fixtures. Fix the `toMustache` double-brace. | config-migration.js:36, 46-48 |
| 14 | MEDIUM | Single currency/locale formatter driven by config. Stop rounding to integer. | template-engine.js:51-59, 150-156; recent.js:146 |
| 15 | MEDIUM | Pause dashboard polling when hidden. Push logs over WS. | config.js:3524, 3615 |
| 16 | MEDIUM | Accessibility baseline: aria-live toasts, labels/aria-label on icon buttons, `prefers-reduced-motion`, axe-core in CI. | config.html (0 aria), css/* (0 reduced-motion) |
| 17 | MEDIUM | Tooling: ESLint (+ eslint-plugin-no-unsanitized), Prettier, `// @ts-check` + jsconfig on js/lib, CI job. Then split config.js into ES modules per tab, and add Vite later. | package.json:7-22 |
| 18 | LOW | Escape the release-notes link href and add `rel="noopener noreferrer"`. Escape voice names, `tx.date`/`tx.time` and `item.type`. | config.js:1863, 741, 4048, 1609 |
| 19 | LOW | Track and clear the audio fade interval. Create a single AudioContext. Wait for `voiceschanged`. Reduce console verbosity. | overlay.js:94-107, 137, 403-412 |
| 20 | LOW | De-duplicate `docs/app.html` vs `public/app.html`. Harden the `docs/serve.js` path check. | docs/serve.js:23-30 |
