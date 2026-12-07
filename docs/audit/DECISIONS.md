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
- An admin password for remote dashboard access will be an opt-in setting, off by default (not built yet).
- Phone pairing (QR with a persistent server ID and key, address found by discovery) will also be opt-in (not built yet).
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
- Still open without sign-in: overlay pages and assets, `GET /api/settings`, `GET /api/config`, `GET /api/tts/*`, `/health`, and both WebSockets. Overlays in OBS and the phone app keep working.
- Sessions last 30 days; changing the password signs everyone out. Five wrong attempts lock that device out for a minute.

**Known limits:**
- Traffic is plain HTTP, so the password and session cookie can be read by someone sniffing the same network.
- Fake payments over the `/android` WebSocket are not covered; that needs pairing.
- A reverse proxy on the same machine makes every request look local and bypasses the prompt.
- Forgotten password: change it from the server PC, or delete `config/admin-auth.json` and restart.

---

## Decision 7: Port stays on the default
**Date:** 2026-12-07  
**Decision:** No sticky-port logic. The server should run on the default port (2907); the existing fallback behaviour is unchanged.

---

## Upcoming Decisions Needed
- [ ] Build opt-in phone pairing in 2.5 (needs an Android release) or later?
