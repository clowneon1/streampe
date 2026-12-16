// Checks the Sign out button (public/js/sign-out.js): when it shows, what a click
// does, and that it stays usable when the server cannot be reached.

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const script = fs.readFileSync(path.join(PUBLIC, 'js', 'sign-out.js'), 'utf8');
const html = fs.readFileSync(path.join(PUBLIC, 'config.html'), 'utf8');
const login = fs.readFileSync(path.join(PUBLIC, 'login.html'), 'utf8');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const settle = () => new Promise(r => setTimeout(r, 5));

async function load(status, logout = { ok: true }) {
  const page = { calls: [], toasts: [], wentTo: null, click: null };
  page.button = { hidden: true, disabled: false, addEventListener: (_, fn) => { page.click = fn; } };
  const fetch = async (url, options = {}) => {
    page.calls.push(`${options.method || 'GET'} ${url}`);
    if (url === '/api/auth/status') {
      if (!status) throw new Error('offline');
      return { ok: true, json: async () => status };
    }
    if (!logout) throw new Error('offline');
    return logout;
  };
  const window = { location: { replace: url => { page.wentTo = url; } }, showToast: m => page.toasts.push(m) };
  new Function('document', 'window', 'fetch', script)({ getElementById: () => page.button }, window, fetch);
  await settle();
  return page;
}

(async () => {
  console.log('\n--- Sign out button ---');
  const signedIn = { passwordEnabled: true, authenticated: true, isLocal: false };
  ok(!(await load(signedIn)).button.hidden, 'Shows on another device that is signed in');
  ok((await load({ ...signedIn, isLocal: true })).button.hidden, 'Hidden on the StreamPe PC');
  ok((await load({ ...signedIn, passwordEnabled: false })).button.hidden, 'Hidden when no password is set');
  ok((await load(null)).button.hidden, 'Hidden when the status cannot be read');

  const page = await load(signedIn);
  await page.click();
  ok(page.calls.includes('POST /api/auth/logout') && page.wentTo === '/login', 'Click signs out and opens the sign-in page');

  for (const [name, answer] of [['server is unreachable', null], ['server refuses', { ok: false }]]) {
    const broken = await load(signedIn, answer);
    await broken.click();
    ok(broken.wentTo === null && !broken.button.disabled && broken.toasts.length === 1, `Stays on the page with a message when the ${name}`);
  }

  const sidebar = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
  ok(/<button type="button" id="btn-sign-out"[^>]* hidden>Sign out<\/button>/.test(sidebar), 'Button is in the sidebar and starts hidden');
  ok(html.indexOf('/js/config.js"') < html.indexOf('/js/sign-out.js"'), 'Dashboard loads the script');

  console.log('\n--- Sign-in page text ---');
  ok(!/phone app/i.test(login), 'Does not claim the phone app is unaffected');
  ok(/Overlays work without it\./.test(login), 'Says overlays work without the password');

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
