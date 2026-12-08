// Checks that the accent is defined in one place, public/css/theme.css, and that every page
// and overlay uses it through tokens. Stored profile defaults are checked separately.

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const THEME = path.join(PUBLIC, 'css', 'theme.css');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (f !== 'vendor') walk(p, out); }
    else if (/\.(html|css|js)$/.test(f)) out.push(p);
  }
  return out;
}

const HEX_ACCENT = /#e0a843|#c98f2e|#f2c56e/i;
const PURPLE = /#9146ff|#7a26e7|#7026e7|#d5baff|#9e5aff|#8937f5|#c499ff|145,\s*70,\s*255/i;
// Stored profile defaults and migrations are data, checked by their own tests.
const DATA_FILES = new Set(['js/lib/config-schema.js', 'js/lib/config-migration.js']);
const rel = p => path.relative(PUBLIC, p).split(path.sep).join('/');

console.log('\n--- One accent source ---');
const theme = fs.readFileSync(THEME, 'utf8');
const hex = (theme.match(/--accent:\s*(#[0-9a-f]{6})/i) || [])[1];
const rgb = (theme.match(/--accent-rgb:\s*(\d+),\s*(\d+),\s*(\d+)/) || []).slice(1).map(Number);
ok(hex === '#e0a843', 'theme.css defines the accent once as #e0a843');
ok(rgb.length === 3 && rgb.every((v, i) => v === parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)), 'The --accent-rgb triplet matches the hex accent');
ok(/--on-accent:\s*#18181b/i.test(theme), 'Text on accent is defined in the theme');

const files = walk(PUBLIC).map(p => ({ p, rel: rel(p), text: fs.readFileSync(p, 'utf8') }));

console.log('\n--- No hard-coded accent outside theme.css ---');
const hardcoded = files.filter(f => f.rel !== 'css/theme.css' && !DATA_FILES.has(f.rel) && HEX_ACCENT.test(f.text));
ok(hardcoded.length === 0, `No page hard-codes the ochre accent${hardcoded.length ? ` (${hardcoded.map(f => f.rel).join(', ')})` : ''}`);
const purple = files.filter(f => f.rel !== 'css/theme.css' && !DATA_FILES.has(f.rel) && f.text.split('\n').some(l => PURPLE.test(l) && !/css-lb-glow-ranks/.test(l)));
ok(purple.length === 0, `No page or overlay uses the old purple${purple.length ? ` (${purple.map(f => f.rel).join(', ')})` : ''}`);

console.log('\n--- Pages that use the accent load the theme ---');
const pages = files.filter(f => /\.html$/.test(f.rel) && /var\(--accent/.test(f.text));
ok(pages.length >= 1, `Found ${pages.length} pages that use the accent`);
pages.forEach(f => ok(/href="\/css\/theme\.css"/.test(f.text), `${f.rel} links css/theme.css`));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
