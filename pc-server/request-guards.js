const net = require('net');
const os = require('os');
const path = require('path');

function parseHostHeader(hostHeader) {
  try {
    const u = new URL(`http://${hostHeader}`);
    return u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch (_) {
    return null;
  }
}

// Blocks DNS rebinding: a hostile domain pointed at this machine arrives with that domain in Host.
// Any IP literal is allowed so every LAN address keeps working without configuration.
function isAllowedHostHeader(hostHeader, machineName = os.hostname()) {
  if (!hostHeader) return true;
  const hostname = parseHostHeader(hostHeader);
  if (!hostname) return false;
  if (net.isIP(hostname) || hostname === 'localhost') return true;
  const machine = String(machineName || '').toLowerCase();
  if (machine && (hostname === machine || hostname.startsWith(`${machine}.`))) return true;
  const extra = String(process.env.STREAMPE_ALLOWED_HOSTS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  return extra.includes(hostname);
}

// Browsers send Origin on cross-site POSTs and on every WebSocket handshake.
// Native clients (OBS navigation, the Android app, curl) send none and pass.
function isSameOriginRequest(headers) {
  const origin = headers && headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(headers.host || '').toLowerCase();
  } catch (_) {
    return false;
  }
}

function isRequestAllowed(req) {
  const headers = req.headers || {};
  if (!isAllowedHostHeader(headers.host)) return false;
  if (!isSameOriginRequest(headers)) return false;
  const urlPath = String(req.url || '');
  if (urlPath.startsWith('/api/') && headers['sec-fetch-site'] === 'cross-site') return false;
  return true;
}

function originGuard(req, res, next) {
  if (isRequestAllowed(req)) return next();
  if (!isAllowedHostHeader((req.headers || {}).host)) {
    return res.status(403).json({
      ok: false,
      error: 'StreamPe does not recognise this address. Open it with the IP address or computer name of the PC running StreamPe.'
    });
  }
  res.status(403).json({ ok: false, error: 'Cross-site request blocked' });
}

// Only StreamPe's own pages may embed StreamPe pages in a frame. OBS browser
// sources and the desktop window load pages directly, so they are unaffected.
// Scripts run only from this server: no inline script, no inline handler, no
// other host. Styles, images, sounds and fonts stay open because overlay
// templates written by the user may point anywhere.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'unsafe-eval' is needed by Handlebars, which compiles templates at run time.
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src * data: blob:",
  "media-src * data: blob:",
  "font-src 'self' data: https:",
  "connect-src 'self' ws: wss:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function isLoopbackRequest(req) {
  const ip = (req.socket && req.socket.remoteAddress) || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

// Actions that operate on the desktop of the machine running the server.
function desktopOnly(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || isLoopbackRequest(req)) return next();
  res.status(403).json({ ok: false, error: 'This action is only available on the PC running StreamPe' });
}

function isPathInside(target, roots) {
  const resolved = path.resolve(String(target));
  return roots.some(root => {
    const rel = path.relative(path.resolve(root), resolved);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

// Returns a normalised http URL for one of this server's own pages, or null.
function resolveLocalPageUrl(rawUrl, port, localAddresses = []) {
  let parsed;
  try { parsed = new URL(String(rawUrl)); } catch (_) { return null; }
  const allowedHosts = new Set(['127.0.0.1', 'localhost', ...localAddresses]);
  if (parsed.protocol !== 'http:') return null;
  if (String(parsed.port || '80') !== String(port)) return null;
  if (!allowedHosts.has(parsed.hostname)) return null;
  if (!/^\/[A-Za-z0-9/_-]*$/.test(parsed.pathname)) return null;
  return `http://${parsed.host}${parsed.pathname}`;
}

module.exports = {
  CONTENT_SECURITY_POLICY,
  isAllowedHostHeader,
  isSameOriginRequest,
  isRequestAllowed,
  originGuard,
  securityHeaders,
  isLoopbackRequest,
  desktopOnly,
  isPathInside,
  resolveLocalPageUrl
};
