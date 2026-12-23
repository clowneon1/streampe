const assert = require('assert');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const WebSocket = require('ws');
const guards = require('../request-guards');

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

function request(port, { method = 'GET', urlPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function wsConnect(port, urlPath, headers) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${urlPath}`, { headers });
    ws.on('open', () => { ws.close(); resolve('open'); });
    ws.on('error', () => resolve('rejected'));
  });
}

(async () => {
  console.log('Request guard unit checks');
  const machine = os.hostname();
  ok(guards.isAllowedHostHeader('192.168.1.20:2907'), 'LAN IPv4 Host is allowed');
  ok(guards.isAllowedHostHeader('[::1]:2907'), 'IPv6 loopback Host is allowed');
  ok(guards.isAllowedHostHeader('localhost:2907'), 'localhost Host is allowed');
  ok(guards.isAllowedHostHeader(`${machine}.local:2907`), 'machine-name.local Host is allowed');
  ok(!guards.isAllowedHostHeader('evil.example.com:2907'), 'foreign domain Host is blocked');
  ok(guards.isSameOriginRequest({ host: '10.0.0.5:2907' }), 'request without Origin is allowed');
  ok(guards.isSameOriginRequest({ host: '10.0.0.5:2907', origin: 'http://10.0.0.5:2907' }), 'matching Origin is allowed');
  ok(!guards.isSameOriginRequest({ host: '127.0.0.1:2907', origin: 'https://evil.example.com' }), 'foreign Origin is blocked');
  ok(!guards.isSameOriginRequest({ host: '127.0.0.1:2907', origin: 'null' }), 'opaque "null" Origin is blocked');

  ok(guards.resolveLocalPageUrl('http://127.0.0.1:2907/config', 2907) === 'http://127.0.0.1:2907/config', 'local config URL is accepted');
  ok(guards.resolveLocalPageUrl('http://192.168.1.20:2907/config', 2907, ['192.168.1.20']) !== null, 'own LAN address URL is accepted');
  ok(guards.resolveLocalPageUrl('http://127.0.0.1:2907/config" & calc & "', 2907) === null, 'shell metacharacters are rejected');
  ok(guards.resolveLocalPageUrl('https://evil.example.com/', 2907) === null, 'external URL is rejected');
  ok(guards.resolveLocalPageUrl('file:///C:/Windows/System32/calc.exe', 2907) === null, 'file URL is rejected');
  ok(guards.resolveLocalPageUrl('http://127.0.0.1:9999/config', 2907) === null, 'other port is rejected');

  const root = path.join(os.tmpdir(), 'streampe-guard-root');
  ok(guards.isPathInside(path.join(root, 'logs'), [root]), 'sub-folder of storage root is inside');
  ok(guards.isPathInside(root, [root]), 'storage root itself is inside');
  ok(!guards.isPathInside(path.join(root, '..', 'elsewhere'), [root]), 'parent traversal is outside');
  ok(!guards.isPathInside('C:\\Windows" & calc & "', [root]), 'unrelated path with shell characters is outside');

  console.log('Request guard HTTP + WebSocket checks');
  const app = express();
  app.use(guards.originGuard);
  app.use('/api/system/open-browser', guards.desktopOnly);
  app.use(express.json());
  app.get('/overlay', (req, res) => res.send('overlay'));
  app.get('/api/config', (req, res) => res.json({ ok: true }));
  app.post('/api/config', (req, res) => res.json({ ok: true }));
  app.post('/api/system/open-browser', (req, res) => res.json({ ok: true }));
  const server = http.createServer(app);
  const wss = new WebSocket.Server({ server, verifyClient: (info) => guards.isRequestAllowed(info.req) });
  wss.on('connection', () => { });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const host = `127.0.0.1:${port}`;
  const json = { 'Content-Type': 'application/json' };

  ok(await request(port, { urlPath: '/overlay', headers: { Host: '192.168.1.20:2907' } }) === 200, 'GET overlay with a LAN Host header succeeds');
  ok(await request(port, { urlPath: '/api/config' }) === 200, 'GET api without Origin succeeds');
  ok(await request(port, { method: 'POST', urlPath: '/api/config', headers: { ...json, Origin: `http://${host}` }, body: '{}' }) === 200, 'same-origin POST succeeds');
  ok(await request(port, { method: 'POST', urlPath: '/api/config', headers: { ...json, Origin: 'https://evil.example.com' }, body: '{}' }) === 403, 'cross-site POST is blocked');
  ok(await request(port, { urlPath: '/api/config', headers: { 'Sec-Fetch-Site': 'cross-site' } }) === 403, 'cross-site GET to api is blocked');
  ok(await request(port, { urlPath: '/overlay', headers: { Host: 'evil.example.com' } }) === 403, 'rebinding Host is blocked');
  ok(await request(port, { method: 'POST', urlPath: '/api/system/open-browser', headers: json, body: '{}' }) === 200, 'desktop-only route works from loopback');

  ok(guards.isLoopbackRequest({ socket: { remoteAddress: '::ffff:127.0.0.1' } }), 'mapped loopback address counts as loopback');
  ok(!guards.isLoopbackRequest({ socket: { remoteAddress: '192.168.1.44' } }), 'LAN address is not loopback');
  let status = null;
  guards.desktopOnly({ method: 'POST', socket: { remoteAddress: '192.168.1.44' } }, { status: (s) => { status = s; return { json: () => { } }; } }, () => { status = 'next'; });
  ok(status === 403, 'desktop-only route is refused from a LAN address');

  ok(await wsConnect(port, '/android', {}) === 'open', 'WebSocket without Origin (phone app) connects');
  ok(await wsConnect(port, '/', { Origin: `http://${host}` }) === 'open', 'WebSocket from own overlay page connects');
  ok(await wsConnect(port, '/android', { Origin: 'https://evil.example.com' }) === 'rejected', 'WebSocket from another site is rejected');

  wss.close();
  server.close();
  console.log(`\n🎉 Request guard tests passed (${passed} assertions)`);
})().catch((err) => {
  console.error('❌ Request guard test failed:', err.message);
  process.exit(1);
});
