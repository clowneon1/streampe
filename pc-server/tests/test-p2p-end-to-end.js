/**
 * StreamPe - Hyperswarm P2P End-to-End Handshake, Streaming & Revocation Test Suite
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const P2PManager = require('../p2p/p2p-manager');
const P2PClient = require('../p2p/p2p-client');

console.log('🧪 Starting StreamPe Hyperswarm P2P End-to-End Test Suite...\n');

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
    console.log('--- Test 1: P2P Swarm Initialization & QR Pairing ---');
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

    // ── TEST 2: Start Swarms & Establish P2P Connection ─────────────────
    console.log('\n--- Test 2: Hyperswarm DHT Connection & Cryptographic Handshake ---');
    await server.start();
    await client.start();

    // Allow up to 10 seconds for DHT peer discovery and handshake
    let connected = false;
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500));
      if (client.connections.size > 0 && server.activeSockets.size > 0) {
        connected = true;
        break;
      }
    }

    assert(connected === true, 'Client and Server successfully discover and establish P2P connection');
    assert(server.getPairedDevices().length === 1, 'Server registers client in paired devices table');
    assert(server.getPairedDevices()[0].online === true, 'Server detects client as online');
    assert(client.getPairedServers()[0].connected === true, 'Client detects server as connected');

    // ── TEST 3: Notification Streaming over Duplex P2P Socket ───────────
    console.log('\n--- Test 3: Notification Streaming over P2P Socket ---');
    const sentCount = client.sendPayment({
      appName: 'PhonePe',
      sender: 'Suresh Raina',
      amount: '₹1,500.00',
      text: 'Suresh Raina has sent Rs. 1500.00'
    });

    assert(sentCount === 1, 'Client successfully transmitted payment over active P2P duplex stream');

    // Wait for server to receive
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 200));
      if (paymentReceived) break;
    }

    assert(paymentReceived !== null, 'Server received payment notification over P2P stream');
    assert(paymentReceived && paymentReceived.sender === 'Suresh Raina', 'Payment sender verified: Suresh Raina');
    assert(paymentReceived && paymentReceived.amount === '₹1,500.00', 'Payment amount verified: ₹1,500.00');

    // ── TEST 4: Targeted Revocation & Socket Teardown ────────────────────
    console.log('\n--- Test 4: Targeted Revocation & Immediate Teardown ---');
    const clientId = client.deviceId;
    const revoked = server.revokeDevice(clientId);

    assert(revoked === true, 'Server successfully executed targeted revocation');
    assert(server.getPairedDevices().length === 0, 'Server paired devices registry cleared');

    // Wait for socket teardown
    await new Promise(r => setTimeout(r, 500));
    assert(server.activeSockets.size === 0, 'Server terminated active socket for revoked client');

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
