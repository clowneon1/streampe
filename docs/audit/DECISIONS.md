# Audit Decisions Log

## Decision 1: Architecture Direction
**Date:** 2026-12-07  
**Decision:** Drop relay/P2P sync, focus on local-only production release (v2.5.0)  
**Rationale:** 
- Relay causing connection issues
- Breaks "local only" privacy model
- Streamer use case doesn't require remote access
- Faster path to production

**Impact:** 
- Removes ~50 security vectors from relay code
- Simplifies architecture significantly
- Lost feature: remote device access (can be v3 feature)

---

## Decision 2: Branch Cleanup
**Date:** 2026-12-07  
**Decision:** Delete 50+ old branches, consolidate to main + release history  
**Branches Deleted:**
- fix/sync-protocol
- feat/hyperswarm-p2p-sync
- release-v3
- 30+ other merged/old branches

**Rationale:** Too much branch clutter, focus on main as source of truth

---

## Decision 3: Authentication Approach
**Date:** 2026-12-07  
**Decision:** Bind to 127.0.0.1 by default (not 0.0.0.0), add --allow-lan flag  
**Rationale:**
- True localhost = no auth needed (secure-by-default)
- LAN access is opt-in via flag
- If --allow-lan used, then add auth
- Cleaner security model than auth everywhere

**Impact:**
- Phone users on WiFi will need to enable --allow-lan
- Simpler Phase 0 security work
- Better privacy by default

---

## Decision 4: Audit Strategy
**Date:** 2026-12-07  
**Decision:** Divide audit into 6 functional sections, audit one at a time  
**Sections:**
1. Dependencies (30 min)
2. App/Core (1.5 hrs)
3. Networking (2 hrs)
4. UI/Overlays (1.5 hrs)
5. Database (1.5 hrs)
6. Android (2.5 hrs)

**Rationale:** 
- Last audit burned through all tokens
- Smaller sections = better token management
- Can pause/resume between sessions
- Clear progress tracking

---

## Decision 5: LAN access stays open by default (supersedes Decision 3)
**Date:** 2026-12-07  
**Decision:** Keep listening on `0.0.0.0` with no mandatory password or pairing. Setup must stay seamless.  
**Rationale:**
- The phone must reach the PC over Wi-Fi.
- The server may run on a separate machine (e.g. a Raspberry Pi) with overlays and the dashboard opened from another PC.

**Details:**
- Overlays, the dashboard and the API remain reachable from any LAN device.
- A password is an opt-in setting, off by default (Decision 6).
- Phones connect without approval; see Decision 8.
- Actions on the server's own desktop are loopback-only.
- Cross-site browser requests and WebSocket connections are blocked; this is invisible to users.

**Accepted risk:** without the opt-in password, any device on the same network can change settings, read or clear the donation ledger, and send fake payment alerts.

---

## Decision 6: Opt-in dashboard password
**Date:** 2026-12-07  
**Decision:** Built in 2.5. Off by default; set from the app window ("Dashboard Password" card).  
**Behaviour when set:**
- The PC running the server is never asked to sign in.
- Other devices must sign in to open the dashboard or call any `/api/*` route.
- Still open without sign-in: overlay pages and assets, `GET /api/settings`, `GET /api/config`, `GET /api/tts/*`, `/health`, and the overlay WebSocket. Overlays in OBS keep working. Phones sign in separately (Decision 8).
- Sessions last 30 days; changing the password signs everyone out. Five wrong attempts lock that device out for a minute.

**Known limits:**
- Traffic is plain HTTP, so the password and session cookie can be read by someone sniffing the same network.
- Phones are covered since Decision 8.
- A reverse proxy on the same machine makes every request look local and bypasses the prompt.
- Forgotten password: change it from the server PC, or delete `config/admin-auth.json` and restart.

---

## Decision 7: Port stays on the default
**Date:** 2026-12-07  
**Decision:** No sticky-port logic. The server should run on the default port (2907); the existing fallback behaviour is unchanged.

---

## Decision 8: The password also covers phones; no pairing
**Date:** 2026-12-15  
**Decision:** Phone pairing, built for 2.5 and never released, is removed. The optional password is the only thing that decides who may connect.  
**Behaviour:**
- No password: any phone on the network connects and can send payments, including phone apps up to 2.4.1.
- Password set: a phone asks for it on its first connection, then keeps a token for that PC. The PC stores only a hash of it. Phone apps up to 2.4.1 cannot ask, so they are refused until updated.
- Setting, changing or turning off the password signs out every phone.
- The Phones tab lists connected phones. A removed phone must enter the password again.

**Accepted risk:**
- Without a password, any device on the network can send fake payment alerts (N4).
- The phone cannot verify the PC's identity, so a hostile device on the network could pose as the PC (AN4).
- The password and token cross the network unencrypted, like the dashboard sign-in.
- A lost phone that is offline is not listed. Change the password to sign it out.

---

## Decision 9: Speech is offline only
**Date:** 2026-12-15  
**Decision:** The Microsoft Edge and Google speech services are removed. Both are unofficial, and Edge began refusing StreamPe in 2.4.1. Alerts are spoken by Supertonic 3 voices that run on the PC.  
**Behaviour:**
- The voice engine is not part of the app. It is downloaded once in the voice studio as one zip (133 MB) from the `voices-1` release on GitHub, checked against a fixed hash, and unpacked to `voice-engine/` in the app data folder. It can be removed there too. No key or account.
- Ten voices, Hindi and English only. The other languages and the pitch setting are gone.
- For Hindi, text in English letters is always converted to Hindi script before it is spoken. The alert on screen does not change. Names missing from the word list are guessed; corrections typed in the voice studio win and apply to every alert.
- The voice runs in its own process (`server.exe --voice-worker`), which closes after ten quiet minutes.
- Until the voice engine is downloaded, or if they fail, the computer's own voice speaks the alert.
- Saved templates move over by themselves: Indian voices to Hindi, other voices to English, male and female kept.

**Licence:** the voices use the BigScience Open RAIL-M licence. Its usage rules are passed on to users on the download card and in `public/licenses/`.

**Keep in mind:** the `voices-1` release must never be deleted, changed or marked as latest. Installed apps expect that exact file, and the update check reads the latest release.

---

## Upcoming Decisions Needed
