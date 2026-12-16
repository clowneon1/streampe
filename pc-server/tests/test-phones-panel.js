// Checks the Phones tab on the config page and the password card in the desktop
// window: the rules in public/js/lib/phones-view.js and the pieces the pages load.

const fs = require('fs');
const path = require('path');
const view = require('../public/js/lib/phones-view.js');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Remove confirmation ---');
const phone = { name: 'Pixel 8' };
ok(/must enter the password/.test(view.removeMessage(phone, true)), 'with a password it says the phone must enter it again');
ok(/can connect again/.test(view.removeMessage(phone, false)) && /Set a password/.test(view.removeMessage(phone, false)), 'without one it says the phone can return and how to prevent it');
ok(/reconnect by itself/.test(view.removeMessage({ ...phone, outdated: true }, false)), 'it says an older app will reconnect by itself');

console.log('\n--- Password warning ---');
ok(view.passwordWarning([]) === '' && view.passwordWarning(undefined) === '', 'no warning when no phone is connected');
ok(/^1 connected phone must/.test(view.passwordWarning([phone])) && /^2 connected phones must/.test(view.passwordWarning([phone, phone])), 'the warning counts the phones');
ok(!/older/.test(view.passwordWarning([phone])) && /must be updated/.test(view.passwordWarning([{ outdated: true }])), 'it mentions updating only when an older app is connected');

console.log('\n--- Update notice ---');
const now = 1_000_000_000;
ok(!view.outdatedNoticeVisible({}, now), 'no notice when no old phone has tried to connect');
ok(view.outdatedNoticeVisible({ outdatedPhoneSeenAt: now - 60_000 }, now), 'the notice shows a minute after an old phone tried');
ok(!view.outdatedNoticeVisible({ outdatedPhoneSeenAt: now - view.UPDATE_NOTICE_MS }, now), 'the notice ends after ten minutes');

console.log('\n--- Pages ---');
const PUBLIC = path.join(__dirname, '..', 'public');
const read = (...parts) => fs.readFileSync(path.join(PUBLIC, ...parts), 'utf8');
const config = read('config.html');
const app = read('app.html');
const appScript = read('js', 'app.js');
const panel = read('js', 'phones-panel.js');
ok(config.includes('data-tab="phones"') && config.includes('id="tab-phones"'), 'the config page has a Phones tab');
for (const id of new Set([...panel.matchAll(/el\('([^']+)'\)/g)].map(m => m[1]))) ok(config.includes(`id="${id}"`), `the tab has #${id}`);
const viewAt = config.indexOf('/js/lib/phones-view.js');
ok(viewAt > 0 && viewAt < config.indexOf('/js/phones-panel.js'), 'the rules script loads before the panel script');
ok(panel.includes("'/api/phones'") && panel.includes("'/api/phones/remove'"), 'the panel lists and removes phones through the server');
ok(!/innerHTML/.test(panel) && /name\.textContent = phone\.name/.test(panel), 'phone names are shown as text, never as HTML');
ok(![config, app, appScript, panel, read('css', 'config.css'), read('js', 'config.js')].some(text => /pairing|paired/i.test(text)), 'nothing in the dashboard mentions pairing');
ok(app.indexOf('js/lib/phones-view.js') > 0 && app.indexOf('js/lib/phones-view.js') < app.indexOf('js/app.js'), 'the desktop window loads the password warning rule');
ok(/phone/i.test(app.slice(app.indexOf('id="password-card"'), app.indexOf('id="storage-card"'))), 'the password card says it covers phones');
ok(appScript.includes('passwordWarning(') && appScript.includes("fetch('/api/phones')"), 'a new password warns first when phones are connected');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
