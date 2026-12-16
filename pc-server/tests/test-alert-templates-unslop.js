// Checks the Alert Templates tab of the config page (public/config.html tab-text and
// public/js/config.js template code) after the unslop pass: sentence-case labels and titles,
// no emoji in its labels or messages, no inline icon sizing, and plain pluralisation.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const JS = path.join(__dirname, '..', 'public', 'js', 'config.js');
const html = fs.readFileSync(HTML, 'utf8');
const js = fs.readFileSync(JS, 'utf8');
const tab = html.slice(html.indexOf('id="tab-text"'), html.indexOf('id="tab-style"'));

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;
const ACRONYMS = new Set(['URL', 'GIF', 'TTS', 'ms', 'OBS', 'ID']);

console.log('\n--- Alert Templates tab (config.html) ---');
const labels = [...tab.matchAll(/<label[^>]*>([^<]+)<\/label>/g)].map(m => m[1].trim());
ok(labels.length >= 6, `Found ${labels.length} labels to check`);
const titleCased = labels.filter(l => l.split(/\s+/).slice(1).some(w => /^[A-Z][a-z]/.test(w) && !ACRONYMS.has(w)));
ok(titleCased.length === 0, `Labels are sentence case${titleCased.length ? ` (still Title Case: ${titleCased.join('; ')})` : ''}`);

const sections = [...tab.matchAll(/<span><i data-lucide="[a-z-]+"><\/i> ([^<]+)<\/span>/g)].map(m => m[1].trim());
ok(sections.length === 4, 'Each of the four section titles is one plain line with its icon');
const sectionCase = sections.filter(t => t.split(/\s+/).slice(1).some(w => /^[A-Z][a-z]/.test(w)));
ok(sectionCase.length === 0, `Section titles are sentence case${sectionCase.length ? ` (still Title Case: ${sectionCase.join('; ')})` : ''}`);

const inlineIcons = tab.match(/<i data-lucide="[a-z-]+"\s+style="[^"]*"/g) || [];
ok(inlineIcons.length === 0, `No icon sizing set inline in this tab${inlineIcons.length ? ` (found ${inlineIcons.length})` : ''}`);
ok(!/margin-top: 16px/.test(tab), 'Section spacing comes from the tab gap, not inline margins');
ok(!/Drag &amp; Drop|\.\.\./.test(tab), 'Drop hints are plain text, no ampersand shorthand or ellipsis');
ok(!EMOJI.test(tab), 'No emoji in the tab');
ok(!/!/.test(tab.replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/, '')), 'No exclamation marks in the tab');

console.log('\n--- Alert Templates messages (config.js) ---');
ok(!/⭐/.test(js), 'No star emoji in the template list or messages');
ok(!/template\(s\)/.test(js), 'Template count is pluralised, not written as template(s)');
ok(/'template' : 'templates'/.test(js), 'Template count reads "1 template" and "2 templates"');
ok(/showToast\('<i data-lucide="star"><\/i> "' \+ template\.name \+ '" is now the fallback template'\)/.test(js), 'The fallback toast uses a line icon, not an emoji');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
