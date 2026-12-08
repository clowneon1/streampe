// Checks the desktop Home panel (public/app.html) after the unslop pass:
// one accent on the primary action, no glows or tracked caps, the type scale,
// weights 400 to 600, named transitions and sentence-case titles.

const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', 'public', 'app.html');
const html = fs.readFileSync(APP, 'utf8');
const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const body = html.slice(html.indexOf('<body>'));

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

function luminance(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const values = (re) => [...style.matchAll(re)].map(m => m[1].replace(/!important/, '').trim());

console.log('\n--- Home panel (app.html) ---');
ok(!/text-transform:\s*uppercase/.test(style), 'No uppercase text transform');
ok(!/letter-spacing:\s*-/.test(style), 'No negative letter spacing');
ok(!/transition:\s*all\b/.test(style), 'No transition: all');
ok(!/transform:\s*translateY/.test(style), 'No hover lift');

const shadows = values(/box-shadow:\s*([^;]+);/g);
ok(shadows.every(v => v === 'none' || v.startsWith('inset ') || v.startsWith('0 8px 24px rgba(0, 0, 0,')), 'No glow or coloured shadows (hairline insets and one neutral black shadow on the floating toast)');

const weights = values(/font-weight:\s*([^;]+);/g);
ok(weights.every(w => ['400', '500', '600'].includes(w)), `Weights are 400, 500 or 600 only (${[...new Set(weights)].join(', ')})`);

const sizes = values(/font-size:\s*([^;]+);/g).filter(v => v.endsWith('px')).map(v => parseFloat(v));
const allowedSizes = [11, 12, 13, 14, 16];
ok(sizes.every(s => allowedSizes.includes(s)), `Font sizes stay on the scale 11, 12, 13, 14, 16 (${[...new Set(sizes)].sort((a, b) => a - b).join(', ')})`);

ok(!/var\(--accent\)/.test(style.slice(style.indexOf('.tab-btn.active'), style.indexOf('.tab-btn.active') + 200)), 'Active tab is not filled with the accent');
ok(!/rgba\(145, 70, 255/.test(style.replace(/--accent-glow:[^;]+;/, '')), 'No hard-coded purple tints outside the accent token');

const accentUses = (style.match(/var\(--accent\)/g) || []).length;
ok(accentUses === 5, `Accent is used only on the primary action, the checkbox and two focus rings (${accentUses} uses)`);

ok(contrast('#18181b', '#e0a843') >= 4.5, `Dark text on the ochre primary button reaches 4.5:1 (${contrast('#18181b', '#e0a843').toFixed(2)}:1)`);

console.log('\n--- Copy ---');
ok(body.includes('Mobile &amp; OBS connection URL'), 'Card title is sentence case: "Mobile & OBS connection URL"');
ok(body.includes('>Live status<'), 'Card title is sentence case: "Live status"');
ok(body.includes('>Open folder<'), 'Card title is sentence case: "Open folder"');
ok(!/!/.test(body.replace(/<!--[\s\S]*?-->/g, '')), 'No exclamation marks in the Home panel markup');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
ok(!/showToast\('[^']*!'\)/.test(appJs), 'No exclamation marks in Home toasts');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
