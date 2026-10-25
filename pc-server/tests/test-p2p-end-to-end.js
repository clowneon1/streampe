/**
 * StreamPe - Zero-Knowledge Dual-Route P2P End-to-End Test Suite
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const P2PManager = require('../p2p/p2p-manager');
const P2PClient = require('../p2p/p2p-client');
const p2pCrypto = require('../p2p/p2p-crypto');

console.log('🧪 Starting StreamPe Zero-Knowledge P2P End-to-End Test Suite...\n');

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

const serverTempDir = path.join(os.tmpdir(), `streampe-p2p-server-${Date.now()}`);
const clientTempDir = path.join(os.tmpdir(), `streampe-p2p-client-${Date.now()}`);
const clientStorageFile = path.join(clientTempDir, 'client-registry.json');

fs.mkdirSync(serverTempDir, { recursive: true });
fs.mkdirSync(clientTempDir, { recursive: true });

(async () => {
  let server = null;
  let client = null;

  try {
    // ── TEST 1: Initialize Server & Client ──────────────────────────────
    console.log('--- Test 1: P2P Initialization & QR Optical Key Exchange ---');
    let paymentReceived = null;

    server = new P2PManager({
      baseDir: serverTempDir,
      serverName: 'Stream Studio PC',
      onPaymentNotification: (notif) => {
        paymentReceived = notif;
      }
    });

    client = new P2PClient({
      storagePath: clientStorageFile,
      deviceName: 'OnePlus 11 Companion'
    });

    // Obtain QR payload from server and pair on client
    const qrPayload = server.getPairingPayload();
    const pairRes = client.pairFromQr(qrPayload);

    assert(pairRes.ok === true, 'Client successfully parses and registers server QR payload');
    assert(client.servers.length === 1, 'Client registry contains exactly 1 paired server');
    assert(client.servers[0].serverId === server.serverId, 'Paired serverId matches server instance');
    assert(client.servers[0].serverSeed === server.serverSeed, 'Private 256-bit AES key successfully established via QR optical scan');

    // ── TEST 2: Start Engines & Direct Cryptographic Dispatch ───────────
    console.log('\n--- Test 2: Dual-Route Engine Startup & Cryptographic Dispatch ---');
    await server.start();
    await client.start();

    // Verify server registered running state
    assert(server.running === true, 'Server engine successfully initialized Dual-Route mode');
    assert(typeof server.topicHex === 'string' && server.topicHex.length === 64, 'Server active on SHA-256 topic');

    // Simulate direct dispatch from client to server via encrypted envelope
    const rawPayment = {
      appName: 'PhonePe',
      sender: 'Suresh Raina',
      amount: '₹1,500.00',
      text: 'Suresh Raina has sent Rs. 1500.00',
      clientDeviceId: client.deviceId,
      clientDeviceName: client.deviceName,
      timestamp: Date.now()
    };

    const encryptedEnvelope = p2pCrypto.encrypt(rawPayment, server.serverSeed, {
      senderId: client.deviceId
    });

    // Feed through server's message handler
    server._handleRelayMessage(encryptedEnvelope);

    assert(paymentReceived !== null, 'Server received and decrypted payment notification');
    assert(paymentReceived && paymentReceived.sender === 'Suresh Raina', 'Payment sender verified: Suresh Raina');
    assert(paymentReceived && paymentReceived.amount === '₹1,500.00', 'Payment amount verified: ₹1,500.00');

    // Verify client registration in server devices table
    const pairedList = server.getPairedDevices();
    assert(pairedList.length === 1, 'Server registers client in paired devices table');
    assert(pairedList[0].id === client.deviceId, 'Client deviceId recorded in paired registry');

    // ── TEST 3: Anti-Tamper & Bad Key Rejection ─────────────────────────
    console.log('\n--- Test 3: Anti-Tamper & Unauthorized Sender Rejection ---');
    let badPaymentReceived = false;
    server.onPaymentNotification = () => { badPaymentReceived = true; };

    // Attempt decrypting with a fake seed
    const fakeSeed = crypto.randomBytes(32).toString('hex');
    const unauthorizedEnvelope = p2pCrypto.encrypt({
      sender: 'Hacker',
      amount: '₹99,999.00'
    }, fakeSeed);

    server._handleRelayMessage(unauthorizedEnvelope);
    assert(badPaymentReceived === false, 'Server rejected unauthorized packet encrypted with invalid seed');

    // ── TEST 4: Targeted Revocation & Access Termination ────────────────
    console.log('\n--- Test 4: Targeted Revocation & Immediate Teardown ---');
    const clientId = client.deviceId;
    const revoked = server.revokeDevice(clientId);

    assert(revoked === true, 'Server successfully executed targeted revocation');
    assert(server.isDeviceRevoked(clientId) === true, 'Device ID recorded in revoked clients list');
    assert(server.getPairedDevices().length === 0, 'Server paired devices registry cleared of revoked device');

    // Attempt sending after revocation
    let blockedReceived = false;
    server.onPaymentNotification = () => { blockedReceived = true; };

    const postRevokeEnvelope = p2pCrypto.encrypt({
      sender: 'Suresh Raina',
      amount: '₹500.00',
      clientDeviceId: clientId
    }, server.serverSeed, { senderId: clientId });

    server._handleRelayMessage(postRevokeEnvelope);
    assert(blockedReceived === false, 'Server strictly drops any subsequent packets from revoked device');

    console.log(`\n========================================`);
    console.log(`📊 P2P E2E Test Summary: ${testsPassed} passed, ${testsFailed} failed`);
    console.log(`========================================\n`);

    if (testsFailed > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error('💥 End-to-End test suite encountered fatal error:', err);
    process.exit(1);
  } finally {
    if (client) await client.stop().catch(() => {});
    if (server) await server.stop().catch(() => {});
    try {
      fs.rmSync(serverTempDir, { recursive: true, force: true });
      fs.rmSync(clientTempDir, { recursive: true, force: true });
    } catch (_) {}
  }
})();
