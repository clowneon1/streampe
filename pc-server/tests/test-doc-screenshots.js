// Checks the screenshots used by README.md and the website: each one exists, both folders hold the
// same picture, and the website carousel, its dots and the zoom gallery stay in step. Also checks
// that no page brings back the old, untrue memory figure.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let failed = 0;
function ok(cond, label) {
  if (cond) console.log(`  ✅ ${label}`);
  else { failed++; console.error(`  ❌ ${label}`); }
}

console.log('\n--- README and website screenshots ---');
const readme = [...read('README.md').matchAll(/src="(readme-assets\/[^"]+)"/g)].map(m => m[1]);
const index = read('website/index.html');
const slides = [...index.matchAll(/class="carousel-slide[^>]*>\s*<img src="([^"]+)"/g)].map(m => m[1]);
const gallery = [...read('website/app.js').matchAll(/src: '(assets\/[^']+)'/g)].map(m => m[1]);
const dots = (index.match(/<div class="dot[ "]/g) || []).length;

ok(readme.length >= 14 && slides.length >= 9, `Found ${readme.length} README images and ${slides.length} slides`);
const missing = [...readme, ...slides.map(s => `website/${s}`)].filter(f => !fs.existsSync(path.join(ROOT, f)));
ok(missing.length === 0, `Every screenshot exists${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`);
ok(JSON.stringify(slides) === JSON.stringify(gallery), 'Zoom gallery shows the same pictures as the slides, in order');
ok(dots === slides.length, `One dot per slide (${dots})`);

const unused = fs.readdirSync(path.join(ROOT, 'readme-assets')).filter(f => !readme.includes(`readme-assets/${f}`));
ok(unused.length === 0, `README uses every picture in readme-assets${unused.length ? ` (unused: ${unused.join(', ')})` : ''}`);
const differ = fs.readdirSync(path.join(ROOT, 'website', 'assets')).filter(f => {
  const twin = path.join(ROOT, 'readme-assets', f);
  return fs.existsSync(twin) && !fs.readFileSync(twin).equals(fs.readFileSync(path.join(ROOT, 'website', 'assets', f)));
});
ok(differ.length === 0, `Both folders hold the same version${differ.length ? ` (differ: ${differ.join(', ')})` : ''}`);

const claims = ['README.md', 'pc-server/README.md', 'website/index.html', 'website/app.js', 'website/faq.html', 'website/app.html'].filter(f => /25\s*MB/i.test(read(f)));
ok(claims.length === 0, `No page claims 25 MB of RAM${claims.length ? ` (${claims.join(', ')})` : ''}`);

if (failed > 0) process.exit(1);
