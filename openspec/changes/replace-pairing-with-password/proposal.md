# Proposal

## Why

Phone pairing (added for 2.5, not released) makes the streamer approve phones on the PC, and the approval buttons are refused when the dashboard is open on the PC's LAN address. The dashboard password already exists and is simpler to understand, so it should be the only thing that decides who may connect.

## What Changes

- **BREAKING (unreleased protocol)**: remove phone pairing: pairing keys, the automatic first phone, Allow/Deny, the waiting list and the request dialog.
- With no password set, any phone on the local network connects at once. This includes the already released phone apps.
- With a password set, a phone asks for it on its first connection, then stays signed in on that PC.
- **BREAKING**: with a password set, released phone apps (2.4.1 and earlier) cannot connect until updated, because they cannot ask for a password.
- Setting, changing or turning off the password signs out every phone.
- The Pairing tab becomes a Phones tab that lists connected phones, each with Remove. It works from any device that may use the dashboard, not only on the PC itself.
- A removed phone is disconnected and forgotten. It stays disconnected until someone taps Connect on it, and must enter the password again if one is set.
- The password setting now covers phones too, and its text says so.

Accepted risk: with no password, any device on the network can send fake payment alerts. This reopens audit finding N4 as accepted for users who set no password, and drops the check that the PC proves its identity to the phone (AN4).

## Capabilities

### New Capabilities

- `phone-connections`: which phones may connect and send payments, how a phone signs in with the password, and how connected phones are listed and removed.

### Modified Capabilities

None. The project has no specs yet.

## Impact

- **PC server**: `pairing.js` is replaced by a smaller module. The `/android` handshake and the `/api/pairing*` routes in `server.js` change. `admin-auth.js` is reused.
- **Dashboard**: the Pairing tab, request dialog, `pairing-panel.js` and `lib/pairing-requests.js` in the config page; the password card in `app.html`.
- **Android app**: `Pairing.kt`, `WebSocketManager.kt`, `AppPrefs.kt`, `ConnectFragment.kt`, `HomeActivity.kt`, plus a new password prompt. Needs an app release.
- **Tests**: `test-pairing.js`, `test-pairing-panel.js`, `test-server-security.js`, `PairingTest.kt`.
- **Docs**: `docs/audit/DECISIONS.md`, `FINDINGS.md`, `PROGRESS.md` and the release notes.
- **Dependencies**: none added.
