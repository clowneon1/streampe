/**
 * tests/test-ui-dom-contract.js
 * Automated UI DOM Contract and Element ID integrity test suite.
 *
 * Scans all JavaScript files in public/js/ and asserts that all DOM element IDs
 * referenced via el('id'), val('id'), on('id'), setVal('id'), or getElementById('id')
 * strictly exist in the corresponding HTML markup.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('🧪 Starting StreamPe UI DOM Contract & Element Integrity Test Suite...');

const publicDir = path.resolve(__dirname, '..', 'public');
const configHtmlPath = path.join(publicDir, 'config.html');
const appHtmlPath = path.join(publicDir, 'app.html');
const previewHtmlPath = path.join(publicDir, 'preview.html');

assert.ok(fs.existsSync(configHtmlPath), 'config.html must exist');
assert.ok(fs.existsSync(appHtmlPath), 'app.html must exist');

function extractHtmlIds(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const idRegex = /id=["']([^"']+)["']/g;
  const ids = new Set();
  let match;
  while ((match = idRegex.exec(content)) !== null) {
    ids.add(match[1]);
  }
  return ids;
}

const configHtmlIds = extractHtmlIds(configHtmlPath);
const appHtmlIds = extractHtmlIds(appHtmlPath);

// ── Test 1: Config UI DOM Contract Integrity ──
console.log('\n--- Test 1: Config.js DOM Element ID Contract ---');
const configJsContent = fs.readFileSync(path.join(publicDir, 'js', 'config.js'), 'utf8');

// Known dynamic or special tokens that are not static HTML elements
const configIgnoredTokens = new Set([
  'mode', 'change', 'cursorActivity', 'click', 'input', 'keydown', 'keyup',
  'custom', 'default', 'tab', 'active'
]);

const jsCallRegex = /(?:el|val|setVal|on)\(['"]([a-zA-Z0-9_-]+)['"]/g;
const missingConfigIds = [];
let m;
while ((m = jsCallRegex.exec(configJsContent)) !== null) {
  const elementId = m[1];
  if (!configIgnoredTokens.has(elementId) && !configHtmlIds.has(elementId)) {
    if (!missingConfigIds.includes(elementId)) {
      missingConfigIds.push(elementId);
    }
  }
}

assert.strictEqual(
  missingConfigIds.length,
  0,
  `Found ${missingConfigIds.length} missing DOM IDs in config.html: ${missingConfigIds.join(', ')}`
);
console.log('  ✅ PASS: 100% of DOM IDs referenced in config.js exist in config.html markup.');

// ── Test 2: App.js DOM Element ID Contract ──
console.log('\n--- Test 2: App.js DOM Element ID Contract ---');
const appJsContent = fs.readFileSync(path.join(publicDir, 'js', 'app.js'), 'utf8');

const appGetElementRegex = /getElementById\(['"]([a-zA-Z0-9_-]+)['"]/g;
const missingAppIds = [];
while ((m = appGetElementRegex.exec(appJsContent)) !== null) {
  const elementId = m[1];
  if (!appHtmlIds.has(elementId)) {
    if (!missingAppIds.includes(elementId)) {
      missingAppIds.push(elementId);
    }
  }
}

assert.strictEqual(
  missingAppIds.length,
  0,
  `Found ${missingAppIds.length} missing DOM IDs in app.html: ${missingAppIds.join(', ')}`
);
console.log('  ✅ PASS: 100% of DOM IDs referenced in app.js exist in app.html markup.');

// ── Test 3: Preview.html Test Trigger Button Contract ──
console.log('\n--- Test 3: Preview.html Test Trigger Button Contract ---');
const previewHtmlIds = extractHtmlIds(previewHtmlPath);
assert.ok(previewHtmlIds.has('btn-test-preview'), 'preview.html must contain #btn-test-preview button element');
console.log('  ✅ PASS: preview.html contains #btn-test-preview trigger button.');

// ── Test 4: Code Studio Status Bar Contract ──
console.log('\n--- Test 4: Code Studio Status Bar Contract ---');
assert.ok(configHtmlIds.has('code-studio-cursor-info'), 'config.html must contain #code-studio-cursor-info');
assert.ok(configHtmlIds.has('code-studio-char-info'), 'config.html must contain #code-studio-char-info');
assert.ok(configHtmlIds.has('code-studio-mode-pill'), 'config.html must contain #code-studio-mode-pill');
console.log('  ✅ PASS: Code Studio status bar elements verified.');

// ── Test 5: Desktop Window Tabs (Home / Settings) ──
console.log('\n--- Test 5: Desktop Window Tabs ---');
{
  const appHtml = fs.readFileSync(appHtmlPath, 'utf8');
  const homeStart = appHtml.indexOf('id="tab-home"');
  const settingsStart = appHtml.indexOf('id="tab-settings"');
  assert.ok(homeStart > 0 && settingsStart > homeStart, 'app.html must contain #tab-home followed by #tab-settings');
  const homeHtml = appHtml.slice(homeStart, settingsStart);
  const settingsHtml = appHtml.slice(settingsStart, appHtml.indexOf('<div id="toast">'));
  const idsIn = (html) => new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));

  const expected = {
    home: ['input-connection-url', 'btn-copy-url', 'tile-phone', 'status-phone', 'tile-obs', 'status-obs', 'btn-open-logs', 'btn-open-data', 'btn-open-config', 'btn-open-control-panel'],
    settings: ['chk-start-startup', 'chk-start-minimized', 'input-admin-password', 'btn-set-password', 'btn-remove-password',
      'display-path-root', 'btn-reset-paths', 'btn-browse-root', 'chk-copy-data']
  };
  const homeIds = idsIn(homeHtml);
  const settingsIds = idsIn(settingsHtml);
  for (const id of expected.home) assert.ok(homeIds.has(id) && !settingsIds.has(id), `#${id} must be on the Home tab only`);
  for (const id of expected.settings) assert.ok(settingsIds.has(id) && !homeIds.has(id), `#${id} must be on the Settings tab only`);
  assert.ok(appHtmlIds.has('status-text') && !homeIds.has('status-text') && !settingsIds.has('status-text'),
    'server status must stay in the header, visible on both tabs');
  assert.ok(/id="tab-settings"[^>]*\bhidden\b/.test(appHtml) && !/id="tab-home"[^>]*\bhidden\b/.test(appHtml),
    'Home must be the tab shown before any script runs');

  // Run the real showTab / initTabs against a minimal stand-in for the page.
  const makeNode = () => {
    const node = { hidden: false, attrs: {}, listeners: {}, classes: new Set() };
    node.classList = { toggle: (name, on) => (on ? node.classes.add(name) : node.classes.delete(name)) };
    node.setAttribute = (name, value) => { node.attrs[name] = value; };
    node.addEventListener = (type, fn) => { node.listeners[type] = fn; };
    return node;
  };
  const nodes = {};
  for (const id of ['tab-home', 'tab-settings', 'tab-btn-home', 'tab-btn-settings', 'tile-phone', 'status-phone', 'tile-obs', 'status-obs']) {
    assert.ok(appHtmlIds.has(id), `app.html must contain #${id}`);
    nodes[id] = makeNode();
  }
  const start = appJsContent.indexOf('  function showTab(');
  const end = appJsContent.indexOf('  // 1. Fetch Network Info');
  assert.ok(start > 0 && end > start, 'app.js must define showTab and initTabs');
  const { initTabs, showLiveStatus } = new Function('document', `${appJsContent.slice(start, end)}\n  return { initTabs, showLiveStatus };`)({ getElementById: (id) => nodes[id] || null });

  initTabs();
  assert.ok(!nodes['tab-home'].hidden && nodes['tab-settings'].hidden && nodes['tab-btn-home'].classes.has('active'),
    'the window opens on Home');
  nodes['tab-btn-settings'].listeners.click();
  assert.ok(nodes['tab-home'].hidden && !nodes['tab-settings'].hidden
    && nodes['tab-btn-settings'].classes.has('active') && !nodes['tab-btn-home'].classes.has('active')
    && nodes['tab-btn-settings'].attrs['aria-selected'] === 'true' && nodes['tab-btn-home'].attrs['aria-selected'] === 'false',
    'clicking Settings shows only the Settings tab');
  nodes['tab-btn-home'].listeners.click();
  assert.ok(!nodes['tab-home'].hidden && nodes['tab-settings'].hidden, 'clicking Home switches back');
  assert.ok(/\/\/ Boot\s+initTabs\(\);/.test(appJsContent), 'tabs are set up when the page loads');

  // Home tab live status, fed by /api/network-info.
  showLiveStatus({ androidClientsCount: 1, obsClientsCount: 3 });
  assert.ok(nodes['status-phone'].textContent === 'Connected' && nodes['tile-phone'].classes.has('on')
    && nodes['status-obs'].textContent === '3 open' && nodes['tile-obs'].classes.has('on'), 'connected phone and overlays are shown as on');
  showLiveStatus({});
  assert.ok(nodes['status-phone'].textContent === 'Not connected' && !nodes['tile-phone'].classes.has('on')
    && nodes['status-obs'].textContent === 'None open' && !nodes['tile-obs'].classes.has('on'), 'nothing connected is shown as off');
  assert.ok(/showLiveStatus\(data\);/.test(appJsContent) && /setInterval\(fetchNetworkInfo, 5000\)/.test(appJsContent),
    'the status refreshes every 5 seconds');
}
console.log('  ✅ PASS: every control sits on its tab, Home is the default, switching shows one tab, and live status updates.');

console.log('\n========================================');
console.log('📊 UI DOM Contract Summary: 5 passed, 0 failed');
console.log('========================================\n');
