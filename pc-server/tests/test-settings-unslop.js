// Checks the Settings tab of the desktop window (public/app.html and js/app.js)
// after the unslop pass: sentence-case titles, styles in classes instead of
// inline values, no decorative glyphs and no exclamation marks in its messages.

const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', 'public', 'app.html');
const APP_JS = path.join(__dirname, '..', 'public', 'js', 'app.js');
const html = fs.readFileSync(APP, 'utf8');
const js = fs.readFileSync(APP_JS, 'utf8');
const settings = html.slice(html.indexOf('id="tab-settings"'), html.indexOf('<div id="toast">'));

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- Settings tab (app.html) ---');
const titles = [...settings.matchAll(/class="(?:card-title|checkbox-title)"[^>]*>([^<]+)</g)].map(m => m[1].trim());
ok(titles.length >= 8, `Found ${titles.length} titles to check`);
const titleCase = titles.filter(t => /^[A-Z][a-z]+ [A-Z]/.test(t.replace(/&amp;/g, '&')) && !/^(OBS|Wi)/.test(t));
ok(titleCase.length === 0, `Titles are sentence case${titleCase.length ? ` (still Title Case: ${titleCase.join('; ')})` : ''}`);

const inlineStyles = [...settings.matchAll(/style="([^"]*)"/g)].map(m => m[1]).filter(s => !/^display: none;?$/.test(s.trim()));
ok(inlineStyles.length === 0, `No inline styles in the Settings tab except JS-controlled display: none${inlineStyles.length ? ` (found: ${inlineStyles.join(' | ')})` : ''}`);

ok(/\.checkbox-sub \{[^}]*overflow-wrap:\s*anywhere/.test(html), 'Long values such as storage paths wrap instead of pushing the buttons off the window');
ok(!/↻/.test(html), 'No decorative glyph in the restart hint');
ok(/Requires a restart to take effect/.test(settings), 'Restart hint reads as a plain sentence');
ok(!/text-transform:\s*uppercase/.test(html), 'No uppercase text transform anywhere in app.html');

console.log('\n--- Settings messages (app.js) ---');
const toasts = [...js.matchAll(/showToast\(([^;]*)\);/g)].map(m => m[1]);
const bang = toasts.filter(t => /!/.test(t));
ok(bang.length === 0, `No exclamation marks in messages${bang.length ? ` (found: ${bang.join('; ')})` : ''}`);
ok(js.includes("'Start on boot enabled'") && js.includes("'Start minimized disabled'"), 'Toggle messages are sentence case');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
