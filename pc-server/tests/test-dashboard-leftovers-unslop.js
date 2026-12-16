// Checks the dashboard (config.html, config.css, config.js) for leftovers of the old
// look: the floating credits badge, heavy weights, capitals, coloured gradients and
// glows, emoji in messages, and label rows pushed apart.

const fs = require('fs');
const path = require('path');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('config.html').replace(/<!--[\s\S]*?-->/g, '');
const css = read('css/config.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('js/config.js');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

console.log('\n--- Credits ---');
const sidebar = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
ok(/class="sidebar-credits"/.test(sidebar), 'Credits sit in the sidebar');
ok(/clowneon1<\/a>/.test(sidebar) && />Discord</.test(sidebar) && /clowneon1\/streampe"/.test(sidebar), 'Credits keep the author, Discord and GitHub links');
ok(!/footer-love-badge/.test(html + css), 'No floating badge over the page content');

console.log('\n--- Styles ---');
ok(!/font-weight:\s*([6-9]00|bold)/.test(css), 'No weight above 500 in config.css');
ok(!/font-weight:\s*([6-9]00|bold)/.test(html), 'No inline weight above 500 in config.html');
ok(!/text-transform:\s*uppercase/.test(css), 'No capital-letter labels');
ok(!/gradient\([^;]*(--accent|--cyan|#ffd700)/.test(css), 'No accent or medal gradients');
ok(!/box-shadow:[^;]*(--accent-glow|rgba\(0, 245, 147)/.test(css), 'No glows');
ok(!/rgba\(0,\s*229,\s*255/.test(sidebar), 'Simulation card is neutral, not teal');
ok(/\.form-group label\.checkbox-row \{\n  justify-content: flex-start;/.test(css), 'Checkbox text sits next to its checkbox');
ok(/<div style="[^"]*">Quick presets<\/div>/.test(html), 'Quick presets is a plain heading');

console.log('\n--- Copy ---');
ok(!EMOJI.test(html), 'No emoji in config.html');
const toastsAndLogs = js.split('\n').filter(l => /showToast\(|textContent = |simulationMode:|Simulation mode:/.test(l));
ok(toastsAndLogs.length > 20 && !toastsAndLogs.some(l => EMOJI.test(l)), 'No emoji in messages or the simulator console');
ok(!/badge: '[A-Z ]{3,}'/.test(js), 'Code studio badges are sentence case');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
