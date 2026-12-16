// Checks the sign-in page (public/login.html): it uses the shared accent theme and
// font like every other page, and the files it loads are open before signing in.

const fs = require('fs');
const path = require('path');
const { requiresLogin } = require('../admin-auth');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'login.html'), 'utf8');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Sign-in page (login.html) ---');
const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
ok(sheets.includes('/css/theme.css') && sheets.includes('/css/fonts.css'), 'Loads the shared theme and fonts');
ok(sheets.every(s => !requiresLogin('GET', s)), 'Stylesheets load without signing in');
ok(/font-family: 'Geist'/.test(html), 'Uses the Geist font');
ok(/background: var\(--accent\); color: var\(--on-accent\)/.test(html), 'Button uses the accent tokens');
ok(!/#5b7cfa|#7c9cff|#0f1117|#181b24/i.test(html), 'No colours left from the old blue theme');
ok(!/font-weight:\s*(600|700|800|900)/.test(html), 'No weight above 500');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
