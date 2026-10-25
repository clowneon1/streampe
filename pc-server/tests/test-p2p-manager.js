/**
 * StreamPe - Zero-Knowledge Dual-Route P2P Manager Test Suite
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const P2PManager = require('../p2p/p2p-manager');
const p2pCrypto = require('../p2p/p2p-crypto');

console.log('🧪 Starting StreamPe Zero-Knowledge P2P Manager Test Suite...\n');

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    testsPassed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    testsFailed++;
  }
}

const testTempDir = path.join(os.tmpdir(), `streampe-p2p-test-${Date.now()}`);
fs.mkdirSync(testTempDir, { recursive: true });

(async () => {
  try {
    // ── TEST 1: Identity & Topic Generation ─────────────────────────────
    console.log('--- Test 1: Identity & SHA-256 Topic Generation ---');
    const manager = new P2PManager({ baseDir: testTempDir, serverName: 'Test Stream PC' });

    assert(typeof manager.serverId === 'string' && manager.serverId.startsWith('srv_'), 'Generates valid serverId prefix');
    assert(typeof manager.serverSeed === 'string' && manager.serverSeed.length === 64, 'Generates 32-byte (64 hex char) serverSeed');
    assert(typeof manager.topicHex === 'string' && manager.topicHex.length === 64, 'Computes 32-byte SHA-256 topicHex');
    assert(Buffer.isBuffer(manager.topicBuffer), 'Produces Buffer topicBuffer for channel lookup');

    const expectedHash = crypto.createHash('sha256').update(manager.serverSeed).digest('hex');
    assert(manager.topicHex === expectedHash, 'Topic is cryptographically derived from serverSeed SHA-256');

    // ── TEST 2: AES-256-GCM Zero-Knowledge Encryption ───────────────────
    console.log('\n--- Test 2: AES-256-GCM Authenticated Encryption & Anti-Tamper ---');
    const testSecret = {
      type: 'PAYMENT_NOTIFICATION',
      sender: 'Karan Sharma',
      amount: '₹2,500.00',
      note: 'GG on the stream!'
    };

    const encryptedEnvelope = p2pCrypto.encrypt(testSecret, manager.serverSeed);
    assert(encryptedEnvelope.v === 2, 'Produces schema version 2 envelope');
    assert(typeof encryptedEnvelope.iv === 'string' && encryptedEnvelope.iv.length === 24, 'Generates 12-byte (24 hex char) random IV');
    assert(typeof encryptedEnvelope.tag === 'string' && encryptedEnvelope.tag.length === 32, 'Generates 16-byte (32 hex char) auth tag');
    assert(typeof encryptedEnvelope.data === 'string' && encryptedEnvelope.data.length > 0, 'Produces ciphertext data');

    const decryptedStr = p2pCrypto.decrypt(encryptedEnvelope, manager.serverSeed);
    const decryptedObj = JSON.parse(decryptedStr);
    assert(decryptedObj.sender === testSecret.sender && decryptedObj.amount === testSecret.amount, 'Accurately decrypts original payment details');

    // Tampering test: altering 1 character in ciphertext must trigger tag verification failure
    let tamperedFailed = false;
    try {
      const tamperedData = encryptedEnvelope.data.substring(0, 4) + 'ff' + encryptedEnvelope.data.substring(6);
      p2pCrypto.decrypt({ ...encryptedEnvelope, data: tamperedData }, manager.serverSeed);
    } catch (_) {
      tamperedFailed = true;
    }
    assert(tamperedFailed === true, 'Rejects tampered ciphertext with authentication error');

    // ── TEST 3: QR Code Generation ──────────────────────────────────────
    console.log('\n--- Test 3: QR Code Payload & Rendering ---');
    const payloadStr = manager.getPairingPayload();
    const payload = JSON.parse(payloadStr);

    assert(payload.v === 1 || payload.v === 2, 'QR payload contains valid schema version');
    assert(payload.sid === manager.serverId, 'QR payload contains matching serverId');
    assert(payload.seed === manager.serverSeed, 'QR payload contains matching serverSeed');
    assert(payload.topic === manager.topicHex, 'QR payload contains matching topicHex');

    const qrDataUrl = await manager.getPairingQRCode('dataurl');
    assert(typeof qrDataUrl === 'string' && qrDataUrl.startsWith('data:image/png;base64,'), 'Renders base64 PNG data URL for visual QR display');

    const qrSvg = await manager.getPairingQRCode('svg');
    assert(typeof qrSvg === 'string' && qrSvg.includes('<svg'), 'Renders SVG markup for scalable QR display');

    // ── TEST 4: Paired Devices Registry & Revocation ────────────────────
    console.log('\n--- Test 4: Paired Devices Registry & Targeted Revocation ---');
    assert(manager.getPairedDevices().length === 0, 'Starts with empty paired devices registry');

    const now = Date.now();
    manager.recordDeviceActivity('streampe_phone_01', 'OnePlus 11 (Rahul)');
    manager.recordDeviceActivity('streampe_phone_02', 'Samsung Galaxy S23 (Priya)');

    const devices = manager.getPairedDevices();
    assert(devices.length === 2, 'Retrieves 2 registered paired devices');
    assert(devices[0].name === 'OnePlus 11 (Rahul)', 'Device 1 name preserved');
    assert(devices[1].name === 'Samsung Galaxy S23 (Priya)', 'Device 2 name preserved');

    // Revoke device 1
    const revoked = manager.revokeDevice('streampe_phone_01');
    assert(revoked === true, 'Revoke returns true for existing device');
    assert(manager.getPairedDevices().length === 1, 'Registry contains exactly 1 device after revocation');
    assert(manager.getPairedDevices()[0].id === 'streampe_phone_02', 'Targeted device removed while other devices remain intact');

    // ── TEST 5: Topic & Key Rotation (Manual Reset) ─────────────────────
    console.log('\n--- Test 5: Topic & Key Rotation (Manual Reset) ---');
    const oldSeed = manager.serverSeed;
    const oldTopic = manager.topicHex;

    const resetResult = await manager.resetTopic();
    assert(manager.serverSeed !== oldSeed, 'Generates fresh serverSeed upon topic reset');
    assert(manager.topicHex !== oldTopic, 'Generates fresh topic upon topic reset');
    assert(resetResult.topicHex === manager.topicHex, 'Returns updated topic in reset response');
    assert(typeof resetResult.qrDataUrl === 'string', 'Returns fresh QR code with new credentials');
    assert(manager.getPairedDevices().length === 0, 'Cleans out paired devices registry upon key reset');

    // ── TEST 6: Persistence Across Restarts ─────────────────────────────
    console.log('\n--- Test 6: Persistence Across Engine Restarts ---');
    manager.recordDeviceActivity('persist_phone_01', 'Test Persistent Phone');
    const manager2 = new P2PManager({ baseDir: testTempDir });
    assert(manager2.serverId === manager.serverId, 'Restores persistent serverId from disk');
    assert(manager2.serverSeed === manager.serverSeed, 'Restores persistent serverSeed from disk');
    assert(manager2.topicHex === manager.topicHex, 'Restores persistent topicHex from disk');
    assert(manager2.getPairedDevices().length === 1, 'Restores persistent paired clients registry');

    console.log(`\n========================================`);
    console.log(`📊 P2P Manager Test Summary: ${testsPassed} passed, ${testsFailed} failed`);
    console.log(`========================================\n`);

    if (testsFailed > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error('💥 Test suite encountered fatal error:', err);
    process.exit(1);
  } finally {
    try {
      fs.rmSync(testTempDir, { recursive: true, force: true });
    } catch (_) {}
  }
})();
