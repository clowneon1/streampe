// Which phones stay signed in on this PC. A phone that entered the dashboard
// password gets a random token, so it is not asked again until it is removed
// or the password changes. With no password set nothing here is checked.
//
// Messages on the /android socket (JSON):
//   phone -> { type: 'hello', protocol, phoneId, phoneName }
//   PC    -> { type: 'ready', serverId }                       no password set
//         or { type: 'password_required', serverId, error? }   error: incorrect, locked, expired
//   phone -> { type: 'auth', token } or { type: 'auth', password }
//   PC    -> { type: 'ready', serverId, token? }               token only after a password
//   PC    -> { type: 'removed' }                               then the socket is closed
//
// The password and the token cross the LAN unencrypted, like the dashboard sign-in.

const crypto = require('crypto');
const fs = require('fs');

const PROTOCOL = 2;
const MAX_PHONES = 20;
const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function cleanName(name) {
  const text = String(name || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
  return text || 'Phone';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function sameText(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function isHello(message) {
  return !!message && message.type === 'hello' && ID_PATTERN.test(String(message.phoneId || ''));
}

// `file` holds the PC's id and the token hashes. `write(file, text)` saves it.
function createPhoneAccess({ file, write, now = Date.now } = {}) {
  let state = { serverId: '', phones: [] };

  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && ID_PATTERN.test(String(saved.serverId || '')) && Array.isArray(saved.phones)) {
      state = {
        serverId: saved.serverId,
        phones: saved.phones.filter(p => p && ID_PATTERN.test(String(p.id || '')) && /^[0-9a-f]{64}$/.test(String(p.tokenHash || '')))
      };
    }
  } catch (_) { /* first run or unreadable file: start fresh */ }

  function save() {
    write(file, JSON.stringify(state, null, 2));
  }

  if (!state.serverId) {
    state.serverId = crypto.randomUUID();
    save();
  }

  // Remembers a phone that gave the right password and returns its new token.
  function signIn(phoneId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const others = state.phones
      .filter(p => p.id !== phoneId)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, MAX_PHONES - 1);
    state.phones = [{ id: phoneId, tokenHash: hashToken(token), lastSeenAt: now() }, ...others];
    save();
    return token;
  }

  function checkToken(phoneId, token) {
    const phone = state.phones.find(p => p.id === phoneId);
    if (!phone || typeof token !== 'string' || !sameText(phone.tokenHash, hashToken(token))) return false;
    phone.lastSeenAt = now();
    save();
    return true;
  }

  function remove(phoneId) {
    const before = state.phones.length;
    state.phones = state.phones.filter(p => p.id !== phoneId);
    if (state.phones.length === before) return false;
    save();
    return true;
  }

  function clear() {
    if (!state.phones.length) return;
    state.phones = [];
    save();
  }

  return { get serverId() { return state.serverId; }, signIn, checkToken, remove, clear };
}

module.exports = { PROTOCOL, MAX_PHONES, createPhoneAccess, cleanName, isHello };
