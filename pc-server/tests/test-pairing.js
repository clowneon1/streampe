// Phone pairing (audit findings N4, AN4, A5): the pairing rules on their own,
// then the real server refusing payments from anything that is not paired.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const WebSocket = require('ws');
const pairing = require('../pairing');

const SERVER_DIR = path.join(__dirname, '..');
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const nonce = () => crypto.randomBytes(18).toString('base64url');
const newPhoneId = () => crypto.randomUUID();

function unitTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-pairing-'));
  const file = path.join(dir, 'pairing.json');
  let clock = 1_000_000;
  const make = () => pairing.createPairing({ file, write: (f, t) => fs.writeFileSync(f, t), now: () => clock, serverName: 'Test PC' });

  console.log('Proofs');
  // The same vector is checked by the phone app's PairingTest.kt.
  ok(pairing.proof('k'.repeat(43), 'phone', 'server-id-0001', 'phone-id-0001', 'client-nonce-000001', 'server-nonce-000001') === '3cfe595923c3ea0d24ccaf69acbc4f7e237ad193aba2af9c1dc940e8a905064a'
    && pairing.proof('k'.repeat(43), 'server', 'server-id-0001', 'phone-id-0001', 'client-nonce-000001', 'server-nonce-000001') === '9b57df41e0a1fc77512b73ec33579fe3e98b2e8bbb12fdcb62e697876c0a5784',
  'a proof is HMAC-SHA256 over role, server, phone and both nonces (fixed vector)');
  ok(pairing.proof('key-a'.repeat(8), 'phone', 's', 'p', 'c', 'n') !== pairing.proof('key-a'.repeat(8), 'server', 's', 'p', 'c', 'n'),
    'a server proof cannot be replayed as a phone proof');

  console.log('First phone, later phones');
  let store = make();
  ok(/^[0-9a-f-]{36}$/.test(store.serverId) && fs.existsSync(file), 'the PC gets a lasting id on first run');
  ok(store.hello({ type: 'ping' }).action === 'reject' && store.hello({ type: 'hello', phoneId: 'x', clientNonce: nonce() }).action === 'reject',
    'a malformed hello is refused');

  const phoneA = newPhoneId();
  const first = store.hello({ type: 'hello', phoneId: phoneA, phoneName: 'Pixel <b>8</b>', clientNonce: nonce() }, '192.168.1.20');
  ok(first.action === 'paired' && first.reply.type === 'paired' && first.reply.key.length >= 32 && first.reply.serverId === store.serverId,
    'the first phone is paired automatically and given a key');
  ok(store.summary().phones[0].name === 'Pixel b8/b' && !JSON.stringify(store.summary()).includes(first.reply.key),
    'the phone list has a cleaned name and never the key');

  const phoneB = newPhoneId();
  const second = store.hello({ type: 'hello', phoneId: phoneB, phoneName: 'Other phone', clientNonce: nonce() }, '192.168.1.66');
  ok(second.action === 'pending' && second.reply.type === 'pairing_pending' && !second.reply.key, 'a second phone has to wait and gets no key');
  ok(store.summary().pending.length === 1 && store.summary().pending[0].ip === '192.168.1.66' && !store.isPaired(phoneB), 'it is listed as waiting');

  console.log('Challenge and proof');
  const clientNonce = nonce();
  const challenge = store.hello({ type: 'hello', phoneId: phoneA, clientNonce });
  ok(challenge.action === 'challenge' && !challenge.reply.key, 'a known phone is challenged, not handed the key again');
  ok(challenge.reply.serverProof === pairing.proof(first.reply.key, 'server', store.serverId, phoneA, clientNonce, challenge.serverNonce),
    'the PC proves it holds the key, so the phone can tell it from another device');
  const goodProof = pairing.proof(first.reply.key, 'phone', store.serverId, phoneA, clientNonce, challenge.serverNonce);
  ok(store.verify(phoneA, clientNonce, challenge.serverNonce, goodProof), 'the right proof is accepted');
  ok(!store.verify(phoneA, clientNonce, challenge.serverNonce, pairing.proof('wrong-key'.repeat(5), 'phone', store.serverId, phoneA, clientNonce, challenge.serverNonce)),
    'a proof made with another key is refused');
  ok(!store.verify(phoneA, clientNonce, nonce(), goodProof), 'a proof for an earlier challenge is refused');
  ok(!store.verify(phoneB, clientNonce, challenge.serverNonce, goodProof) && !store.verify(phoneA, clientNonce, '', goodProof), 'an unpaired phone or a missing challenge is refused');

  console.log('Allow, deny, remove');
  ok(store.approve(newPhoneId()) === null, 'a phone that never asked cannot be allowed');
  const approved = store.approve(phoneB);
  ok(approved && approved.type === 'paired' && store.isPaired(phoneB) && store.summary().pending.length === 0, 'allowing a waiting phone pairs it');

  const phoneC = newPhoneId();
  store.hello({ type: 'hello', phoneId: phoneC, clientNonce: nonce() });
  ok(store.deny(phoneC) && !store.isPaired(phoneC) && store.summary().pending.length === 0, 'denying a waiting phone drops the request');

  store.hello({ type: 'hello', phoneId: phoneC, clientNonce: nonce() });
  clock += pairing.PENDING_TTL_MS + 1;
  ok(store.summary().pending.length === 0 && store.approve(phoneC) === null, 'a request that was never answered expires');

  for (let i = 0; i < pairing.MAX_PENDING; i++) store.hello({ type: 'hello', phoneId: newPhoneId(), clientNonce: nonce() });
  ok(store.hello({ type: 'hello', phoneId: newPhoneId(), clientNonce: nonce() }).action === 'reject', 'the waiting list is capped');

  ok(store.remove(phoneB) && !store.isPaired(phoneB) && !store.remove(phoneB), 'a paired phone can be removed, once');

  console.log('Saved across restarts');
  const serverId = store.serverId;
  store = make();
  ok(store.serverId === serverId && store.isPaired(phoneA) && !store.isPaired(phoneB), 'the id and the paired phones survive a restart');
  const again = store.hello({ type: 'hello', phoneId: phoneA, clientNonce });
  ok(store.verify(phoneA, clientNonce, again.serverNonce, pairing.proof(first.reply.key, 'phone', serverId, phoneA, clientNonce, again.serverNonce)),
    'the phone can prove itself again with the same key');
  fs.writeFileSync(file, '{ not json');
  ok(make().summary().phones.length === 0, 'a damaged pairing file starts fresh instead of crashing');

  fs.rmSync(dir, { recursive: true, force: true });
}

// ── Real server ──────────────────────────────────────────────────────

function startServer(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SERVER_DIR, 'server.js')], {
      cwd: SERVER_DIR,
      env: { ...process.env, STREAMPE_TEST_MODE: '1', STREAMPE_DATA_DIR: dataDir, PORT: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`server did not start:\n${output}`)); }, 30000);
    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(/\[INSTANCE_AUTH\] PORT=(\d+)/);
      if (match) { clearTimeout(timer); resolve({ child, port: Number(match[1]), line: output.split(/\r?\n/).find(l => l.includes('[INSTANCE_AUTH]')) }); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${output}`)); });
  });
}

function api(port, method, urlPath, json) {
  return new Promise((resolve, reject) => {
    const body = json ? JSON.stringify(json) : null;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {} }, (res) => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => { let parsed = null; try { parsed = JSON.parse(data); } catch (_) { } resolve({ status: res.statusCode, data: parsed }); });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// A socket that records every JSON message and lets a test wait for one.
function connect(port, urlPath, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${urlPath}`, { headers });
    const seen = [];
    const waiters = [];
    ws.on('message', (data) => {
      let message; try { message = JSON.parse(data.toString()); } catch (_) { return; }
      seen.push(message);
      for (const waiter of [...waiters]) {
        if (waiter.match(message)) { waiters.splice(waiters.indexOf(waiter), 1); clearTimeout(waiter.timer); waiter.resolve(message); }
      }
    });
    ws.next = (type, ms = 3000) => new Promise((res) => {
      const found = seen.find(m => m.type === type && !m.__taken);
      if (found) { found.__taken = true; return res(found); }
      const waiter = { match: m => m.type === type && !m.__taken && (m.__taken = true), resolve: res };
      waiter.timer = setTimeout(() => { waiters.splice(waiters.indexOf(waiter), 1); res(null); }, ms);
      waiters.push(waiter);
    });
    ws.seen = seen;
    ws.sendJson = (message) => ws.send(JSON.stringify(message));
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

const payment = (sender) => ({
  alertId: crypto.randomUUID(), source: 'notification', simulated: false, packageName: 'com.phonepe.app', appName: 'PhonePe',
  title: 'PhonePe', text: `${sender} has sent Rs. 25.00 to your bank account`, bigText: `${sender} has sent Rs. 25.00 to your bank account`, timestamp: Date.now()
});

async function serverTests() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-pairing-server-'));
  const { child, port, line } = await startServer(dataDir);
  try {
    console.log('The session token is gone (A5)');
    ok(/\[INSTANCE_AUTH\] PORT=\d+\s*$/.test(line), 'the startup line carries the port and no token');
    const serverJs = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    const shell = fs.readFileSync(path.join(SERVER_DIR, 'src-tauri', 'src', 'lib.rs'), 'utf8');
    ok(!/SESSION_TOKEN|sessionToken/.test(serverJs) && !/session_token|TOKEN=|\?token=/.test(shell), 'neither the server nor the desktop shell creates or passes a token');

    const overlay = await connect(port, '/', { Origin: `http://127.0.0.1:${port}` });
    const alerts = () => overlay.seen.filter(m => m.type === 'payment_notification');

    console.log('A phone app from before pairing is ignored (N4)');
    const oldPhone = await connect(port, '/android');
    oldPhone.sendJson(payment('Old App'));
    ok((await oldPhone.next('upgrade_required')) !== null, 'it is told to update');
    await new Promise(r => setTimeout(r, 400));
    ok(alerts().length === 0, 'its payment reaches no overlay');
    ok((await api(port, 'GET', '/api/pairing')).data.outdatedPhoneSeenAt > 0, 'the desktop window can show the update notice');
    ok((await api(port, 'GET', '/api/network-info')).data.androidClientsCount === 0, 'it is not counted as a connected phone');
    oldPhone.close();

    console.log('First phone pairs automatically and can send payments');
    const phoneA = { id: newPhoneId(), name: 'Streamer phone' };
    const a1 = await connect(port, '/android');
    a1.sendJson({ type: 'hello', protocol: 1, phoneId: phoneA.id, phoneName: phoneA.name, clientNonce: nonce() });
    const paired = await a1.next('paired');
    ok(paired && paired.key && (await a1.next('ready')) !== null, 'it receives a key and is ready');
    phoneA.key = paired.key; phoneA.serverId = paired.serverId;
    a1.sendJson(payment('First Payer'));
    await new Promise(r => setTimeout(r, 500));
    ok(alerts().length === 1 && alerts()[0].sender === 'First Payer', 'its payment reaches the overlay');
    const listed = (await api(port, 'GET', '/api/pairing')).data;
    ok(listed.phones.length === 1 && listed.phones[0].connected === true && listed.phones[0].key === undefined, 'it is listed as paired and connected, without its key');

    console.log('A second phone must be allowed on the PC');
    const phoneB = { id: newPhoneId(), name: 'Stranger' };
    const b1 = await connect(port, '/android');
    b1.sendJson({ type: 'hello', protocol: 1, phoneId: phoneB.id, phoneName: phoneB.name, clientNonce: nonce() });
    ok((await b1.next('pairing_pending')) !== null, 'it is told to wait');
    b1.sendJson(payment('Fake Payer'));
    await new Promise(r => setTimeout(r, 400));
    ok(alerts().length === 1, 'a payment it sends while waiting is ignored');
    ok((await api(port, 'GET', '/api/pairing')).data.pending.some(p => p.id === phoneB.id), 'it shows up as waiting');
    ok((await api(port, 'POST', '/api/pairing/deny', { phoneId: phoneB.id })).status === 200 && (await b1.next('pairing_denied')) !== null, 'denying it tells the phone');
    b1.sendJson(payment('Fake Payer'));
    await new Promise(r => setTimeout(r, 400));
    ok(alerts().length === 1, 'and its payments stay ignored');
    b1.close();

    const b2 = await connect(port, '/android');
    b2.sendJson({ type: 'hello', protocol: 1, phoneId: phoneB.id, phoneName: phoneB.name, clientNonce: nonce() });
    await b2.next('pairing_pending');
    ok((await api(port, 'POST', '/api/pairing/approve', { phoneId: phoneB.id })).status === 200, 'allowing it works');
    const pairedB = await b2.next('paired');
    ok(pairedB && pairedB.key && pairedB.key !== phoneA.key && (await b2.next('ready')) !== null, 'it gets its own key on the open connection');
    b2.sendJson(payment('Second Payer'));
    await new Promise(r => setTimeout(r, 500));
    ok(alerts().length === 2 && alerts()[1].sender === 'Second Payer', 'its payments now reach the overlay');

    console.log('Reconnecting needs proof on both sides (N4, AN4)');
    a1.close();
    const a2 = await connect(port, '/android');
    const clientNonce = nonce();
    a2.sendJson({ type: 'hello', protocol: 1, phoneId: phoneA.id, phoneName: phoneA.name, clientNonce });
    const challenge = await a2.next('challenge');
    ok(challenge && !challenge.key && challenge.serverProof === pairing.proof(phoneA.key, 'server', phoneA.serverId, phoneA.id, clientNonce, challenge.serverNonce),
      'the PC proves it holds the key and does not send it again');
    a2.sendJson(payment('Too Early'));
    await new Promise(r => setTimeout(r, 300));
    ok(alerts().length === 2, 'a payment sent before the phone has proved itself is ignored');
    a2.sendJson({ type: 'auth', proof: pairing.proof(phoneA.key, 'phone', phoneA.serverId, phoneA.id, clientNonce, challenge.serverNonce) });
    ok((await a2.next('ready')) !== null, 'the right proof connects the phone');

    const thief = await connect(port, '/android');
    const thiefNonce = nonce();
    thief.sendJson({ type: 'hello', protocol: 1, phoneId: phoneA.id, phoneName: 'Copycat', clientNonce: thiefNonce });
    const thiefChallenge = await thief.next('challenge');
    thief.sendJson({ type: 'auth', proof: pairing.proof('guessed-key'.repeat(4), 'phone', phoneA.serverId, phoneA.id, thiefNonce, thiefChallenge.serverNonce) });
    ok((await thief.next('pairing_error')) !== null, 'a device that knows the phone id but not the key is refused');
    thief.sendJson(payment('Thief Payer'));
    await new Promise(r => setTimeout(r, 400));
    ok(alerts().length === 2, 'and its payment is ignored');
    thief.close();

    console.log('Removing a phone, and who may manage pairing');
    ok((await api(port, 'POST', '/api/pairing/remove', { phoneId: phoneB.id })).status === 200 && (await b2.next('pairing_removed')) !== null, 'a removed phone is told and disconnected');
    ok((await api(port, 'GET', '/api/pairing')).data.phones.length === 1, 'it leaves the list');
    ok((await api(port, 'POST', '/api/pairing/remove', { phoneId: phoneB.id })).status === 404, 'removing it twice reports not found');
    ok(/'\/api\/pairing'\s*\n\], requestGuards\.desktopOnly\)/.test(serverJs), 'only the server PC may allow, deny or remove phones');

    for (const ws of [overlay, a2, b2]) { try { ws.close(); } catch (_) { } }
  } finally {
    child.removeAllListeners('exit');
    child.kill();
    await new Promise(r => setTimeout(r, 300));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

function desktopWindowTests() {
  console.log('Phones are paired from the config page, not the desktop window');
  const app = fs.readFileSync(path.join(SERVER_DIR, 'public', 'app.html'), 'utf8');
  const appScript = fs.readFileSync(path.join(SERVER_DIR, 'public', 'js', 'app.js'), 'utf8');
  ok(!app.includes('id="pairing-requests-card"') && !app.includes('id="paired-phones-card"'), 'the desktop window no longer shows pairing cards');
  ok(!appScript.includes('fetchPairing') && !appScript.includes('/api/pairing'), 'the desktop window no longer polls pairing');

  const config = fs.readFileSync(path.join(SERVER_DIR, 'public', 'config.html'), 'utf8');
  ok(config.includes('data-tab="pairing"') && config.includes('id="tab-pairing"'), 'config page has a Pairing tab');
  ok(config.includes('id="pairing-request-modal"') && config.includes('id="pairing-request-later"'), 'config page has the request dialog with Decide later');
  ok(config.includes('/js/pairing-panel.js') && config.includes('/js/lib/pairing-requests.js'), 'config page loads the pairing scripts');
  const panel = fs.readFileSync(path.join(SERVER_DIR, 'public', 'js', 'pairing-panel.js'), 'utf8');
  for (const action of ['approve', 'deny', 'remove']) ok(panel.includes(`act('${action}'`), `the config page can ${action} a phone`);
  ok(panel.includes('/api/pairing'), 'the config page reads the pairing state');
  const rowBuilder = panel.slice(panel.indexOf('function row('), panel.indexOf('async function act('));
  ok(!/innerHTML/.test(rowBuilder) && /textContent = name/.test(rowBuilder), 'phone names are shown as text, never as HTML');
}

(async () => {
  try {
    unitTests();
    desktopWindowTests();
    await serverTests();
  } catch (e) {
    failed++;
    console.error(`  ❌ ${e.stack || e.message}`);
  }
  console.log(`\nPhone pairing: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
