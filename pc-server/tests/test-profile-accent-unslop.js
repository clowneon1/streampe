// Checks that saved profiles and the defaults follow the project accent (css/theme.css):
// the schema defaults and the shipped default profile carry no purple, colour fields keep
// hex values, stored CSS uses theme tokens, and the migration upgrades old purple profiles.

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const ConfigSchema = require('../public/js/lib/config-schema');
const ConfigMigration = require('../public/js/lib/config-migration');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const PURPLE = /#9146ff|#7a26e7|#d5baff|#c499ff|145,\s*70,\s*255/i;
const THEME_HEX = '#e0a843';
const theme = fs.readFileSync(path.join(ROOT, 'public', 'css', 'theme.css'), 'utf8');

console.log('\n--- Schema defaults ---');
const schemaSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'lib', 'config-schema.js'), 'utf8');
ok(!PURPLE.test(schemaSrc), 'config-schema.js ships no purple defaults');
ok(/--accent:\s*#e0a843/i.test(theme) && /'#e0a843'/.test(schemaSrc), 'Default colour fields use the same hex as theme.css');
const defaults = ConfigSchema.createDefaultConfig();
const defaultCss = JSON.stringify(defaults);
ok(!PURPLE.test(defaultCss), 'A fresh default config carries no purple anywhere');

console.log('\n--- Shipped default profile ---');
const profile = fs.readFileSync(path.join(ROOT, 'templates', 'default-profile.json'), 'utf8');
ok(!PURPLE.test(profile), 'templates/default-profile.json ships no purple');
ok(profile.includes('var(--accent)') || profile.includes('var(--accent-light)'), 'Shipped CSS refers to theme tokens');

console.log('\n--- Migration of saved purple profiles ---');
const legacy = {
  version: 2,
  alertTemplates: [{ id: 't', name: 'Old', style: { accentColor: '#9146ff', borderColor: 'rgba(145, 70, 255, 0.3)' }, code: { customCSS: '.a { color: #9146ff; background: rgba(145, 70, 255, .2); }' } }]
};
const migrated = ConfigMigration.upgradeAccentTokens(legacy);
const tpl = migrated.alertTemplates[0];
ok(tpl.style.accentColor === THEME_HEX, 'Stored accent colour becomes the project accent hex (colour pickers need hex)');
ok(tpl.style.borderColor === 'rgba(224, 168, 67, 0.3)', 'Stored rgba tints move to the project accent');
ok(tpl.code.customCSS === '.a { color: var(--accent); background: rgba(var(--accent-rgb), .2); }', 'Stored CSS uses theme tokens, so overlays follow the theme');
ok(!PURPLE.test(JSON.stringify(migrated)), 'No purple survives the migration');
const again = ConfigMigration.upgradeAccentTokens(migrated);
ok(JSON.stringify(again) === JSON.stringify(migrated), 'The migration is idempotent');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
