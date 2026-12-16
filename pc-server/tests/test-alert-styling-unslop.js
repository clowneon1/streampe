// Checks the Alert Styling tab of the config page (public/config.html tab-style) after the
// unslop pass: sentence-case headings, labels and section titles, no ampersands in labels,
// theme tokens instead of hard-coded white, and one weight for emphasis.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const html = fs.readFileSync(HTML, 'utf8');
const tab = html.slice(html.indexOf('<div class="tab-content" id="tab-style">'), html.indexOf('<div class="tab-content" id="tab-goal">'))
  .replace(/<!--[\s\S]*?-->/g, '');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
// Units, acronyms and product names keep their capitals.
const KEEP = new Set(['px', 'em', 'rem', 'vw', 'vh', 'ms', 'URL', 'OBS', 'ID', 'GIF', 'TTS', 'CSS', 'HTML', 'Code', 'Studio', 'UPPERCASE', 'Segoe', 'UI', 'Inter', 'Outfit', 'Poppins', 'Roboto', 'Montserrat', 'Arial']);
function titleWords(text) {
  return text.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, 'and').split(/\s+/).filter(Boolean).slice(1)
    .filter(w => /^[A-Z][a-z]/.test(w) && !KEEP.has(w.replace(/[^A-Za-z]/g, '')));
}

console.log('\n--- Alert Styling tab (config.html) ---');
const labels = [...tab.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/g)].map(m => m[1]);
ok(labels.length >= 15, `Found ${labels.length} labels to check`);
const labelCase = labels.filter(l => titleWords(l).length > 0);
ok(labelCase.length === 0, `Labels are sentence case${labelCase.length ? ` (still Title Case: ${labelCase.map(l => l.trim()).join('; ')})` : ''}`);

const titles = [...tab.matchAll(/<span><i data-lucide="[a-z-]+"[^>]*><\/i>\s*([^<]+?)<\/span>/g)].map(m => m[1]);
ok(titles.length >= 5, `Found ${titles.length} section titles to check`);
const titleCase = titles.filter(t => titleWords(t).length > 0);
ok(titleCase.length === 0, `Section titles are sentence case${titleCase.length ? ` (still Title Case: ${titleCase.join('; ')})` : ''}`);

const heading = tab.match(/<h2 class="panel-title">([^<]+)<\/h2>/);
ok(heading && titleWords(heading[1]).length === 0, 'Panel title is sentence case');
ok(!/&amp;/.test(tab.replace(/<!--[\s\S]*?-->/g, '').replace(/code[\s\S]{0,0}/, '')) || !/<label[^>]*>[^<]*&amp;/.test(tab), 'No ampersands in labels');
ok(!EMOJI.test(tab), 'No emoji in the Alert Styling tab');
ok(!/!/.test(tab), 'No exclamation marks in the Alert Styling tab');
ok(!/color:\s*#ffffff/i.test(tab), 'Text uses theme tokens, not hard-coded white');
ok(!/font-weight:\s*(600|700)/.test(tab), 'No emphasis above weight 500 in the tab');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
