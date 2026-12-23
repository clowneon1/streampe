const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isLoopbackRequest } = require('./request-guards');

const COOKIE_NAME = 'streampe_admin';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 60 * 1000;

const DASHBOARD_PAGES = new Set([
  '/', '/config', '/app', '/preview',
  '/config.html', '/app.html', '/preview.html', '/tts-preview.html'
]);

// Read-only routes the OBS overlays call; they must work without a login.
const PUBLIC_API_GET_PREFIXES = ['/api/settings', '/api/config', '/api/tts/'];

function normalizePath(rawUrl) {
  let pathname = String(rawUrl || '/').split('?')[0];
  try { pathname = decodeURIComponent(pathname); } catch (_) { }
  pathname = pathname.toLowerCase().replace(/\/+$/, '');
  return pathname || '/';
}

function requiresLogin(method, rawUrl) {
  const pathname = normalizePath(rawUrl);
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (pathname.startsWith('/api/auth/')) return false;
    const isRead = method === 'GET' || method === 'HEAD';
    const isOverlayRead = PUBLIC_API_GET_PREFIXES.some(p => pathname === p.replace(/\/$/, '') || pathname.startsWith(p.endsWith('/') ? p : `${p}/`));
    return !(isRead && isOverlayRead);
  }
  return DASHBOARD_PAGES.has(pathname);
}

function createAdminAuth(filePath) {
  let state = load();
  const failures = new Map();

  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (saved && saved.salt && saved.hash && saved.sessionSecret) return saved;
    } catch (_) { }
    return null;
  }

  function hashPassword(password, salt) {
    return crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex');
  }

  function isEnabled() {
    return !!state;
  }

  function setPassword(password) {
    const value = typeof password === 'string' ? password : '';
    if (value.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const next = {
      salt,
      hash: hashPassword(value, salt),
      // A new secret signs out every existing session.
      sessionSecret: crypto.randomBytes(32).toString('hex')
    };
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    state = next;
  }

  function removePassword() {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    state = null;
  }

  function verifyPassword(password) {
    if (!state || typeof password !== 'string') return false;
    const expected = Buffer.from(state.hash, 'hex');
    const actual = Buffer.from(hashPassword(password, state.salt), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  function sign(expiry) {
    return crypto.createHmac('sha256', state.sessionSecret).update(String(expiry)).digest('hex');
  }

  function createSessionValue(now = Date.now()) {
    const expiry = now + SESSION_TTL_MS;
    return `${expiry}.${sign(expiry)}`;
  }

  function isValidSession(value, now = Date.now()) {
    if (!state || typeof value !== 'string') return false;
    const [expiryStr, signature] = value.split('.');
    const expiry = Number(expiryStr);
    if (!Number.isFinite(expiry) || expiry < now || !signature) return false;
    const expected = Buffer.from(sign(expiry), 'hex');
    const actual = Buffer.from(signature, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  function readSessionCookie(req) {
    const header = (req.headers && req.headers.cookie) || '';
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx !== -1 && part.slice(0, idx).trim() === COOKIE_NAME) return part.slice(idx + 1).trim();
    }
    return null;
  }

  function isAuthenticated(req) {
    return isValidSession(readSessionCookie(req));
  }

  function sessionCookieHeader() {
    return `${COOKIE_NAME}=${createSessionValue()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
  }

  function clearCookieHeader() {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
  }

  function isLockedOut(ip, now = Date.now()) {
    const entry = failures.get(ip);
    return !!entry && entry.count >= MAX_FAILED_LOGINS && entry.until > now;
  }

  function recordFailure(ip, now = Date.now()) {
    const entry = failures.get(ip);
    const count = entry && entry.until > now ? entry.count + 1 : 1;
    failures.set(ip, { count, until: now + LOCKOUT_MS });
  }

  function clearFailures(ip) {
    failures.delete(ip);
  }

  // The PC running the server is always trusted; other devices need a session once a password is set.
  function guard(req, res, next) {
    if (!isEnabled() || isLoopbackRequest(req) || !requiresLogin(req.method, req.url) || isAuthenticated(req)) {
      return next();
    }
    if (normalizePath(req.url).startsWith('/api')) {
      res.setHeader('X-StreamPe-Login', 'required');
      return res.status(401).json({ ok: false, error: 'Sign-in required', loginRequired: true });
    }
    res.redirect(`/login?next=${encodeURIComponent(req.url)}`);
  }

  return {
    isEnabled,
    setPassword,
    removePassword,
    verifyPassword,
    createSessionValue,
    isValidSession,
    isAuthenticated,
    sessionCookieHeader,
    clearCookieHeader,
    isLockedOut,
    recordFailure,
    clearFailures,
    guard
  };
}

module.exports = { createAdminAuth, requiresLogin, COOKIE_NAME, MIN_PASSWORD_LENGTH, SESSION_TTL_MS };
