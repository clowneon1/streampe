# Decisions log: StreamPe release v3

Decisions made while planning and building release v3, newest last. Each entry says what was decided, why, and what it affects. Related files: `reports/StreamPe production readiness plan.md`, `reports/Release v3 fix checklist.md` and `specs/`.

## D1 · Project scope: local-only, open source, no store launch (2026-12-05)
- **Decision:** StreamPe is an open-source, local-first tool. The PC and phone talk over the LAN. The relay (`relay.codepenguin.in`) is used only when the phone is not on the same network. There is no Google Play launch planned.
- **Why:** project owner's direction.
- **Impact:** Play-policy work (E13 flavor split and disclosures, the Play Data safety parts of G2) stays at P3. Security and LAN hardening stay top priority.

## D2 · Hyperswarm is not coming back (2026-12-05)
- **Decision:** do not reintroduce Hyperswarm/HyperDHT in v3.
- **Why:** it did not work reliably in this project and was removed in `6b195d0`. The audit also found that its native addons are untested inside the Bun-compiled sidecar.
- **Impact:** sync stays as LAN WebSocket + relay, hardened instead (D5). Stale "DHT/Hyperswarm" UI strings are removed in G4.

## D3 · Per-device keys in v3 (2026-12-05)
- **Decision:** each paired phone gets its own key (B12/E12), even though usually only one phone is paired.
- **Why:** revoking one phone must not require re-pairing all of them, and a leaked key should affect one device only.
- **Impact:** implemented on the PC side in `fix/sync-protocol`; the Android side is due in `fix/android-app`.

## D4 · Branching and workflow (2026-12-05)
- **Decision:** `release-v3` is cut from `feat/hyperswarm-p2p-sync` at `20dc466`. Each checklist area gets its own branch cut from `release-v3` and merged back:
  - `fix/server-security`
  - `fix/sync-protocol`
  - `fix/web-overlays`
  - `fix/server-data-integrity`
  - `fix/android-app`
  - `chore/ci-release`
  - `chore/docs-cleanup`
- **Workflow:** spec-driven development. Write a spec in `specs/` first, then implement against its acceptance tests. Keep effort and token use lean.
- **Merge rule:** `fix/sync-protocol` and `fix/android-app` change the wire protocol on both ends and must merge into `release-v3` **together**.
- **Docs in repo:** `reports/`, `research_notes/` and this file are committed to `release-v3`.

## D5 · Sync protocol v3 design (2026-12-05) · spec: `specs/sync-protocol-v3.md`
| Topic | Decision | Why |
|---|---|---|
| Key model | Symmetric per-device 256-bit key, issued by the PC at pairing | Works on minSdk 30 without extra crypto libraries |
| Pairing | One-time QR token: 256-bit, 10 min TTL, single use, at most 5 pending. The QR holds no long-term secret | A leaked or filmed QR becomes useless quickly |
| Encryption | AES-256-GCM; HKDF-SHA256 (`salt="streampe/v3"`, info `pair`/`enc`); AAD binds `v`, `kid` and `dir` | Header tampering and reflection fail authentication |
| Routes | One envelope format on both LAN and relay. Plaintext and v2 frames are dropped | Closes the forged-donation and plaintext-command holes |
| Replay | Random `mid` + send-time `ts` with a ±5 min window, plus a persisted `alertId` dedupe (5,000 ids / 7 days) checked **before** the overlay broadcast | Stops replays; the window is wide enough for phone clock skew |
| Delivery | PC sends `ACK {alertId, status}`; the phone keeps an outbox until it is ACKed | At-least-once delivery without duplicates on stream |
| LAN auth | A socket must authenticate within 5 s, otherwise it is closed with code 4401. Old sockets are evicted by deviceId, not IP | Unauthenticated sockets can do nothing |
| Unparsed payloads | Accepted only with an explicit sender **and** a positive amount (or from the local tester) | Blocks junk "sender-only" donations |
| Relay | No fallback topic. Backoff with jitter (1 s → 60 s). Re-register on 401/403 | The LAN keeps working if the relay is down |
| Storage | Key files are written atomically with mode 0600 and a `.bak`. Corrupt files are quarantined, never silently replaced. Presence writes are throttled to once per 60 s | No silent unpairing; less disk churn |
| Compatibility | **No v2 compatibility**: phones must update and re-pair | Simpler and safer than running two protocols |
| Deferred | Forward secrecy (ECDH) and per-device relay tokens | X25519 is not guaranteed on API 30; the relay server is not in this repo |

## Open questions
- **Relay access control.** Can a relay token subscribe as well as publish, and are topics world-writable? This is not answerable from this repo. Document it (G6) before calling the system "zero-knowledge".
- **Dashboard QR expiry.** The dashboard QR expires after 10 minutes. It needs auto-refresh using `expiresAt` from `/api/p2p/pairing` (follow-up in `fix/web-overlays`).
- **Missing stylesheet.** `npm test` stays red until `public/css/baseline.css` is committed (C6 in `fix/web-overlays`).
