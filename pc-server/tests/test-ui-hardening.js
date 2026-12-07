// UI / overlay hardening checks (audit section "UI/Overlays", findings U1-U7).
// Runs without a browser: template rendering is exercised directly, small
// dashboard functions are lifted out of config.js and run against a stub DOM,
// and the page sources are scanned for patterns that must not come back.

const fs = require('fs');
const path = require('path');
const TemplateEngine = require('../public/js/template-engine');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

function read(rel) {
  return fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
}

function listFiles(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, ext));
    else if (ext.some(e => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

// Lifts `function name(...) { ... }` (declared at two-space indent) out of a source file.
function extractFunction(source, name) {
  const start = source.indexOf(`  function ${name}(`);
  if (start === -1) throw new Error(`function ${name} not found`);
  const end = source.indexOf('\n  }', start);
  return source.slice(start, end + 4);
}

const ATTACK = '<img src=x onerror="alert(1)">';

console.log('Payment data is never treated as trusted HTML (U2)');
{
  const payment = { sender: 'Rahul', amount: '₹500', title: ATTACK, subtitle: ATTACK, mediaHtml: ATTACK, message: ATTACK };
  for (const key of ['title', 'subtitle', 'mediaHtml', 'message', 'sender']) {
    const out = TemplateEngine.render(`{{${key}}}`, { ...payment, sender: key === 'sender' ? ATTACK : 'Rahul' });
    ok(!out.includes('<img'), `{{${key}}} from a payment is escaped`);
  }

  // The alert overlay flow: text templates are rendered from the payment,
  // then placed into the custom HTML as app-built (trusted) values.
  const titleText = TemplateEngine.render('{{title}} from {{sender}}', payment);
  const subtitleText = TemplateEngine.render('{{subtitle}}', payment);
  const mediaHtml = '<img class="alert-media" src="/media/coin.gif" alt="Alert Media" />';
  const html = TemplateEngine.render(
    '{{mediaHtml}}<div class="alert-title">{{title}}</div><div class="alert-subtitle">{{subtitle}}</div><p>{{message}}</p>',
    { ...payment, mediaHtml, title: titleText, subtitle: subtitleText },
    { rawHtmlKeys: ['mediaHtml', 'title', 'subtitle'] }
  );
  ok(html.includes(mediaHtml), 'the app-built media tag is still output as HTML');
  ok(!html.includes('<img src=x'), 'no attacker markup reaches the rendered alert');
  ok(html.includes('&lt;img') && !html.includes('&amp;lt;'), 'attacker markup is shown as text, escaped exactly once');
  ok(TemplateEngine.render('{{title}}', { title: '<b>Goal</b>' }, { rawHtmlKeys: ['title'] }) === '<b>Goal</b>',
    'a key named in rawHtmlKeys is output unescaped');
  ok(TemplateEngine.render('{{title}}', { title: '<b>Goal</b>' }, true) === '&lt;b&gt;Goal&lt;/b&gt;',
    'the old boolean third argument does not switch escaping off');
}

console.log('Pages only accept window messages from their own origin (U1)');
{
  const sources = [...listFiles(path.join(PUBLIC_DIR, 'js'), ['.js']), ...listFiles(PUBLIC_DIR, ['.html'])]
    .filter(f => !f.includes(`${path.sep}vendor${path.sep}`));
  let listeners = 0;
  const unchecked = [];
  const wildcard = [];
  for (const file of sources) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (/addEventListener\(\s*['"]message['"]/.test(line)) {
        listeners++;
        if (!/\.origin !== window\.location\.origin\) return;/.test(lines[i + 1] || '')) {
          unchecked.push(`${path.relative(PUBLIC_DIR, file)}:${i + 1}`);
        }
      }
      if (/postMessage\(/.test(line) || /^\s*\}, ['"]\*['"]\);/.test(line)) {
        if (/['"]\*['"]\s*\)/.test(line)) wildcard.push(`${path.relative(PUBLIC_DIR, file)}:${i + 1}`);
      }
    });
  }
  ok(listeners >= 9, `found the message listeners to check (${listeners})`);
  ok(unchecked.length === 0, `every message listener checks the sender origin first ${unchecked.join(', ')}`);
  ok(wildcard.length === 0, `no postMessage is sent to the "*" wildcard target ${wildcard.join(', ')}`);
}

console.log('Third-party scripts are pinned and integrity-checked (U5)');
{
  const pages = listFiles(PUBLIC_DIR, ['.html']);
  const bad = [];
  let external = 0;
  for (const file of pages) {
    const tags = fs.readFileSync(file, 'utf8').match(/<script[^>]+src="https?:\/\/[^"]+"[^>]*>/g) || [];
    for (const tag of tags) {
      external++;
      const pinned = !/@latest/.test(tag) && /(@\d+\.\d+\.\d+|\/\d+\.\d+\.\d+\/)/.test(tag);
      if (!pinned || !/integrity="sha384-[A-Za-z0-9+/=]+"/.test(tag) || !/crossorigin="anonymous"/.test(tag)) {
        bad.push(`${path.basename(file)}: ${tag}`);
      }
    }
  }
  ok(external > 0, `found external script tags to check (${external})`);
  ok(bad.length === 0, `every external script has a fixed version and an integrity hash ${bad.join(' | ')}`);
}

console.log('Dashboard renders stored payment fields as text (U3)');
{
  const config = read('js/config.js');
  ok(!/\$\{tx\.(id|date|time)\b[^}]*\}/.test(config.replace(/escapeHtml\(tx\.(id|date|time)[^)]*\)/g, '')),
    'ledger rows escape the transaction id, date and time');
  ok(/data-id="\$\{TemplateEngine\.escapeHtml\(tx\.id\)\}"/.test(config), 'ledger action buttons carry an escaped id');
}

console.log('Dashboard toasts cannot inject markup (U7)');
{
  const config = read('js/config.js');
  const makeNode = (tag) => ({ tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; } });
  const toast = {
    children: [], style: {}, classList: { add() { }, remove() { } },
    appendChild(node) { this.children.push(node); },
    set textContent(value) { this.children = value ? [{ text: value }] : []; },
    set innerHTML(value) { this.rawHtml = value; }
  };
  const doc = { createElement: makeNode, createTextNode: (text) => ({ text }) };
  const showToast = new Function('el', 'document', 'window', 'lucide', 'setTimeout',
    `${extractFunction(config, 'showToast')}\n  return showToast;`)(() => toast, doc, {}, undefined, () => { });

  showToast(`<i data-lucide="user"></i> Switched to "${ATTACK}"`);
  ok(toast.rawHtml === undefined, 'toast text is never assigned as HTML');
  ok(toast.children[0].tag === 'i' && toast.children[0].attrs['data-lucide'] === 'user', 'the leading icon is still rendered');
  ok(toast.children[toast.children.length - 1].text === `Switched to "${ATTACK}"`, 'the message is inserted as plain text');
  showToast(ATTACK);
  ok(toast.children.length === 1 && toast.children[0].text === ATTACK, 'a message without an icon is plain text');
}

console.log('Release notes cannot break out of a link (U6)');
{
  const formatNotes = new Function(`${extractFunction(read('js/config.js'), 'formatReleaseNotesMarkdown')}\n  return formatReleaseNotesMarkdown;`)();
  const out = formatNotes('[click](https://example.com/"onmouseover="alert(1)) and <script>x</script>');
  ok(!/"onmouseover="/.test(out), 'a quote inside a link URL cannot add an attribute');
  ok(!out.includes('<script>'), 'tags in release notes are escaped');
  ok(formatNotes('[docs](https://example.com/a)').includes('<a href="https://example.com/a"'), 'normal links still render');
}

console.log('Widget settings values are escaped where they build HTML (U4)');
{
  const cycling = read('js/cycling-widget.js');
  ok(/src="\$\{TemplateEngine\.escapeHtml\(imageUrl\)\}"/.test(cycling), 'cycling widget escapes the image URL');
  ok(/data-lucide="\$\{TemplateEngine\.escapeHtml\(icon \|\| 'star'\)\}"/.test(cycling), 'cycling widget escapes the icon name');
  const tts = read('tts-preview.html');
  ok(!/onclick="selectVoice\('\$\{v\.id\}'\)"/.test(tts) && /selectVoice\(\$\{jsArg\(v\.id\)\}\)/.test(tts), 'voice list does not build inline handlers from raw ids');
  ok(!/title="\$\{v\.name\}"/.test(tts), 'voice list escapes voice names');
}

console.log('Custom JavaScript is gone: only HTML and CSS are customisable (U8)');
{
  const ConfigSchema = require('../public/js/lib/config-schema');
  const ConfigMigration = require('../public/js/lib/config-migration');

  const executors = [];
  for (const file of listFiles(path.join(PUBLIC_DIR, 'js'), ['.js'])) {
    if (file.endsWith('handlebars.min.js')) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (/new Function\(|\beval\(|customJS/.test(src.replace(/^\s*\/\/.*$/gm, ''))) executors.push(path.relative(PUBLIC_DIR, file));
  }
  ok(executors.length === 0, `no page script runs or stores user-written JavaScript ${executors.join(', ')}`);

  const defaults = ConfigSchema.createDefaultConfig();
  ok(!JSON.stringify(defaults).includes('customJS'), 'default settings have no customJS field');
  ok(!fs.readFileSync(path.join(__dirname, '..', 'templates', 'default-profile.json'), 'utf8').includes('customJS'),
    'the bundled default profile has no customJS field');

  // Settings saved by an older version: customJS next to every customCSS.
  const old = JSON.parse(JSON.stringify(defaults).replace(/"customCSS":/g, '"customJS":"alert(1)","customCSS":'));
  const injected = (JSON.stringify(old).match(/customJS/g) || []).length;
  const migrated = ConfigMigration.migrate(old);
  ok(injected >= 5 && !JSON.stringify(migrated).includes('customJS'), `customJS in older settings is stripped on load and save (${injected} removed)`);
  ok(migrated.widgets.goal.code.customCSS === old.widgets.goal.code.customCSS
    && migrated.alertTemplates[0].code.customHTML === old.alertTemplates[0].code.customHTML,
    'custom HTML and CSS survive the same migration unchanged');
  ok(!JSON.stringify(ConfigMigration.migrate({ enableCustomCode: true, customJS: 'alert(1)', customCSS: '.a{}' })).includes('customJS'),
    'customJS in a legacy flat config is dropped too');

  const page = read('config.html');
  ok(!/data-studio-lang="js"/.test(page) && !/custom-js"/.test(page), 'Code Studio has no JS tab or JS field');
  ok(/data-studio-lang="html"/.test(page) && /data-studio-lang="css"/.test(page), 'Code Studio keeps its HTML and CSS tabs');
}

console.log('Import: replace must be confirmed, and the result is reported in full (D2)');
(async () => {
  const config = read('js/config.js');
  const lift = (name) => new Function(`${extractFunction(config, name)}\n  return ${name};`)();
  const confirmImportMode = lift('confirmImportMode');
  const importResultText = lift('importResultText');

  let asked = 0;
  let shown = null;
  const ask = (answer) => (options) => { asked++; shown = options; return Promise.resolve(answer); };

  ok(await confirmImportMode('merge', ask(null)) === true && asked === 0, 'merge imports without a prompt');
  ok(await confirmImportMode('replace', ask(null)) === false && asked === 1, 'replace is refused when the prompt is cancelled');
  ok(await confirmImportMode('replace', ask(true)) === true && asked === 2, 'replace goes ahead only after the prompt is confirmed');
  ok(/all profiles/.test(shown.message) && /backup/.test(shown.message), 'the prompt says every profile is affected and a backup is kept');
  ok(/await confirmImportMode\(importMode,[^\n]*\)\)\) return;\s*const reader = new FileReader\(\)/.test(config),
    'the import button waits for that answer before reading the file');

  ok(importResultText({ importedCount: 3, aliasCount: 1 }) === 'Imported 3 payments and 1 aliases.', 'a plain import reports counts only');
  const full = importResultText({ importedCount: 3, aliasCount: 0, skippedCount: 2, backup: 'ledger-2026-12-07_10-00-00' });
  ok(/Skipped 2/.test(full) && /backups\/ledger-2026-12-07_10-00-00/.test(full), 'skipped rows and the backup folder are reported');

  // The dialog: a "replace" checkbox (off by default) with a warning shown only while ticked.
  const page = read('config.html');
  ok(!/select-import-mode/.test(page + config) && /<input type="checkbox" id="chk-import-replace" \/>/.test(page),
    'replace is an unticked checkbox, not a dropdown');
  ok(/id="import-replace-warning" style="display: none;">[\s\S]{0,200}all profiles/.test(page),
    'the warning starts hidden and says every profile is affected');
  ok(/el\('chk-import-replace'\)\.checked \? 'replace' : 'merge'/.test(config), 'the checkbox decides the import mode');
  ok((config.match(/el\('chk-import-replace'\)\.checked = false;\s*refreshImportDialog\(\);/g) || []).length === 2,
    'opening the dialog always starts on merge');

  const importFileLabel = lift('importFileLabel');
  ok(importFileLabel(null) === 'Choose a .zip or .csv file', 'the picker asks for a file when none is chosen');
  ok(importFileLabel({ name: 'ledger.csv', size: 300 }) === 'ledger.csv (1 KB)'
    && importFileLabel({ name: 'backup.zip', size: 3 * 1024 * 1024 }) === 'backup.zip (3.0 MB)', 'the picker shows the chosen file and its size');

  const nodes = {
    'input-import-file-picker': { files: [{ name: ATTACK, size: 2048 }] },
    'chk-import-replace': { checked: true },
    'import-file-name': {},
    'import-file-pick': { classList: { toggle(name, on) { this[name] = on; } } },
    'import-replace-warning': { style: {} }
  };
  const refresh = new Function('el', 'importFileLabel', `${extractFunction(config, 'refreshImportDialog')}\n  return refreshImportDialog;`)((id) => nodes[id], importFileLabel);
  refresh();
  ok(nodes['import-replace-warning'].style.display === 'flex', 'ticking replace shows the warning');
  ok(nodes['import-file-name'].textContent === `${ATTACK} (2 KB)` && nodes['import-file-name'].innerHTML === undefined
    && nodes['import-file-pick'].classList['has-file'] === true, 'the file name is shown as plain text');
  nodes['chk-import-replace'].checked = false;
  nodes['input-import-file-picker'].files = [];
  refresh();
  ok(nodes['import-replace-warning'].style.display === 'none' && nodes['import-file-pick'].classList['has-file'] === false,
    'unticking hides the warning again');
  ok(/#app-modal\s*\{\s*z-index:\s*100000/.test(read('css/config.css')), 'the confirm dialog is stacked above the import dialog');

  console.log(`\nUI hardening:${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
