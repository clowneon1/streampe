// Checks that every file holding the app version agrees, for the PC app and the Android app.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const find = (f, re) => (read(f).match(re) || [])[1];

let passed = 0;
let failed = 0;
function same(actual, expected, label) {
  if (actual === expected) { passed++; console.log(`  ✅ ${label} is ${expected}`); }
  else { failed++; console.error(`  ❌ ${label} is ${actual}, expected ${expected}`); }
}

console.log('\n--- PC app version ---');
const pc = JSON.parse(read('pc-server/package.json')).version;
const lock = JSON.parse(read('pc-server/package-lock.json'));
same(lock.version, pc, 'package-lock.json');
same(lock.packages[''].version, pc, 'package-lock.json root package');
same(require('../constants').APP_VERSION, pc, 'constants.js');
same(JSON.parse(read('pc-server/src-tauri/tauri.conf.json')).version, pc, 'tauri.conf.json');
same(find('pc-server/src-tauri/Cargo.toml', /^version\s*=\s*"([^"]+)"/m), pc, 'Cargo.toml');
same(find('pc-server/src-tauri/Cargo.lock', /name = "streampe"\r?\nversion = "([^"]+)"/), pc, 'Cargo.lock');

console.log('\n--- Android app version ---');
const android = find('android-app/app/build.gradle', /versionName "([^"]+)"/);
same(find('android-app/app/src/main/java/com/clowneon1/streampe/AppConstants.kt', /APP_VERSION = "([^"]+)"/), android, 'AppConstants.kt');
same(find('android-app/app/src/main/res/layout/activity_about.xml', /android:text="v([\d.]+)"/), android, 'activity_about.xml');
same(find('android-app/app/src/main/res/layout/dialog_about.xml', /android:text="v([\d.]+)"/), android, 'dialog_about.xml');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
