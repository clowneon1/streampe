# Release v3 fix checklist (by area)

Tick `[x]` next to each item you want fixed, and leave the rest unticked. Each area maps to one branch, cut from and merged back into `release-v3`.

The full findings and reasoning are in [StreamPe production readiness plan.md](./StreamPe%20production%20readiness%20plan.md); task IDs (0.1, 1.5…) refer to that report.

**Priority:** P0 = security hole (attack reproduced or clear from code) · P1 = reliability or data loss · P2 = CI/release · P3 = maintainability, UX or compliance
**Effort** (one developer): S ≤ 1 day · M 2–4 days · L 1–2 weeks

---

## Branch overview and merge order

| # | Area | Branch | Depends on | Merge order |
|---|---|---|---|---|
| A | PC server security | `fix/server-security` | none | 1 |
| B | Sync protocol (LAN + relay), PC side | `fix/sync-protocol` | A (auth middleware) | 2 (merge together with E's protocol items) |
| C | Web dashboard & OBS overlays | `fix/web-overlays` | A (overlay token) | 3 |
| D | PC server reliability & data integrity | `fix/server-data-integrity` | A | 3 |
| E | Android app | `fix/android-app` | B (envelope format) | 2 (with B) |
| F | CI, build, signing & release | `chore/ci-release` | none (start early) | any; branch protection last |
| G | Docs, compliance & cleanup | `chore/docs-cleanup` | none | last |

> ⚠️ **B and E change the wire protocol on both ends.** Merge them into `release-v3` together, and bump the protocol version, so a v3 PC never meets a phone that only speaks v2.
> ⚠️ `release-v3` does not exist on the remote yet; only `feat/hyperswarm-p2p-sync` does. Cut it from `feat/hyperswarm-p2p-sync` (or from `main`, if that is your base).

---

## A. PC server security: `fix/server-security`

- [ ] **A1 · P0 · S · Fix the Windows command injection.** Replace the `exec` string templates with `execFile`/`spawn` argument arrays. Allow only `http(s)` URLs and known storage folders. Apply the same fix to the reg/netsh helpers. `server.js:2970-2987`, `:721`, `:818` *(0.1)*
- [ ] **A2 · P0 · M · Auth middleware on every `/api/*` route and the `/obs` WebSocket.** Use a 32-byte CSPRNG session token sent by header or SameSite=Strict cookie, never logged. OBS URLs get a separate read-only overlay token. `server.js:117-119`, `:3409-3448`, `:3504` *(0.2)*
- [ ] **A3 · P0 · S · Generate the Tauri session token with a CSPRNG.** Stop printing it to stdout and stop putting it in the URL. `lib.rs:219-226`, `:255-256`, `:297` *(0.2)*
- [ ] **A4 · P0 · S · Remove `sessionToken` from `/health` and `active-instance.json`.** `server.js:3409-3427` *(0.2)*
- [ ] **A5 · P0 · S · Block CSRF and DNS rebinding.** Add an Origin/Host allowlist, remove `express.urlencoded`, and send `X-Frame-Options` and `frame-ancestors 'self'`. `server.js:118` *(0.3)*
- [ ] **A6 · P0 · S · Bind to `127.0.0.1` by default, with LAN as an opt-in.** Limit the firewall rule to `profile=private remoteip=localsubnet`. `server.js:3094`, `:3500`, `:842-848` *(0.4)*
- [ ] **A7 · P0 · S · Lock down the pairing endpoints.** `/api/p2p/pairing`, `reset-key` and device revoke answer only authenticated localhost requests. `server.js:2720-2785` *(0.5)*
- [ ] **A8 · P0 · S · Validate `/api/system/paths`.** Reject network shares and arbitrary folders; require a confirmation. `server.js:2802-2830`
- [ ] **A9 · P0 · S · Fix the vulnerable dependencies.** Run `npm audit fix` (ws ≥ 8.22.3, handlebars 4.7.10, express 4.22.3) and replace the vendored `public/js/lib/handlebars.min.js`. `package-lock.json` *(0.10)*
- [ ] **A10 · P1 · S · Request limits.** Cap bodies at 1–5 MB (except import), set ws `maxPayload`, cap zip inflate with `maxOutputLength`, bound date ranges, and rate-limit the TTS and update-check routes. `server.js:113`, `:117-118`, `:2077-2096`, `:2238-2240` *(1.13)*
- [ ] **A11 · P0 · M · Negative tests for every attack the audit reproduced:** seed fetch, cross-origin reset-key, CSRF to `/paths`, unauthenticated `/api` calls.

## B. Sync protocol (PC side): `fix/sync-protocol`

> **Done on `fix/sync-protocol`.** Spec: `specs/sync-protocol-v3.md`; tests: `pc-server/tests/test-sync-protocol-v3.js` (35/35). B12 uses per-device *symmetric* keys from a one-time QR token. Forward secrecy and per-device relay tokens are deferred (spec non-goals). **Android (E1–E3, E5, E11, E12) must implement the same protocol before this merges.**

- [x] **B1 · P0 · M · Authenticate `/android` at the WebSocket upgrade** (`verifyClient`). Verify the HMAC and reject unpaired clients. `server.js:3268-3331` *(0.6)*
- [x] **B2 · P0 · S · Stop accepting unparsed `sender` payloads as donations.** `server.js:3218-3222` *(0.6)*
- [x] **B3 · P0 · S · Relay: drop anything that is not a decryptable, authenticated envelope.** Plaintext and messages without an HMAC are dropped, and senders are no longer auto-paired. `p2p-manager.js:416-450` *(0.7)*
- [x] **B4 · P1 · M · Replay protection.** Put a counter, `alertId` and timestamp inside the ciphertext and bind header fields as GCM AAD. Allow a ±2 min window and keep a persisted TTL-LRU of seen IDs. `p2p-crypto.js:38-61`; `p2p-manager.js:378-391` *(1.6)*
- [x] **B5 · P1 · S · Dedupe before broadcasting to overlays**, not after. Make the dedupe set persistent and bounded. `server.js:1706`, `:3241-3248` *(1.6)*
- [x] **B6 · P1 · S · Send an ACK per `alertId` to the phone** (needed for E5). *(1.5)*
- [x] **B7 · P1 · S · Relay reconnects with exponential backoff and jitter**, and re-registers on 401/403. `p2p-manager.js:360-366` *(1.9)*
- [x] **B8 · P1 · S · Store keys safely.** Write `p2p-identity.json` atomically with mode 0600, and never regenerate the seed when the file is unreadable. `p2p-manager.js:81`, `:115-151` *(1.1)*
- [x] **B9 · P1 · S · Throttle presence writes.** Stop rewriting the paired-clients file on every 15 s ping. `p2p-manager.js:648`
- [x] **B10 · P1 · S · Evict an old connection by device ID, not by IP.** `server.js:3277-3285`
- [x] **B11 · P2 · S · Use a constant-time HMAC comparison and unify the two topic derivations.** `p2p-manager.js:130` vs `p2p-crypto.js:102`
- [x] **B12 · P3 · L · Per-device asymmetric identity.** The QR carries the server public key plus a one-time token, revocation works per device, session keys give forward secrecy, relay tokens are scoped per device, and the `spe_` fallback topic is removed. `p2p-manager.js:209-298`, `:596-626` *(3.3; needs E12)*
- [x] **B13 · P1 · M · Real end-to-end tests against a mock relay**, plus Node↔Kotlin crypto interop test vectors.

## C. Web dashboard & OBS overlays: `fix/web-overlays`

- [ ] **C1 · P0 · S · Check `event.origin`/`event.source` in every `message` listener.** `overlay.js:481-488`, `goal.js:166`, `recent.js:174`, `widget-runtime.js:139`, and the other widgets *(0.9)*
- [ ] **C2 · P0 · M · Sanitize custom HTML** with vendored DOMPurify, or render it in a sandboxed iframe. `overlay.js:326-337`, `goal.js:123`, `leaderboard.js:107`, `list.js:196`, `recent.js:102`, `cycling-widget.js:178-189` *(0.9)*
- [ ] **C3 · P0 · S · Take `title`/`subtitle` off the SafeString (raw HTML) list.** `template-engine.js:216-228` *(0.9)*
- [ ] **C4 · P0 · S · `showToast` uses `textContent`; escape the release-notes links and add `rel=noopener`.** `config.js:164-167`, `:1863` *(0.9)*
- [ ] **C5 · P0 · S · Vendor or pin lucide, CodeMirror and Prettier with SRI**, so nothing loads from a CDN at `@latest`. `config.html:18`, `:3311-3319`, `list.html:11`, `recent.html:13`, `tts-preview.html:12` *(0.10)*
- [ ] **C6 · P0 · S · Commit the missing `public/css/baseline.css`**, which fixes the red `npm test` and the overlay 404s. `overlay.html:8` *(0.12)*
- [ ] **C7 · P1 · S · Use the overlay token (from A2)** in OBS URLs and the WebSocket connect.
- [ ] **C8 · P1 · M · Overlay `AlertQueue`.** Stop new alerts overwriting the one on screen, prefetch TTS per alert, and manage audio blobs per alert. `overlay.js:182-186`, `:283-309` *(1.7)*
- [ ] **C9 · P1 · M · Put all seven overlay WebSocket clients on `WidgetRuntime`** (backoff, jitter, state re-fetch), and stop the dashboard counting as an OBS client. `widget-runtime.js:161-206`; `config.js:3358` *(1.7)*
- [ ] **C10 · P1 · M · Run the config migration once, behind a version check.** It must stop overwriting user colours, radius, GIF and sound. Add ordered `migrations[]` and round-trip tests. `config-migration.js:36`, `:275-319` *(1.11)*
- [ ] **C11 · P1 · S · Fix the double escaping** ("Tom &amp;amp; Jerry") in goal, leaderboard, list, recent and cycling. *(3.5)*
- [ ] **C12 · P1 · S · Report template errors in the dashboard** instead of showing raw template text on stream. `template-engine.js:39-42`, `:231-236`
- [ ] **C13 · P2 · S · Pause dashboard polling while the tab is hidden.**
- [ ] **C14 · P2 · S · Add ESLint (`no-unsanitized`), Prettier and `// @ts-check` on `js/lib`.**
- [ ] **C15 · P3 · L · Split `config.js` (5,058 lines) by tab into ES modules**, and move inline scripts and handlers out so a CSP can be added. *(3.5)*
- [ ] **C16 · P3 · M · Add a CSP** using the Alpine CSP build and precompiled Handlebars, so it needs no `unsafe-eval`. *(3.5)*
- [ ] **C17 · P3 · M · Currency and locale formatter** driven by the transaction's `currency` field; keep paise. `template-engine.js:51-59`, `:150-156` *(3.7)*
- [ ] **C18 · P3 · M · Accessibility.** aria-live toasts, labels on all 216 controls, `prefers-reduced-motion`, and axe in CI. *(3.7)*
- [ ] **C19 · P3 · M · Playwright tests for the alert queue**, plus an OBS soak test for memory over multi-hour streams.

## D. PC server reliability & data integrity: `fix/server-data-integrity`

- [ ] **D1 · P1 · M · One `atomicWriteFile` helper** (tmp + fsync + rename + `.bak`) for every JSON/CSV write. `server.js:1136`, `:1170`, `:1433`, `:1470`, `:1545`, `:2819`, `:2917`; `aliases-store.js:155` *(1.1)*
- [ ] **D2 · P1 · S · On a parse error, quarantine and restore from `.bak`**, never overwrite with defaults. `server.js:1090-1155` *(1.1)*
- [ ] **D3 · P1 · S · Safe import.** Parse, validate, back up, then swap; default to `merge`. `server.js:2343`, `:2402-2406` *(1.2)*
- [ ] **D4 · P1 · S · Add a PID lockfile on the data dir.** No second instance on a fallback port. `server.js:3522-3533` *(1.3)*
- [ ] **D5 · P1 · S · Fix the startup bugs.** Remove duplicate `listening` handlers on port fallback, honour the `PORT` env var, and fix the `stopMdnsDiscovery` ReferenceError so the Restart button works. `server.js:3497-3533`, `:2835` *(1.3)*
- [ ] **D6 · P1 · M–L · Make GET handlers side-effect free.** Stop full-history sync and file writes on `GET /api/settings`, stop write-on-read in `loadDonations`, keep per-month aggregates. `server.js:2616-2619`, `:1582-1627`, `:1328-1360` *(1.4)*
- [ ] **D7 · P1 · S · Graceful shutdown.** Close the server and WebSockets, call `p2pManager.stop()`, flush Winston; exit on `uncaughtException`. `server.js:3482-3488`, `:2926-2932` *(1.10)*
- [ ] **D8 · P1 · S · Fix the UTC-date/local-time mix in live donations** (bugs.md #5). `server.js:1784-1785` *(1.12)*
- [ ] **D9 · P2 · S · Neutralize CSV formula injection in exports.** `server.js:2140-2147`
- [ ] **D10 · P2 · S · Remove the duplicate `/api/tts/google` route**, fill or log the 29 empty `catch` blocks, and fix the stale version fallbacks. `server.js:369`, `:1987`
- [ ] **D11 · P2 · S · Kill-and-truncate test:** corrupt every persisted file, boot, and assert nothing is lost.
- [ ] **D12 · P3 · L · Split `server.js` (3,549 lines) into modules** behind an `app.js` factory, with central error middleware, zod/ajv request schemas, one structured logger, and no PII in logs. *(3.4)*
- [ ] **D13 · P3 · L · (Optional) Move the ledger to SQLite** (`better-sqlite3` / `bun:sqlite`). *(3.6)*

## E. Android app: `fix/android-app`

- [ ] **E1 · P0 · S · Never send plaintext when encryption fails; validate the seed when parsing the QR.** `WebSocketManager.kt:231-236`; `PairingManager.kt:29-30`; `AesCrypto.kt:64-66` *(0.7)*
- [ ] **E2 · P0 · S · Remove the decrypt-failure → plaintext fallback.** `WebSocketManager.kt:519-537` *(0.7)*
- [ ] **E3 · P0 · M · Authenticate `network_changed` and `REVOKED`**, or carry LAN traffic in the same AES-GCM envelope as the relay. `WebSocketManager.kt:186-188`, `:630-645` *(0.8; matches B1)*
- [ ] **E4 · P0 · S · Stop forwarding WhatsApp notifications in production builds, and remove or debug-guard notification-text and OTP logging.** `NotificationService.kt:52`, `:65`; `PaymentAccessibilityService.kt:475-489` *(0.11)*
- [ ] **E5 · P1 · L · Durable outbox.** Store pending alerts in Room or a file, keyed by a stable ID (`sbn.key` + `postTime`). Retry until the server ACKs (B6), send over one route at a time (LAN first, relay on timeout), and fix the `flushQueue` infinite loop. `WebSocketManager.kt:180-201`, `:248-266`, `:649-656` *(1.5)*
- [ ] **E6 · P1 · S · Dedupe re-posted notifications, and stop sending duplicates when both the listener and the accessibility service are on.** `NotificationService.kt:76`
- [ ] **E7 · P1 · M · Replace the `dataSync` foreground service and the boot-start receiver**, which fail on Android 15+ (6 h cap, no boot start). Make the NotificationListener the long-lived part, or use `connectedDevice`/`specialUse` with `onTimeout()`. `NotificationForwarderService.kt:32-74`; `BootReceiver.kt:11-22`; `AndroidManifest.xml:78-81` *(1.8)*
- [ ] **E8 · P1 · S · Exponential backoff with jitter, a `NetworkCallback`, and no network work on the main thread.** `WebSocketManager.kt:22`, `:658-670` *(1.9)*
- [ ] **E9 · P1 · M · Parser fixes.** Remove `generic_you_paid`, fix the "You sent" case, add a negative filter (OTP, debit, request), accept `₹ 500` and `INR 500`, and trim "Ref … UPI" tails from sender names. Add tests built from real notifications. `PaymentRules.kt:81-89`, `:230-248` *(1.12)*
- [ ] **E10 · P1 · S · Fix the thread-safety issues.** Synchronize socket state and clear the leaked server-URL callback. `NotificationForwarderService.kt:42`
- [ ] **E11 · P2 · S · Use HKDF to derive separate AES and HMAC keys from the seed, and store the seed under the Android Keystore** instead of plain SharedPreferences. `AesCrypto.kt`; `AppPrefs.kt:42-56`
- [ ] **E12 · P3 · L · Per-device keypair stored in the Keystore** (Android half of B12). `PairingManager.kt:84-85`
- [ ] **E13 · P3 · L · `play` / `sideload` product flavors.** The AccessibilityService and the GitHub self-updater ship in sideload only. Write a truthful a11y description, add a prominent-disclosure screen, and consider CompanionDeviceManager. `PaymentAccessibilityService.kt`; `strings.xml:4-7`; `UpdateChecker.kt` *(3.1; **move to P1 if Play is the launch channel**)*
- [ ] **E14 · P3 · S · Remove the unused Wi-Fi permissions and fix the `<queries>` list** so Paytm, BHIM and bank apps appear in the app picker. `AndroidManifest.xml:11-14`
- [ ] **E15 · P3 · S · Move the accessibility-tree walk off the main thread** (if the service is kept in the sideload flavor).

## F. CI, build, signing & release: `chore/ci-release`

- [ ] **F1 · P0 · S · Make `run-all-tests.js` run every suite** instead of stopping at the first failure, and make the packaging test generate its own fixture (no gitignored `widget-config.json`). `run-all-tests.js:28-36`; `test-packaging-manifest.js:83` *(0.12)*
- [ ] **F2 · P2 · M · PR workflow.** Node tests, ESLint and an `npm audit` gate; `cargo fmt`/`clippy`/`check` with WebKitGTK deps; Android `testDebugUnitTest lintDebug`. New `.github/workflows/ci.yml` *(2.1)*
- [ ] **F3 · P2 · S · Branch protection on `release-v3`**: required checks and no direct pushes (turn on after F2).
- [ ] **F4 · P0 · M · Android release signing.** Use a real upload keystore from CI secrets plus Play App Signing; enable R8 with a real `proguard-rules.pro`; add a migration notice for users on debug-key builds. `app/build.gradle:13-29` *(2.2)*
- [ ] **F5 · P2 · S · One version source of truth.** Sync it to PC, Android and the lockfiles; remove the auto-bump from `npm run build`; fail CI if versions disagree; use `vX.Y.Z` tags and a CHANGELOG. `package-release.js:48-80`; `AppConstants.kt:7` *(2.5)*
- [ ] **F6 · P2 · L · Tag-triggered release matrix.** Pinned Bun with a checksum, per-platform sidecars, cross-platform zip and kill helpers instead of PowerShell, and `tauri-action` producing NSIS + a portable ZIP. `download-bun.ps1:3`; `build-bun-sidecar.js:16-38`; `package-release.js:91`, `:179` *(2.3)*
- [ ] **F7 · P2 · M · Windows Authenticode signing, plus `tauri-plugin-updater` with a minisign key**, replacing the link-only `update-manager.js`. *(2.4)*
- [ ] **F8 · P2 · S · Supply-chain hygiene.** Dependabot (npm, cargo, gradle, actions), CodeQL, an SBOM, SHA-pinned actions; drop `ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION`; delete the Node 18 `.bat` installer. `static.yml:17-18` *(2.6)*
- [ ] **F9 · P2 · S · Sidecar smoke test.** Run the API suite against the compiled Bun `server.exe`, including a `zlib.crc32` check. `server.js:2155` *(2.7)*
- [ ] **F10 · P2 · M · Tauri hardening.** Remove `shell:allow-execute`, `shell:allow-open`, clipboard read and `withGlobalTauri`; set a CSP; replace `.expect`/`unwrap` with error dialogs; register single-instance first; honour the close-to-tray setting. `capabilities/default.json:8-16`; `tauri.conf.json:13`, `:28-30`; `lib.rs:194-323` *(2.8)*
- [ ] **F11 · P2 · S · Add `src-tauri/target/` to `.gitignore`.** Consider untracking `src-tauri/gen/schemas` and the unused iOS/Android icon sets.

## G. Docs, compliance & cleanup: `chore/docs-cleanup`

- [ ] **G1 · P2 · S · Stop telling users to disable Play Protect and install `app-debug.apk`.** `HOWTO.md:28-36`; `FAQ.md:16-22` *(2.2)*
- [ ] **G2 · P3 · M · PRIVACY.md.** What is read, what is stored, what is sent to `relay.codepenguin.in`, and retention. Includes the Play Data safety mapping. *(3.2)*
- [ ] **G3 · P3 · S · SECURITY.md, CONTRIBUTING.md (with per-OS prerequisites), issue and PR templates.** *(3.2)*
- [ ] **G4 · P3 · S · Remove the stale "DHT Swarm Active" / Hyperswarm strings, and delete the empty `ServerDiscoveryManager.kt`.** `config.html:2492`, `:2553`; `config.js:2015`; `server.js:3258` *(3.8)*
- [ ] **G5 · P3 · S · Update `bugs.md`, `TODO.md`, `RELEASE*.md` and the README build steps** (Rust, Bun, Windows-only). Untrack `pc-server/path-config.json`. *(3.8)*
- [ ] **G6 · P3 · S · Document the relay's access-control rules**: can a token subscribe as well as publish, and are `spe_*` topics world-writable? Answer this before calling the system "zero-knowledge" anywhere.

---

### Decisions to make before starting

- [ ] **Launch channel.** Google Play → move E13 and G2 up to P1. Sideload-only → E13 can wait.
- [ ] **Per-device keys (B12/E12) in v3?** Recommended, but they are the largest items. Without them, revoking one phone can only be done by resetting every phone.
- [ ] **Hyperswarm.** It was removed in `6b195d0`. The recommendation is not to bring it back for v3; rename the branch instead.
