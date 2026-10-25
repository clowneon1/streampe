/**
 * StreamPe - Zero-Knowledge AES-256-GCM Cryptographic Engine
 *
 * Provides authenticated, end-to-end encryption for peer-to-peer and relay
 * communications between StreamPe PC Server and Mobile Companion apps.
 */

const crypto = require('crypto');

/**
 * Normalizes a hex or string key into a 32-byte Buffer.
 * If key is already a 64-char hex string, parses it.
 * If key is arbitrary string, hashes it with SHA-256 to guarantee 32 bytes.
 */
function toKeyBuffer(keyInput) {
  if (Buffer.isBuffer(keyInput)) {
    if (keyInput.length === 32) return keyInput;
    return crypto.createHash('sha256').update(keyInput).digest();
  }
  if (typeof keyInput === 'string') {
    const trimmed = keyInput.trim();
    if (trimmed.length === 64 && /^[0-9a-fA-F]+$/.test(trimmed)) {
      return Buffer.from(trimmed, 'hex');
    }
    return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
  }
  throw new Error('Invalid key format. Expected 32-byte Buffer or hex string.');
}

/**
 * Encrypts a UTF-8 string or JSON payload using AES-256-GCM.
 *
 * @param {string|object} plaintext - The message or object to encrypt.
 * @param {string|Buffer} keyInput - The 32-byte secret key (hex or Buffer).
 * @param {object} [metadata] - Optional additional metadata fields to include in envelope.
 * @returns {object} Encrypted envelope with { v: 2, iv, data, tag, timestamp, ...metadata }
 */
function encrypt(plaintext, keyInput, metadata = {}) {
  const key = toKeyBuffer(keyInput);
  const textToEncrypt = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);
  
  // Standard 12-byte (96-bit) IV for AES-GCM
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const ciphertextBuffer = Buffer.concat([
    cipher.update(textToEncrypt, 'utf8'),
    cipher.final()
  ]);

  const authTag = cipher.getAuthTag();

  return {
    v: 2,
    iv: iv.toString('hex'),
    data: ciphertextBuffer.toString('hex'),
    tag: authTag.toString('hex'),
    timestamp: Date.now(),
    ...metadata
  };
}

/**
 * Decrypts an AES-256-GCM envelope and verifies its authentication tag.
 *
 * @param {object|string} envelope - The encrypted envelope { iv, data, tag }.
 * @param {string|Buffer} keyInput - The 32-byte secret key (hex or Buffer).
 * @returns {string} The decrypted UTF-8 plaintext string.
 * @throws {Error} If authentication fails or envelope format is invalid.
 */
function decrypt(envelope, keyInput) {
  const env = typeof envelope === 'string' ? JSON.parse(envelope) : envelope;

  if (!env || typeof env !== 'object') {
    throw new Error('Invalid envelope: must be an object or JSON string');
  }

  const { iv, data, tag } = env;
  if (!iv || !data || !tag) {
    throw new Error('Invalid envelope structure: missing iv, data, or tag');
  }

  const key = toKeyBuffer(keyInput);
  const ivBuf = Buffer.from(iv, 'hex');
  const dataBuf = Buffer.from(data, 'hex');
  const tagBuf = Buffer.from(tag, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, ivBuf);
  decipher.setAuthTag(tagBuf);

  const decryptedBuffer = Buffer.concat([
    decipher.update(dataBuf),
    decipher.final()
  ]);

  return decryptedBuffer.toString('utf8');
}

/**
 * Helper to compute the one-way SHA-256 channel topic from the secret seed.
 */
function deriveTopicHex(seedInput) {
  const key = toKeyBuffer(seedInput);
  return crypto.createHash('sha256').update(key).digest('hex');
}

module.exports = {
  encrypt,
  decrypt,
  toKeyBuffer,
  deriveTopicHex
};
