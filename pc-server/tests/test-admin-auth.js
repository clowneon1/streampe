const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAdminAuth, requiresLogin, COOKIE_NAME, SESSION_TTL_MS } = require('../admin-auth');

let passed = 0;
function ok(cond, label) {
  assert(cond, label);
  passed++;
  console.log(`  ✅ ${label}`);
}

function mockReq({ ip = '192.168.1.50', method = 'GET', url = '/', cookie = '' } = {}) {
  return { method, url, headers: cookie ? { cookie } : {}, socket: { remoteAddress: ip } };
}

function runGuard(auth, req) {
  const out = { next: false, status: null, redirect: null, headers: {} };
  const res = {
    setHeader: (k, v) => { out.headers[k] = v; },
    status: (s) => { out.status = s; return { json: () => { } }; },
    redirect: (target) => { out.redirect = target; }
  };
  auth.guard(req, res, () => { out.next = true; });
  return out;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-auth-'));
const file = path.join(dir, 'config', 'admin-auth.json');

try {
  console.log('Route classification');
  ok(requiresLogin('GET', '/config'), 'dashboard page requires login');
  ok(requiresLogin('GET', '/Config/'), 'dashboard page with different case and trailing slash requires login');
  ok(requiresLogin('GET', '/'), 'root page requires login');
  ok(requiresLogin('GET', '/api/donations/csv?month=all'), 'ledger export requires login');
  ok(requiresLogin('POST', '/api/settings'), 'saving settings requires login');
  ok(requiresLogin('POST', '/api/donations/clear'), 'clearing the ledger requires login');
  ok(requiresLogin('GET', '/api/settingsX'), 'look-alike api path requires login');
  ok(requiresLogin('GET', '/api/unknown-route'), 'unknown api route requires login');
  ok(!requiresLogin('GET', '/api/settings'), 'overlay settings read stays public');
  ok(!requiresLogin('GET', '/api/tts/speak?text=hi'), 'overlay TTS stays public');
  ok(requiresLogin('POST', '/api/voice/download') && requiresLogin('DELETE', '/api/voice') && requiresLogin('GET', '/api/voice/corrections'), 'managing voices needs a login');
  ok(!requiresLogin('GET', '/overlay/alerts'), 'alert overlay stays public');
  ok(!requiresLogin('GET', '/overlay/goal'), 'goal overlay stays public');
  ok(!requiresLogin('GET', '/js/overlay.js'), 'static assets stay public');
  ok(!requiresLogin('GET', '/health'), 'phone health check stays public');
  ok(!requiresLogin('POST', '/api/auth/login'), 'sign-in route stays public');
  ok(!requiresLogin('GET', '/login'), 'sign-in page stays public');

  console.log('Password off (default)');
  const auth = createAdminAuth(file);
  ok(!auth.isEnabled(), 'no password is set by default');
  ok(runGuard(auth, mockReq({ method: 'POST', url: '/api/donations/clear' })).next, 'LAN device is allowed everything when no password is set');

  console.log('Setting a password');
  let threw = false;
  try { auth.setPassword('short'); } catch (_) { threw = true; }
  ok(threw && !auth.isEnabled(), 'password shorter than 8 characters is refused');
  auth.setPassword('correct horse battery');
  ok(auth.isEnabled(), 'password is enabled after setting');
  const saved = fs.readFileSync(file, 'utf8');
  ok(!saved.includes('correct horse battery'), 'password is not stored in plain text');
  ok(auth.verifyPassword('correct horse battery'), 'correct password verifies');
  ok(!auth.verifyPassword('wrong password'), 'wrong password is rejected');
  ok(!auth.verifyPassword(undefined), 'missing password is rejected');

  console.log('Guard with password on');
  const blockedApi = runGuard(auth, mockReq({ method: 'POST', url: '/api/donations/clear' }));
  ok(!blockedApi.next && blockedApi.status === 401 && blockedApi.headers['X-StreamPe-Login'] === 'required', 'LAN device without a session gets 401 on admin api');
  const blockedPage = runGuard(auth, mockReq({ url: '/config' }));
  ok(!blockedPage.next && blockedPage.redirect === '/login?next=%2Fconfig', 'LAN device without a session is redirected to sign-in');
  ok(runGuard(auth, mockReq({ url: '/overlay/alerts' })).next, 'LAN device can still load overlays');
  ok(runGuard(auth, mockReq({ url: '/api/settings' })).next, 'LAN overlay can still read settings');
  ok(runGuard(auth, mockReq({ url: '/health' })).next, 'phone health check still works');
  ok(runGuard(auth, mockReq({ ip: '127.0.0.1', method: 'POST', url: '/api/donations/clear' })).next, 'server PC is never asked to sign in');
  ok(runGuard(auth, mockReq({ ip: '::ffff:127.0.0.1', url: '/config' })).next, 'server PC over mapped loopback is never asked to sign in');

  console.log('Sessions');
  const session = auth.createSessionValue();
  const cookie = `other=1; ${COOKIE_NAME}=${session}`;
  ok(runGuard(auth, mockReq({ method: 'POST', url: '/api/donations/clear', cookie })).next, 'valid session cookie is accepted');
  ok(!auth.isValidSession(session.replace(/.$/, c => (c === '0' ? '1' : '0'))), 'tampered session is rejected');
  const [expiry, sig] = session.split('.');
  ok(!auth.isValidSession(`${Number(expiry) + 1000}.${sig}`), 'session with extended expiry is rejected');
  ok(!auth.isValidSession(session, Date.now() + SESSION_TTL_MS + 1000), 'expired session is rejected');
  ok(auth.sessionCookieHeader().includes('HttpOnly') && auth.sessionCookieHeader().includes('SameSite=Strict'), 'cookie is HttpOnly and SameSite=Strict');

  console.log('Persistence and changes');
  const reloaded = createAdminAuth(file);
  ok(reloaded.isEnabled() && reloaded.verifyPassword('correct horse battery'), 'password survives a restart');
  ok(reloaded.isValidSession(session), 'session survives a restart');
  auth.setPassword('a different password');
  ok(!auth.isValidSession(session), 'changing the password signs out old sessions');
  ok(!auth.verifyPassword('correct horse battery'), 'old password stops working after a change');

  console.log('Sign-in throttling');
  for (let i = 0; i < 4; i++) auth.recordFailure('10.0.0.9');
  ok(!auth.isLockedOut('10.0.0.9'), 'four failures do not lock out');
  auth.recordFailure('10.0.0.9');
  ok(auth.isLockedOut('10.0.0.9'), 'five failures lock out');
  ok(!auth.isLockedOut('10.0.0.10'), 'other devices are not locked out');
  ok(!auth.isLockedOut('10.0.0.9', Date.now() + 61000), 'lockout ends after a minute');
  auth.clearFailures('10.0.0.9');
  ok(!auth.isLockedOut('10.0.0.9'), 'successful sign-in clears the lockout');

  console.log('Turning the password off');
  auth.removePassword();
  ok(!auth.isEnabled() && !fs.existsSync(file), 'removing the password deletes the stored hash');
  ok(runGuard(auth, mockReq({ method: 'POST', url: '/api/donations/clear' })).next, 'LAN access is open again after removal');

  console.log(`\n🎉 Admin auth tests passed (${passed} assertions)`);
} catch (err) {
  console.error('❌ Admin auth test failed:', err.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
