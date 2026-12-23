# Design

## Context

See `proposal.md` for the motivation. Facts that shape the approach:

- Pairing exists on `release-2.5` but was never released, so no user holds a pairing key and no migration is needed.
- Released phone apps open `/android` and send payments and `ping` with no greeting. They ignore unknown messages.
- `admin-auth.js` already has the password check (scrypt), the lockout per address and the dashboard guard.
- `/api/pairing*` is limited to the PC itself by `requestGuards.desktopOnly`. "Open Control Panel" opens the LAN address, so its buttons get a 403.
- The server already keeps not-yet-accepted sockets in `waitingPhones` with a heartbeat and a cap, and the phone keeps up to 100 unsent payments.

## Goals / Non-Goals

**Goals:**
- One setting, the dashboard password, controls phones and the dashboard.
- Less code than pairing, reusing the socket handling that already works.

**Non-Goals:**
- Encrypting LAN traffic, or proving the PC's identity to the phone.
- A separate password for phones, QR codes or blocking a device.
- Listing phones that are signed in but not connected.

## Decisions

### 1. Handshake

| Step | Phone | PC |
|---|---|---|
| Greeting | `hello {protocol: 2, phoneId, name}` | no password: `ready {serverId}` |
| | | password: `password_required {serverId}` |
| Sign-in | `auth {token}` if it has one for this `serverId`, otherwise asks the user and sends `auth {password}` | `ready {serverId, token?}` with a new token after a password |
| Refused | | `password_required {serverId, error}`, where `error` is `incorrect`, `locked` or `expired` |
| Removed | stops reconnecting | `removed`, then closes |

The phone sends its token only after it knows the PC's `serverId`, so it never offers one PC's token to another by accident.

*Alternative:* put the token in the greeting. Saves a message but sends it to whichever PC answers.

### 2. A random token per phone, stored hashed

After a correct password the PC creates a 32-byte token, sends it once and stores only its SHA-256 in `phones.json` next to `serverId`. The phone stores the token per `serverId` and never stores the password.

*Alternatives:* storing the password on the phone makes removing one phone impossible. Keeping the HMAC proof from pairing would still prove the PC's identity, but it needs the raw key on the PC and keeps most of the code this change removes.

### 3. Setting, changing or turning off the password clears all tokens

`POST /api/auth/password` clears the tokens and moves every connected phone back to `waitingPhones` with `password_required`, or accepts the waiting ones when the password is turned off. The socket stays open, so payments made during the prompt wait on the phone.

This matches how dashboard sessions already behave.

### 4. Released apps: accepted only without a password

A socket whose first message is not `hello` is an old app. With no password it is accepted under an id made from its address and that first message is processed. With a password it gets nothing, and the Phones tab shows the existing update notice.

### 5. Phones always need the password, even from loopback

The dashboard trusts loopback. Phones do not get this exception, because a proxy on the PC would make every phone look local.

### 6. Dashboard guard instead of PC-only

`GET /api/phones` and `POST /api/phones/remove` replace `/api/pairing*` and leave the `desktopOnly` list. The normal guard applies: open with no password, sign-in required with one. `originGuard` still blocks cross-site requests. This fixes the 403 without changing "Open Control Panel".

### 7. Removed phones stop retrying

On `removed` the app clears its token for that PC and stops reconnecting until the user taps Connect. Without this, a phone with no password to enter would be back in three seconds. Released apps do not know the message and will reconnect; the tab says so for phones on an old app.

### 8. The phone remembers which PC it belongs to

The app stores the `serverId` of the last PC the user connected to. On an automatic reconnect or `network_changed`, a different `serverId` means stop and ask. A tap on Connect accepts any PC. This keeps the existing consent rule with a much smaller check.

### 9. Names and files

`pairing.js` becomes `phone-access.js`, `Pairing.kt` becomes `PhoneAccess.kt`, `pairing-panel.js` becomes `phones-panel.js`. `lib/pairing-requests.js` is replaced by `lib/phones-view.js`, which holds the confirmation and warning texts. The tab is called "Phones", since nothing is paired any more. An old `pairing.json` on a development PC is ignored, not deleted.

### 10. The prompt lives in HomeActivity

It can then appear whether the phone is connecting for the first time or was signed out mid-stream. If the app is in the background, the running-service notification changes to "Enter the StreamPe password" and opens the app.

## Risks / Trade-offs

- [With no password, any LAN device can send fake payments] → Accepted by the owner. The Phones tab says that setting a password prevents it.
- [The password and token cross the LAN unencrypted, like the dashboard login today] → Documented as a known limit. The token is per phone and can be removed.
- [A hostile device could copy a PC's `serverId` and collect the token or password] → Accepted, and recorded under AN4. Private-address and `/health` checks stay.
- [Setting a password mid-stream interrupts phones] → Payments wait on the phone (up to 100), and the password card warns first when phones are connected.
- [Offline signed-in phones are not listed, so a lost phone cannot be removed alone] → Changing the password signs out every phone.
- [The phone app is released separately from the PC app] → Old phone with new PC works without a password. New phone with old PC shows an update message. Release both together.

## Migration Plan

1. Merge the open UI branch `audit/unslop-ui` into `release-2.5` first, because it contains the tab this change edits. Then branch `feat/phone-password` from `release-2.5`.
2. Ship PC and Android in one PR and one release. Nothing to convert.
3. To roll back, revert the PR. Phones would then need pairing once; `phones.json` is ignored by the old code.
