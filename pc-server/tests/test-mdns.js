/**
 * mDNS must announce from the real network adapter, and a failed send must
 * be a warning, never an unexpected error.
 */
const assert = require('assert');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { createMdns } = require('../mdns');

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

const unreachable = () => Object.assign(new Error('send EHOSTUNREACH 224.0.0.251:5353'), { code: 'EHOSTUNREACH' });

function fakeBonjour() {
  const made = [];
  class Fake {
    constructor(opts, onError) {
      Object.assign(this, { opts, onError, destroyed: false, server: { mdns: new EventEmitter() } });
      made.push(this);
    }
    unpublishAll() { }
    destroy() { this.destroyed = true; }
  }
  return { Fake, made };
}

function adapterChecks() {
  const { Fake, made } = fakeBonjour();
  const warnings = [];
  const mdns = createMdns({ BonjourClass: Fake, onWarning: err => warnings.push(err) });

  const one = mdns.open('192.168.1.20');
  ok(one.opts.interface === '192.168.1.20' && one.opts.bind === '0.0.0.0', 'announces from the chosen adapter and still listens for phones');
  ok(mdns.open('192.168.1.20') === one && made.length === 1, 'the same address keeps the same announcer');

  one.onError(unreachable());
  one.onError(unreachable());
  one.server.mdns.emit('warning', unreachable());
  ok(warnings.length === 1, 'the same failure is reported once');
  one.server.mdns.emit('error', Object.assign(new Error('bind EADDRINUSE'), { code: 'EADDRINUSE' }));
  ok(warnings.length === 2, 'a busy port is a warning, and a different failure is still reported');

  const two = mdns.open('10.0.0.5');
  ok(one.destroyed && two.opts.interface === '10.0.0.5', 'a new address closes the old announcer and moves to the new adapter');
  ok(mdns.open('127.0.0.1').opts.interface === undefined, 'with no network the adapter is left to the system');
  ok(mdns.stop() === true && made[2].destroyed && mdns.stop() === false, 'stopping closes it, and stopping twice is harmless');
}

// The real library, with the send failing as it did in the reported log.
async function realLibraryCheck() {
  const uncaught = [];
  const onUncaught = err => uncaught.push(err);
  process.on('uncaughtException', onUncaught);
  const warnings = [];
  const mdns = createMdns({ onWarning: err => warnings.push(err), options: { port: 0, multicast: false } });
  const { server } = mdns.open('127.0.0.1');
  server.mdns.respond = (packet, cb) => process.nextTick(cb, unreachable());
  server.register({ type: 'PTR', name: '_streampe._tcp.local', data: 'StreamPe - Test' });
  server.mdns.emit('query', { questions: [{ type: 'PTR', name: '_streampe._tcp.local' }] });
  await new Promise(resolve => setTimeout(resolve, 100));
  mdns.stop();
  process.removeListener('uncaughtException', onUncaught);
  ok(uncaught.length === 0, 'a failed reply to a phone is not an unexpected error');
  ok(warnings.length === 1 && warnings[0].code === 'EHOSTUNREACH', 'a failed reply to a phone is reported as a warning');
}

function serverChecks() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  ok(/mdns\.open\(getPrimaryIp\(\)\)\.publish\(/.test(source), 'the server announces from its phone-reachable address');
  ok(!/new Bonjour\(/.test(source), 'the server has no announcer without an error handler');
}

(async () => {
  adapterChecks();
  await realLibraryCheck();
  serverChecks();
  console.log(`\n✅ All ${passed} mDNS checks passed`);
})().catch((err) => {
  console.error('❌', err.message);
  process.exit(1);
});
