# Security Audit Findings

## Overview
This document tracks security findings by section as audits are completed.

---

## By Section

### Dependencies & Build
*Status: ✅ AUDITED (npm audit)*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| 🔴 CRITICAL | Handlebars 4.7.8: Multiple JS Injection/XSS vulnerabilities (11 CVEs) | pc-server/package.json | YES | Requires immediate upgrade to 4.7.10+ |
| 🔴 CRITICAL | proxy-addr: IP spoofing via IPv4-mapped IPv6 trust subnet | node_modules/proxy-addr | YES | Requires patch |
| 🟠 HIGH | ws 8.21.1: Memory exhaustion DoS via unbounded automatic pong responses | pc-server/package.json | YES | Requires upgrade to 8.22.3+ |
| 🟠 HIGH | body-parser: DoS via trailing bytes after compressed request body | node_modules/body-parser | MEDIUM | Auto-fixed by ws/express upgrade |
| 🟠 HIGH | brace-expansion: Multiple DoS vulnerabilities (4 CVEs) | node_modules/brace-expansion | MEDIUM | Transitive dependency, requires patch |
| 🟡 MEDIUM | minimatch: DoS via globparts amplification | node_modules/minimatch | LOW | Transitive dependency, requires patch |
| 🟡 MEDIUM | moment: Path traversal via crafted locale name | node_modules/moment | LOW | Not directly used, indirect dependency |
| 🟡 MEDIUM | qs: Array limit bypass & DoS vulnerabilities (3 CVEs) | node_modules/qs | LOW | Express dependency, auto-fixed by upgrade |

**Critical Vulnerabilities Found:** 2 (Handlebars, proxy-addr)
**High Severity:** 3
**Medium Severity:** 3

### Impact Analysis
- **Handlebars XSS**: Can lead to arbitrary code execution via template injection if user-controlled data is passed to templates
- **ws DoS**: Attackers can exhaust server memory by sending pings, forcing unbounded pong responses
- **proxy-addr IP spoofing**: Could bypass IP-based authentication if IPv6 addresses are trusted

---

### App/Core
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

### Networking
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

### UI/Overlays
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

### Database
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

### Android
*Status: Pending audit*

| Severity | Issue | Location | Phase 0? | Status |
|----------|-------|----------|----------|--------|
| - | - | - | - | Awaiting audit |

**Critical Issues Found:** 0

---

## Summary

| Priority | Count |
|----------|-------|
| 🔴 Critical | 2 |
| 🟠 High | 3 |
| 🟡 Medium | 3 |
| 🟢 Low | 0 |
| **TOTAL** | **9** |

---

## Phase 0 Fixes Required
*Blocking production release*

- [ ] **URGENT:** Upgrade handlebars to 4.7.10+ (11 XSS/JS injection CVEs in 4.7.8)
- [ ] **URGENT:** Upgrade ws to 8.22.3+ (DoS via unbounded pong responses)
- [ ] Update express/body-parser to latest (auto-fixes transitive DoS issues)
- [ ] Verify proxy-addr patch is applied (IP spoofing mitigation)
