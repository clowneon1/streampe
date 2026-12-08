// Checks the Updates tab of the config page (public/config.html tab-updates) after the
// unslop pass: sentence-case headings and actions, neutral colours instead of cyan tints,
// one heading weight, and no exclamation marks or undefined colour tokens.

const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, '..', 'public', 'config.html');
const html = fs.readFileSync(HTML, 'utf8');
const tab = html.slice(html.indexOf('id="tab-updates"'), html.indexOf('<!-- Form Action Buttons Bar'))
  .replace(/<!--[\s\S]*?-->/g, '');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}]/u;

console.log('\n--- Updates tab (config.html) ---');
ok(/> Software updates<\/h2>/.test(tab), 'Heading is sentence case: Software updates');
ok(/Check for updates</.test(tab), 'Check action is sentence case');
ok(/Download latest release \(\.zip\)/.test(tab), 'Download action is sentence case');
ok(/How to update StreamPe:/.test(tab), 'Guide heading is sentence case');
ok(/Checking for updates</.test(tab), 'Status headline is sentence case');
ok(!/!/.test(tab), 'No exclamation marks in the Updates tab');
ok(!EMOJI.test(tab), 'No emoji in the Updates tab');
ok(!/#f1f5f9/i.test(tab), 'Headings use the main text token, not a hard-coded colour');
ok(!/var\(--text\)/.test(tab), 'No reference to an undefined --text colour token');
ok(!/font-weight:\s*700/.test(tab), 'No heading uses weight 700');
ok(!/rgba\(0,\s*229,\s*255/.test(tab), 'No cyan tints; the surfaces are neutral');
ok(/id="tab-update-release-title">What's new in this release</.test(tab), 'Release notes heading is sentence case');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'config.css'), 'utf8');
ok(/\.btn \{[^}]*text-decoration:\s*none/.test(css), 'Button links drop the underline');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
