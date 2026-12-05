/**
 * StreamPe sync protocol v3 — cryptographic primitives.
 * See specs/sync-protocol-v3.md (§3 keys, §4 envelope).
 *
 * Envelope: { v:3, kid, dir, iv, data, tag }
 *   AES-256-GCM, 12-byte random IV, 16-byte tag.
 *   AAD = "streampe|3|<kid>|<dir>"  (binds header fields to the ciphertext)
 *   plaintext = JSON { type, mid, ts, ...body }
 */

const crypto = require('crypto');

const PROTOCOL_VERSION = 3;
const HKDF_SALT = Buffer.from('streampe/v3', 'utf8');
const DIRS = new Set(['d2s', 's2d']);
const HEX64 = /^[0-9a-f]{64}$/i;

function hkdf(ikm, info) {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, HKDF_SALT, Buffer.from(info, 'utf8'), 32));
}

function toKey(input) {
  if (Buffer.isBuffer(input) && input.length === 32) return input;
  if (typeof input === 'string' && HEX64.test(input)) return Buffer.from(input, 'hex');
  throw new Error('Key must be 32 bytes (Buffer or 64 hex chars)');
}

/** Traffic key derived from a device key or pairing key. */
function deriveEncKey(rootKey) {
  return hkdf(toKey(rootKey), 'enc');
}

/** Pairing key derived from the one-time QR pairing token. */
function derivePairingKey(pairingToken) {
  return hkdf(toKey(pairingToken), 'pair');
}

function aad(kid, dir) {
  return Buffer.from(`streampe|${PROTOCOL_VERSION}|${kid}|${dir}`, 'utf8');
}

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Encrypts a message. `encKey` must already be an HKDF-derived traffic key.
 * Adds a fresh `mid` and `ts` unless supplied (tests may pin them).
 */
function seal(message, encKey, kid, dir, opts = {}) {
  if (!kid || typeof kid !== 'string') throw new Error('kid required');
  if (!DIRS.has(dir)) throw new Error('dir must be d2s or s2d');
  const body = {
    ...message,
    mid: message.mid || randomHex(16),
    ts: message.ts || (opts.now ? opts.now() : Date.now())
  };
  const iv = opts.iv ? Buffer.from(opts.iv, 'hex') : crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', toKey(encKey), iv);
  cipher.setAAD(aad(kid, dir));
  const data = Buffer.concat([cipher.update(JSON.stringify(body), 'utf8'), cipher.final()]);
  return {
    v: PROTOCOL_VERSION,
    kid,
    dir,
    iv: iv.toString('hex'),
    data: data.toString('hex'),
    tag: cipher.getAuthTag().toString('hex')
  };
}

/** Structural check only — does not decrypt. */
function isEnvelope(env) {
  return !!env && typeof env === 'object' &&
    env.v === PROTOCOL_VERSION &&
    typeof env.kid === 'string' && env.kid.length > 0 && env.kid.length <= 96 &&
    DIRS.has(env.dir) &&
    typeof env.iv === 'string' && /^[0-9a-f]{24}$/i.test(env.iv) &&
    typeof env.tag === 'string' && /^[0-9a-f]{32}$/i.test(env.tag) &&
    typeof env.data === 'string' && /^[0-9a-f]*$/i.test(env.data) && env.data.length % 2 === 0;
}

/**
 * Decrypts and authenticates an envelope. Throws on any failure.
 * Returns the parsed plaintext object.
 */
function open(env, encKey) {
  if (!isEnvelope(env)) throw new Error('Not a v3 envelope');
  const decipher = crypto.createDecipheriv('aes-256-gcm', toKey(encKey), Buffer.from(env.iv, 'hex'));
  decipher.setAAD(aad(env.kid, env.dir));
  decipher.setAuthTag(Buffer.from(env.tag, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(env.data, 'hex')), decipher.final()]);
  const msg = JSON.parse(plain.toString('utf8'));
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string' ||
      typeof msg.mid !== 'string' || typeof msg.ts !== 'number') {
    throw new Error('Malformed plaintext');
  }
  return msg;
}

/** Display-only topic fingerprint (never used as a key). */
function deriveTopicHex(seed) {
  return crypto.createHash('sha256').update(toKey(seed)).digest('hex');
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

module.exports = {
  PROTOCOL_VERSION,
  seal,
  open,
  isEnvelope,
  deriveEncKey,
  derivePairingKey,
  deriveTopicHex,
  randomHex,
  timingSafeEqualHex,
  toKey
};
