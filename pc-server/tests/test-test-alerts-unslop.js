// Checks the Test Alerts tab of the config page (public/config.html tab-test-panel)
// after the unslop pass: sentence-case labels and buttons, no emoji in the provider
// options or labels, and plain names for the event log.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const html = fs.readFileSync(HTML, 'utf8');
const tab = html.slice(html.indexOf('id="tab-test-panel"'), html.indexOf('<!-- Tab: Earnings overview & analytics -->'))
  .replace(/<!--[\s\S]*?-->/g, '');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
// Acronyms and product names keep their capitals.
const ACRONYMS = new Set(['URL', 'GIF', 'TTS', 'ms', 'OBS', 'ID', 'UPI', 'Google', 'Amazon', 'Pay', 'PhonePe', 'Paytm', 'BHIM']);

console.log('\n--- Test Alerts tab (config.html) ---');
const labels = [...tab.matchAll(/<label[^>]*>([^<]+)<\/label>/g)].map(m => m[1].trim());
ok(labels.length >= 6, `Found ${labels.length} labels to check`);
const titleCased = labels.filter(l => l.split(/\s+/).slice(1).some(w => /^[A-Z][a-z]/.test(w) && !ACRONYMS.has(w)));
ok(titleCased.length === 0, `Labels are sentence case${titleCased.length ? ` (still Title Case: ${titleCased.join('; ')})` : ''}`);

const buttons = [...tab.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)]
  .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
  .filter(Boolean);
const buttonCase = buttons.filter(b => b.split(' ').slice(1).some(w => /^[A-Z][a-z]/.test(w) && !ACRONYMS.has(w) && !/^\(/.test(w)));
ok(buttonCase.length === 0, `Button labels are sentence case${buttonCase.length ? ` (still Title Case: ${buttonCase.join('; ')})` : ''}`);

ok(!EMOJI.test(tab), 'No emoji in the Test Alerts tab, including the provider options');
ok(!/Event Inspector|Dispatch Console|Dispatch Custom/.test(tab), 'The event log and send action use plain names');
ok(!/!/.test(tab), 'No exclamation marks in the tab, including sample text');
ok(!/color:\s*#00e5ff/i.test(tab), 'The event log uses the neutral text colour, not a cyan accent');

const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'config.js'), 'utf8');
ok(!/Auto-Match by Amount/.test(js) && /Match by amount \(default\)/.test(js), 'The template override default reads in sentence case');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
