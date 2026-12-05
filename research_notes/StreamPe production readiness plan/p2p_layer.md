# StreamPe P2P / Relay Sync Layer: Production-Readiness Audit (branch feat/hyperswarm-p2p-sync)

Scope: pc-server/p2p/{p2p-manager,p2p-client,p2p-crypto}.js, server.js wiring, Android PairingManager.kt, WebSocketManager.kt, AesCrypto.kt, ServerDiscoveryManager.kt, AppPrefs.kt, NotificationForwarderService.kt, plus tests. All file:line references are against HEAD 20dc466 on feat/hyperswarm-p2p-sync. "Verified" means I reproduced the behavior with a script, run against a scratch copy of pc-server (no tracked files changed). The scripts are /tmp/claude-0/s/731821545661/scratchpad/poc/poc.js and /tmp/claude-0/s/731821545661/scratchpad/poc/ws.js.

**Headline: the branch name is misleading. There is no Hyperswarm in the code today.** Hyperswarm was added in a0cbd51 and 2360fbe, then removed in 6b195d0 ("replace hyperswarm with zero-knowledge dual-route aes-256-gcm architecture"; removes `hyperswarm ^4.17.2` and `b4a` from package.json). What ships now has two routes. One is a plaintext LAN WebSocket (`ws://<pc>:2907/android`). The other is a pub/sub relay at `relay.codepenguin.in` whose API shape looks like ntfy (`wss://host/<topic>/ws`, `POST https://host/<topic>`, frames `{event:"message", message}`). Relay payloads are AES-256-GCM with one static symmetric key, delivered through a QR code. The UI still says "DHT Swarm Active" and "DHT Topic" (pc-server/public/config.html:2492, :2553), and a comment still reads "Hyperswarm P2P Device Synchronization" (pc-server/public/js/config.js:2015). The server.js comment "Instantiate P2P DHT Manager" (server.js:3258) is also stale.

## Q1. End-to-end data flow, and how peers discover, authenticate and pair

### Takeaway
Payments flow phone NotificationListener → `WebSocketManager.send()`. That call sends to the LAN socket (plaintext, unauthenticated) **and** POSTs an encrypted copy to the relay, in parallel. The PC accepts either route, then `handleIncomingPaymentNotification` broadcasts to OBS overlays. "Pairing" means only that the phone has the server's single 32-byte seed from the QR code. There is no per-device key, no handshake that proves anything beyond knowing the seed, and nothing is discovered automatically: no mDNS, and no DHT since Hyperswarm was removed.

### Cited Findings
- **Phone side.** NotificationService builds a JSON payload with a random `alertId` (UUIDv4) and calls `WebSocketManager.send(payload)` (android-app/.../NotificationService.kt:76-112).
- **Dual-route send** (WebSocketManager.kt:180-201):
  - The raw message goes to the LAN socket if it is connected (:186-188).
  - Then, if a topic exists, it is *also* sent over the relay (:190-192), and `sent=true` is set no matter what the relay outcome is.
  - The relay copy is wrapped in `{type:"PAYMENT_NOTIFICATION", clientDeviceId, timestamp, hmac, payload}` (:203-224), AES-GCM encrypted with the seed (:231-233), and POSTed to `https://<relayHost>/<relayTopic>` with `Authorization: Bearer <relayToken>` (:238-258).
- **PC relay ingest:**
  - The PC subscribes to `wss://<relayHost>/<relayTopic>/ws` (p2p-manager.js:318-376).
  - It decrypts (:404-415), checks revocation (:433-442), auto-registers the device (:453), and calls `onPaymentNotification(parsed.payload || parsed)` (:465-469).
  - server.js wires that callback to `handleIncomingPaymentNotification` (server.js:3259-3265), which parses the notification and broadcasts `payment_notification` to every OBS socket (server.js:3210-3248).
- **PC LAN ingest.** The `/android` WS handler (server.js:3268-3331):
  - takes any JSON;
  - if `clientDeviceId` is present, records the device as paired (:3307-3311);
  - answers `IDENT`/`HANDSHAKE_REQ` with `HANDSHAKE_RES ACCEPTED` without checking the HMAC (:3313-3325);
  - passes everything else straight to `handleIncomingPaymentNotification` (:3328).
- **Pairing payload.** `getPairingPayload()` emits `{sid, name, seed, topic, port, endpoints, relayHost, relayTopic, relayToken, appVersion}` (p2p-manager.js:209-225), rendered as a QR code (:230-242). The phone parses it (PairingManager.kt:36-81) and stores it (PairingManager.kt:83-104).
- **"Discovery"** is only the list of LAN IPv4 endpoints frozen in the QR code (p2p-manager.js:189-203), plus a `network_changed` push over an existing LAN socket (server.js:3446-3461; WebSocketManager.kt:634-645). ServerDiscoveryManager.kt is an empty deprecated object (ServerDiscoveryManager.kt:1-8).
- **"Codepenguin relay auth."** On first start or QR render, the PC POSTs `{app_name:"streampe", instance_id: serverId}` to `https://relay.codepenguin.in/register` and stores the returned `topic` and `token` (p2p-manager.js:247-298). The **same bearer token is copied into the QR code** and used by every phone (p2p-manager.js:221; PairingManager.kt:256). If registration fails, it falls back to the unauthenticated topic `spe_<first 32 hex of topicHex>` (p2p-manager.js:294-296).
- **Relay handshake.** The phone sends an encrypted `HANDSHAKE_REQ` and waits up to 10 s for `HANDSHAKE_ACK` before reporting "connected" (WebSocketManager.kt:492-509, :539-549). After that it sends an app-level `PING` every 15 s, and the PC replies `PONG` (WebSocketManager.kt:314-319; p2p-manager.js:456-464).
- **Presence.** A device counts as online if it has a direct socket or if `lastSeen` is less than 45 s old (p2p-manager.js:662-671). Every inbound message calls `recordDeviceActivity`, which rewrites paired-clients.json synchronously (p2p-manager.js:628-650).

### Inferences
- The "zero-knowledge" label holds only for the relay route. The LAN route, which is preferred, carries the full notification in cleartext over `ws://` with no authentication at all.
- Hyperswarm, if it were reintroduced, would replace the relay route. The LAN route is the larger security gap today, whichever transport is chosen.

### Gaps
- The relay.codepenguin.in server code and its ACL semantics are not in this repo. Open questions: can the token publish only, or also subscribe? Is `spe_*` open to anyone? What are the cache and retention settings? The host did not resolve from this sandbox (ENOTFOUND in test runs), so I could not exercise it.

## Q2. Is the cryptography sound?

### Takeaway
The primitives are correct: AES-256-GCM, a 12-byte random IV, a 128-bit tag, and a CSPRNG 256-bit seed. The protocol around them is not production-grade. One static group key is shared by the server and every phone. There is no replay protection, envelope metadata is not authenticated, the server accepts **unencrypted relay messages with no HMAC**, revocation is cosmetic, there is no forward secrecy, the seed is served by an unauthenticated HTTP endpoint, and the key is stored in plaintext. Hyperswarm/HyperDHT would give each peer its own Noise keypair, mutually authenticated encrypted streams, and an allow-list firewall callback. The current design gives up all of that.

### Cited Findings (repo)
**AES-GCM usage (correct)**
- Node: `randomBytes(12)` IV, `aes-256-gcm`, and the tag is checked through `setAuthTag` (p2p-crypto.js:38-97).
- Android: `AES/GCM/NoPadding`, a 128-bit tag, and a `SecureRandom` 12-byte IV (AesCrypto.kt:54-143).
- Seed generation: `crypto.randomBytes(32)` (p2p-manager.js:123).
- Random IVs under one key are fine at this volume. Pings every 15 s per device come to about 5.8k messages per day, far below the roughly 2^32 random-IV limit.

**Critical/High protocol issues (verified with poc.js unless noted)**

1. **Unencrypted relay messages accepted without authentication.** `_handleRelayMessage` checks the HMAC only when `!isEncrypted && hmac` (p2p-manager.js:444-450). A plaintext JSON with no `hmac` field is accepted, the sender is auto-paired, and the payment is delivered.
   - Verified: `{type:'PAYMENT_NOTIFICATION', clientDeviceId:'attacker', sender:'Fake', amount:'99999'}` reached `onPaymentNotification`, and "attacker" appeared in paired devices.
   - Anyone who can publish to the relay topic can therefore inject alerts. That includes the relay operator, any holder of the shared relayToken, and anyone at all on the `spe_` fallback topic.
   - The Android client has the mirror-image hole: if decryption fails it parses the frame as plaintext (WebSocketManager.kt:520-529). So an unauthenticated `{"type":"REVOKED"}` with a blank `targetDeviceId` unpairs the phone and wipes its credentials (:534-537, :357-369). This is a remote kill switch for anyone who can publish to the topic.
2. **No replay protection.** Nothing stores nonces or sequence numbers, and nothing checks timestamp freshness.
   - Verified: the same ciphertext envelope was delivered 3/3 times.
   - Verified: an HMAC dated a year ago was accepted. `_verifyHmac` never checks `timestamp` (p2p-manager.js:378-391), and the Android HMAC covers only `deviceId+now` (WebSocketManager.kt:210, :615).
   - The HMAC also does not cover the payload, so a valid `{clientDeviceId, timestamp, hmac}` triple can be attached to any payload.
   - Server-side dedup only protects the leaderboard and CSV. It lives in an in-memory, unbounded `processedAlertIds` Set (server.js:1706, :1765-1768, :1800), and the overlay is still broadcast first (server.js:3241-3248). Overlay dedup is a 6-second client-side window (public/js/overlay.js:234-249).
   - Consequence: a relay operator or network observer can replay a captured "₹5,000" alert onto the overlay at any time after 6 s, and after a server restart the leaderboard counts it again.
3. **Shared symmetric group key, so revocation is cosmetic.** Every phone holds the same `serverSeed`, and the device ID is a self-asserted string.
   - Verified: after `revokeDevice('phone1')`, a message encrypted with the seed and labeled `phone1_new` was accepted.
   - Android even rotates `deviceId` on every QR scan (PairingManager.kt:84-85).
   - Only `resetTopic()` really revokes access, and it does so for all devices at once (p2p-manager.js:536-591).
   - Any paired phone can also impersonate the PC to other phones (forged `HANDSHAKE_ACK` or `REVOKED`), because the same key is used in both directions.
4. **Seed and relay token leak over unauthenticated HTTP.** `GET /api/p2p/pairing` returns `payload` with `seed` and `relayToken` (server.js:2720-2736). No `/api` route has any auth middleware (server.js:117-119), and the server binds `0.0.0.0` (server.js:3500).
   - Verified: curl returned the 64-hex seed.
   - `/health` also returns `sessionToken` without authentication (server.js:3422). That makes the Tauri-supplied `STREAMPE_SESSION_TOKEN` (src-tauri/src/lib.rs:234) useless as a secret.
   - `POST /api/p2p/reset-key` and `DELETE /api/p2p/devices/:id` are unauthenticated and accept cross-origin "simple" requests. Verified: a POST with `Origin: http://evil.example` returned 200. Any web page the streamer visits can wipe pairing (CSRF), and DNS-rebinding could read the seed.
5. **LAN route is unauthenticated and in cleartext.** The `/android` handler trusts any client (server.js:3292-3328).
   - The IDENT HMAC that Android sends (WebSocketManager.kt:597-610) is never verified.
   - Verified: a WS client sent a fake "Hacker ₹5000" payload. It reached a connected overlay socket (`OVERLAY GOT Hacker 5000 inj1`), and `lan_attacker` showed up in `/api/p2p/devices` as online.
   - Android sends the raw payment JSON unencrypted over the LAN (WebSocketManager.kt:187). Cleartext is allowed for all domains, and the config comment says "No sensitive credentials are transmitted" (res/xml/network_security_config.xml; AndroidManifest.xml:34-35). That comment is wrong now that HMACs and device IDs are on the wire, and payer names and amounts are personal data.
6. **Unauthenticated envelope metadata.** `senderId`, `serverId` and `timestamp` sit outside the GCM ciphertext and are not bound as AAD (p2p-crypto.js:53-60; AesCrypto.kt:17-25).
   - If the plaintext has no `clientDeviceId`, the cleartext `senderId` is used as the device identity (p2p-manager.js:409-411). Verified: a tampered `senderId:'spoofed'` was registered.
   - The server's "ignore my own echoes" check uses the cleartext `serverId` (p2p-manager.js:354).

**Medium/Low crypto hygiene**
- **Topic derivation is inconsistent.** `_computeTopic` hashes the seed's *hex string as UTF-8* (p2p-manager.js:130), while `p2pCrypto.deriveTopicHex` hashes the 32 raw bytes (p2p-crypto.js:102-105). Verified mismatch. It is harmless today because deriveTopicHex is unused, but it is a trap.
- **The topic is publicly derivable from the seed and is embedded in the relay topic name** (`spe_<topic[0:32]>`). That is fine for secrecy (SHA-256 is preimage-resistant), but it gives no access control.
- **`toKeyBuffer` silently SHA-256-hashes any non-64-hex string into a key** (p2p-crypto.js:15-28). Android rejects non-64-char keys (AesCrypto.kt:64-73), so the platforms behave differently. Android `hexToBytes` does not validate digits: `Character.digit` returns -1 (AesCrypto.kt:145-154; WebSocketManager.kt:684-693).
- **HMAC comparison is not constant-time**, and it accepts two different key encodings (p2p-manager.js:384-387). Use `crypto.timingSafeEqual`.
- **Key storage.**
  - PC: p2p-identity.json holds the seed and relayToken in plaintext with mode 0644 (verified; written by p2p-manager.js:135-151).
  - Android: the seed and token are in plain `SharedPreferences` (AppPrefs.kt:43-57). `allowBackup="false"` helps (AndroidManifest.xml:28), but nothing is wrapped by the Android Keystore.
- **No key rotation schedule and no forward secrecy.** The seed lives forever until a manual reset, so one leak decrypts all past relay traffic the relay operator kept. Streamers who show the config page or the QR on stream leak the key permanently.
- **Seed entropy is fine** (256-bit). `serverId` (48-bit) and `deviceId` (48-bit) are identifiers, not secrets, which is acceptable.

### Cited Findings (external best practice)
- Hyperswarm connections are "end-to-end (Noise) encrypted" duplex streams. Each swarm has a Noise `keyPair`, which can be derived from a 32-byte `seed`. A `firewall: remotePublicKey => bool` callback rejects unknown peers, and `swarm.peers` is keyed by the Noise public key — [hyperswarm README](https://github.com/holepunchto/hyperswarm)
- HyperDHT exposes `firewall(remotePublicKey, remoteHandshakePayload)`, `socket.remotePublicKey`, and a `socket.handshakeHash` that matches on both sides (usable for channel binding or SAS verification). Key pairs come from `DHT.keyPair([seed])` — [hyperdht README](https://github.com/holepunchto/hyperdht)

### Inferences
- The right model is per-device asymmetric identity, which Hyperswarm gives you for free with Noise_XX over ed25519/x25519 keys:
  - The QR code should carry the **server's public key plus a one-time pairing token**, not a long-lived symmetric secret.
  - The phone generates its own keypair (Android Keystore) and enrolls its public key.
  - The server firewall allows only enrolled keys. Revocation then means deleting a public key.
- If the relay is kept, wrap it in the same scheme: per-device keys, an ECDH-derived session key, monotonically increasing counters, and all metadata as AAD.

### Gaps
- I could not confirm whether relay.codepenguin.in enforces publish ACLs per token, or whether a token can only publish to its own topic. That determines how exploitable issue #1 is from the open Internet versus only by token holders and the relay operator.

## Q3. Reliability

### Takeaway
Reconnection uses fixed delays (4 s) with no exponential backoff or jitter. Relay publishes are fire-and-forget with no ack, retry or durable queue, so payment alerts sent while the PC is briefly offline are lost. The dual-route design sends every payment twice, and only a 6 s overlay window dedupes it. Shutdown does not stop the P2P manager. File writes are not atomic, and a corrupt identity file silently re-keys the server, which unpairs every phone.

### Cited Findings
**Reconnect and backoff**
- PC relay: on close it reconnects after a fixed 4000 ms with no backoff or jitter (p2p-manager.js:360-366). If registration failed at startup, `relayToken` stays null and registration is retried only when someone renders the QR (p2p-manager.js:231, :248). If the relay returns 401/403, the PC loops forever every 4 s.
- Android: fixed `RECONNECT_MS = 4_000L` (WebSocketManager.kt:22, :658-670). A 403 on the relay stops reconnecting (:556-567), which is good. The local socket cycles through candidate endpoints back-to-back with no delay (:428-434).
- Node test client P2PClient: no reconnect at all. On close it just deletes the socket (p2p-client.js:183-187).

**Message loss**
- `send()` marks a message sent as soon as `topicHex` is set, even when the relay is not handshaked or the HTTP POST fails (WebSocketManager.kt:190-200, :248-258). The queue (MAX_QUEUE=100, memory only, :21, :261-266) is never used in that case.
- A pub/sub relay without `since=` replay drops messages published while the PC subscriber is offline. ntfy-style servers support `since=` to fetch cached messages, but neither client uses it — [ntfy subscribe API docs](https://raw.githubusercontent.com/binwiederhier/ntfy/main/docs/subscribe/api.md)
- The queue lives in RAM only, so it is lost if the process dies.
- `flushQueue()` calls `send()` while holding the queue lock (WebSocketManager.kt:649-656). If `send()` re-queues (local `send` returns false and there is no topic), the `while (!isEmpty)` loop never terminates.

**Duplicates and idempotency**
- When both routes are up, each payment arrives twice: once raw over LAN and once wrapped over relay, both with the same `alertId` (WebSocketManager.kt:186-192).
- The server broadcasts both copies to overlays (server.js:3241-3248). Only overlay.js drops the second, and only if it arrives within 6 s (overlay.js:234-249). The relay copy can easily be later than that under poor mobile data.
- Leaderboard dedup uses `processedAlertIds`. It is an unbounded Set (a memory leak over a long stream), it is not persisted, and the `alertId` comes from the client (server.js:1706, :1765, :1800).
- No ordering guarantees or sequence numbers exist.

**Resource leaks and lifecycle**
- SIGINT/SIGTERM just `process.exit(0)` after 50 ms (server.js:3482-3488). `p2pManager.stop()` is never called, so the relay WS is not closed and in-flight POSTs are dropped.
- `startNetworkChangeListener` uses an un-cleared `setInterval` (server.js:3446-3461).
- The heartbeat intervals are cleared only on `wss.close` (server.js:3399-3402).
- P2PManager has no `removeAllListeners`. Old relay sockets are closed but listeners stay guarded by `this.relayWs !== ws` checks (p2p-manager.js:338-372), which is acceptable.
- Presence uses two mechanisms, `activeSockets` (direct WS) and `lastSeen < 45 s` (p2p-manager.js:669). `recordDeviceActivity` does a synchronous `writeFileSync` on every PING and payment (p2p-manager.js:648), which is disk churn on the event loop. `markDeviceOffline` is dead code (p2p-manager.js:652-660; no callers).
- **Non-atomic persistence.** identity, paired-clients and revoked-clients are written with a plain `writeFileSync` (p2p-manager.js:81, :147, :180). If p2p-identity.json is truncated, `_loadIdentity` catches the error and **generates a new seed silently** (p2p-manager.js:115-118). Verified. Every phone is unpaired with no warning. Use temp-file + fsync + rename and keep a backup, and never auto-regenerate when a file exists but is unreadable.
- Android LAN-eviction: a new `/android` socket evicts any other socket from the same IP (server.js:3277-3285). Two phones behind one NAT, or a phone reconnecting, kick each other off.

**Android platform limits**
- NotificationForwarderService runs as `FOREGROUND_SERVICE_TYPE_DATA_SYNC` with targetSdk 36 (NotificationForwarderService.kt:32-37; AndroidManifest.xml:80; app/build.gradle:12) and does not implement `onTimeout`. For apps targeting Android 15+, dataSync foreground services get 6 hours per 24 hours. After that `onTimeout()` is called and, unless `stopSelf()` follows within seconds, a `RemoteServiceException` is thrown. Restarting is blocked until the user foregrounds the app — [Android FGS timeout docs](https://developer.android.com/develop/background-work/services/fgs/timeout). Long streams (over 6 h) will silently lose the relay heartbeat or crash.
- The wakelock is acquired once for 10 minutes and never renewed (NotificationForwarderService.kt:87-97).

**Relay down**
- Relay down, LAN up: things work, but the PC's relay socket reconnects every 4 s forever and logs a warning each time (verified in test logs: `getaddrinfo ENOTFOUND relay.codepenguin.in`).
- Relay down and phone off-LAN (e.g. AP isolation or CGNAT, the exact case the relay exists for): there is no fallback. Hyperswarm's holepunching was the intended answer and was removed.

**NAT traversal (external)**
- HyperDHT holepunches through most NATs. Servers can announce up to three relay nodes. The default bootstrap nodes are node1-3.hyperdht.org:49737, "publicly served on behalf of the commons." A private network needs your own `hyperdht --bootstrap` node with an open port, plus at least one persistent node (about 30 minutes to become persistent) — [hyperdht README](https://github.com/holepunchto/hyperdht)
- The README does not document a fallback when holepunching fails. Symmetric-NAT-to-symmetric-NAT cases (common on Indian CGNAT mobile carriers, which the code comments target: p2p-manager.js:4-6) may still need a TURN-like relay.

### Inferences
- Make the payment path at-least-once with idempotent receive:
  - Persist an outbound queue on the phone (Room or file).
  - Have the PC ack each `alertId` over the same channel.
  - Persist the server dedup set with a TTL, using an LRU of about 10k IDs. Dedupe **before** the overlay broadcast.
  - Send over one route at a time: prefer LAN, fall back to relay only when the LAN ack times out.

### Gaps
- No load or soak testing exists. I could not measure relay latency (the relay host is unreachable from the sandbox).

## Q4. Test coverage

### Takeaway
Both P2P test files pass (33/33 and 16/16 on Node v22.23.5 after `npm ci`, run in a scratch copy) and **also pass with the relay unreachable**. They unit-test the crypto round trip and the registry bookkeeping only. No test sends a message over any real transport (LAN WS or relay), and none covers authentication negatives, replay, plaintext rejection, the unauthenticated REST endpoints, reconnection, or concurrency. The Android test covers only QR parsing.

### Cited Findings
- **test-p2p-manager.js** covers:
  - identity and topic generation (tests/test-p2p-manager.js:33-42);
  - AES-GCM round trip and tamper rejection (:45-71);
  - QR payload and rendering (:74-87);
  - registry and revoke (:90-106);
  - resetTopic (:109-118);
  - persistence (:121-127).
- **test-p2p-end-to-end.js** is not end-to-end. It calls `server._handleRelayMessage(envelope)` directly (tests/test-p2p-end-to-end.js:91, :114, :136). `client.start()` opens a relay socket that fails, and the failure is ignored.
- The test "Server strictly drops any subsequent packets from revoked device" passes only because the attacker reuses the same deviceId (:126-137). PoC #4 shows the bypass.
- **PairingManagerTest.kt** has 2 tests: parse valid JSON, and reject invalid JSON (android-app/app/src/test/.../PairingManagerTest.kt:8-40). There are no tests for AesCrypto interop with Node, WebSocketManager state machine, HMAC, or revocation handling. I did not run the Android tests: no Android SDK in the sandbox.
- **Run log:** `node tests/test-p2p-manager.js` gives 33 passed, 0 failed. `node tests/test-p2p-end-to-end.js` gives 16 passed, 0 failed. Both log `getaddrinfo ENOTFOUND relay.codepenguin.in`.
- **PoC results** from /tmp/claude-0/s/731821545661/scratchpad/poc/poc.js:
  1. plaintext without HMAC accepted, and the attacker is auto-paired;
  2. a replayed envelope is delivered 3 times;
  3. a year-old HMAC is accepted;
  4. a revoked holder gets back in with a new deviceId;
  5. a truncated identity file produces a new seed silently;
  6. the two topic derivations differ;
  7. a tampered cleartext senderId is accepted;
  8. the identity file mode is 644.
- **Live server PoC** from /tmp/claude-0/s/731821545661/scratchpad/poc/ws.js against a scratch-copy server:
  - an unauthenticated GET returns the seed;
  - an injected LAN payment is delivered to the overlay;
  - the injected device appears as paired and online;
  - an unauthenticated cross-origin `POST /api/p2p/reset-key` returns 200.
- **Side note:** the server ignores the `PORT` env var for binding. It always tries FALLBACK_PORTS[0]=2907 (server.js:3497; constants.js:6), and PREFERRED_PORT only affects the log message (server.js:3431, :3506). That is a test-isolation hazard.

### Inferences
- Tests to add:
  - Cross-language crypto vectors (Node encrypt → Kotlin decrypt and the reverse).
  - A local mock relay (an ntfy-compatible WS + POST stub) for true E2E runs.
  - Negative tests for plaintext, replay, stale timestamp, wrong key, and spoofed senderId.
  - REST auth tests, persistence corruption tests, and Robolectric tests for WebSocketManager reconnect and dedup.

### Gaps
- Android instrumented and unit tests were not executed.

## Q5. Hyperswarm/HyperDHT production guidance (2026) and fit

### Takeaway
If the team wants real P2P back, current Holepunch releases are active: hyperswarm 4.17.2 (Sep 2026), hyperdht 6.37.0 (Nov 2026), udx-native 1.22.3 (Dec 2026), sodium-native 5.2.2 (Nov 2026). The production guidance is:
- pin versions;
- persist a keyPair from a stored seed;
- use the `firewall` callback for allow-listing;
- decide whether to use the public bootstrap or your own;
- handle `suspend()`/`resume()` on mobile.

The blocker for StreamPe is packaging. The PC server ships as a `bun build --compile` Windows executable (scripts/build-bun-sidecar.js:38). Hyperswarm depends on native addons (udx-native, sodium-native), and no source confirms these work inside a Bun single-file binary. Android has no first-class Hyperswarm client: it would need Bare/BareKit or nodejs-mobile.

### Cited Findings
- **Current npm versions** (`npm view`, 2026-12-05): hyperswarm 4.17.2 (modified 2026-09-22), hyperdht 6.37.0 (2026-11-24), udx-native 1.22.3 (2026-12-03), sodium-native 5.2.2 (2026-11-18), hypercore-crypto 3.7.0. hyperswarm depends on `hyperdht ^6.21.0`. The removed implementation used `hyperswarm ^4.17.2` (git show a0cbd51:pc-server/package.json:30).
- **Hyperswarm API** — [hyperswarm README](https://github.com/holepunchto/hyperswarm):
  - `keyPair`/`seed` options;
  - `firewall` (returning true rejects);
  - `maxPeers`;
  - `join(topic,{server,client})` with `discovery.flushed()`;
  - `swarm.flush()` is "heavyweight";
  - `leave()` does not close existing connections;
  - `ban()` does not close existing connections;
  - `suspend()`/`resume()` for suspended runtimes (relevant to Android Doze).
- **HyperDHT defaults and operations** — [hyperdht README](https://github.com/holepunchto/hyperdht):
  - default bootstrap node1-3.hyperdht.org:49737;
  - `new DHT({bootstrap:[]})` plus `hyperdht --bootstrap --host <ip>` for an isolated network;
  - you need a persistent node (about 30 minutes);
  - `firewall(remotePublicKey, payload)`, `accept` returning `PEER_BUSY`;
  - servers can announce up to three relay nodes;
  - `socket.handshakeHash`.
- The search summary noted that an older v5 README listed testnet port 49736, so the major version determines the bootstrap port — [hyperdht on unpkg](https://unpkg.com/hyperdht@6.20.5/README.md)
- **Bun and native addons:** Bun can embed `.node` files in executables since v1.0.23. Its docs show the embedded addon being required directly with `require("./addon.node")`. Bun reports implementing about 95% of Node-API — [Bun Node-API docs](https://bun.com/docs/runtime/node-api). I found no source confirming that sodium-native or udx-native (which load prebuilds through a loader) bundle and run correctly under `bun build --compile`. Treat this as untested and verify it with a spike.
- udx-native is described as a raw UDP transport with no handshake or encryption of its own; those come from higher layers — [socket.dev udx-native](https://socket.dev/npm/package/udx-native)

### Inferences
- **Option A (lowest risk, recommended near term):** keep the relay plus LAN design and fix the security and reliability issues listed below. Hyperswarm is not necessary to be production-ready, as long as the LAN and relay routes are authenticated and replay-safe.
- **Option B:** reintroduce Hyperswarm as the WAN route.
  - Pin exact versions in package-lock.json.
  - Run the Node sidecar (not Bun) for the P2P process, or prove Bun-compile with a CI smoke test on Windows x64.
  - Store the keyPair seed encrypted (DPAPI/Keychain via Tauri).
  - Use `firewall` against enrolled phone public keys.
  - Use the public bootstrap at first, with an option to run 2-3 own bootstrap and persistent nodes.
  - Keep the relay as a fallback for holepunch failure.
  - On Android, run Bare/BareKit and call `suspend()`/`resume()` on lifecycle events.

### Gaps
- I found no authoritative 2026 Holepunch "production deployment" guide (docs.pears.com was not fetched). The holepunch success rate on Indian CGNAT carriers is not documented. The status of Bun support for udx-native/sodium-native is unknown. ntfy's official docs host (docs.ntfy.sh) was blocked by sandbox DNS, so I used the GitHub raw docs instead.

---

## Prioritized fix list

### CRITICAL
1. **Authenticate the local HTTP API and LAN WebSocket.**
   - Require `SESSION_TOKEN` (or a per-device credential) on every `/api/*` route and on `/android`. Remove `sessionToken` from `/health` (server.js:3422).
   - Bind admin endpoints to 127.0.0.1, or check `Origin`/`Host` to block CSRF and DNS-rebinding (server.js:2720-2782, :117-119, :3500).
   - Gate `/api/p2p/pairing` behind the local session (server.js:2720).
2. **Reject unauthenticated relay messages.**
   - Server: drop any non-envelope or undecryptable message (p2p-manager.js:416-425, :444-450).
   - Android: never fall back to parsing plaintext; drop the frame when decryption fails (WebSocketManager.kt:527-529).
   - Treat `REVOKED` as valid only when it is decrypted and authenticated (WebSocketManager.kt:534).
3. **Encrypt and authenticate the LAN route.**
   - Send the same AES-GCM envelope over LAN that goes over the relay. Today it is raw JSON (WebSocketManager.kt:187).
   - Verify the IDENT HMAC on the server (server.js:3292-3328), or move to Noise/TLS.
   - Restrict cleartext in network_security_config.xml to RFC1918 addresses, and fix the misleading comment there.
4. **Replay protection and idempotency.**
   - Put `alertId`, `clientDeviceId`, a monotonically increasing counter and the timestamp *inside* the ciphertext, and bind header fields as GCM AAD (p2p-crypto.js:38-61; AesCrypto.kt:83-114).
   - Reject messages outside a ±2 min window, and reject seen `(deviceId, alertId)` pairs using a persisted TTL LRU.
   - Run dedup **before** the overlay broadcast (server.js:3241-3248 vs :1765). Bound `processedAlertIds` (server.js:1706).

### HIGH
5. **Per-device identity.** Replace the shared group seed with per-device keypairs.
   - The QR code carries the server public key and a one-time, expiring enrollment token. The phone enrolls its public key.
   - Revocation deletes the key, which fixes the bypass in PoC #4 (p2p-manager.js:596-626; PairingManager.kt:84-85).
   - Derive per-session keys (X25519 ECDH or Noise) to get forward secrecy. This also stops phones from impersonating the PC.
6. **Stop sending payments over both routes.** Pick one route per message and require an app-level ACK carrying the `alertId` (WebSocketManager.kt:180-201).
   - Keep a persistent outbound queue on the phone, retried until acked, and stop marking relay sends as "sent" (:190-192).
   - Fix the `flushQueue` re-entrancy loop (:649-656).
7. **Atomic, protected key storage.**
   - PC: temp-file + rename for all three JSON files (p2p-manager.js:81, :147, :180). Do not regenerate the identity when the file exists but fails to parse; surface an error instead (:115-118). Use mode 0600 or OS-protected storage (DPAPI via Tauri).
   - Android: wrap the seed and token with an Android Keystore AES key (AppPrefs.kt:43-57).
8. **Android dataSync FGS 6-hour limit.** Implement `onTimeout()`, or switch the FGS type. The NotificationListenerService itself is long-lived, so the forwarder may not need a dataSync FGS at all (NotificationForwarderService.kt:32-37) — [Android docs](https://developer.android.com/develop/background-work/services/fgs/timeout).
9. **Relay token hygiene.**
   - Do not hand every phone the PC's own relay bearer token (p2p-manager.js:221).
   - Have the relay issue scoped publish-only tokens per device, or have the phone register itself.
   - Retry registration with backoff when it failed at boot (:247-298). Remove the unauthenticated `spe_` fallback topic (:294-296), or make it explicitly degraded in the UI.

### MEDIUM
10. **Backoff.** Use exponential backoff with jitter and a cap (for example 1 s → 60 s) on the PC relay reconnect (p2p-manager.js:360-366) and on Android (WebSocketManager.kt:22, :658-670). Add a delay between LAN candidate attempts (:428-434). Handle 401/403 on the PC relay by re-registering rather than looping.
11. **Graceful shutdown.** Call `await p2pManager.stop()` and close `wss`/server on SIGINT/SIGTERM before exiting (server.js:3482-3488). Clear the network-change interval (:3446).
12. **Presence write amplification.** Throttle or debounce `_savePairedClients` instead of writing on every ping (p2p-manager.js:648). Unify `activeSockets` and the `lastSeen` presence model. Remove dead `markDeviceOffline` (:652-660).
13. **Same-IP eviction.** Evict by `deviceId`, not by IP. Today two phones on one NAT kick each other (server.js:3277-3285).
14. **Constant-time HMAC compare and a single key encoding** (p2p-manager.js:378-391). Validate hex strictly (AesCrypto.kt:145-154). Make `toKeyBuffer` reject non-32-byte keys instead of hashing them (p2p-crypto.js:15-28). Unify topic derivation (p2p-manager.js:130 vs p2p-crypto.js:102-105).
15. **Real E2E tests.** Add a mock ntfy-compatible relay, cross-language crypto test vectors, negative security tests, and an Android WebSocketManager state-machine test. Fix the server ignoring `PORT` (server.js:3497).

### LOW
16. **Fix naming.** Remove the stale "Hyperswarm/DHT" text (config.html:2492, :2553; config.js:2015; server.js:3258), rename the branch or PR, and delete the empty ServerDiscoveryManager.kt.
17. **Version strings.** Replace hard-coded `User-Agent` versions "2.5.0" (p2p-manager.js:264, :327, :489; WebSocketManager.kt:241, :485) with APP_VERSION. Note that package.json is 2.4.1.
18. **Visible key rotation.** Add a periodic or prompted key rotation UX, and warn streamers not to show the pairing QR or config page on stream.
19. **If Hyperswarm comes back:**
    - pin exact versions;
    - add a CI smoke test of `bun build --compile` with udx-native/sodium-native on win-x64, or keep P2P in a Node sidecar;
    - use the `firewall` allow-list;
    - persist the keyPair seed securely;
    - plan bootstrap nodes and keep the relay fallback for holepunch failures.
