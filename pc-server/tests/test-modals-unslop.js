// Checks the shared modals and the select options that carry emoji on the config page
// (public/config.html) after the unslop pass: no emoji in select options, placeholders or the
// toast, sentence-case modal copy, "and" instead of ampersands, and weights capped at 500.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const html = fs.readFileSync(HTML, 'utf8');
const modals = html.slice(html.indexOf('UNIVERSAL MODAL SYSTEM'), html.indexOf('Fullscreen Advanced Code'))
  .replace(/<!--[\s\S]*?(-->|$)/g, '');
const toast = (html.match(/<div id="toast"[^>]*>([^<]*)<\/div>/) || [])[1] || '';
const options = [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(m => m[1]);
const placeholders = [...html.matchAll(/placeholder="([^"]*)"/g)].map(m => m[1]);

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /\p{Extended_Pictographic}/u;
const KEEP = new Set(['PhonePe', 'Google', 'Pay', 'Amazon', 'Paytm', 'BHIM', 'UPI', 'ZIP', 'CSV', 'VIP', 'Code', 'OBS', 'Studio', 'Top', 'Current', 'Custom', 'CSS', 'HTML']);
function titleWords(text) {
  return text.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, 'and').split(/\s+/).filter(Boolean).slice(1)
    .filter(w => /^[A-Z][a-z]/.test(w) && !KEEP.has(w.replace(/[^A-Za-z]/g, '')));
}

console.log('\n--- Modals, toast and select options (config.html) ---');
ok(options.length > 20, `Found ${options.length} select options to check`);
ok(!options.some(o => EMOJI.test(o)), 'No emoji in select options');
ok(!placeholders.some(p => EMOJI.test(p)), 'No emoji in placeholders');
ok(!EMOJI.test(toast) && !/!/.test(toast), `Toast copy has no emoji or exclamation mark ("${toast}")`);
ok(toast === 'Settings saved', 'Toast reads "Settings saved"');

const labels = [...modals.matchAll(/<label[^>]*>([^<]*)<\/label>/g)].map(m => m[1]);
ok(labels.length >= 8, `Found ${labels.length} modal labels to check`);
const labelCase = labels.filter(l => titleWords(l).length > 0);
ok(labelCase.length === 0, `Modal labels are sentence case${labelCase.length ? ` (still Title Case: ${labelCase.join('; ')})` : ''}`);
ok(!/&amp;/.test(modals), 'No ampersands in modal copy');
ok(!/!/.test(modals.replace(/!important/g, '')), 'No exclamation marks in modal copy');
ok(!EMOJI.test(modals), 'No emoji in modal copy');
ok(!/font-weight:\s*(600|700|800|900)/.test(modals), 'No emphasis above weight 500 in modals');
ok(!/color:\s*#ffffff/i.test(modals), 'Modal text uses theme tokens, not hard-coded white');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
