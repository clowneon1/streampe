# Android companion app (android-app/) — production readiness audit

Scope: branch `feat/hyperswarm-p2p-sync`, `android-app/app/src/main/java/com/clowneon1/streampe/*.kt`, `AndroidManifest.xml`, `res/xml/*.xml`, Gradle files, unit tests. All file paths below are relative to `android-app/app/src/main/` unless they start with `android-app/` or the repo root. "Source: repo" means I read the code directly. Severity: CRITICAL / HIGH / MEDIUM / LOW. The app was not built: no Android SDK in the sandbox. support.google.com could not be reached from this session (DNS blocked), so Play policy text comes from search-result snippets of that page plus developer.android.com.

Overall verdict: **not ready for Google Play, and not ready for safe production sideloading.** Three things block it: (1) the AccessibilityService is explicitly built to get around Android 15's sensitive-notification redaction, and its description to the user misstates what it does; (2) the dataSync FGS / BootReceiver design breaks on targetSdk 35+ (6-hour timeout, start from BOOT_COMPLETED forbidden); (3) payment data goes over unauthenticated cleartext LAN WebSocket, and any LAN host can redirect or unpair the client without authentication.

---

## Q1. Google Play policy risk (2026): Accessibility, NotificationListener, FGS types, background starts, target SDK, data safety. Would it pass review?

### Takeaway
As written it would almost certainly be rejected or suspended. The AccessibilityService (a11y) reads the System UI notification shade to recover content that Android redacts on purpose, and its in-app description says it does not read screen content. The dataSync FGS is the wrong type for a persistent connection and will hit the Android 15 limits. To get a Play-compatible build: remove the a11y service, or ship it only in a sideload/"full" flavor; rely on NotificationListenerService alone; replace the dataSync FGS; add a prominent disclosure, a privacy policy and a Data safety form.

### Cited Findings
**Accessibility (CRITICAL)**
- The a11y service deliberately reads the notification shade view tree (`com.android.systemui`) so it "bypasses ASI redaction". The code comment says: "Reading their view hierarchy gives us the rendered text AFTER the GPU composites it — ASI cannot redact at this layer." `java/.../PaymentAccessibilityService.kt:28-35` and `:100-120` (Path B "bypasses ASI redaction"). It also matches redaction strings ("sensitive notification content hidden") so it can skip them and wait for the shade render: `:18-22`, `:87-91`. — Source: repo
- At runtime the service widens its own config beyond the XML. It adds `TYPE_WINDOW_CONTENT_CHANGED` and `FLAG_RETRIEVE_INTERACTIVE_WINDOWS` (`PaymentAccessibilityService.kt:41-50`), while `res/xml/accessibility_service_config.xml:3` declares only `typeNotificationStateChanged`. It also sets `canRetrieveWindowContent="true"` (`accessibility_service_config.xml:6`). — Source: repo
- The user-facing description says "Only notification events are accessed — no passwords, no screen content, no input monitoring" (`res/values/strings.xml:4-7`). The code walks every window's node tree (`PaymentAccessibilityService.kt:108-116`), so the disclosure is false. — Source: repo
- `isAccessibilityTool` is not set (`accessibility_service_config.xml`), so the non-accessibility-tool rules apply. No in-app prominent disclosure/consent screen exists: the only text is an AlertDialog warning about banking screens (`java/.../PermissionsActivity.kt:243-255`; `SetupActivity.kt:180-205` labels it "Amazon Pay Support"). — Source: repo
- Play policy (snippets of the AccessibilityService API policy page): apps that are not accessibility tools "must show an in-app disclosure… a separate disclosure indicating why the app requires the AccessibilityService API"; it "cannot be substituted with AccessibilityService_description"; apps "must use more narrowly scoped APIs and permissions in lieu of the Accessibility API when possible"; misleading uses can lead to suspension, and a Play Console declaration form must be resubmitted when usage changes — [Play Console Help: Use of the AccessibilityService API](https://support.google.com/googleplay/android-developer/answer/10964491) (fetched via search snippet only; page not directly reachable)
- A developer reports having to remove AccessibilityService to get through Play review — [DEV Community](https://dev.to/lui61140/why-i-removed-accessibilityservice-from-my-android-app-and-finally-got-into-play-store-4i52) (anecdotal)
- Android 15 for all apps: "Android will stop untrusted apps that implement a NotificationListenerService from reading unredacted content from notifications where an OTP has been detected." Google frames this as protection against OTP fraud — [Android 15 behavior changes: all apps](https://developer.android.com/about/versions/15/behavior-changes-all). The a11y Path B is aimed squarely at undoing this platform protection.

**Foreground service / background (HIGH)**
- `NotificationForwarderService` has `foregroundServiceType="dataSync"` (`AndroidManifest.xml:78-81`, `NotificationForwarderService.kt:32-37`). It runs indefinitely (`START_STICKY`, `:60`), with a 12 s keep-alive loop (`:19-27`) and no `onTimeout()` override. — Source: repo
- For targetSdk 35+, "The system permits an app's dataSync services to run for a total of 6 hours" in 24 h. After that `onTimeout()` is called and the app must `stopSelf()` within seconds or "the system generates a failure". Once the budget is used up, starting another dataSync FGS throws `ForegroundServiceStartNotAllowedException` — [Android 15 behavior changes (target 35)](https://developer.android.com/about/versions/15/behavior-changes-15). The app targets 36 (`android-app/app/build.gradle:12`), so this applies.
- "Apps that target Android 15 or higher are not allowed to launch a data sync foreground service from a BOOT_COMPLETED broadcast receiver" — [FGS types](https://developer.android.com/develop/background-work/services/fgs/service-types). `BootReceiver.kt:11-22` does exactly that via `ContextCompat.startForegroundService`. — Source: repo
- dataSync is documented for "data upload or download, backup…, fetch data"; Google points to alternatives — [FGS types](https://developer.android.com/develop/background-work/services/fgs/service-types). A permanent WebSocket does not fit that use case.
- `onTaskRemoved` restarts the FGS through an inexact `AlarmManager.set` PendingIntent (`NotificationForwarderService.kt:63-74`). Background FGS starts are blocked on target 31+. The exemptions cover only *exact* alarms the user requested, or apps whose battery optimization the user has turned off — [Background start restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start). So this restart works only when the battery exemption has been granted, and otherwise throws.
- Target 34+ apps must declare FGS types in Play Console → App content — [FGS types, Play enforcement section](https://developer.android.com/develop/background-work/services/fgs/service-types).

**Target SDK / other manifest items**
- targetSdk 36 / compileSdk 36 (`app/build.gradle:7,12`). This meets the Play requirement, which per search results is Android 16 (API 36) for new apps and updates from Aug 31 2026 (extension to Nov 1 2026) — [Android developers: target SDK](https://developer.android.com/google/play/requirements/target-sdk); [Play Console Help 11926878](https://support.google.com/googleplay/android-developer/answer/11926878) (snippet). The exact date in community posts differs slightly (Aug 30 vs Aug 31).
- No `QUERY_ALL_PACKAGES`. Package visibility is limited to a `<queries>` list of 7 packages (`AndroidManifest.xml:16-25`). This is Play-friendly, but it means Paytm, BHIM, CRED and bank apps cannot be seen or selected (`AppSelectorFragment.kt:22-30`). — Source: repo
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` is declared (`AndroidManifest.xml:11`) and fired directly with `@SuppressLint("BatteryLife")` (`PermissionsActivity.kt:270-281`, `SetupActivity.kt:~293`, `AppSelectorActivity.kt:158-170`). Play restricts this permission to acceptable use cases. A companion that forwards notifications in real time is arguable but has to be justified. (Policy text not fetched; see Gaps.)
- `CHANGE_WIFI_MULTICAST_STATE` and `ACCESS_WIFI_STATE` (`AndroidManifest.xml:12,14`) are no longer used: mDNS/UDP discovery was removed (`ServerDiscoveryManager.kt:3-8`). Unused permissions make the Data safety and review story harder. — Source: repo
- No privacy policy link or Data safety artifacts anywhere in the app (grep for "privacy" across the Kotlin sources finds nothing). The app collects and transmits notification content, including financial data and WhatsApp messages (see Q2), to a third-party relay host `relay.codepenguin.in` (`WebSocketManager.kt:46`, `AppPrefs.kt:48-50`). — Source: repo

### Inferences
- **Would it pass review? No.** The most likely outcome is rejection under the AccessibilityService policy, and possibly Deceptive Behavior, because the description contradicts the behaviour and the purpose is to get around an OS privacy control. Rejection or crashes under FGS rules would follow.
- Recommended Play path: (a) a Play flavor with **no AccessibilityService** that relies on NotificationListenerService. Use `CompanionDeviceManager` association if possible: Android 15 exempts "companion device manager associations" from OTP redaction, and CDM also offers background-FGS-start permissions. (b) Replace the dataSync FGS. Either keep work inside the NLS process, which the system binds and keeps alive, and open the socket on demand, or use `connectedDevice`/`specialUse` FGS with a Play declaration and a video. (c) Add a full-screen prominent-disclosure screen before the NLS grant. (d) Publish a privacy policy and Data safety entries: financial info, messages, device IDs, sent to developer-operated relay, encrypted in transit only for relay. (e) Drop unused permissions.
- If the a11y path is essential for Amazon Pay (`SetupActivity.kt:181-182`), ship it only in a sideload/GitHub flavor. Even then, rewrite the description truthfully.

### Gaps
- Full text of the Play AccessibilityService, Permissions (battery optimization) and Foreground Service policy pages could not be fetched (support.google.com blocked in this sandbox).
- Did not verify Android 16-specific FGS/job quota changes or any 2026 policy updates beyond the target-SDK deadline.
- Whether `RECEIVE_SENSITIVE_NOTIFICATIONS` is obtainable by third-party apps was not verified (believed signature/role-only).

---

## Q2. Security: cleartext, AES, key storage, pairing secrets, logging, exported components, backup

### Takeaway
Relay traffic uses sound AES-256-GCM with random 96-bit IVs. Everything around it is weak. LAN traffic is cleartext and the payment payload is not authenticated. The HMAC does not cover the payload. Unauthenticated control messages from the LAN or the relay can redirect or unpair the device. Encryption fails open to plaintext. The pairing seed is a raw key in plain SharedPreferences. Notification text, including OTPs, is written to logcat.

### Cited Findings
- **CRITICAL – unauthenticated LAN redirect:** `handleLocalMessage` accepts `{"type":"network_changed","primaryIp":X}` from the cleartext LAN socket. It rewrites `serverUrl` to `ws://X:port/android`, persists it, and reconnects (`WebSocketManager.kt:634-645`, persisted via `NotificationForwarderService.kt:42-47`). Anyone who can inject into or impersonate the LAN server can reroute all future payment events. — Source: repo
- **HIGH – unauthenticated revocation:** a LAN `REVOKED` or `HANDSHAKE_RES/REJECTED` message wipes the pairing (`WebSocketManager.kt:630-633` → `handleRevocation` `:357-369` → `PairingManager.unpair`). Over the relay, if AES decryption fails the code falls back to parsing the frame as **plaintext** JSON (`:519-529`). So anyone who knows the topic can publish an unencrypted `REVOKED`, which unpairs the device (`:534-537`), or a `HANDSHAKE_ACK`/`PONG`, which fakes a "connected" state (`:539-549`). — Source: repo
- **HIGH – cleartext and unauthenticated payload on LAN:** `usesCleartextTraffic="true"` (`AndroidManifest.xml:34`) and `base-config cleartextTrafficPermitted="true"` for **all domains** (`res/xml/network_security_config.xml:9`). The config comment claims "No sensitive credentials are transmitted — only notification text" (`:3-7`), but that text is financial data. `send()` writes `rawMessage` (no HMAC wrapper) to the LAN socket (`WebSocketManager.kt:186-188`). — Source: repo
- **HIGH – the HMAC does not authenticate data:** every HMAC is `HMAC(seed, deviceId + timestamp)` (`WebSocketManager.kt:210, 273, 600, 615`). The payload is never included, so on LAN a captured IDENT/HMAC can be replayed and payloads can be modified. — Source: repo
- **HIGH – encryption fails open:** `sendOverRelay` sends `payloadText` in plaintext to the public relay if `AesCrypto.encrypt` returns null (`WebSocketManager.kt:231-236`). That happens whenever the seed is not exactly 64 hex chars (`AesCrypto.kt:64-66`), and `PairingManager.parseQRCode` does not validate seed format (`PairingManager.kt:29-30, 53`). — Source: repo
- **MEDIUM – AES details** (`AesCrypto.kt`): AES/GCM/NoPadding, 128-bit tag, 12-byte IV from `SecureRandom` per message (`:54-57, 86-91`). Correct primitive use. But:
  - The 32-byte QR seed is used directly as both the AES key and the HMAC key (`AesCrypto.kt:64-69`, `WebSocketManager.kt:672-676`). There is no HKDF or domain separation.
  - No AAD: `timestamp`/`senderId` in the envelope are unauthenticated (`AesCrypto.kt:103-110`), and there is no replay window or nonce check on decrypt (`:123-143`).
  - `hexToBytes` does not validate odd length or non-hex input (`:145-154`). Malformed input causes an exception, which is swallowed into null.
  - Symmetric key shared by all devices paired to one server (inferred from the QR design, `PairingManager.kt:21-30`). Any paired phone can forge server messages for the others. — Source: repo
- **MEDIUM – secret storage:** the seed (`paired_server_seed`), relay bearer token and topic are stored in plain `SharedPreferences` (`AppPrefs.kt:42-56`). There is no Android Keystore wrapping (EncryptedSharedPreferences is deprecated; recommended pattern is a Keystore-wrapped key). `allowBackup="false"` (`AndroidManifest.xml:28`) blocks adb/cloud backup. There is no `dataExtractionRules`, which is fine because allowBackup=false also covers D2D on API 31+ when targeting 31+, but not verified. — Source: repo
- **HIGH – privacy over-collection:** WhatsApp/WhatsApp Business are treated as "test apps". **Every** notification from them is forwarded unparsed, including chat text, to the PC and relay (`NotificationService.kt:52, 63-66`; `PaymentAccessibilityService.kt:475-489`). They are in the default target list (`AppSelectorFragment.kt:22-30`; `AndroidManifest.xml:23-24`). The payload also carries `textLines`, `actions`, `tickerText`, `key`, `groupKey` etc. (`NotificationService.kt:69-107`). — Source: repo
- **HIGH – sensitive logging:** filtered notifications are logged with full title and text, e.g. OTPs from PhonePe: `Log.d(TAG, "Filtered out non-payment notification from $pkg: title='$title' text='$text'")` (`NotificationService.kt:65`). Similar lines at `PaymentAccessibilityService.kt:487` and `:515`, and sender/amount at `NotificationService.kt:111`. There is no `BuildConfig.DEBUG` guard, and R8 is disabled, so no `-assumenosideeffects` either (`app/build.gradle:26`). — Source: repo
- **LOW – the full notification JSON** of up to 200 alerts is persisted in plaintext to `filesDir/alert_log.json` (`AlertLog.kt:26-27, 112-145`). There is no retention or purge on unpair. — Source: repo
- **Exported components:** only the launcher, plus NLS/a11y services protected by `BIND_*` permissions and the BootReceiver (`AndroidManifest.xml:37-91`). That is acceptable. BootReceiver is exported but checks the action (`BootReceiver.kt:13-14`), so the risk is low. — Source: repo
- **LOW** – `relayHost` comes from the QR (`PairingManager.kt:32, 75`), so a malicious QR can direct traffic to any host; the key is still per-QR. User-Agent is hardcoded as `2.5.0` (`WebSocketManager.kt:241, 485`). — Source: repo

### Inferences
- Fixes, in priority order:
  1. Authenticate every control message: HMAC over the whole canonical message (type, payload, timestamp, nonce), or put LAN traffic inside the same AES-GCM envelope as the relay.
  2. Never fall back to plaintext on the relay, in either direction.
  3. Validate the seed in `parseQRCode`.
  4. Derive separate enc/mac keys with HKDF and add AAD (deviceId, timestamp).
  5. Restrict cleartext to private-IP ranges where possible, or adopt TLS with a pinned self-signed cert from the QR.
  6. Wrap the seed with a Keystore AES key.
  7. Strip debug logs in release with R8 rules or a logging wrapper.
  8. Remove WhatsApp "test" forwarding from production builds.

### Gaps
- Server-side verification logic (whether the PC rejects unauthenticated LAN payloads) is outside this scope; it should be cross-checked with the pc-server audit.

---

## Q3. Reliability: Doze/OEM killers, BootReceiver, reconnect/backoff, offline queue, dedupe, threading, leaks

### Takeaway
Delivery is best-effort with several ways to lose alerts silently. The offline queue lives only in memory. Relay publish failures are never retried. Reconnect uses a fixed 4 s interval scheduled on the main looper. Cross-path duplicates are likely. The FGS/boot strategy breaks on Android 15+.

### Cited Findings
- **HIGH – relay messages lost:** if a topic exists, `send()` marks the message as sent whenever it is handed to `sendOverRelay` (`WebSocketManager.kt:190-193`). That is a fire-and-forget HTTP POST whose `onFailure` only logs (`:248-258`). Failed publishes are never queued or retried, so while the relay is up but the PC is offline, alerts are dropped. — Source: repo
- **HIGH – queue in memory only:** `ArrayDeque` capped at 100, dropping the oldest (`WebSocketManager.kt:21, 65, 261-266`). It is lost on process death, and `disconnect()` clears it (`:351-353`). Nothing durable exists (no Room/WorkManager). — Source: repo
- **MEDIUM – possible infinite loop:** `flushQueue()` holds the queue lock and calls `send()`, which re-queues into the same deque if not sent (`:649-656` → `:195-196`). The lock is reentrant, so if the local socket reports connected but `ws.send` returns false (socket closing) and there is no topic, the `while (isNotEmpty())` never ends, on an OkHttp thread. — Source: repo
- **MEDIUM – reconnect:** fixed `RECONNECT_MS = 4_000` with no exponential backoff or jitter (`:22, 658-670`). It runs on a main-thread `Handler`, which does not run in Doze, and there is no `ConnectivityManager.NetworkCallback` to reconnect on network change (no use found). OkHttp ping every 10 s (`:33`) plus an app ping every 12 s (`NotificationForwarderService.kt:20`) plus a 15 s relay ping (`WebSocketManager.kt:316-319`) costs battery. — Source: repo
- **MEDIUM – thread safety:** `localWebSocket`, `relayWebSocket`, `serverUrl`, `topicHex`, `serverSeed`, `candidateIndex` and so on are plain `var`s (`WebSocketManager.kt:38-53`). They are mutated from OkHttp callback threads, the main thread, and the NLS binder/main thread with no `@Volatile` or lock. — Source: repo
- **MEDIUM – wake lock:** a 10-minute `PARTIAL_WAKE_LOCK` is taken once in `onCreate` and never renewed (`NotificationForwarderService.kt:86-96`), so it gives no protection after 10 minutes. That is arguably better for battery, but it shows the design is inconsistent. — Source: repo
- **HIGH – boot:** see Q1. In addition, `BootReceiver` requires `serverUrl` to be non-blank (`BootReceiver.kt:18`), so relay-only pairings (topic but no endpoints, `PairingManager.kt:80-87`) never auto-start. Also, `NotificationForwarderService.onStartCommand` reconnects only if `isPaired && isConnected` (`:55-58`). — Source: repo
- Android 15: when the user force-stops the app, "the system also cancels all pending intents", and the app stays stopped until the user launches it — [Android 15 all-apps changes](https://developer.android.com/about/versions/15/behavior-changes-all). Android 15 also throws on network requests "outside of a valid process lifecycle" (same source), which relevant if the FGS is killed after the 6 h dataSync timeout.
- **MEDIUM – duplicates:**
  - When both NLS and a11y are enabled, the same payment is forwarded twice with different UUID `alertId`s (`NotificationService.kt:76`, `PaymentAccessibilityService.kt:491`). The a11y debounce is local to that service (`:36-37, 458-472`) and keyed on a `String.hashCode()` that can collide (`:459`).
  - Shade-walk events are timestamped `System.currentTimeMillis()` (`:415`), so every shade redraw more than 2 s apart re-sends the same notification. Re-opening the shade 30 s later re-fires the alert, because entries are pruned after 30 s (`:468`).
  - With LAN and relay both up, every alert is sent on both paths (`WebSocketManager.kt:186-193`).
  - The NLS has no dedupe at all: an updated or re-posted notification (same `sbn.key`) is re-forwarded (`NotificationService.kt:26-113`). Correctness depends entirely on server-side dedupe by content. — Source: repo
- **MEDIUM – main-thread work:** NLS and a11y callbacks run on the main thread. The a11y service walks every window's node tree on every `TYPE_WINDOW_CONTENT_CHANGED` from systemui (`PaymentAccessibilityService.kt:100-116`), calling `getApplicationInfo` per allowed package per container (`:156-161`, cached) and running regexes. This is a jank and battery risk. Network I/O itself is async (OkHttp `enqueue`/`newWebSocket`), so there is no main-thread network. — Source: repo
- **LOW – leak:** `WebSocketManager.onServerUrlChanged` (a singleton) holds a lambda capturing the `NotificationForwarderService` instance (`NotificationForwarderService.kt:42-47`) and is never cleared in `onDestroy` (`:77-84`). — Source: repo
- **LOW** – `AlertLog.add` reads the file synchronously on the caller thread the first time (`AlertLog.kt:47-85, 91`). On the main thread this means up to 200 JSON entries of disk I/O. — Source: repo
- **LOW** – `Build.VERSION.SDK_INT >= O` branches are dead code with minSdk 30 (`ConnectFragment.kt:260-264`, `HomeActivity.kt:210-214`). — Source: repo

### Inferences
- Recommended architecture:
  - Make the NotificationListenerService the long-lived component. The system binds it and restarts it after reboot without the app needing a BootReceiver FGS.
  - Persist each alert to a small Room/file outbox with a stable id derived from `sbn.key + postTime` (or a hash of package, amount, sender and minute).
  - Drain the outbox over whichever path is up, with acked delivery: the server returns an ACK carrying alertId, and the client deletes the entry only after the ACK.
  - Use exponential backoff with jitter plus a `NetworkCallback`, and run the socket state machine on a single dedicated thread or coroutine dispatcher.
  - Add OEM guidance (dontkillmyapp-style) in onboarding instead of a perpetual dataSync FGS.

### Gaps
- No on-device testing of Doze or OEM killers was possible. The real-world survival rate of NLS-only operation on Xiaomi/Oppo/Vivo was not measured.

---

## Q4. Payment parsing robustness (PaymentParser.kt, PaymentRules.kt, PAYMENT_PATTERNS.md) and tests

### Takeaway
The parser is a small set of English-only regexes for three apps. It produces false positives on outgoing payments and chat text, and it disagrees with its own spec (PAYMENT_PATTERNS.md). There is no negative filter on the device. Tests cover only the happy paths of the listed formats.

### Cited Findings
- **HIGH – outgoing payments become donations:** the rule `generic_you_paid` explicitly matches "You paid ₹X to Y" and makes Y the sender (`java/.../PaymentRules.kt:240-248`). PAYMENT_PATTERNS.md classifies the same text as 🔴 Non-Payment (PhonePe #9, GPay #6; repo root `PAYMENT_PATTERNS.md:17, 31`). I verified with Java regex (same engine as Kotlin `Regex`): "You paid ₹450 to Zomato" → g1=450, g2=Zomato. — Source: repo + local test (`/tmp/claude-0/s/731821545661/scratchpad/T.java`)
- **HIGH – "You sent ₹500 to Rahul" parses as sender="You"** via `generic_sent_amount`/`phonepe_sent_amount` (`PaymentRules.kt:81-89, 230-238`). A WhatsApp chat "Bro I sent ₹500 to mom" parses as sender "Bro I". Generic rules run for every app (`PaymentParser.kt:133-150`). — Source: local regex test
- **MEDIUM – no on-device negative filter:** OTP, cashback, request and debit filtering lives only server-side (`PAYMENT_PATTERNS.md:52-56`). The device forwards anything that matches a positive rule. Example: a request "Rahul has sent ₹500 request" would match `has sent`. — Source: repo
- **MEDIUM – formatting brittleness:**
  - The amount regex requires ₹ immediately followed by a digit, so "₹ 500" (with a space) fails. "INR 500" fails too: `(?:₹|rs\.?\s*)` (`PaymentRules.kt:39` etc.). Verified locally: both give NO MATCH.
  - The sender capture `(.+)` is greedy to the end of the string, so "₹1,00,000.50 received from Rahul. Ref 1234 UPI" gives sender "Rahul. Ref 1234 UPI". `cleanSender` strips only a few suffixes (`PaymentRules.kt:21-28`).
  - The Amazon title regex makes ₹ optional (`PaymentRules.kt:163`), so "Order 12345 received" yields amount 12345 if the body rule also matches. — Source: local regex test
- **MEDIUM – locale:**
  - English only. No Hindi or regional-language strings, which GPay and PhonePe show when the device language is Hindi or another Indian language (common in India).
  - No handling of Unicode digits, and `lowercase()` without a Locale (`PaymentParser.kt:54-55`, minor).
  - Amount is passed through as a string with commas removed (`PaymentParser.kt:21-29`). There is no numeric validation or upper bound.
- **MEDIUM – app coverage:** only PhonePe, GPay and Amazon have specific rules. Paytm, BHIM, CRED, bank apps and SMS are not covered and cannot even be selected due to `<queries>` (`AndroidManifest.xml:16-25`). App detection is by substring (`pkgLower.contains("amazon")`, `PaymentParser.kt:57-60`). — Source: repo
- Tests: `android-app/app/src/test/.../PaymentParserTest.kt` has 17 tests: 12 positive and 5 negative (OTP, promo, bill reminder, security, "Paid ₹450 to Swiggy"). There is **no** test for "You paid ₹X to Y", "You sent…", money requests, Hindi text, "₹ 500", or trailing reference numbers. `testWhatsAppSimulation` asserts that WhatsApp text *is* parsed as a payment (`:185-197`). The other tests are PaymentRulesEngineTest (65 lines), PayloadContractTest, PairingManagerTest, UpdateCheckerTest and ServerDiscoveryModelTest. There are no tests for AesCrypto, WebSocketManager or the a11y service. — Source: repo

### Inferences
- Fixes:
  - Delete `generic_you_paid`.
  - Add an on-device negative filter mirroring the server's `RE_NON_PAYMENT`, and share one rules file between the PC and Android (e.g. JSON rules generated from a single source of truth).
  - Anchor generic rules to known payment packages only.
  - Allow `\s*` after ₹ and add INR.
  - Cut the sender at punctuation, "Ref", "UPI", or "on".
  - Add Hindi patterns.
  - Build a corpus test (real anonymized notifications per app/version/locale) that runs in CI.

### Gaps
- No corpus of real 2026 notification strings per app version was available to measure the recall rate.

---

## Q5. Build/release: R8, signing, versioning, SDK levels, dependencies, CI, crash reporting

### Takeaway
The release build is signed with the **debug key**, unminified, has version numbers out of sync, references a missing proguard file, has no Android CI, and has no crash reporting. It is not releasable.

### Cited Findings
- **CRITICAL – release signed with debug key:** `signingConfig signingConfigs.debug` (`android-app/app/build.gradle:28`). The `release` signingConfig defines no keystore (`:17-22`). Play rejects debug-signed bundles, and the update path is not secure for sideloaded users either. — Source: repo
- **HIGH** – `minifyEnabled false`, `shrinkResources false` (`app/build.gradle:26-27`). `proguardFiles … 'proguard-rules.pro'` (`:29`) refers to a file that **does not exist** (`ls android-app/app/proguard-rules.pro` fails). Enabling R8 will need keep rules for `org.json`/OkHttp (OkHttp ships its own). — Source: repo
- **MEDIUM – version drift:** `versionCode 4`, `versionName "2.3.0"` (`app/build.gradle:13-14`) vs `AppConstants.APP_VERSION = "2.5.0"` (`AppConstants.kt:7`), the User-Agent hardcoded "2.5.0" (`WebSocketManager.kt:241, 485`), and `PairedServerInfo.appVersion` default "2.5.0" (`PairingManager.kt:16`). This is the same drift bugs.md #1 marked "Resolved" (`android-app/bugs.md:11`). `UpdateChecker` compares against `APP_VERSION` (`UpdateChecker.kt:63`), not `BuildConfig.VERSION_NAME`. — Source: repo
- **MEDIUM – side-loaded updater:** the updater picks the first `.apk` asset from GitHub Releases (`UpdateChecker.kt:49-60`). This is not allowed for Play builds (Play policy bars self-updating outside Play), so it must be flavor-gated. — Source: repo
- SDK and toolchain: minSdk 30, target/compile 36 (`app/build.gradle:7,11-12`); AGP 9.3.1 (`android-app/build.gradle:3`); Gradle 9.5.0 (`gradle/wrapper/gradle-wrapper.properties`); Java 21 (`app/build.gradle:31-33`). There is no explicit Kotlin plugin, relying on AGP 9 built-in Kotlin (not verified by building).
- Dependencies (`app/build.gradle:41-53`): core-ktx 1.15.0, appcompat 1.7.0, material 1.12.0, okhttp 4.12.0, play-services-code-scanner 16.1.0, plus a constraint on `org.apache.httpcomponents:httpclient:4.5.14`, which looks unused. These are dated relative to Dec 2026 (e.g. OkHttp 5.x is current); no lockfile or Dependabot config. Exact latest versions were not checked. — Source: repo
- `testOptions.unitTests.returnDefaultValues = true` (`app/build.gradle:35-36`) hides Android-stub failures in unit tests. — Source: repo
- **HIGH – no CI for Android:** the only workflow is `.github/workflows/static.yml`, which deploys GitHub Pages from `docs/`. There is no `assembleRelease`, `testDebugUnitTest` or lint job. — Source: repo
- **MEDIUM – no crash reporting:** a grep found no Crashlytics, Sentry, ACRA or UncaughtExceptionHandler. Exceptions are swallowed silently throughout (`catch (_: Exception) {}` in e.g. `WebSocketManager.kt:551, 646`). — Source: repo

### Inferences
- Release checklist:
  1. Upload keystore via env/CI secrets and Play App Signing.
  2. Enable R8 and add the proguard-rules.pro file.
  3. Derive `APP_VERSION` and the UA from `BuildConfig.VERSION_NAME`, and bump `versionCode` in CI.
  4. Add a GitHub Actions job: unit tests, lint (with `MissingForegroundServiceTypeException`/`BatteryLife` lints un-suppressed), and assembleRelease. Produce an AAB for Play and a signed APK for GitHub.
  5. Add `play`/`sideload` product flavors (a11y and the updater in sideload only).
  6. Add privacy-respecting crash reporting (e.g. Sentry with PII scrubbing), or at least Play vitals.

### Gaps
- No build was attempted, so it is unknown whether the project compiles with AGP 9.3.1 as configured, or whether lint flags additional issues.

---

### Prioritized fix list (summary for report writer)
1. CRITICAL – Remove or flavor-gate the AccessibilityService shade-walk that bypasses redaction, and fix the false description (`PaymentAccessibilityService.kt:28-35,41-50,100-120`; `strings.xml:4-7`).
2. CRITICAL – Release signing with a real key, not debug (`app/build.gradle:28`).
3. CRITICAL – Authenticate LAN control messages (`network_changed`, `REVOKED`) and remove the plaintext fallback on the relay (`WebSocketManager.kt:519-537, 630-645, 231-236`).
4. HIGH – Replace the dataSync FGS + BootReceiver design: 6 h timeout, boot start forbidden on target 35+, no `onTimeout` (`NotificationForwarderService.kt`, `BootReceiver.kt`, `AndroidManifest.xml:78-91`).
5. HIGH – Stop forwarding all WhatsApp notifications and stop logging notification text and OTPs (`NotificationService.kt:52,65`; `PaymentAccessibilityService.kt:475,487`).
6. HIGH – Durable outbox with ACKs, retry relay failures, cross-path dedupe by a stable id (`WebSocketManager.kt:190-196, 248-258`; `NotificationService.kt:76`).
7. HIGH – Parser: drop `generic_you_paid`, add a negative filter, fix "You sent" (`PaymentRules.kt:81-89,230-248`).
8. HIGH – Android CI (tests, lint, signed build) and R8 with a proguard file.
9. MEDIUM – HKDF key separation + AAD + replay window; Keystore-wrapped seed; seed validation in QR parsing.
10. MEDIUM – Backoff with jitter, NetworkCallback, single-threaded socket state machine; fix the `flushQueue` re-queue loop.
11. MEDIUM – Prominent disclosure, privacy policy, Data safety form, remove unused permissions (`AndroidManifest.xml:12,14`); version sync.
12. LOW – Leaked lambda in the FGS, dead SDK checks, first-load AlertLog disk I/O, purge alert log on unpair.
