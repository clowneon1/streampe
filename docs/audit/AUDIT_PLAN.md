# Security Audit Plan - v2.5 Production Release

## Strategy: Divide & Conquer
Audit one functional section at a time to manage tokens efficiently.

---

## Audit Sections

### 1️⃣ DEPENDENCIES & BUILD (30 mins)
- Status: ⬜ NOT STARTED
- Files: package.json, package-lock.json, scripts/package-release.js
- Focus: CVEs, ws DoS, handlebars XSS
- Est. Effort: 🟢 SMALL

### 2️⃣ APP/CORE (1-2 hours)
- Status: ⬜ NOT STARTED
- Files: server.js (140K), constants.js, update-manager.js
- Focus: Binding address, session tokens, error handling
- Est. Effort: 🟡 MEDIUM

### 3️⃣ NETWORKING (2-3 hours)
- Status: ⬜ NOT STARTED
- Files: server.js routes, /api/*, /android WebSocket
- Focus: CSRF, command injection, auth gaps, WebSocket security
- Est. Effort: 🔴 HIGH

### 4️⃣ UI/OVERLAYS (1-2 hours)
- Status: ⬜ NOT STARTED
- Files: public/js/overlay.js, config.js, template-engine.js
- Focus: XSS, postMessage validation, innerHTML usage
- Est. Effort: 🟡 MEDIUM

### 5️⃣ DATABASE (1-2 hours)
- Status: ⬜ NOT STARTED
- Files: payments-csv.js, aliases-store.js, data handling in server.js
- Focus: Atomic writes, parse errors, import validation, path traversal
- Est. Effort: 🟡 MEDIUM

### 6️⃣ ANDROID APP (2-3 hours)
- Status: ⬜ NOT STARTED
- Files: WebSocketManager.kt, NotificationService.kt, PairingManager.kt
- Focus: WhatsApp forwarding, OTP logging, accessibility abuse
- Est. Effort: 🔴 HIGH

---

## Total Effort
**~9-10 hours spread across multiple sessions**

---

## Next Steps
- [ ] Start with DEPENDENCIES audit
- [ ] Move to NETWORKING (highest impact)
- [ ] Continue with remaining sections
