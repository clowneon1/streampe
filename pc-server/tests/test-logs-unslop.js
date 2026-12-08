// Checks the Logs tab of the config page (public/config.html tab-server-logs) after the
// unslop pass: sentence-case labels and buttons, no emoji, neutral terminal colours, and
// a status dot that uses the theme's success colour.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const html = fs.readFileSync(HTML, 'utf8');
const tab = html.slice(html.indexOf('id="tab-server-logs"'), html.indexOf('<!-- ── TAB: In-App Updates'))
  .replace(/<!--[\s\S]*?-->/g, '');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
// Log levels are codes, so they stay in capitals; so do the product and format names.
const KEEP = new Set(['INFO', 'WARN', 'ERROR', 'DEDUP', 'PARSE', 'EVENT', 'ALL', 'OBS', 'PhonePe', 'Google', 'Pay', 'Amazon', 'UPI', 'ID']);

console.log('\n--- Logs tab (config.html) ---');
const labels = [...tab.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/g)]
  .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
ok(labels.length >= 2, `Found ${labels.length} labels to check`);
const labelCase = labels.filter(l => l.split(' ').slice(1).some(w => /^[A-Z][a-z]/.test(w) && !KEEP.has(w)));
ok(labelCase.length === 0, `Labels are sentence case${labelCase.length ? ` (still Title Case: ${labelCase.join('; ')})` : ''}`);

const buttons = [...tab.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)]
  .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
const buttonCase = buttons.filter(b => b.split(' ').slice(1).some(w => /^[A-Z][a-z]/.test(w) && !KEEP.has(w)));
ok(buttonCase.length === 0, `Button labels are sentence case${buttonCase.length ? ` (still Title Case: ${buttonCase.join('; ')})` : ''}`);

ok(!EMOJI.test(tab), 'No emoji in the Logs tab');
ok(!/Real-Time Server Logs/.test(tab), 'Panel title is sentence case');
ok(!/ALL Levels|Log Date:|Today \(Active\)|Loading server logs\.\.\./.test(tab), 'Option and status text is plain sentence case');
ok(!/#00e676|#030712|#f1f5f9|#64748b/i.test(tab), 'Status dot and terminal use theme colours, not hard-coded ones');
ok(/background:\s*var\(--success\)/.test(tab), 'Status dot uses the success colour');
ok(!/!/.test(tab), 'No exclamation marks in the Logs tab');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
