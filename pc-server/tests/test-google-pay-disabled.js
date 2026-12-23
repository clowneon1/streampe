// Checks that the phone app offers Google Pay nowhere while it is switched off
// (SupportedApps.kt). The forwarding rule itself is covered by SupportedAppsTest.kt.

const fs = require('fs');
const path = require('path');

const MAIN = path.join(__dirname, '..', '..', 'android-app', 'app', 'src', 'main');
const kt = f => fs.readFileSync(path.join(MAIN, 'java', 'com', 'clowneon1', 'streampe', f), 'utf8');

let failed = 0;
function ok(cond, label) {
  if (cond) console.log(`  ✅ ${label}`);
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Google Pay switched off in the phone app ---');
ok(/SupportedApps\.enabledOnly\(prefs\.getStringSet\("selected_packages"/.test(kt('AppPrefs.kt')), 'A saved Google Pay choice is ignored');
ok(/checkbox\.isEnabled = enabled/.test(kt('AppListAdapter.kt')) && /Coming soon/.test(kt('AppListAdapter.kt')), 'The app list shows it as coming soon');
for (const f of ['TestAlertFragment.kt', 'NotificationTesterActivity.kt']) {
  ok(/\.filter \{ SupportedApps\.isEnabled\(it\.pkg\) \}/.test(kt(f)), `${f} leaves out its test presets`);
}
const layouts = path.join(MAIN, 'res', 'layout');
const mentions = fs.readdirSync(layouts).filter(f => /google pay/i.test(fs.readFileSync(path.join(layouts, f), 'utf8')));
ok(mentions.length === 0, `No screen text promises Google Pay ${mentions.join(', ')}`);
ok(!/Google Pay/.test(kt('SetupActivity.kt')), 'Setup text does not promise Google Pay');

console.log('\n--- Google Pay is coming soon in the docs and website ---');
const ROOT = path.join(__dirname, '..', '..');
for (const f of ['README.md', 'FAQ.md', 'website/index.html', 'website/faq.html', 'website/app.js']) {
  const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/).filter(l => /google pay|gpay/i.test(l));
  const followed = fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(lines.every(l => /coming soon/i.test(l) || /<td><strong>Google Pay/.test(l)), `${f} mentions it only as coming soon`);
  if (f === 'website/faq.html') ok(/Google Pay \(GPay\)<\/strong><\/td>\s*<td><span class="badge-neutral">Coming soon</.test(followed), 'The website support table says coming soon');
}

if (failed > 0) process.exit(1);
