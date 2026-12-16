// Checks that the web UI chrome (config page, desktop window, TTS preview and index page)
// uses the theme accent through tokens, and that text on accent fills is white. Overlay
// code comments and the leaderboard glow snippet are not checked here.

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const CHROME = ['css/config.css', 'config.html', 'js/config.js', 'app.html', 'tts-preview.html', 'index.html'];
const YELLOW = /#e0a843|#c98f2e|#f2c56e|224,\s*168,\s*67/i;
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

console.log('\n--- No hard-coded accent in the web UI chrome ---');
CHROME.forEach(file => {
  const text = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  const hits = text.split('\n').filter(l => YELLOW.test(l) && !OVERLAY_SNIPPETS.test(l));
  ok(hits.length === 0, `${file} takes the accent from theme.css${hits.length ? ` (${hits.length} lines hard-code it)` : ''}`);
});

console.log('\n--- Text on accent fills is white ---');
['app.html', 'tts-preview.html', 'config.html'].forEach(file => {
  const css = stylesheetOf(file, fs.readFileSync(path.join(PUBLIC, file), 'utf8'));
  // A CSS rule that paints the accent as its background must set white text in the same rule.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => m[2]);
  const onAccent = rules.filter(body => /background:\s*var\(--accent\)/.test(body));
  const dark = onAccent.filter(body => /color:\s*#18181b/i.test(body));
  ok(dark.length === 0, `${file}: accent fills do not use dark text${dark.length ? ` (${dark.length} rules)` : ''}`);
});

const cfgCss = fs.readFileSync(path.join(PUBLIC, 'css', 'config.css'), 'utf8');
ok(/\.btn-primary \{[^}]*color:\s*var\(--on-accent\)/.test(cfgCss), 'Config primary button uses the on-accent text token');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
