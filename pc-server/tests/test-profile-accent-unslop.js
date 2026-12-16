// Checks that saved profiles and the defaults follow the project accent (css/theme.css):
// the schema defaults and the shipped default profile use the theme's accent hex in colour
// fields and theme tokens in CSS, and the migration brings saved profiles onto the accent.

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

const ACCENT_HEX = '#9146ff';
const OLD_YELLOW = /#e0a843|#c98f2e|#f2c56e|224,\s*168,\s*67/i;
const theme = fs.readFileSync(path.join(ROOT, 'public', 'css', 'theme.css'), 'utf8');

console.log('\n--- Schema defaults ---');
const schemaSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'lib', 'config-schema.js'), 'utf8');
ok(!OLD_YELLOW.test(schemaSrc), 'config-schema.js ships no yellow accent defaults');
ok(/--accent:\s*#9146ff/i.test(theme) && /accentColor: '#9146ff'/.test(schemaSrc), 'Default colour fields use the same hex as theme.css');
const defaultsJson = JSON.stringify(ConfigSchema.createDefaultConfig());
ok(!OLD_YELLOW.test(defaultsJson), 'A fresh default config carries no yellow accent');

console.log('\n--- Shipped default profile ---');
const profile = fs.readFileSync(path.join(ROOT, 'templates', 'default-profile.json'), 'utf8');
ok(!OLD_YELLOW.test(profile), 'templates/default-profile.json ships no yellow accent');
ok(profile.includes(`"accentColor": "${ACCENT_HEX}"`), 'Shipped colour fields use the project accent hex');

console.log('\n--- Migration of saved profiles ---');
const saved = {
  version: 2,
  alertTemplates: [{ id: 't', name: 'Old', style: { accentColor: '#e0a843', borderColor: 'rgba(224, 168, 67, 0.3)' }, code: { customCSS: '.a { color: #9146ff; background: rgba(145, 70, 255, .2); }' } }]
};
const migrated = ConfigMigration.upgradeAccentTokens(saved);
const tpl = migrated.alertTemplates[0];
ok(tpl.style.accentColor === ACCENT_HEX, 'A profile saved with the yellow accent comes back to the project accent');
ok(tpl.style.borderColor === 'rgba(145, 70, 255, 0.3)', 'Stored rgba tints follow the project accent');
ok(tpl.code.customCSS === '.a { color: var(--accent); background: rgba(var(--accent-rgb), .2); }', 'Stored CSS uses theme tokens, so overlays follow the theme');
ok(!OLD_YELLOW.test(JSON.stringify(migrated)), 'No yellow survives the migration');
const again = ConfigMigration.upgradeAccentTokens(migrated);
ok(JSON.stringify(again) === JSON.stringify(migrated), 'The migration is idempotent');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
