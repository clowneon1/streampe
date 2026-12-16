// The copy of the settings kept in the browser: it must fit in the browser's
// storage, stay current, and never replace the real settings.

const fs = require('fs');
const path = require('path');
const StorageHelper = require('../public/js/storage');

const KEY = StorageHelper.LOCAL_STORAGE_KEY;
const QUOTA = 5 * 1024 * 1024;
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const saved = new Map();
global.localStorage = {
  getItem: k => (saved.has(k) ? saved.get(k) : null),
  setItem: (k, v) => {
    if (v.length > QUOTA) throw new Error('exceeded the quota');
    saved.set(k, String(v));
  },
  removeItem: k => saved.delete(k)
};
const warnings = [];
console.warn = (...args) => warnings.push(args.join(' '));
const answer = (body, status = 200) => { global.fetch = async () => ({ ok: status === 200, status, json: async () => JSON.parse(JSON.stringify(body)) }); };

(async () => {
  console.log('\n--- Browser settings backup ---');
  const gif = `data:image/gif;base64,${'A'.repeat(4.1 * 1024 * 1024)}`;
  const sound = `data:audio/mpeg;base64,${'B'.repeat(336 * 1024)}`;
  const icon = `data:image/png;base64,${'C'.repeat(1000)}`;
  const settings = StorageHelper.getDefaultSettings();
  const first = settings.alertTemplates[0];
  first.name = 'My design';
  first.image.imageUrl = gif;
  first.sound.soundUrl = sound;
  settings.alertTemplates.push({ ...JSON.parse(JSON.stringify(first)), id: 'tpl_second', name: 'Second', image: { ...first.image, imageUrl: gif } });
  settings.alertTemplates.push({ ...JSON.parse(JSON.stringify(first)), id: 'tpl_small', name: 'Small', image: { ...first.image, imageUrl: icon } });

  answer({ settings });
  const loaded = await StorageHelper.loadServer();
  ok(loaded.alertTemplates[0].image.imageUrl === gif && loaded.alertTemplates[0].sound.soundUrl === sound, 'the overlay itself still gets the full image and sound');
  ok(saved.has(KEY) && saved.get(KEY).length < 100000 && warnings.length === 0, 'settings with two 4 MB images fit in the browser without an error');

  const backup = StorageHelper.loadLocal();
  ok(backup.alertTemplates[0].name === 'My design' && backup.alertTemplates.length === loaded.alertTemplates.length, 'the backup keeps the design and every template');
  ok(!saved.get(KEY).includes('AAAAAAAAAA') && !saved.get(KEY).includes('BBBBBBBBBB'), 'large images and sounds are left out');
  ok(backup.alertTemplates.some(t => t.image.imageUrl === icon), 'small images are kept');
  ok(settings.alertTemplates[0].image.imageUrl === gif, 'saving the backup does not change the settings in use');

  const longText = 'x'.repeat(60000);
  StorageHelper.saveLocal({ note: longText });
  ok(JSON.parse(saved.get(KEY)).note === longText, 'long text that is not a file is kept');

  StorageHelper.saveLocal({ note: 'old' });
  ok(StorageHelper.saveLocal({ note: 'y'.repeat(QUOTA + 1) }) === false && !saved.has(KEY), 'if it still does not fit, an outdated backup is not left behind');

  answer({ settings });
  await StorageHelper.loadServer();
  answer({}, 503);
  ok((await StorageHelper.loadServer()).alertTemplates[0].name === 'My design', 'an overlay uses the backup when the server does not answer');
  ok(await StorageHelper.loadServer({ useBackup: false }).then(() => false, () => true), 'a page that can save gets an error instead of the backup');
  const configPage = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'config.js'), 'utf8');
  ok((configPage.match(/StorageHelper\.loadServer\([^)]*\)/g) || []).every(c => /useBackup: false/.test(c)) && !/StorageHelper\.loadLocal/.test(configPage), 'the settings page never loads the backup');

  console.log(`\nBrowser settings backup tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
