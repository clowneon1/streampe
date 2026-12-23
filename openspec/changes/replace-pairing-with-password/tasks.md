# Tasks

Run all work on `feat/phone-password`. New test files are registered in `pc-server/tests/run-all-tests.js`.

## 1. PC: phone access module

- [x] 1.1 Add `pc-server/phone-access.js` with `serverId`, greeting check, token issue, check, remove and clear, storing only token hashes in `phones.json` and capping stored phones by dropping the least recently seen. Verify with a new `tests/test-phone-access.js` covering each, a restart and a damaged file
- [x] 1.2 Delete `pc-server/pairing.js` and its module checks in `tests/test-pairing.js`, moving the still valid checks (startup line without token, name cleaning) to `test-phone-access.js`. Verify no file in `pc-server` requires `./pairing`

## 2. PC: connection and API

- [x] 2.1 Replace the pairing handshake in `server.js` with the one in design decision 1, reusing `adminAuth` for the password and lockout. Verify with live-socket tests: no password, correct, wrong, locked out, token reconnect, forged token, payment before sign-in
- [x] 2.2 Accept released phone apps when no password is set, processing the first message, and ignore them with the update notice when one is set. Verify with live-socket tests for both cases
- [x] 2.3 Make setting, changing and turning off the password clear tokens and re-check connected and waiting phones. Verify with live-socket tests that a payment sent after the change is ignored until sign-in
- [x] 2.4 Replace `/api/pairing*` with `GET /api/phones` and `POST /api/phones/remove` under the normal dashboard guard, and drop them from `desktopOnly`. Verify a LAN-address request can remove a phone, an unsigned request gets 401 when a password is set, a cross-site request gets 403, and the response holds no secrets
- [x] 2.5 Update `tests/test-server-security.js` and `tests/test-request-guards.js` to the new handshake and routes, keeping the WebSocket `Origin` check. Verify both pass

## 3. Dashboard

- [x] 3.1 Turn the Pairing tab into "Phones": connected list with name, address and Remove, an empty state, the update notice and a hint when no password is set. Delete the request dialog, waiting list, the pairing rules and unused styles. Verify with `tests/test-phones-panel.js` (replacing `test-pairing-panel.js`) and a screenshot of each state
- [x] 3.2 Make the Remove confirmation text depend on whether a password is set. Verify in `test-phones-panel.js`
- [x] 3.3 Reword the password card in `app.html` to cover phones, and confirm before saving when phones are connected. Verify with a page test and a screenshot

## 4. Android app

- [x] 4.1 Replace `Pairing.kt` with `PhoneAccess.kt`: greeting, handling of `ready`, `password_required` and `removed`, PC identity check and status texts. Verify with `PhoneAccessTest.kt` (replacing `PairingTest.kt`), one test per message and error
- [x] 4.2 Change `AppPrefs.kt` to store a token per `serverId` and the current PC's id, dropping the pairing keys. Verify the password is never saved, with a test
- [x] 4.3 Update `WebSocketManager.kt` for the new steps: wait while signed out, stop after removal or cancel, send payments only after `ready`. Verify with unit tests and that `./gradlew testDebugUnitTest` passes
- [x] 4.4 Add the password prompt in `HomeActivity`, with wrong-password and lockout messages, and update `ConnectFragment` statuses. Verify on a phone or emulator: first connect, wrong password, cancel
- [x] 4.5 Show "Enter the StreamPe password" in the service notification when sign-in is needed in the background. Verify on a phone or emulator by changing the password with the app in the background

## 5. Documentation

- [x] 5.1 Add a decision to `docs/audit/DECISIONS.md` that replaces pairing, and correct Decisions 5 and 6. Update N4, AN4 and A5 in `FINDINGS.md` and the summary in `PROGRESS.md`. Verify `tests/test-audit-docs.js` passes and no audit doc says pairing protects payments
- [x] 5.2 Update `pc-server/README-BUILD.md` and the 2.5 release notes: phones and the password, and that a password needs the updated phone app. Verify no user-facing text in `pc-server/public`, `website` or the release notes mentions pairing

## 6. Integration checks

- [x] 6.1 Run `npm test` in `pc-server` and `./gradlew testDebugUnitTest assembleDebug` in `android-app`, and verify both exit with 0
- [ ] 6.2 With a real phone and the PC app, verify: connect without a password, set a password mid-session, sign in, restart both, remove from the LAN-address dashboard, reconnect. Record anything not tested (checked on an emulator; still open: a physical phone over Wi-Fi)
- [x] 6.3 Connect the released 2.4.1 phone app to the new PC app and verify payments arrive without a password and are refused with one

Found while testing and fixed under 4.3 and 4.4, because the spec requires reconnecting after an app restart: the phone app never reconnected in a fresh process, and could stay on the Connect screen while connected.
