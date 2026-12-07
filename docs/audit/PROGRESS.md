# Audit Progress Tracker

## Session Tracking

### Session 1: 2026-12-07
- Started: Audit plan created
- Branch: release-2.5
- Sections completed: Dependencies (npm audit)
- Findings: 2 CRITICAL, 3 HIGH, 3 MEDIUM vulnerabilities

---

## Completion Status

| Section | Status | Started | Completed | Findings Count | Phase 0 Tasks |
|---------|--------|---------|-----------|----------------|---------------|
| Dependencies | ✅ DONE | 2026-12-07 | 2026-12-07 | 9 (2 CRITICAL) | 4 |
| App/Core | ⬜ TODO | - | - | 0 | 0 |
| Networking | 🟡 AUDITED, fixes pending | 2026-12-07 | - | 12 (2 CRITICAL) | 5 |
| UI/Overlays | ⬜ TODO | - | - | 0 | 0 |
| Database | ⬜ TODO | - | - | 0 | 0 |
| Android | ⬜ TODO | - | - | 0 | 0 |
| **TOTAL** | - | - | - | **9** | **4** |

---

## Token Usage

| Section | Tokens Used | Remaining | Status |
|---------|------------|-----------|--------|
| Dependencies | ~15K | ∞ | ✅ Complete |
| App/Core | 0 | ∞ | Pending |
| Networking | 0 | ∞ | Pending |
| UI/Overlays | 0 | ∞ | Pending |
| Database | 0 | ∞ | Pending |
| Android | 0 | ∞ | Pending |

---

## Critical Blockers
✅ **ALL RESOLVED:**
- ✅ Handlebars upgraded to 4.7.10 (11 XSS/JS injection CVEs FIXED)
- ✅ ws upgraded to 8.23.1 (Memory exhaustion DoS FIXED)
- ✅ proxy-addr patched (IP spoofing FIXED)

Remaining: 1 moderate in minimatch (dev-only, acceptable)

**OPEN (Networking, see FINDINGS.md N1-N5):**
- N1 command injection in `/api/system/open-browser` and `/api/system/open-explorer`
- N2 no authentication while listening on `0.0.0.0`
- N3 cross-site requests accepted (drive-by path to N1)
- N4/N5 unauthenticated WebSockets (fake donations, payment data leak)

---

## Notes
- Starting audit with fresh context on release-2.5 branch
- Focusing on main v2.4.1 (local-only, no relay)
- Plan to execute in dependency order
