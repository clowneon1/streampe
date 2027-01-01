/**
 * When StreamPe.exe is gone, its server must shut down. It used to log that
 * its output was closed, fail to write that, and repeat until memory ran out.
 */
const assert = require('assert');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { watchParent } = require('../parent-guard');

const ROOT = path.join(__dirname, '..');
// STREAMPE_TEST_SERVER_EXE runs the same checks on a packaged server.exe.
const SERVER_EXE = process.env.STREAMPE_TEST_SERVER_EXE;

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

function unitChecks() {
  const streams = [new EventEmitter(), new EventEmitter()];
  const reasons = [];
  watchParent({ streams, onGone: reason => reasons.push(reason) });
  streams[0].emit('error', new Error('write EPIPE'));
  streams[1].emit('error', new Error('write EPIPE'));
  streams[0].emit('error', new Error('write EPIPE'));
  ok(reasons.length === 1, 'repeated write errors are reported once and never thrown');
}

async function startServer(extraEnv = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-parent-test-'));
  const env = { ...process.env, STREAMPE_TEST_MODE: '1', STREAMPE_DATA_DIR: dataDir, PORT: '', STREAMPE_SESSION_TOKEN: '', STREAMPE_PARENT_PID: '', ...extraEnv };
  const child = SERVER_EXE
    ? spawn(SERVER_EXE, [], { cwd: path.dirname(SERVER_EXE), env, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
  const port = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Server did not start:\n${output}`)); }, 30000);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/\[INSTANCE_AUTH\] PORT=(\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.stderr.on('data', (chunk) => { output += chunk; });
  });
  const cleanUp = async () => {
    child.kill();
    await exited;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { child, port, exited, cleanUp };
}

const within = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms, 'still running'))]);

function connectPhone(port) {
  const WebSocket = require('ws');
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/android`);
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'hello', protocol: 2, phoneId: 'parent-test-phone-0001', phoneName: 'Test phone' })); resolve(ws); });
    ws.on('error', () => resolve(null));
  });
}

async function closedOutputCheck() {
  const server = await startServer();
  try {
    server.child.stdout.destroy();
    server.child.stderr.destroy();
    await connectPhone(server.port); // makes the server write to its log
    ok(await within(server.exited, 8000) === 0, 'the server shuts down cleanly when its output is closed');
  } finally {
    await server.cleanUp();
  }
}

async function parentStoppedCheck() {
  const parent = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const server = await startServer({ STREAMPE_PARENT_PID: String(parent.pid) });
  try {
    ok(await within(server.exited, 4000) === 'still running', 'the server keeps running while StreamPe runs');
    const status = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: server.port, path: '/health' }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    ok(status === 200, 'and it answers requests');
    parent.kill();
    ok(await within(server.exited, 10000) === 0, 'an idle server shuts down cleanly after StreamPe stops');
  } finally {
    parent.kill();
    await server.cleanUp();
  }
}

(async () => {
  unitChecks();
  const shell = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  ok(/\.env\("STREAMPE_PARENT_PID", std::process::id\(\)\.to_string\(\)\)/.test(shell), 'StreamPe.exe tells the server which process started it');
  const results = await Promise.allSettled([closedOutputCheck(), parentStoppedCheck()]);
  const failure = results.find(r => r.status === 'rejected');
  if (failure) throw failure.reason;
  console.log(`\n✅ All ${passed} parent guard checks passed`);
  process.exit(0);
})().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
