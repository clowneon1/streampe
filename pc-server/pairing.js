// Phone pairing: only phones this PC has paired with may send payments, and a
// paired phone can check it is talking to the same PC again.
//
// Handshake on the /android socket (JSON messages):
//   phone  -> { type: 'hello', protocol, phoneId, phoneName, clientNonce }
//   known phone:
//     server -> { type: 'challenge', serverId, serverNonce, serverProof }
//     phone  -> { type: 'auth', proof }
//     server -> { type: 'ready' }
//   unknown phone, none paired yet:
//     server -> { type: 'paired', serverId, serverName, key }     (then ready)
//   unknown phone, another already paired:
//     server -> { type: 'pairing_pending' }   until allowed or denied on the PC
//
// A proof is HMAC-SHA256(key, "role|serverId|phoneId|clientNonce|serverNonce").
// The key crosses the LAN once, unencrypted, when the phone is paired.

const crypto = require('crypto');
const fs = require('fs');

const PROTOCOL = 1;
const MAX_PHONES = 10;
const MAX_PENDING = 5;
const PENDING_TTL_MS = 10 * 60 * 1000;

const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function cleanName(name) {
  const text = String(name || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
  return text || 'Phone';
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function proof(key, role, serverId, phoneId, clientNonce, serverNonce) {
  return crypto.createHmac('sha256', String(key))
    .update(`${role}|${serverId}|${phoneId}|${clientNonce}|${serverNonce}`)
    .digest('hex');
}

function sameText(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function isHello(message) {
  return !!message && message.type === 'hello'
    && ID_PATTERN.test(String(message.phoneId || ''))
    && NONCE_PATTERN.test(String(message.clientNonce || ''));
}

// `file` holds the server id and the paired phones. `write(file, text)` saves it.
function createPairing({ file, write, now = Date.now, serverName = 'StreamPe PC' } = {}) {
  let state = { serverId: '', phones: [] };
  const pending = new Map();

  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && ID_PATTERN.test(String(saved.serverId || '')) && Array.isArray(saved.phones)) {
      state = {
        serverId: saved.serverId,
        phones: saved.phones.filter(p => p && ID_PATTERN.test(String(p.id || '')) && typeof p.key === 'string' && p.key.length >= 32)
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

  function findPhone(phoneId) {
    return state.phones.find(p => p.id === phoneId) || null;
  }

  function dropExpiredPending() {
    for (const [id, request] of pending) {
      if (now() - request.requestedAt > PENDING_TTL_MS) pending.delete(id);
    }
  }

  function addPhone(phoneId, phoneName) {
    const phone = { id: phoneId, name: cleanName(phoneName), key: randomToken(), pairedAt: now(), lastSeenAt: now() };
    state.phones.push(phone);
    pending.delete(phoneId);
    save();
    return phone;
  }

  function pairedMessage(phone) {
    return { type: 'paired', protocol: PROTOCOL, serverId: state.serverId, serverName, key: phone.key };
  }

  // Decides the reply to a phone's hello. `remoteIp` is only shown to the user.
  function hello(message, remoteIp = '') {
    if (!isHello(message)) return { action: 'reject', reply: { type: 'pairing_error', reason: 'bad_hello' } };
    const phoneId = String(message.phoneId);
    const clientNonce = String(message.clientNonce);
    const known = findPhone(phoneId);

    if (known) {
      const serverNonce = randomToken(24);
      return {
        action: 'challenge',
        phoneId,
        clientNonce,
        serverNonce,
        reply: {
          type: 'challenge',
          protocol: PROTOCOL,
          serverId: state.serverId,
          serverNonce,
          serverProof: proof(known.key, 'server', state.serverId, phoneId, clientNonce, serverNonce)
        }
      };
    }

    if (state.phones.length === 0) {
      const phone = addPhone(phoneId, message.phoneName);
      return { action: 'paired', phoneId, reply: pairedMessage(phone) };
    }

    dropExpiredPending();
    if (state.phones.length >= MAX_PHONES || (!pending.has(phoneId) && pending.size >= MAX_PENDING)) {
      return { action: 'reject', reply: { type: 'pairing_error', reason: 'too_many' } };
    }
    const earlier = pending.get(phoneId);
    pending.set(phoneId, {
      id: phoneId,
      name: cleanName(message.phoneName),
      ip: String(remoteIp || '').slice(0, 45),
      requestedAt: earlier ? earlier.requestedAt : now()
    });
    return { action: 'pending', phoneId, reply: { type: 'pairing_pending', protocol: PROTOCOL, serverName } };
  }

  // Checks the phone's answer to a challenge.
  function verify(phoneId, clientNonce, serverNonce, phoneProof) {
    const phone = findPhone(phoneId);
    if (!phone || !serverNonce) return false;
    const expected = proof(phone.key, 'phone', state.serverId, phoneId, clientNonce, serverNonce);
    if (!sameText(expected, phoneProof)) return false;
    phone.lastSeenAt = now();
    return true;
  }

  // The user allowed a waiting phone. Returns the message to send it, or null.
  function approve(phoneId) {
    dropExpiredPending();
    const request = pending.get(phoneId);
    if (!request || state.phones.length >= MAX_PHONES) return null;
    return pairedMessage(addPhone(request.id, request.name));
  }

  function deny(phoneId) {
    return pending.delete(phoneId);
  }

  function remove(phoneId) {
    const before = state.phones.length;
    state.phones = state.phones.filter(p => p.id !== phoneId);
    if (state.phones.length === before) return false;
    save();
    return true;
  }

  // What the desktop window may show. Keys never leave this module this way.
  function summary() {
    dropExpiredPending();
    return {
      phones: state.phones.map(({ id, name, pairedAt, lastSeenAt }) => ({ id, name, pairedAt, lastSeenAt })),
      pending: [...pending.values()].map(({ id, name, ip, requestedAt }) => ({ id, name, ip, requestedAt }))
    };
  }

  return { get serverId() { return state.serverId; }, hello, verify, approve, deny, remove, summary, isPaired: id => !!findPhone(id) };
}

module.exports = { PROTOCOL, MAX_PHONES, MAX_PENDING, PENDING_TTL_MS, createPairing, proof, cleanName, isHello };
