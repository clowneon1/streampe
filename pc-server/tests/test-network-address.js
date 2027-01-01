/**
 * The address given to phones must be one they can reach, not a virtual
 * adapter (WSL, Docker, VPN) that exists only inside this PC.
 */
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listAddresses, addressForPeer } = require('../network-address');

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

const v4 = (address, netmask, mac = '7c:10:c9:00:00:01', internal = false) => [{ family: 'IPv4', address, netmask, mac, internal }];
const first = (interfaces) => addressForPeer(listAddresses(interfaces));

// The adapters, in Windows' order, of a PC whose phones could not connect.
const REPORTED = {
  'Tailscale': v4('169.254.83.107', '255.255.0.0', '00:00:00:00:00:00'),
  'vEthernet (WSL (Hyper-V firewall))': v4('192.168.96.1', '255.255.240.0', '00:15:5d:00:00:01'),
  'Ethernet 2': v4('192.168.169.224', '255.255.248.0'),
  'Loopback Pseudo-Interface 1': v4('127.0.0.1', '255.0.0.0', '00:00:00:00:00:00', true)
};

function unitChecks() {
  ok(first(REPORTED) === '192.168.169.224', 'the real Ethernet address wins over WSL and Tailscale');

  for (const name of ['vEthernet (Default Switch)', 'VMware Network Adapter VMnet8', 'VirtualBox Host-Only Network', 'docker0', 'Tailscale', 'OpenVPN TAP', 'br-1a2b3c']) {
    ok(first({ [name]: v4('10.9.0.1', '255.255.255.0'), 'Wi-Fi': v4('192.168.1.20', '255.255.255.0') }) === '192.168.1.20', `Wi-Fi wins over ${name}`);
  }
  ok(first({ 'Ethernet 5': v4('10.9.0.1', '255.255.255.0', '0a:00:27:00:00:05'), 'Wi-Fi': v4('192.168.1.20', '255.255.255.0') }) === '192.168.1.20', 'a virtual adapter with a plain name is recognised by its MAC');
  ok(first({ 'vEthernet (External)': v4('192.168.1.20', '255.255.255.0'), 'Tailscale': v4('100.64.0.2', '255.255.255.255') }) === '192.168.1.20', 'a Hyper-V external switch counts as the real network');
  ok(first({ 'Tailscale': v4('100.64.0.2', '255.255.255.255') }) === '100.64.0.2', 'a virtual adapter is used when there is nothing else');
  ok(first({ 'Ethernet': v4('169.254.1.1', '255.255.0.0'), 'Wi-Fi': v4('192.168.1.20', '255.255.255.0') }) === '192.168.1.20', 'a self-assigned address comes last');
  ok(first({}) === '127.0.0.1', 'no network falls back to loopback');

  const two = listAddresses({ 'Ethernet': v4('192.168.1.20', '255.255.255.0'), 'Wi-Fi': v4('10.0.0.5', '255.255.255.0') });
  ok(addressForPeer(two, '10.0.0.77') === '10.0.0.5', 'a phone on the second network gets the address on its network');
  ok(addressForPeer(two, '::ffff:10.0.0.77') === '10.0.0.5', 'an IPv4-mapped phone address is understood');
  ok(addressForPeer(two, '172.20.0.9') === '192.168.1.20', 'a phone on an unknown network gets the best address');
  ok(addressForPeer(two, 'fe80::1') === '192.168.1.20', 'an IPv6 phone address gets the best address');
  ok(addressForPeer(listAddresses(REPORTED), '192.168.172.93') === '192.168.169.224', 'the subnet mask is respected (a /21 network)');
}

function startServer(dataDir) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, STREAMPE_TEST_MODE: '1', STREAMPE_DATA_DIR: dataDir, PORT: '', STREAMPE_SESSION_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const ready = new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`Server did not start:\n${output}`)), 30000);
    const onData = (chunk) => {
      output += chunk;
      const match = output.match(/\[INSTANCE_AUTH\] PORT=(\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited with ${code}:\n${output}`)); });
  });
  return { child, ready };
}

async function serverChecks() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  ok(/primaryIp: addressForPeer\(getLocalIpAddresses\(\), rinfo\.address\)/.test(source), 'the scan reply uses the address on the phone\'s network');

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-network-test-'));
  const { child, ready } = startServer(dataDir);
  try {
    const port = await ready;
    const expected = first(os.networkInterfaces());
    const info = await (await fetch(`http://127.0.0.1:${port}/api/network-info`)).json();
    ok(info.primaryIp === expected && info.mobileAppUrl === `http://${expected}:${port}`, 'the dashboard shows the best address of this PC');
  } finally {
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await exited;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

(async () => {
  unitChecks();
  await serverChecks();
  console.log(`\n✅ All ${passed} network address checks passed`);
})().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
