/**
 * Starts the real server.js in test mode and checks the networking security
 * behaviour end to end. Loopback requests play the role of the server PC;
 * requests sent to the machine's LAN address play the role of another device.
 */
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const SERVER_START_TIMEOUT_MS = 30000;
const PASSWORD = 'integration-test-password';

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

function findLanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return null;
}

function startServer(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, STREAMPE_TEST_MODE: '1', STREAMPE_DATA_DIR: dataDir, PORT: '', STREAMPE_SESSION_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Server did not start within ${SERVER_START_TIMEOUT_MS}ms. Output:\n${output}`));
    }, SERVER_START_TIMEOUT_MS);
    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(/\[INSTANCE_AUTH\] PORT=(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ child, port: Number(match[1]) });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}. Output:\n${output}`));
    });
  });
}

function request(host, port, { method = 'GET', urlPath = '/', headers = {}, json } = {}) {
  return new Promise((resolve, reject) => {
    const body = json !== undefined ? JSON.stringify(json) : null;
    const finalHeaders = { ...headers };
    if (body) {
      finalHeaders['Content-Type'] = 'application/json';
      finalHeaders['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({ host, port, method, path: urlPath, headers: finalHeaders }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = JSON.parse(text); } catch (_) { }
        resolve({ status: res.statusCode, headers: res.headers, text, data });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function sessionCookie(res) {
  const header = (res.headers['set-cookie'] || [])[0] || '';
  return header.split(';')[0];
}

function wsOpen(host, port, urlPath, headers = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${host}:${port}${urlPath}`, { headers });
    ws.on('open', () => resolve(ws));
    ws.on('error', () => resolve(null));
  });
}

// Connects as the phone app does, and signs in when a password is set.
async function openPhone(host, port, password) {
  const ws = await wsOpen(host, port, '/android');
  if (!ws) return null;
  const first = waitForMessage(ws, m => m.type === 'ready' || m.type === 'password_required');
  ws.send(JSON.stringify({ type: 'hello', protocol: 2, phoneId: 'security-test-phone-0001', phoneName: 'Test phone' }));
  const reply = await first;
  if (!reply) return null;
  if (reply.type === 'ready') return ws;
  const ready = waitForMessage(ws, m => m.type === 'ready');
  ws.send(JSON.stringify({ type: 'auth', password }));
  return (await ready) ? ws : null;
}

function waitForMessage(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    ws.on('message', (data) => {
      let msg = null;
      try { msg = JSON.parse(data.toString()); } catch (_) { return; }
      if (predicate(msg)) { clearTimeout(timer); resolve(msg); }
    });
  });
}

function waitForClose(ws, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    ws.on('close', (code) => { clearTimeout(timer); resolve(code); });
    ws.on('error', () => { });
  });
}

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-server-test-'));
  let child = null;
  let failed = false;
  try {
    const started = await startServer(dataDir);
    child = started.child;
    const port = started.port;
    const local = '127.0.0.1';
    const localOrigin = `http://${local}:${port}`;
    const lan = findLanAddress();
    console.log(`Real server started on port ${port} (data: ${dataDir}, LAN address: ${lan || 'none'})`);

    console.log('Normal use still works');
    ok((await request(local, port, { urlPath: '/health' })).status === 200, 'health check responds');
    ok((await request(local, port, { urlPath: '/config' })).status === 200, 'dashboard page loads');
    ok((await request(local, port, { urlPath: '/overlay/alerts' })).status === 200, 'alert overlay page loads');
    ok((await request(local, port, { urlPath: '/api/settings' })).status === 200, 'settings can be read');
    const sameOriginPost = await request(local, port, {
      method: 'POST', urlPath: '/api/system/minimize-on-close', headers: { Origin: localOrigin }, json: { enabled: true }
    });
    ok(sameOriginPost.status === 200 && sameOriginPost.data.ok, 'dashboard can save a setting (same-origin POST)');

    console.log('Saved settings are kept, and custom JavaScript is stripped (U8)');
    const readGoal = async () => (await request(local, port, { urlPath: '/api/settings' })).data.settings.widgets.goal;
    const post = (urlPath, json) => request(local, port, { method: 'POST', urlPath, headers: { Origin: localOrigin }, json });
    const viaSettings = await post('/api/settings', { widgets: { goal: { title: 'Saved via settings' } } });
    ok(viaSettings.data.settings.widgets.goal.title === 'Saved via settings', 'POST /api/settings returns the saved value');
    ok((await readGoal()).title === 'Saved via settings', 'a value saved with POST /api/settings is still there on the next read');
    const viaConfig = await post('/api/config', { widgets: { goal: { title: 'Saved via config' } } });
    ok(viaConfig.data.config.widgets.goal.title === 'Saved via config' && (await readGoal()).title === 'Saved via config',
      'a value saved with POST /api/config is still there on the next read');
    const goalBefore = await readGoal();
    await post('/api/settings', {
      widgets: { goal: { code: { ...goalBefore.code, customCSS: '.goal-card { color: red; }', customJS: 'alert(1)' } } }
    });
    const afterSave = (await request(local, port, { urlPath: '/api/settings' })).text;
    ok(afterSave.includes('.goal-card { color: red; }'), 'custom CSS sent in a save is stored');
    ok(!afterSave.includes('customJS') && !afterSave.includes('alert(1)'), 'custom JavaScript sent in the same save is not stored');
    const profileCopy = (await request(local, port, { urlPath: '/api/profiles' })).data;
    ok(profileCopy.profilesMap[profileCopy.activeProfile].widgets.goal.title === 'Saved via config', 'the active profile holds the same saved settings');

    console.log('Ledger and import safety (D2, D5, D8, D9, D11, D12)');
    const ledger = async () => (await request(local, port, { urlPath: '/api/donations' })).data.transactions;
    const jan = await post('/api/donations/record', { sender: 'Asha', amount: 100, date: '2026-01-15', time: '10:00:00' });
    const feb = await post('/api/donations/record', {
      sender: '=HYPERLINK("http://x","refund")', amount: 50, date: '2026-02-10', time: '11:00:00',
      message: 'm'.repeat(2000), currency: 'rupees!!', sourceApp: { nested: true }, profile: '2026-02'
    });
    ok(jan.status === 200 && feb.status === 200 && (await ledger()).length === 2, 'two payments in two different months are recorded');
    ok(feb.data.transaction.message.length === 500 && feb.data.transaction.currency === 'INR' && feb.data.transaction.sourceApp === 'Manual Entry',
      'over-long and wrongly typed fields are capped or defaulted when stored');
    ok(fs.existsSync(path.join(dataDir, '2026', '01.csv')) && fs.existsSync(path.join(dataDir, '2026', '02.csv')),
      'a month-shaped profile value does not make a save drop the other months');

    const download = await request(local, port, { urlPath: `/api/donations/csv?profile=${encodeURIComponent('a"b/../c')}` });
    ok(download.text.includes(`"'=HYPERLINK(`), 'a downloaded CSV puts a quote in front of a formula-looking name');
    ok(fs.readFileSync(path.join(dataDir, '2026', '02.csv'), 'utf8').includes(',"=HYPERLINK('), 'the ledger file on disk keeps the original name');
    const disposition = download.headers['content-disposition'] || '';
    ok(/^attachment; filename="[A-Za-z0-9 _.-]+"$/.test(disposition) && !disposition.includes('..'), `download file name is cleaned (${disposition})`);

    const importFile = (csv, mode) => post('/api/donations/import', { csv, mode });
    const garbage = await importFile('this is not a ledger\njust some text', 'replace');
    ok(garbage.status === 400 && (await ledger()).length === 2, 'a "replace" import with nothing usable is refused and the ledger is untouched');
    ok((await importFile(download.text, 'append')).status === 400 && (await ledger()).length === 2, 'an unknown import mode is refused');
    const aliasOnly = await importFile('sender,alias,updatedAt\nAsha,Queen A,2026-01-01', 'replace');
    ok(aliasOnly.status === 200 && aliasOnly.data.aliasCount === 1 && (await ledger()).length === 2, 'an aliases-only file in "replace" mode adds aliases and keeps the ledger');

    const roundTrip = await importFile(download.text, 'merge');
    const afterMerge = await ledger();
    ok(roundTrip.status === 200 && afterMerge.length === 2 && afterMerge.some(t => (t.rawSender || t.sender) === '=HYPERLINK("http://x","refund")'),
      're-importing a download restores the original name (no stray quote) and adds no duplicates');

    const replacement = 'id,timestamp,date,time,sender,amount,currency,sourceApp,message\n'
      + 'r1,,2026-03-05,09:00:00,Ravi,250,INR,GPay,hello\n'
      + 'r2,,2026-03-06,09:00:00,Refund,-40,INR,GPay,negative\n'
      + 'r3,,2026-13-45,09:00:00,BadDate,10,INR,GPay,impossible date\n';
    const replaced = await importFile(replacement, 'replace');
    const afterReplace = await ledger();
    ok(replaced.status === 200 && replaced.data.importedCount === 2 && replaced.data.skippedCount === 1 && afterReplace.length === 2,
      'a valid "replace" import works and skips the negative amount');
    ok(!fs.existsSync(path.join(dataDir, '2026', '13.csv')), 'an impossible date does not create a month-13 file');
    const backupDir = path.join(dataDir, 'backups', replaced.data.backup || 'missing');
    ok(fs.existsSync(path.join(backupDir, '2026', '01.csv')) && fs.existsSync(path.join(backupDir, '2026', '02.csv')),
      'the previous ledger is kept in a backup folder before a replace');

    console.log('Profile names and storage folder (D1, D6)');
    ok((await post('/api/profiles/switch', { name: 'constructor' })).status === 400, 'switching to "constructor" is refused');
    ok((await post('/api/profiles/save', { name: '__proto__' })).status === 400 && (await post('/api/profiles/save', { name: '../evil' })).status === 400,
      'reserved and path-like profile names are refused');
    await post('/api/aliases', { sender: 'Asha', alias: 'Queen A', profile: 'constructor' });
    await post('/api/goal/reset', { profile: 'toString' });
    const namesAfter = (await request(local, port, { urlPath: '/api/profiles' })).data;
    ok(JSON.stringify(namesAfter.profiles) === JSON.stringify(['Default']) && namesAfter.activeProfile === 'Default',
      'unknown profile names in requests do not create or select profiles');
    ok((await post('/api/profiles/save', { name: 'Night Stream' })).status === 200 && (await post('/api/profiles/switch', { name: 'Default' })).status === 200,
      'a normal profile name still works');
    ok((await request(local, port, { urlPath: '/api/settings' })).data.settings.widgets.goal.title === 'Saved via config', 'settings are intact afterwards');
    ok((await post('/api/system/paths', { storageRootDir: '\\\\attacker\\share', copyCurrentData: true })).status === 400, 'a network share is refused as storage folder');
    ok((await post('/api/system/paths', { storageRootDir: 'relative\\folder' })).status === 400, 'a relative storage folder is refused');
    ok((await post('/api/system/paths', { storageRootDir: '' })).status === 200, 'resetting the storage folder to the default still works');

    console.log('Pages cannot be framed by another site (U1)');
    for (const urlPath of ['/config', '/overlay/alerts', '/overlay/goal', '/js/overlay.js', '/api/settings']) {
      const res = await request(local, port, { urlPath });
      ok(res.headers['x-frame-options'] === 'SAMEORIGIN'
        && /frame-ancestors 'self'/.test(res.headers['content-security-policy'] || '')
        && res.headers['x-content-type-options'] === 'nosniff', `${urlPath} is sent with anti-framing headers`);
    }
    for (const urlPath of ['/config', '/app', '/overlay/alerts', '/overlay/list', '/login', '/tts-preview.html']) {
      const policy = (await request(local, port, { urlPath })).headers['content-security-policy'] || '';
      ok(/script-src 'self' 'unsafe-eval'(;|$)/.test(policy) && /object-src 'none'/.test(policy), `${urlPath} is sent with the script policy (U9)`);
    }
    for (const urlPath of ['/css/fonts.css', '/fonts/inter-latin.woff2', '/js/vendor/lucide.min.js', '/js/tts-preview.js', '/js/login.js']) {
      ok((await request(local, port, { urlPath })).status === 200, `${urlPath} is served by the app itself (U9, U10)`);
    }

    console.log('Cross-site requests are blocked (N3)');
    const evil = { Origin: 'https://evil.example.com' };
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/minimize-on-close', headers: evil, json: { enabled: false } })).status === 403, 'cross-site POST is refused');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/donations/clear', headers: evil, json: {} })).status === 403, 'cross-site ledger wipe is refused');
    ok((await request(local, port, { urlPath: '/api/donations', headers: { 'Sec-Fetch-Site': 'cross-site' } })).status === 403, 'cross-site read of the ledger is refused');
    ok((await request(local, port, { urlPath: '/api/donations', headers: { Host: 'evil.example.com' } })).status === 403, 'DNS-rebinding Host is refused');
    const formPost = await new Promise((resolve, reject) => {
      const body = 'url=' + encodeURIComponent('" & calc & "');
      const req = http.request({
        host: local, port, method: 'POST', path: '/api/system/open-browser',
        headers: { ...evil, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }
      }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    ok(formPost === 403, 'hidden-form POST from another site is refused');

    console.log('Command injection is closed (N1)');
    const inject = await request(local, port, { method: 'POST', urlPath: '/api/system/open-browser', json: { url: `${localOrigin}/config" & calc & "` } });
    ok(inject.status === 400, 'open-browser refuses a URL carrying shell characters');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-browser', json: { url: 'https://evil.example.com/' } })).status === 400, 'open-browser refuses an external URL');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-browser', json: { url: 'file:///C:/Windows/System32/calc.exe' } })).status === 400, 'open-browser refuses a file URL');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-browser', json: { url: `${localOrigin}/config` } })).status === 200, 'open-browser accepts the dashboard URL');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-explorer', json: { folderPath: 'C:\\Windows" & calc & "' } })).status === 400, 'open-explorer refuses a path carrying shell characters');
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-explorer', json: { folderPath: os.homedir() } })).status === 400, 'open-explorer refuses a folder outside StreamPe storage');
    const paths = (await request(local, port, { urlPath: '/api/system/paths' })).data;
    ok((await request(local, port, { method: 'POST', urlPath: '/api/system/open-explorer', json: { folderPath: paths.resolved.logsDir } })).status === 200, 'open-explorer accepts the StreamPe logs folder');

    console.log('WebSocket origin and size limits (N4, N5, N7)');
    ok(await wsOpen(local, port, '/android', evil) === null, 'web page on another site cannot connect as the phone');
    ok(await wsOpen(local, port, '/', evil) === null, 'web page on another site cannot read the overlay feed');
    const obs = await wsOpen(local, port, '/', { Origin: localOrigin });
    ok(obs !== null, 'overlay page connects');
    const phone = await openPhone(local, port);
    ok(phone !== null, 'the phone app (no Origin header) connects when no password is set');
    const alertPromise = waitForMessage(obs, m => m.type === 'payment_notification');
    phone.send(JSON.stringify({
      packageName: 'com.phonepe.app', appName: 'PhonePe', title: 'PhonePe',
      text: 'D SINGH has sent Rs. 500.00 to your bank account', timestamp: Date.now()
    }));
    const alert = await alertPromise;
    ok(alert !== null && /500/.test(String(alert.amount)), 'payment from the phone still reaches the overlay');
    const big = await wsOpen(local, port, '/android');
    const closeCode = waitForClose(big);
    big.send('x'.repeat(2 * 1024 * 1024));
    ok(await closeCode === 1009, 'oversized WebSocket message closes the connection');
    obs.close();
    phone.close();

    if (!lan) {
      console.log('⚠️  No LAN address on this machine: skipping the "other device" checks');
    } else {
      console.log('Another device on the network, no password set');
      ok((await request(lan, port, { urlPath: '/overlay/alerts' })).status === 200, 'LAN device loads the overlay');
      ok((await request(lan, port, { urlPath: '/config' })).status === 200, 'LAN device opens the dashboard without a prompt');
      ok((await request(lan, port, { urlPath: '/api/donations' })).status === 200, 'LAN device can use the API');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/system/open-browser', json: {} })).status === 403, 'LAN device cannot open a browser on the server PC');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/system/paths', json: { storageRootDir: os.tmpdir(), copyCurrentData: true } })).status === 403, 'LAN device cannot move the storage folder (D1)');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/system/open-explorer', json: { folderPath: paths.resolved.logsDir } })).status === 403, 'LAN device cannot open Explorer on the server PC');

      console.log('App/Core: no remote kill switch, no token or private text handed out');
      for (const route of ['restart', 'server-stop', 'server-start']) {
        ok((await request(lan, port, { method: 'POST', urlPath: `/api/system/${route}`, json: {} })).status === 404
          && (await request(local, port, { method: 'POST', urlPath: `/api/system/${route}`, json: {} })).status === 404, `/api/system/${route} no longer exists (A1)`);
      }
      ok((await request(local, port, { urlPath: '/health' })).status === 200, 'the server is still running after those requests');
      const health = await request(lan, port, { urlPath: '/health' });
      ok(health.data.app === 'StreamPe' && health.data.sessionToken === undefined, 'the health check does not return the session token (A5)');

      console.log('Networking leftovers: test route, body size, what the server tells strangers');
      ok((await request(local, port, { urlPath: '/api/test' })).status === 404, 'a plain GET can no longer fire a test alert (N8)');
      ok((await request(local, port, { method: 'POST', urlPath: '/api/test', json: { simulated: true } })).status === 200, 'the dashboard test button (POST) still works');
      const padding = 'x'.repeat(2 * 1024 * 1024);
      ok((await request(local, port, { method: 'POST', urlPath: '/api/aliases', json: { padding } })).status === 413, 'an ordinary route refuses a 2 MB body (N7)');
      ok((await request(local, port, { method: 'POST', urlPath: '/api/test', json: { simulated: true, padding } })).status === 200, 'a route that carries settings still takes a 2 MB body');
      ok(health.data.hostname && health.data.port === port, 'the health check still names the PC for the phone');
      ok(health.data.primaryIp === undefined && health.data.androidClients === undefined && health.data.obsClients === undefined, 'the health check no longer lists addresses or connected devices (N10)');
      const netInfo = await request(local, port, { urlPath: '/api/network-info' });
      ok(netInfo.data.mobileWsUrl && netInfo.data.interfaces === undefined, 'network info no longer lists every network adapter (N10)');

      const otherPhone = await openPhone(local, port);
      otherPhone.send(JSON.stringify({ packageName: 'com.phonepe.app', appName: 'PhonePe', title: 'Your OTP is 482913', text: 'Available balance SECRET-BALANCE-77' }));
      await new Promise(resolve => setTimeout(resolve, 700));
      otherPhone.close();
      const logText = JSON.stringify((await request(local, port, { urlPath: '/api/logs/live' })).data.lines);
      ok(logText.includes('content not logged') && !/482913|SECRET-BALANCE-77/.test(logText), 'a non-payment notification is logged without its text (A3)');

      console.log('Password turned on');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: 'short' } })).status === 400, 'too-short password is refused');
      const setPw = await request(local, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: PASSWORD } });
      ok(setPw.status === 200 && setPw.data.passwordEnabled === true, 'password can be set from the server PC');
      ok(!fs.readFileSync(path.join(paths.resolved.configDir, 'admin-auth.json'), 'utf8').includes(PASSWORD), 'password is not stored in plain text');

      const unsigned = await wsOpen(local, port, '/android');
      const overlay = await wsOpen(local, port, '/', { Origin: localOrigin });
      const noAlert = waitForMessage(overlay, m => m.type === 'payment_notification', 800);
      unsigned.send(JSON.stringify({ packageName: 'com.phonepe.app', appName: 'PhonePe', title: 'PhonePe', text: 'FAKE has sent Rs. 999.00 to your bank account', timestamp: Date.now() }));
      ok(await noAlert === null, 'a phone that has not signed in cannot send a payment (N4)');
      unsigned.close();
      const signedIn = await openPhone(local, port, PASSWORD);
      ok(signedIn !== null, 'a phone connects with the password');
      const signedInAlert = waitForMessage(overlay, m => m.type === 'payment_notification');
      signedIn.send(JSON.stringify({ packageName: 'com.phonepe.app', appName: 'PhonePe', title: 'PhonePe', text: 'REAL has sent Rs. 10.00 to your bank account', timestamp: Date.now() }));
      ok(await signedInAlert !== null, 'and its payment reaches the overlay');
      signedIn.close();
      overlay.close();

      ok((await request(local, port, { urlPath: '/api/donations' })).status === 200, 'server PC is not asked to sign in');
      const lanApi = await request(lan, port, { urlPath: '/api/donations' });
      ok(lanApi.status === 401 && lanApi.headers['x-streampe-login'] === 'required', 'LAN device is refused on the API');
      ok((await request(lan, port, { urlPath: '/api/donations/export-zip' })).status === 401, 'LAN device cannot download the ledger backup');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/donations/clear', json: {} })).status === 401, 'LAN device cannot clear the ledger');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/settings', json: {} })).status === 401, 'LAN device cannot change settings');
      const lanPage = await request(lan, port, { urlPath: '/config' });
      ok(lanPage.status === 302 && String(lanPage.headers.location).startsWith('/login'), 'LAN device is sent to the sign-in page');
      ok((await request(lan, port, { urlPath: '/login' })).status === 200, 'sign-in page loads');

      console.log('Overlays and the phone connection stay reachable');
      ok((await request(lan, port, { urlPath: '/overlay/alerts' })).status === 200, 'overlay page still loads');
      ok((await request(lan, port, { urlPath: '/js/overlay.js' })).status === 200, 'overlay script still loads');
      ok((await request(lan, port, { urlPath: '/api/settings' })).status === 200, 'overlay can still read settings');
      ok((await request(lan, port, { urlPath: '/health' })).status === 200, 'phone health check still works');
      const lanPhone = await wsOpen(lan, port, '/android');
      ok(lanPhone !== null, 'the phone can still open its connection');
      const lanObs = await wsOpen(lan, port, '/', { Origin: `http://${lan}:${port}` });
      ok(lanObs !== null, 'overlay feed still connects');
      if (lanPhone) lanPhone.close();
      if (lanObs) lanObs.close();

      console.log('Signing in');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/auth/login', json: { password: 'wrong-password' } })).status === 401, 'wrong password is refused');
      const login = await request(lan, port, { method: 'POST', urlPath: '/api/auth/login', json: { password: PASSWORD } });
      const cookie = sessionCookie(login);
      ok(login.status === 200 && cookie.startsWith('streampe_admin='), 'correct password signs in');
      ok(/HttpOnly/i.test(login.headers['set-cookie'][0]) && /SameSite=Strict/i.test(login.headers['set-cookie'][0]), 'session cookie is HttpOnly and SameSite=Strict');
      ok((await request(lan, port, { urlPath: '/api/donations', headers: { Cookie: cookie } })).status === 200, 'signed-in LAN device can use the API');
      ok((await request(lan, port, { urlPath: '/config', headers: { Cookie: cookie } })).status === 200, 'signed-in LAN device opens the dashboard');
      ok((await request(lan, port, { urlPath: '/api/donations', headers: { Cookie: 'streampe_admin=9999999999999.deadbeef' } })).status === 401, 'forged session cookie is refused');

      console.log('Signing out');
      const loggedOut = await request(lan, port, { method: 'POST', urlPath: '/api/auth/logout', headers: { Cookie: cookie } });
      ok(loggedOut.status === 200 && /^streampe_admin=;.*Max-Age=0/.test(String(loggedOut.headers['set-cookie'])), 'signing out clears the session cookie');
      ok((await request(lan, port, { urlPath: '/config' })).status === 302, 'the dashboard then asks for the password again');
      ok((await request(lan, port, { urlPath: '/api/donations', headers: { Cookie: cookie } })).status === 200, 'other signed-in browsers stay signed in');

      console.log('Changing the password and lockout');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: 'another-password-1' } })).status === 401, 'LAN device without a session cannot change the password');
      const changed = await request(local, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: 'another-password-1' } });
      ok(changed.status === 200, 'password can be changed from the server PC');
      ok((await request(lan, port, { urlPath: '/api/donations', headers: { Cookie: cookie } })).status === 401, 'changing the password signs out existing sessions');
      for (let i = 0; i < 5; i++) {
        await request(lan, port, { method: 'POST', urlPath: '/api/auth/login', json: { password: `guess-${i}` } });
      }
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/auth/login', json: { password: 'another-password-1' } })).status === 429, 'five wrong guesses lock the device out');

      console.log('Password turned off');
      ok((await request(lan, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: '' } })).status === 401, 'LAN device without a session cannot turn the password off');
      const removed = await request(local, port, { method: 'POST', urlPath: '/api/auth/password', json: { password: '' } });
      ok(removed.status === 200 && removed.data.passwordEnabled === false, 'password can be turned off from the server PC');
      ok((await request(lan, port, { urlPath: '/api/donations' })).status === 200, 'LAN access is open again');
    }

    console.log(`\n🎉 Real-server security tests passed (${passed} assertions)`);
  } catch (err) {
    failed = true;
    console.error('❌ Real-server security test failed:', err.message);
  } finally {
    if (child) {
      child.removeAllListeners('exit');
      child.kill();
      await new Promise(r => setTimeout(r, 500));
    }
    try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { }
    process.exit(failed ? 1 : 0);
  }
})();
