/**
 * StreamPe - Hyperswarm DHT P2P Manager Test Suite
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const P2PManager = require('../p2p/p2p-manager');

console.log('🧪 Starting StreamPe Hyperswarm P2P Manager Test Suite...\n');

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
    assert(Buffer.isBuffer(manager.topicBuffer), 'Produces Buffer topicBuffer for Hyperswarm');

    const expectedHash = crypto.createHash('sha256').update(manager.serverSeed).digest('hex');
    assert(manager.topicHex === expectedHash, 'Topic is cryptographically derived from serverSeed SHA-256');

    // ── TEST 2: QR Code Generation ──────────────────────────────────────
    console.log('\n--- Test 2: QR Code Payload & Rendering ---');
    const payloadStr = manager.getPairingPayload();
    const payload = JSON.parse(payloadStr);

    assert(payload.v === 1, 'QR payload contains schema version 1');
    assert(payload.sid === manager.serverId, 'QR payload contains matching serverId');
    assert(payload.seed === manager.serverSeed, 'QR payload contains matching serverSeed');
    assert(payload.topic === manager.topicHex, 'QR payload contains matching topicHex');

    const qrDataUrl = await manager.getPairingQRCode('dataurl');
    assert(typeof qrDataUrl === 'string' && qrDataUrl.startsWith('data:image/png;base64,'), 'Renders base64 PNG data URL for visual QR display');

    const qrSvg = await manager.getPairingQRCode('svg');
    assert(typeof qrSvg === 'string' && qrSvg.includes('<svg'), 'Renders SVG markup for scalable QR display');

    // ── TEST 3: Paired Devices Registry & Revocation ────────────────────
    console.log('\n--- Test 3: Paired Devices Registry & Targeted Revocation ---');
    assert(manager.getPairedDevices().length === 0, 'Starts with empty paired devices registry');

    // Simulate pairing device A & device B
    const now = Date.now();
    manager.pairedClients.push({
      id: 'dev_phone_01',
      name: 'OnePlus 11 (Rahul)',
      pairedAt: now - 5000,
      lastSeen: now,
      online: false
    });
    manager.pairedClients.push({
      id: 'dev_phone_02',
      name: 'Samsung Galaxy S23 (Priya)',
      pairedAt: now - 3000,
      lastSeen: now,
      online: false
    });
    manager._savePairedClients();

    const devices = manager.getPairedDevices();
    assert(devices.length === 2, 'Retrieves 2 registered paired devices');
    assert(devices[0].name === 'OnePlus 11 (Rahul)', 'Device 1 name preserved');
    assert(devices[1].name === 'Samsung Galaxy S23 (Priya)', 'Device 2 name preserved');

    // Revoke device 1
    const revoked = manager.revokeDevice('dev_phone_01');
    assert(revoked === true, 'Revoke returns true for existing device');
    assert(manager.getPairedDevices().length === 1, 'Registry contains exactly 1 device after revocation');
    assert(manager.getPairedDevices()[0].id === 'dev_phone_02', 'Targeted device removed while other devices remain intact');

    // ── TEST 4: Topic & Key Rotation (Manual Reset) ─────────────────────
    console.log('\n--- Test 4: Topic & Key Rotation (Manual Reset) ---');
    const oldSeed = manager.serverSeed;
    const oldTopic = manager.topicHex;

    const resetResult = await manager.resetTopic();
    assert(manager.serverSeed !== oldSeed, 'Generates fresh serverSeed upon topic reset');
    assert(manager.topicHex !== oldTopic, 'Generates fresh DHT topic upon topic reset');
    assert(resetResult.topicHex === manager.topicHex, 'Returns updated topic in reset response');
    assert(typeof resetResult.qrDataUrl === 'string', 'Returns fresh QR code with new credentials');

    // ── TEST 5: Persistence Across Restarts ─────────────────────────────
    console.log('\n--- Test 5: Persistence Across Engine Restarts ---');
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
