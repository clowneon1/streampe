// Checks the shared components of the config page (public/css/config.css) after the
// unslop pass: collapsible sections, form labels, variable chips and drop zones.
// These are used by every tab, so each rule is checked once here.

const fs = require('fs');
const path = require('path');

const CSS = path.join(__dirname, '..', 'public', 'css', 'config.css');
const css = fs.readFileSync(CSS, 'utf8');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

// Body of the first rule whose selector line is exactly `selector {`.
function rule(selector) {
  const start = css.indexOf(`\n${selector} {`);
  if (start === -1) return '';
  return css.slice(start, css.indexOf('}', start));
}

console.log('\n--- Collapsible sections ---');
const summary = rule('.collapsible-summary');
ok(!/text-transform/.test(summary), 'Section titles are not uppercase');
ok(/font-weight:\s*500/.test(summary) && /font-size:\s*14px/.test(summary), 'Section titles are 14px at weight 500, no heavier');
ok(/rotate\(180deg\)/.test(css), 'The chevron turns when the section opens');
ok(/\.collapsible-summary > span:first-child > \.lucide/.test(css), 'Section icons are sized by a class, not inline styles');

console.log('\n--- Form labels ---');
const label = rule('.form-group label');
ok(!/text-transform/.test(label) && !/letter-spacing/.test(label), 'Field labels are sentence case with no tracking');
ok(/font-size:\s*12px/.test(label) && /font-weight:\s*500/.test(label), 'Field labels are 12px at weight 500');

console.log('\n--- Variable chips and drop zones ---');
const pill = rule('.var-pill');
ok(!/var\(--accent/.test(pill), 'Variable chips are neutral, not accent-coloured');
ok(!/transition:\s*all/.test(pill), 'Variable chip transition names its properties');
const pillHover = rule('.var-pill:hover');
ok(!/transform/.test(pillHover) && !/var\(--accent\)/.test(pillHover), 'Variable chip hover is a surface step, no lift or fill');
const drop = rule('.drop-zone');
ok(!/transition:\s*all/.test(drop), 'Drop zone transition names its properties');
const dragOver = rule('.drop-zone.drag-over');
ok(!/box-shadow/.test(dragOver), 'Drop zone hover has no glow');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
