// Checks the shell of the config page (public/config.html and public/css/config.css)
// after the unslop pass: one ochre accent shared with the Earnings overview, flat
// primary buttons with dark text, no gradient or glow in the chrome, and sentence case labels.

const fs = require('fs');
const path = require('path');

const CSS = path.join(__dirname, '..', 'public', 'css', 'config.css');
const HTML = path.join(__dirname, '..', 'public', 'config.html');
const css = fs.readFileSync(CSS, 'utf8');
const html = fs.readFileSync(HTML, 'utf8');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

// Returns the body of the first rule whose selector is exactly `selector`.
function rule(selector) {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) return '';
  return css.slice(start, css.indexOf('}', start));
}

console.log('\n--- Tokens (config.css) ---');
// The accent is defined once, in css/theme.css; config.css only sets page-level tokens.
const theme = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'theme.css'), 'utf8');
const root = theme.slice(theme.indexOf(':root {'), theme.indexOf('}', theme.indexOf(':root {')));
ok(/--accent:\s*#e0a843/i.test(root), 'Accent is the ochre used by the Earnings overview');
const configRoot = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
ok(/--accent-glow:\s*transparent/.test(configRoot), 'Accent glow is removed on the config page (no glows in the chrome)');
ok(/--on-accent:\s*#18181b/i.test(root), 'Text on accent fills is the dark ramp colour');

console.log('\n--- Buttons ---');
const primary = rule('.btn-primary');
ok(/color:\s*var\(--on-accent\)/.test(primary) && !/color:\s*#ffffff/.test(primary), 'Primary button uses dark text on the ochre accent');
ok(!/box-shadow/.test(rule('.btn-primary:hover')), 'Primary button hover has no glow');
const record = rule('.btn-record-payment');
ok(!/gradient/.test(record), 'Record payment button is flat, not a gradient');
ok(!/box-shadow:\s*0 2px 10px/.test(record), 'Record payment button has no coloured shadow');

console.log('\n--- Shell chrome ---');
ok(!/linear-gradient/.test(rule('.brand-icon')), 'Brand tile is flat');
ok(!/text-transform:\s*uppercase/.test(rule('.brand-sub')), 'Brand subtitle is sentence case');
ok(!/text-transform:\s*uppercase/.test(rule('.profile-label')), 'Profile label is sentence case');
ok(!/text-transform:\s*uppercase/.test(rule('.top-ip-label')), 'Mobile IP label is sentence case');
const active = rule('.tab-btn.active');
ok(!/border-left/.test(active), 'Active nav item is a surface step, not a thick coloured bar');
ok(!/gradient/.test(css.slice(css.indexOf('.resizer-gutter:hover'), css.indexOf('.resizer-gutter:hover') + 120)), 'Resizer hover has no glow');
ok(/box-shadow:\s*0 0 0 1px var\(--accent\)/.test(rule('.form-control:focus')), 'Focus ring is a solid accent ring');

console.log('\n--- Markup (config.html) ---');
const loader = html.slice(html.indexOf('id="dashboard-boot-loader"'), html.indexOf('<div class="app-container">'));
ok(!/linear-gradient/.test(loader), 'Boot loader tile is flat');
ok(/Loading settings/.test(loader) && !/analytics\.\.\./.test(loader), 'Boot loader copy is a short plain line');
ok(!/text-transform:\s*uppercase/.test(html.slice(html.indexOf('id="nav-update-pill"'), html.indexOf('id="nav-update-pill"') + 400)), 'Updates badge is sentence case');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
