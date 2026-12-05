/**
 * Acceptance tests for specs/sync-protocol-v3.md (§6).
 * Uses a local ntfy-style mock relay and a minimal /android LAN server.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const P2PManager = require('../p2p/p2p-manager');
const P2PClient = require('../p2p/p2p-client');
const AlertDedupe = require('../p2p/alert-dedupe');
const pc = require('../p2p/p2p-crypto');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); } else { failed++; console.error(`  ❌ ${msg}`); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-v3-'));

// ── Mock relay (ntfy-like) ─────────────────────────────────────────────────
function startMockRelay() {
  const state = { token: 'tok_1', topic: 'topic_1', subs: new Set(), posts: [], rejectAuth: false };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      if (req.url === '/register') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, topic: state.topic, token: state.token }));
      }
      if (state.rejectAuth || req.headers.authorization !== `Bearer ${state.token}`) { res.writeHead(401); return res.end(); }
      state.posts.push(body);
      for (const ws of state.subs) if (ws.readyState === 1) ws.send(JSON.stringify({ event: 'message', message: body }));
      res.writeHead(200); res.end('{}');
    });
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (state.rejectAuth || req.headers.authorization !== `Bearer ${state.token}`) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, ws => { state.subs.add(ws); ws.on('close', () => state.subs.delete(ws)); });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ state, url: `http://127.0.0.1:${server.address().port}`, close: () => { wss.clients.forEach(c => c.terminate()); server.close(); } })));
}

// ── Minimal LAN server exposing /android ───────────────────────────────────
function startLan(manager) {
  const server = http.createServer();
  const wss = new WebSocketServer({ server, path: '/android' });
  wss.on('connection', ws => manager.attachLanSocket(ws));
  return new Promise(r => server.listen(0, '127.0.0.1', () => {
    manager.serverPort = server.address().port;
    r({ endpoint: `http://127.0.0.1:${server.address().port}`, close: () => { wss.clients.forEach(c => c.terminate()); server.close(); } });
  }));
}

function makeManager(dir, relayUrl, payments, extra = {}) {
  return new P2PManager({
    baseDir: dir, serverName: 'Test PC', relayHost: relayUrl, relayEnabled: !!relayUrl,
    helloTimeoutMs: 300, presenceFlushMs: 50,
    onPaymentNotification: n => payments(n),
    ...extra
  });
}

(async () => {
  const relay = await startMockRelay();
  const dir = tmp();
  const seen = new AlertDedupe({ file: path.join(dir, 'processed.json'), flushDelayMs: 10 });
  const delivered = [];
  const onPayment = n => {
    if (seen.has(n.alertId)) return 'duplicate';
    seen.add(n.alertId); delivered.push(n); return 'accepted';
  };
  const mgr = makeManager(dir, relay.url, onPayment);
  await mgr.start();
  const lan = await startLan(mgr);
  // QR endpoints must point at our test LAN server
  mgr.getEndpoints = () => [lan.endpoint];

  try {
    console.log('\n▶ T1: pairing round trip (LAN + relay)');
    const qrA = mgr.getPairingPayload();
    const q = JSON.parse(qrA);
    assert(q.v === 3 && /^[0-9a-f]{64}$/.test(q.ptk) && !('seed' in q), 'QR is v3, carries a one-time token and no long-term secret');
    const phoneA = new P2PClient({ deviceId: 'phone_A', deviceName: 'Phone A' });
    await phoneA.pair(qrA, 'lan');
    assert(phoneA.server && /^[0-9a-f]{64}$/.test(phoneA.server.deviceKey), 'Phone A paired over LAN and got a per-device key');
    const ackA = await phoneA.sendPayment('a-1', { title: 'Payment received', text: 'Rahul paid you ₹100', appName: 'GPay' });
    assert(ackA.status === 'accepted' && delivered.length === 1 && delivered[0].clientDeviceId === 'phone_A', 'LAN payment delivered and ACKed');
    assert(phoneA.outbox.size === 0, 'ACK clears the phone outbox');

    const phoneB = new P2PClient({ deviceId: 'phone_B', deviceName: 'Phone B' });
    await phoneB.pair(mgr.getPairingPayload(), 'relay');
    assert(!!phoneB.server, 'Phone B paired over the relay');
    const ackB = await phoneB.sendPayment('b-1', { title: 'x', text: 'Priya paid you ₹50' }, 'relay');
    assert(ackB.status === 'accepted' && delivered.length === 2, 'Relay payment delivered and ACKed');
    assert(phoneA.server.deviceKey !== phoneB.server.deviceKey, 'Each device has its own key');
    assert(relay.state.posts.every(p => !/Rahul|Priya|paid you/.test(p)), 'Relay never sees plaintext');

    console.log('\n▶ T2: rejection cases');
    const before = delivered.length;
    const ackCount = () => phoneA.received.filter(m => m.type === 'ACK').length;
    let acks = ackCount();
    const fake = { title: 'Hacker', text: 'Hacker paid you ₹5000', sender: 'Hacker', amount: '5000' };
    phoneA.sendRaw(JSON.stringify({ type: 'PAYMENT', alertId: 'x1', notification: fake }), 'lan');
    phoneA.sendRaw({ v: 2, iv: '00'.repeat(12), data: 'aa', tag: '00'.repeat(16) }, 'lan');
    const wrongKey = pc.seal({ type: 'PAYMENT', alertId: 'x2', notification: fake }, pc.deriveEncKey(pc.randomHex(32)), 'phone_A', 'd2s');
    phoneA.sendRaw(wrongKey, 'lan');
    const good = phoneA.seal('PAYMENT', { alertId: 'x3', notification: fake });
    phoneA.sendRaw({ ...good, kid: 'phone_B' }, 'lan');
    phoneA.sendRaw({ ...good, dir: 's2d' }, 'lan');
    await sleep(150);
    assert(delivered.length === before && ackCount() === acks, 'Plaintext, v2, wrong-key, tampered kid and tampered dir are all dropped');

    phoneA.sendRaw(good, 'lan'); await sleep(100);
    assert(delivered.length === before + 1, 'Untampered envelope is accepted');
    phoneA.sendRaw(good, 'lan'); await sleep(100);
    assert(delivered.length === before + 1, 'Replayed envelope (same mid) is dropped');

    const stale = pc.seal({ type: 'PAYMENT', alertId: 'x4', notification: fake, ts: Date.now() - 10 * 60 * 1000 }, phoneA.encKey, 'phone_A', 'd2s');
    phoneA.sendRaw(stale, 'lan'); await sleep(100);
    assert(delivered.length === before + 1, 'Stale timestamp (>5 min) is dropped');

    // Reused pairing token
    const qrC = mgr.getPairingPayload();
    const phoneC = new P2PClient({ deviceId: 'phone_C' });
    await phoneC.pair(qrC, 'lan');
    const phoneC2 = new P2PClient({ deviceId: 'phone_C2', ackTimeoutMs: 300 });
    let reuseFailed = false;
    try { await phoneC2.pair(qrC, 'lan'); } catch (_) { reuseFailed = true; }
    assert(reuseFailed && !mgr.devices.has('phone_C2'), 'Pairing token cannot be reused');
    await phoneC2.close();

    // Expired pairing token
    const realNow = mgr.now;
    const qrE = mgr.getPairingPayload();
    mgr.now = () => realNow() + 11 * 60 * 1000;
    const phoneE = new P2PClient({ deviceId: 'phone_E', ackTimeoutMs: 300, now: () => realNow() + 11 * 60 * 1000 });
    let expFailed = false;
    try { await phoneE.pair(JSON.stringify({ ...JSON.parse(qrE), exp: Infinity }), 'lan'); } catch (_) { expFailed = true; }
    mgr.now = realNow;
    assert(expFailed && !mgr.devices.has('phone_E'), 'Expired pairing token is rejected');
    await phoneE.close();

    console.log('\n▶ T3: per-device revocation');
    await phoneB.connectRelay().catch(() => { });
    const oldKeyA = phoneA.encKey;
    mgr.revokeDevice('phone_A');
    await sleep(150);
    assert(phoneA.revoked === 'DEVICE_REMOVED_BY_HOST', 'Revoked phone receives an encrypted REVOKED');
    const d0 = delivered.length;
    const lateA = pc.seal({ type: 'PAYMENT', alertId: 'a-late', notification: fake }, oldKeyA, 'phone_A', 'd2s');
    await phoneB.sendRaw(lateA, 'relay'); await sleep(150);
    assert(delivered.length === d0, 'Revoked phone can no longer send');
    const ackB2 = await phoneB.sendPayment('b-2', { title: 'x', text: 'Amit paid you ₹10' }, 'relay');
    assert(ackB2.status === 'accepted', 'Other phone keeps working after revoke');

    console.log('\n▶ T4: alertId dedupe (incl. restart)');
    const dup = await phoneB.sendPayment('b-2', { title: 'x', text: 'Amit paid you ₹10' }, 'relay');
    assert(dup.status === 'duplicate', 'Duplicate alertId is ACKed as duplicate');
    seen.flush();
    const seen2 = new AlertDedupe({ file: path.join(dir, 'processed.json') });
    assert(seen2.has('b-2') && seen2.has('a-1'), 'Processed alertIds survive a restart');

    console.log('\n▶ T5: unauthenticated LAN socket is closed');
    const code = await new Promise(resolve => {
      const ws = new WebSocket(`${lan.endpoint.replace('http', 'ws')}/android`);
      ws.on('close', c => resolve(c));
      ws.on('open', () => ws.send(JSON.stringify({ type: 'IDENT', clientDeviceId: 'x' })));
    });
    assert(code === 4401, 'Closed with 4401 after hello timeout');

    console.log('\n▶ T6: key-file recovery');
    await mgr.stop();
    const file = mgr.pairedClientsFile;
    fs.writeFileSync(file, '{ truncated');
    const mgr2 = makeManager(dir, null, onPayment);
    assert(mgr2.devices.has('phone_B'), 'Corrupt paired-clients.json recovered from .bak');
    assert(fs.readdirSync(path.dirname(file)).some(f => f.startsWith('paired-clients.json.corrupt-')), 'Corrupt file quarantined, not deleted');
    if (process.platform !== 'win32') {
      assert((fs.statSync(file).mode & 0o777) === 0o600, 'Key file is owner-only (0600)');
    }
    assert(mgr2.serverId === mgr.serverId, 'Server identity persisted');

    console.log('\n▶ T7: relay 401 → re-register');
    const mgr3 = makeManager(tmp(), relay.url, onPayment);
    await mgr3._ensureRelayRegistration();
    relay.state.token = 'tok_2';
    mgr3._relayPost('{}'); await sleep(150);
    assert(mgr3.relayToken === null, 'Credentials cleared on 401');
    await mgr3._ensureRelayRegistration();
    assert(mgr3.relayToken === 'tok_2', 'Re-registered with fresh token');

    console.log('\n▶ T8: test vectors');
    const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'p2p', 'test-vectors.json'), 'utf8'));
    for (const v of vectors.cases) {
      const key = v.pairingToken ? pc.deriveEncKey(pc.derivePairingKey(v.pairingToken)) : pc.deriveEncKey(v.deviceKey);
      assert(pc.deriveEncKey(v.deviceKey || pc.derivePairingKey(v.pairingToken)).toString('hex') === v.encKey, `${v.name}: encKey derivation matches`);
      const sealed = pc.seal(v.plaintext, key, v.envelope.kid, v.envelope.dir, { iv: v.envelope.iv });
      assert(JSON.stringify(sealed) === JSON.stringify(v.envelope), `${v.name}: seal is deterministic with pinned iv`);
      assert(JSON.stringify(pc.open(v.envelope, key)) === JSON.stringify(v.plaintext), `${v.name}: opens to expected plaintext`);
    }

    await Promise.all([phoneA.close(), phoneB.close(), phoneC.close()]);
    await mgr2.stop(); await mgr3.stop();
  } catch (e) {
    failed++; console.error('  💥', e.stack || e.message);
  } finally {
    await mgr.stop();
    lan.close(); relay.close();
  }

  console.log(`\nSync protocol v3: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
