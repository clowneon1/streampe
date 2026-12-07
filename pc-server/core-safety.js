// Small guards for the app's core services: speech synthesis, logging and
// the Windows commands the server runs. Kept free of server state so each
// one can be tested on its own.

const fs = require('fs');

const TTS_LIMITS = { minRate: 0.5, maxRate: 2, maxPitch: 50, maxConcurrent: 4 };
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

// Voice names look like "en-IN-NeerjaNeural". Anything else falls back, so a
// crafted value can never add markup to the speech request.
function cleanTtsVoice(voice, fallback) {
  const value = String(voice == null ? '' : voice).trim();
  return value.length <= 80 && /^[A-Za-z0-9]+(-[A-Za-z0-9]+){2,4}$/.test(value) ? value : fallback;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Allows at most `max` jobs at a time. tryStart() returns a release function, or null when full.
function createLimiter(max) {
  let active = 0;
  return {
    tryStart() {
      if (active >= max) return null;
      active++;
      let released = false;
      return () => { if (!released) { released = true; active--; } };
    },
    get active() { return active; }
  };
}

// A notification that was not a payment may hold private text (balances,
// one-time codes), so the log records only where it came from and its size.
function describeIgnoredNotification(appName, title, text) {
  const app = String(appName || 'Unknown app').replace(/[\r\n]+/g, ' ').slice(0, 60);
  const length = String(title || '').length + String(text || '').length;
  return `Ignored a non-payment notification from ${app} (${length} characters, content not logged)`;
}

// Reads the last `maxBytes` of a text file, starting at a line boundary.
function readFileTail(filePath, maxBytes = 512 * 1024) {
  const { size } = fs.statSync(filePath);
  const start = Math.max(0, size - maxBytes);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString('utf8');
    return { text: start > 0 ? text.slice(text.indexOf('\n') + 1) : text, truncated: start > 0 };
  } finally {
    fs.closeSync(fd);
  }
}

// Request body sizes. Settings embed images and sounds, and a ledger import
// carries the whole file; nothing else needs more than a small body.
const BODY_LIMITS = { small: '1mb', large: '50mb' };
const LARGE_BODY_ROUTES = new Set([
  '/api/settings',
  '/api/config',
  '/api/profiles/save',
  '/api/donations/import',
  '/api/test'
]);

function takesLargeBody(routePath) {
  return LARGE_BODY_ROUTES.has(String(routePath || '').replace(/\/+$/, ''));
}

// One log file never grows past this; the logger then starts a numbered part.
const LOG_MAX_FILE_SIZE = '10m';

// File names of one day's log, oldest part first:
// application_<date>.log, application_<date>.log.1, application_<date>.log.2 ...
function logPartsForDate(fileNames, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return [];
  const base = `application_${date}.log`;
  const parts = [];
  for (const name of fileNames || []) {
    if (name === base) parts.push({ name, index: 0 });
    else if (typeof name === 'string' && name.startsWith(`${base}.`)) {
      const suffix = name.slice(base.length + 1);
      if (/^\d+$/.test(suffix)) parts.push({ name, index: Number(suffix) });
    }
  }
  return parts.sort((a, b) => a.index - b.index).map(part => part.name);
}

// Arguments for `reg.exe`, passed as a list so no shell ever parses the path.
function startupRegistryAddArgs(exePath) {
  return ['add', RUN_KEY, '/v', 'StreamPe', '/t', 'REG_SZ', '/d', `"${exePath}"`, '/f'];
}

function startupRegistryQueryArgs(valueName) {
  return valueName ? ['query', RUN_KEY, '/v', valueName] : ['query', RUN_KEY];
}

module.exports = {
  TTS_LIMITS,
  RUN_KEY,
  BODY_LIMITS,
  LOG_MAX_FILE_SIZE,
  takesLargeBody,
  logPartsForDate,
  cleanTtsVoice,
  clampNumber,
  createLimiter,
  describeIgnoredNotification,
  readFileTail,
  startupRegistryAddArgs,
  startupRegistryQueryArgs
};
