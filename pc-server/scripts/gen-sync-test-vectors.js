/**
 * Regenerates p2p/test-vectors.json (spec R14). Fixed keys, IVs, mids and
 * timestamps so the Android (Kotlin) implementation can assert byte-equality.
 */
const fs = require('fs');
const path = require('path');
const pc = require('../p2p/p2p-crypto');

const deviceKey = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const pairingToken = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';
const ts = 1767225600000;

const cases = [
  { name: 'pair_req', pairingToken, kid: 'pair:0123456789abcdef', dir: 'd2s', iv: '000102030405060708090a0b',
    plaintext: { type: 'PAIR_REQ', deviceId: 'dev_test01', deviceName: 'Test Phone', mid: '0'.repeat(32), ts } },
  { name: 'payment', deviceKey, kid: 'dev_test01', dir: 'd2s', iv: '0c0d0e0f1011121314151617',
    plaintext: { type: 'PAYMENT', alertId: 'com.google.android.apps.nbu.paisa.user|0|123|1767225600000', notification: { packageName: 'com.google.android.apps.nbu.paisa.user', title: 'Payment received', text: 'Rahul paid you ₹100' }, mid: '1'.repeat(32), ts } },
  { name: 'ack', deviceKey, kid: 'dev_test01', dir: 's2d', iv: '18191a1b1c1d1e1f20212223',
    plaintext: { type: 'ACK', alertId: 'com.google.android.apps.nbu.paisa.user|0|123|1767225600000', status: 'accepted', mid: '2'.repeat(32), ts } }
].map(c => {
  const root = c.deviceKey || pc.derivePairingKey(c.pairingToken);
  const encKey = pc.deriveEncKey(root);
  const out = { name: c.name };
  if (c.deviceKey) out.deviceKey = c.deviceKey; else out.pairingToken = c.pairingToken;
  out.encKey = encKey.toString('hex');
  out.plaintext = c.plaintext;
  out.envelope = pc.seal(c.plaintext, encKey, c.kid, c.dir, { iv: c.iv });
  return out;
});

const file = path.join(__dirname, '..', 'p2p', 'test-vectors.json');
fs.writeFileSync(file, JSON.stringify({
  description: 'StreamPe sync protocol v3 interop vectors. HKDF-SHA256(salt="streampe/v3"); pairingKey info="pair", encKey info="enc"; AES-256-GCM with AAD "streampe|3|<kid>|<dir>"; plaintext is compact JSON.',
  cases
}, null, 2) + '\n');
console.log('wrote', file);
