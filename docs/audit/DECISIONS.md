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

## Upcoming Decisions Needed
- [ ] Which section to audit first?
- [ ] Default --allow-lan flag value (enabled/disabled)?
- [ ] Phase 0 priority: quick wins or foundation first?
