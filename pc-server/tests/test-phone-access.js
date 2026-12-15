// Phone connections: open with no password, password on first connection when
// one is set. First the token rules on their own, then the real server.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const WebSocket = require('ws');
const phoneAccess = require('../phone-access');

const SERVER_DIR = path.join(__dirname, '..');
const PASSWORD = 'correct-horse-1';
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const newPhoneId = () => crypto.randomUUID();
const pause = (ms = 400) => new Promise(r => setTimeout(r, ms));

function unitTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-phones-'));
  const file = path.join(dir, 'phones.json');
  let clock = 1_000_000;
  const make = () => phoneAccess.createPhoneAccess({ file, write: (f, t) => fs.writeFileSync(f, t), now: () => clock });

  console.log('Tokens');
  let store = make();
  const phoneA = newPhoneId();
  const phoneB = newPhoneId();
  ok(/^[0-9a-f-]{36}$/.test(store.serverId) && fs.existsSync(file), 'the PC gets a lasting id on first run');
  const tokenA = store.signIn(phoneA);
  const tokenB = store.signIn(phoneB);
  ok(tokenA.length >= 43 && tokenA !== tokenB, 'each phone gets its own long random token');
  ok(store.checkToken(phoneA, tokenA) && store.checkToken(phoneB, tokenB), 'the right token is accepted');
  ok(!store.checkToken(phoneA, tokenB) && !store.checkToken(phoneA, '') && !store.checkToken(phoneA, undefined) && !store.checkToken(newPhoneId(), tokenA),
    'a token for another phone, an empty token and an unknown phone are refused');
  ok(!fs.readFileSync(file, 'utf8').includes(tokenA), 'the saved file holds no usable token');
  const tokenA2 = store.signIn(phoneA);
  ok(!store.checkToken(phoneA, tokenA) && store.checkToken(phoneA, tokenA2), 'signing in again replaces the old token');

  console.log('Saved across restarts');
  const serverId = store.serverId;
  store = make();
  ok(store.serverId === serverId && store.checkToken(phoneA, tokenA2), 'the id and signed-in phones survive a restart');
  ok(store.remove(phoneA) && !store.checkToken(phoneA, tokenA2) && !store.remove(phoneA), 'a removed phone is forgotten, once');
  store.clear();
  ok(!make().checkToken(phoneB, tokenB), 'clearing signs out every phone');

  const first = newPhoneId();
  const firstToken = store.signIn(first);
  clock += 1000;
  const second = newPhoneId();
  const secondToken = store.signIn(second);
  clock += 1000;
  store.checkToken(first, firstToken);
  for (let i = 0; i < phoneAccess.MAX_PHONES - 1; i++) { clock += 1000; store.signIn(newPhoneId()); }
  ok(!store.checkToken(second, secondToken) && store.checkToken(first, firstToken), 'past the limit the phone not seen for longest is dropped');

  fs.writeFileSync(file, '{ not json');
  ok(make().serverId.length === 36, 'a damaged file starts fresh instead of crashing');

  console.log('Greeting');
  ok(phoneAccess.isHello({ type: 'hello', phoneId: phoneA }) && !phoneAccess.isHello({ type: 'hello', phoneId: 'x' }) && !phoneAccess.isHello({ type: 'ping' }), 'a greeting needs a valid phone id');
  ok(phoneAccess.cleanName(' Pixel <b>8</b>\n') === 'Pixel b8/b' && phoneAccess.cleanName('') === 'Phone', 'phone names are cleaned');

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

function api(port, method, urlPath, json, { host = '127.0.0.1', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const body = json ? JSON.stringify(json) : null;
    const req = http.request({ host, port, method, path: urlPath, headers: body ? { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : headers }, (res) => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => { let parsed = null; try { parsed = JSON.parse(data); } catch (_) { } resolve({ status: res.statusCode, data: parsed, text: data, cookie: ((res.headers['set-cookie'] || [])[0] || '').split(';')[0] }); });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// A socket that records every JSON message and lets a test wait for one.
function connect(port, urlPath, headers, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${host}:${port}${urlPath}`, { headers });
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

function lanAddress() {
  return Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || null;
}

async function greet(port, phone, host) {
  const ws = await connect(port, '/android', undefined, host);
  ws.sendJson({ type: 'hello', protocol: 2, phoneId: phone.id, phoneName: phone.name });
  return ws;
}

async function serverTests() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-phones-server-'));
  let started = await startServer(dataDir);
  let { child, port } = started;
  const stop = async () => { child.removeAllListeners('exit'); child.kill(); await pause(300); };
  const lan = lanAddress();
  const setPassword = password => api(port, 'POST', '/api/auth/password', { password });
  const phones = async () => (await api(port, 'GET', '/api/phones')).data;
  try {
    console.log('The session token is gone (A5)');
    ok(/\[INSTANCE_AUTH\] PORT=\d+\s*$/.test(started.line), 'the startup line carries the port and no token');
    const serverJs = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    const shell = fs.readFileSync(path.join(SERVER_DIR, 'src-tauri', 'src', 'lib.rs'), 'utf8');
    ok(!/SESSION_TOKEN|sessionToken/.test(serverJs) && !/session_token|TOKEN=|\?token=/.test(shell), 'neither the server nor the desktop shell creates or passes a token');

    let overlay = await connect(port, '/', { Origin: `http://127.0.0.1:${port}` });
    const alerts = () => overlay.seen.filter(m => m.type === 'payment_notification').map(m => m.sender);
    const A = { id: newPhoneId(), name: 'Streamer phone' };
    const B = { id: newPhoneId(), name: 'Second <b>phone</b>' };

    console.log('No password: any phone connects');
    let a = await greet(port, A);
    const readyA = await a.next('ready');
    ok(readyA && readyA.serverId && !readyA.token, 'a new phone is connected at once, with the PC id and no token');
    let b = await greet(port, B);
    ok((await b.next('ready')) !== null, 'a second phone is connected too');
    a.sendJson(payment('First Payer'));
    b.sendJson(payment('Second Payer'));
    await pause();
    ok(alerts().includes('First Payer') && alerts().includes('Second Payer'), 'payments from both reach the overlay');
    const old = await connect(port, '/android');
    old.sendJson(payment('Old App'));
    await pause();
    ok(alerts().includes('Old App'), 'a released phone app works, and its first message is not lost');
    let list = await phones();
    ok(list.passwordEnabled === false && list.phones.length === 3 && list.phones.filter(p => p.outdated).length === 1, 'all three are listed, with the old app marked');
    ok(list.phones.find(p => p.id === B.id).name === 'Second bphone/b' && list.phones[0].ip === '127.0.0.1', 'the list has cleaned names and addresses');

    console.log('Removing without a password');
    ok((await api(port, 'POST', '/api/phones/remove', { phoneId: B.id })).status === 200 && (await b.next('removed')) !== null, 'a removed phone is told');
    b.sendJson(payment('After Removal'));
    await pause();
    ok(!alerts().includes('After Removal') && !(await phones()).phones.some(p => p.id === B.id), 'its payments stop and it leaves the list');
    ok((await api(port, 'POST', '/api/phones/remove', { phoneId: B.id })).status === 404, 'removing it twice reports not found');
    b = await greet(port, B);
    ok((await b.next('ready')) !== null, 'it can connect again without a prompt');

    console.log('Setting a password signs phones out');
    ok((await setPassword(PASSWORD)).status === 200, 'the password is set');
    const asked = await a.next('password_required');
    ok(asked && asked.serverId === readyA.serverId && (await b.next('password_required')) !== null, 'connected phones are asked for it on the open connection');
    a.sendJson(payment('Signed Out'));
    old.sendJson(payment('Old App Again'));
    await pause();
    ok(!alerts().includes('Signed Out') && !alerts().includes('Old App Again'), 'payments are ignored until sign-in, also from an old app');
    list = await phones();
    ok(list.phones.length === 0 && list.outdatedPhoneSeenAt > 0, 'no phone counts as connected, and the update notice can show');

    console.log('Signing in');
    a.sendJson({ type: 'auth', password: 'wrong-password' });
    ok((await a.next('password_required'))?.error === 'incorrect', 'a wrong password is refused and can be tried again');
    a.sendJson({ type: 'auth', password: { length: 99 } });
    ok((await a.next('password_required'))?.error === 'incorrect', 'a password that is not text is refused');
    a.sendJson({ type: 'auth', password: PASSWORD });
    const signedIn = await a.next('ready');
    ok(signedIn && signedIn.token && signedIn.token.length >= 43, 'the right password connects the phone and gives it a token');
    a.sendJson(payment('Signed In'));
    await pause();
    ok(alerts().includes('Signed In'), 'its payments reach the overlay');
    const raw = (await api(port, 'GET', '/api/phones')).text;
    const hash = JSON.parse(fs.readFileSync(findFile(dataDir, 'phones.json'), 'utf8')).phones[0].tokenHash;
    ok(!raw.includes(signedIn.token) && !raw.includes(hash) && !raw.includes(PASSWORD), 'the list holds no token, hash or password');

    console.log('Staying signed in');
    for (const ws of [a, b, old, overlay]) ws.close();
    await stop();
    started = await startServer(dataDir);
    ({ child, port } = started);
    overlay = await connect(port, '/', { Origin: `http://127.0.0.1:${port}` });
    a = await greet(port, A);
    const again = await a.next('password_required');
    a.sendJson({ type: 'auth', token: signedIn.token });
    ok(again && !again.error && again.serverId === readyA.serverId && (await a.next('ready')) !== null, 'after a PC restart the token connects the phone without a password');
    const copycat = await greet(port, { id: A.id, name: 'Copycat' });
    await copycat.next('password_required');
    copycat.sendJson(payment('Copycat'));
    copycat.sendJson({ type: 'auth', token: 'guess'.repeat(9) });
    ok((await copycat.next('password_required'))?.error === 'expired', 'a forged token is refused');
    await pause();
    ok(!alerts().includes('Copycat') && a.readyState === 1, 'its payment is ignored and the real phone stays connected');
    copycat.close();

    console.log('Removing with a password, and who may do it');
    const login = await api(port, 'POST', '/api/auth/login', { password: PASSWORD });
    if (lan) {
      const remote = { host: lan };
      ok((await api(port, 'GET', '/api/phones', null, remote)).status === 401 && (await api(port, 'POST', '/api/phones/remove', { phoneId: A.id }, remote)).status === 401, 'a device that has not signed in can neither list nor remove phones');
      ok((await api(port, 'POST', '/api/phones/remove', { phoneId: A.id }, { host: lan, headers: { Cookie: login.cookie, Origin: 'http://evil.example' } })).status === 403, 'a page from another site cannot remove phones');
      ok((await api(port, 'POST', '/api/phones/remove', { phoneId: A.id }, { host: lan, headers: { Cookie: login.cookie } })).status === 200, 'the dashboard on the LAN address can');
    } else {
      console.log('  (no LAN address: remote removal not checked)');
      await api(port, 'POST', '/api/phones/remove', { phoneId: A.id });
    }
    ok((await a.next('removed')) !== null, 'the phone is told it was removed');
    a = await greet(port, A);
    await a.next('password_required');
    a.sendJson({ type: 'auth', token: signedIn.token });
    ok((await a.next('password_required'))?.error === 'expired', 'its token no longer works, so it must enter the password');
    ok((await connect(port, '/android', { Origin: 'http://evil.example' }).catch(() => null)) === null, 'a web page from another site cannot connect as a phone');

    console.log('Changing and turning off the password');
    a.sendJson({ type: 'auth', password: PASSWORD });
    const second = await a.next('ready');
    await setPassword('another-password-1');
    ok((await a.next('password_required'))?.error === 'expired', 'changing the password asks connected phones again');
    a.sendJson({ type: 'auth', token: second.token });
    ok((await a.next('password_required'))?.error === 'expired', 'the earlier token is refused');

    const host = lan || '127.0.0.1';
    const guesser = await greet(port, B, host);
    await guesser.next('password_required');
    const errors = [];
    for (let i = 0; i < 4; i++) {
      guesser.sendJson({ type: 'auth', password: `guess-${i}` });
      errors.push((await guesser.next('password_required'))?.error);
    }
    await api(port, 'POST', '/api/auth/login', { password: 'guess-on-dashboard' }, { host });
    guesser.sendJson({ type: 'auth', password: 'another-password-1' });
    ok(errors.every(e => e === 'incorrect') && (await guesser.next('password_required'))?.error === 'locked', 'four wrong phone attempts and one on the dashboard lock the device out, even with the right password');

    await setPassword('');
    ok((await a.next('ready')) !== null && (await guesser.next('ready')) !== null, 'turning the password off lets waiting phones in');

    for (const ws of [overlay, a, guesser]) { try { ws.close(); } catch (_) { } }
  } finally {
    await stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const found = findFile(full, name); if (found) return found; }
    else if (entry.name === name) return full;
  }
  return null;
}

(async () => {
  try {
    unitTests();
    await serverTests();
  } catch (e) {
    failed++;
    console.error(`  ❌ ${e.stack || e.message}`);
  }
  console.log(`\nPhone access: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
