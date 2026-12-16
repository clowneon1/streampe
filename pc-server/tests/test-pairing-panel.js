// Checks the rules behind the config page's phone pairing dialog and Pairing tab
// (public/js/lib/pairing-requests.js), and that the pages load the pieces they need.

const fs = require('fs');
const path = require('path');
const PR = require('../public/js/lib/pairing-requests.js');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Pairing dialog rules ---');
const a = { id: 'phone-a', name: 'Alice' };
const b = { id: 'phone-b', name: 'Bob' };

ok(PR.requestKey([]) === '', 'no waiting phones gives an empty key');
ok(PR.requestKey([a, b]) === PR.requestKey([b, a]), 'the key does not depend on the order phones arrived in');
ok(PR.requestKey(undefined) === '', 'a missing pending list is treated as empty');

ok(!PR.shouldShowRequests([], ''), 'no dialog when nothing is waiting');
ok(PR.shouldShowRequests([a], ''), 'a waiting phone opens the dialog');
const key = PR.requestKey([a]);
ok(!PR.shouldShowRequests([a], key), 'a dialog the user closed stays closed for the same phone');
ok(PR.shouldShowRequests([a, b], key), 'a new phone asking to connect opens the dialog again');
ok(PR.shouldShowRequests([b], key), 'a different phone opens the dialog even if the first was dismissed');

console.log('\n--- Update notice ---');
const now = 1_000_000_000;
ok(!PR.outdatedNoticeVisible({}, now), 'no notice when no old phone has tried to connect');
ok(PR.outdatedNoticeVisible({ outdatedPhoneSeenAt: now - 60_000 }, now), 'the notice shows for a minute after an old phone tried');
ok(!PR.outdatedNoticeVisible({ outdatedPhoneSeenAt: now - PR.UPDATE_NOTICE_MS }, now), 'the notice ends after ten minutes');
ok(PR.UPDATE_NOTICE_MS === 10 * 60 * 1000, 'the notice window is ten minutes');

console.log('\n--- Pages load the pairing pieces ---');
const PUBLIC = path.join(__dirname, '..', 'public');
const config = fs.readFileSync(path.join(PUBLIC, 'config.html'), 'utf8');
const app = fs.readFileSync(path.join(PUBLIC, 'app.html'), 'utf8');
const panel = fs.readFileSync(path.join(PUBLIC, 'js', 'pairing-panel.js'), 'utf8');
ok(config.indexOf('/js/lib/pairing-requests.js') < config.indexOf('/js/pairing-panel.js'), 'the rules script loads before the panel script');
ok(config.includes('id="pairing-request-close"'), 'the request dialog has a close button wired to Decide later');
ok(!/\bPairingRequests\.\w+\(/.test(app), 'the desktop window does not use the pairing rules');
ok(panel.includes("window.PairingRequests") && panel.includes("'/api/pairing'"), 'the panel reads the pairing state from the server');
ok(config.includes('id="pairing-outdated-notice"') && config.includes('id="pairing-waiting-list"') && config.includes('id="pairing-paired-list"'), 'the Pairing tab has waiting, update and paired sections');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
