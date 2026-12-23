// Checks the public website (website/index.html, faq.html, app.html, app.js, styles.css) after the
// unslop pass: the site matches the StreamPe accent by value without linking theme.css, and the
// copy and styles follow the rules: no emoji, sentence case, no ampersands or exclamation marks,
// no glows, gradients or cyan, and weights capped at 500.

const fs = require('fs');
const path = require('path');

const SITE = path.join(__dirname, '..', '..', 'website');
const THEME = path.join(__dirname, '..', 'public', 'css', 'theme.css');
const read = f => fs.readFileSync(path.join(SITE, f), 'utf8');
const pages = { 'index.html': read('index.html'), 'faq.html': read('faq.html'), 'app.html': read('app.html') };
const script = read('app.js');
const css = read('styles.css');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

// Text a visitor reads: no tags, no script or style blocks, no HTML comments.
function visibleText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const EMOJI = /\p{Extended_Pictographic}/u;

console.log('\n--- Public website (website/) ---');

// Accent matches the config page's theme by value, without linking it
const theme = fs.readFileSync(THEME, 'utf8');
const themeVal = name => (theme.match(new RegExp(`--${name}:\\s*([^;]+);`)) || [])[1]?.trim();
const siteVal = name => (css.match(new RegExp(`--${name}:\\s*([^;]+);`)) || [])[1]?.trim();
const pairs = [
  ['accent', 'accent-primary'],
  ['accent-hover', 'accent-primary-hover'],
  ['accent-light', 'accent-light'],
  ['accent-rgb', 'accent-rgb'],
  ['on-accent', 'on-accent'],
];
for (const [t, s] of pairs) {
  ok(themeVal(t) && themeVal(t) === siteVal(s), `Site --${s} matches theme --${t} (${siteVal(s)})`);
}
ok(!Object.values(pages).some(h => /<link[^>]*theme\.css/.test(h)) && !/@import[^;]*theme\.css/.test(css), 'Site does not link theme.css');

// Copy
for (const [name, html] of Object.entries(pages)) {
  const text = visibleText(html);
  ok(!EMOJI.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), `${name}: no emoji in markup`);
  ok(!/&amp;|\s&\s/.test(text), `${name}: no ampersands in visible copy`);
  ok(!/[A-Za-z0-9)"']!(?=\s|<|$)/m.test(text), `${name}: no exclamation marks in visible copy`);
}
ok(!EMOJI.test(script), 'app.js: no emoji in strings');
ok(!/[A-Za-z0-9)'"`]!(?=\s|`|')/.test(script.replace(/!==?|!!?[A-Za-z(]/g, '')), 'app.js: no exclamation marks in strings');

// Sentence case for headings, captions and questions
const KEEP = new Set(['StreamPe', 'OBS', 'PC', 'FAQ', 'GitHub', 'Android', 'APK', 'ZIP', 'UPI', 'PhonePe', 'Google', 'Pay', 'GPay',
  'Amazon', 'Tauri', 'Bun', 'UI', 'I', 'Protect', 'Play', 'Windows', 'Streamlabs', 'Studio', 'Handlebars', 'Prettier', 'OBS',
  'MIT', 'Wi-Fi', 'StreamPe.exe', 'Samsung', 'Xiaomi', 'MIUI', 'HyperOS', 'OnePlus', 'OxygenOS', 'Realme', 'Oppo', 'ColorOS',
  'Pixel', 'Motorola', 'Vivo', 'FuntouchOS', 'Redmi', 'Stock', 'One', 'Settings', 'Battery', 'Manage', 'Apps', 'App', 'Install',
  'Sleep', 'Mode', 'Restricted', 'Option', 'Canvas', 'Sandbox', 'Leaderboard', 'Recent', 'Donations', 'Goal', 'Bar', 'Widget',
  'Supporters', 'Browser', 'Source', 'Unknown', 'Donor']);
function sentenceCaseProblems(text) {
  const clean = text.replace(/&(amp|bull);/g, ' ').replace(/"[^"]*"/g, ' ').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean);
  // Title Case: a capital on each word, two or more such words with no period in between
  return words.slice(1).filter(w => /^[A-Z][a-z]/.test(w) && !KEEP.has(w.replace(/[^A-Za-z.-]/g, '')));
}
const headingTexts = [];
for (const html of Object.values(pages)) {
  for (const m of html.matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/g)) headingTexts.push(visibleText(m[1]).trim());
  for (const m of html.matchAll(/class="(?:caption-title|feature-title|category-title|setup-title|lightbox-title)"[^>]*>([^<]+)</g)) headingTexts.push(m[1].trim());
  for (const m of html.matchAll(/class="faq-question"[^>]*>\s*<span>([^<]+)<\/span>/g)) headingTexts.push(m[1].trim());
}
for (const m of script.matchAll(/title:\s*'([^']+)'/g)) headingTexts.push(m[1]);
ok(headingTexts.length >= 20, `Found ${headingTexts.length} headings and captions to check`);
const titleCase = headingTexts.map(t => [t, sentenceCaseProblems(t)]).filter(([, p]) => p.length > 0);
ok(titleCase.length === 0, `Headings and captions are sentence case${titleCase.length ? ` (still Title Case: ${titleCase.map(([t, p]) => `"${t}" → ${p.join(', ')}`).join('; ')})` : ''}`);

// Styles
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const weights = [...cssNoComments.matchAll(/font-weight:\s*(\d{3})/g)].map(m => Number(m[1]));
ok(weights.length > 10 && weights.every(w => w <= 500), `Stylesheet weights are capped at 500 (${weights.length} rules)`);
for (const [name, html] of Object.entries(pages)) {
  const inline = [...html.matchAll(/font-weight:\s*(\d{3})/g)].map(m => Number(m[1]));
  ok(inline.every(w => w <= 500), `${name}: inline and embedded weights are capped at 500`);
}
ok(!/accent-cyan|--cyan|#00f5ff/i.test(css + Object.values(pages).join('')), 'No cyan accent left');
ok(!/gradient-text/.test(css + Object.values(pages).join('')), 'No gradient text class left');
ok(!/text-shadow/.test(cssNoComments), 'No text shadows');
ok(!/box-shadow:[^;]*rgba\(\s*145/.test(cssNoComments) && !/box-shadow:[^;]*0 0 \d+px[^;]*var\(--accent/.test(cssNoComments), 'No purple glows on shadows');
const gradients = [...cssNoComments.matchAll(/(radial|linear)-gradient\(([^;]*)\)/g)].map(m => m[2]);
ok(gradients.every(g => !/145, 70, 255|var\(--accent|#9146ff/.test(g)), 'Gradients are neutral tone shifts only, no accent gradients');
ok(!/animation:/.test(cssNoComments) && !/@keyframes/.test(cssNoComments), 'No looping animation in the site stylesheet');
ok(!/text-transform:\s*uppercase/.test(cssNoComments), 'No uppercase tracked labels');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
