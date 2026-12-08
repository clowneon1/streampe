// Checks that the web UI chrome (config page, desktop window, TTS preview and index page)
// uses the ochre accent and no longer carries the old purple. Overlay styles and stored
// default values are deliberately not part of this check.

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const CHROME = ['css/config.css', 'config.html', 'js/config.js', 'app.html', 'tts-preview.html', 'index.html'];
const PURPLE = /#9146ff|#7a26e7|#7026e7|#d5baff|#9e5aff|#8937f5|145,\s*70,\s*255/i;
// Overlay CSS that users copy into OBS keeps its colours; it is not web UI chrome.
const OVERLAY_SNIPPETS = /css-lb-glow-ranks/;

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

// Stylesheet text only: the <style> blocks in HTML, so {{placeholders}} are never read as CSS.
function stylesheetOf(file, raw) {
  if (!file.endsWith('.html')) return raw;
  return [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
}

console.log('\n--- No purple left in the web UI chrome ---');
CHROME.forEach(file => {
  const text = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  const hits = text.split('\n').filter(l => PURPLE.test(l) && !OVERLAY_SNIPPETS.test(l));
  ok(hits.length === 0, `${file} has no purple accent${hits.length ? ` (${hits.length} lines)` : ''}`);
});

console.log('\n--- Text on accent fills is dark ---');
['app.html', 'tts-preview.html', 'config.html'].forEach(file => {
  const css = stylesheetOf(file, fs.readFileSync(path.join(PUBLIC, file), 'utf8'));
  // A CSS rule that paints the accent as its background must not set white text in the same rule.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => m[2]);
  const bad = rules.filter(body => /background:\s*var\(--accent\)/.test(body) && /color:\s*#ffffff/i.test(body));
  ok(bad.length === 0, `${file}: no white text on an accent fill${bad.length ? ` (${bad.length} rules)` : ''}`);
});

const cfgCss = fs.readFileSync(path.join(PUBLIC, 'css', 'config.css'), 'utf8');
ok(/\.btn-primary \{[^}]*color:\s*var\(--on-accent\)/.test(cfgCss), 'Config primary button uses the dark on-accent text');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
