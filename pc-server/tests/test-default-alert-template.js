// Default alert look (v2.5): transparent background, no side accent.
// New installs and "reset to default" get it; saved settings are left alone.

const fs = require('fs');
const path = require('path');
const ConfigSchema = require('../public/js/lib/config-schema');
const ConfigMigration = require('../public/js/lib/config-migration');

const ROOT = path.join(__dirname, '..');
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

function ruleBody(css, selector) {
  const start = css.indexOf(`${selector} {`);
  return start === -1 ? '' : css.slice(start, css.indexOf('}', start));
}

console.log('Default settings');
{
  const config = ConfigSchema.createDefaultConfig();
  const tpl = config.alertTemplates[0];
  ok(tpl.style.backgroundOpacity === 0, 'default alert template has a transparent background');
  ok(tpl.style.borderWidth === 0, 'default alert template has no side accent');
  ok(config.widgets.alert.style.backgroundOpacity === 0 && config.widgets.alert.style.borderWidth === 0,
    'alert widget defaults match');
  ok(tpl.text.titleTemplate === '{{sender}} sent {{amount}}', 'default title text is unchanged');
}

console.log('Default custom CSS (Code Studio reset)');
{
  const css = ConfigSchema.DEFAULT_CODE.alert.customCSS;
  const box = ruleBody(css, '.alert-box');
  ok(/background:\s*transparent/.test(box), 'alert box background is transparent');
  ok(!/border-left/.test(css), 'no side accent border anywhere in the default CSS');
  ok(!/backdrop-filter/.test(css) && /box-shadow:\s*none/.test(box), 'no blur or card shadow');
  ok(/text-shadow:/.test(box), 'text has an outline so it stays readable without a card');
  ok(!/background:/.test(ruleBody(css, '.alert-message')), 'message has no pill background');
}

console.log('Shipped default profile');
{
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'templates', 'default-profile.json'), 'utf8'));
  const tpl = profile.alertTemplates.find(t => t.id === profile.activeTemplateId);
  ok(tpl.style.backgroundOpacity === 0 && tpl.style.borderWidth === 0, 'active template is transparent with no side accent');
  ok(tpl.code.customCSS === ConfigSchema.DEFAULT_CODE.alert.customCSS, 'its custom CSS is the schema default');
  ok(profile.widgets.alert.style.backgroundOpacity === 0 && profile.widgets.alert.style.borderWidth === 0, 'alert widget block matches');
  const migrated = ConfigMigration.migrate(profile).alertTemplates.find(t => t.id === profile.activeTemplateId);
  ok(migrated.style.backgroundOpacity === 0 && migrated.style.borderWidth === 0, 'the look survives loading through the migration');
}

console.log('Existing users keep their look');
{
  const saved = ConfigSchema.createDefaultConfig();
  Object.assign(saved.alertTemplates[0].style, { backgroundOpacity: 85, borderWidth: 4 });
  saved.alertTemplates[0].code.customCSS = '.alert-box { border-left: 4px solid red; }';
  const tpl = ConfigMigration.migrate(JSON.parse(JSON.stringify(saved))).alertTemplates[0];
  ok(tpl.style.backgroundOpacity === 85 && tpl.style.borderWidth === 4, 'saved opacity and accent width are not overwritten');
  ok(tpl.code.customCSS === '.alert-box { border-left: 4px solid red; }', 'saved custom CSS is not overwritten');
}

console.log('Overlay rendering');
{
  const overlayCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'overlay.css'), 'utf8');
  const bare = ruleBody(overlayCss, '.alert-box.alert-box--bare');
  ok(/box-shadow:\s*none/.test(bare) && /backdrop-filter:\s*none/.test(bare) && /background-color:\s*transparent/.test(bare),
    'transparent alerts drop the card shadow and blur');
  ok(/text-shadow:/.test(bare), 'transparent alerts outline their text');
  const overlayJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'overlay.js'), 'utf8');
  ok(/backgroundOpacity\) === 0;/.test(overlayJs) && /isBare \? ' alert-box--bare' : ''/.test(overlayJs),
    'the overlay marks an alert as bare only when background opacity is 0');
}

console.log(`\nDefault alert template: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
