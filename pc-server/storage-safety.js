/**
 * StreamPe — storage safety helpers (audit section "Database", D1–D13).
 * Pure functions plus small file helpers, kept apart from server.js so they
 * can be unit-tested without starting the server.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ── Files ────────────────────────────────────────────────────────────

/** Write through a temp file and rename, so a crash never leaves a half-written file. */
function writeFileAtomic(filePath, content, options = 'utf8') {
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, content, options);
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // The target can be locked briefly (antivirus, another reader). Fall back
    // to a direct write so the save still happens.
    try { fs.writeFileSync(filePath, content, options); }
    finally { try { fs.unlinkSync(tmpPath); } catch (_) { } }
  }
}

/** Move an unreadable file aside instead of letting defaults overwrite it. Returns the new path. */
function quarantineFile(filePath, now = new Date()) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const target = `${filePath}.corrupt-${stamp}`;
    fs.renameSync(filePath, target);
    return target;
  } catch (_) {
    return null;
  }
}

/** Read a JSON file. A file that exists but cannot be parsed is quarantined; returns null. */
function readJsonOrQuarantine(filePath, onCorrupt) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    const movedTo = quarantineFile(filePath);
    if (typeof onCorrupt === 'function') onCorrupt(err, movedTo);
    return null;
  }
}

/** Keep one untouched copy of a ledger file before the first time it is rewritten. */
function backupOnce(filePath) {
  const bak = `${filePath}.bak`;
  try {
    if (fs.existsSync(filePath) && !fs.existsSync(bak)) fs.copyFileSync(filePath, bak);
  } catch (_) { }
}

/**
 * A ledger file may be rewritten from its parsed form only when nothing can be
 * lost: quotes are balanced (no field swallowed the rest of the file) and a
 * file that has data rows did not parse to nothing.
 */
function isSafeToRewriteLedger(rawContent, parsedRowCount) {
  const raw = String(rawContent || '');
  const quotes = (raw.match(/"/g) || []).length;
  if (quotes % 2 !== 0) return false;
  const dataLines = raw.split(/\r?\n/).filter(l => l.trim().length > 0).length - 1;
  if (dataLines > 0 && parsedRowCount === 0) return false;
  return true;
}

/** Copy every YYYY/MM.csv under dataDir to backupRoot/ledger-<stamp>/ and keep only the newest `keep`. */
function backupLedger(dataDir, backupRoot, now = new Date(), keep = 5) {
  if (!fs.existsSync(dataDir)) return null;
  const years = fs.readdirSync(dataDir).filter(y => /^\d{4}$/.test(y));
  const files = [];
  for (const yr of years) {
    for (const f of fs.readdirSync(path.join(dataDir, yr)).filter(n => /^\d{2}\.csv$/.test(n))) files.push([yr, f]);
  }
  if (!files.length) return null;

  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const target = path.join(backupRoot, `ledger-${stamp}`);
  for (const [yr, f] of files) {
    fs.mkdirSync(path.join(target, yr), { recursive: true });
    fs.copyFileSync(path.join(dataDir, yr, f), path.join(target, yr, f));
  }

  const old = fs.readdirSync(backupRoot).filter(n => /^ledger-/.test(n)).sort().reverse().slice(keep);
  for (const name of old) {
    try { fs.rmSync(path.join(backupRoot, name), { recursive: true, force: true }); } catch (_) { }
  }
  return target;
}

// ── Values ───────────────────────────────────────────────────────────

/** Date and time strings from the same local clock (never UTC date + local time). */
function localDateTimeParts(timestamp) {
  let d = new Date(Number(timestamp));
  if (isNaN(d.getTime())) d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  };
}

/** Any value to a trimmed single-line string of at most `max` characters. */
function cleanText(value, max, fallback = '') {
  if (value === null || value === undefined || typeof value === 'object' || typeof value === 'function') return fallback;
  // eslint-disable-next-line no-control-regex
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!text) return fallback;
  return text.length > max ? text.slice(0, max) : text;
}

const FIELD_LIMITS = { id: 128, sender: 120, message: 500, sourceApp: 60 };

function cleanCurrency(value, fallback = 'INR') {
  const code = cleanText(value, 16).toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : fallback;
}

const RESERVED_NAMES = new Set(['__proto__', 'prototype', 'constructor']);

/** Names allowed for a new profile: letters and digits in any script, space, dot, dash, underscore. */
function isValidProfileName(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed !== name || trimmed.length > 40) return false;
  if (RESERVED_NAMES.has(trimmed)) return false;
  return /^[\p{L}\p{N}\p{M} ._-]+$/u.test(trimmed);
}

function hasOwn(obj, key) {
  return !!obj && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

/** A storage folder must be an absolute path on a local drive: no network shares, no relative paths. */
function isSafeStorageRoot(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const p = rawPath.trim();
  if (!p || p.includes('\0')) return false;
  if (/^[\\/]{2}/.test(p)) return false;
  return path.isAbsolute(p);
}

/** Text that is safe inside a Content-Disposition file name. */
function safeFileNamePart(value, fallback = 'profile') {
  const cleaned = String(value === undefined || value === null ? '' : value)
    .replace(/[^A-Za-z0-9 _.-]/g, '_').replace(/\.{2,}/g, '_').trim().slice(0, 40);
  return cleaned || fallback;
}

/** Remember an id in an insertion-ordered Set, dropping the oldest once `max` is exceeded. */
function rememberId(set, id, max = 5000) {
  set.add(id);
  while (set.size > max) set.delete(set.values().next().value);
}

// ── ZIP reading ──────────────────────────────────────────────────────

const ZIP_MAX_ENTRIES = 64;
const ZIP_MAX_TOTAL_BYTES = 100 * 1024 * 1024;

function inflateEntry(method, rawData, budget) {
  if (method === 0) {
    if (rawData.length > budget.remaining) throw new Error('Backup file is too large');
    budget.remaining -= rawData.length;
    return rawData.toString('utf8');
  }
  if (method === 8) {
    let out;
    try {
      out = zlib.inflateRawSync(rawData, { maxOutputLength: Math.max(1, budget.remaining) });
    } catch (err) {
      if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|too large/i.test(String(err.message)))) {
        throw new Error('Backup file is too large');
      }
      return '';
    }
    budget.remaining -= out.length;
    return out.toString('utf8');
  }
  return '';
}

/**
 * Read the text entries of a ZIP. Sizes come from the central directory, so
 * archives written with data descriptors (sizes after the data) are read
 * correctly; total inflated size is capped.
 */
function parseZipEntries(buffer, maxTotalBytes = ZIP_MAX_TOTAL_BYTES) {
  const entries = [];
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) return entries;
  const budget = { remaining: maxTotalBytes };

  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }

  if (eocd !== -1) {
    const count = buffer.readUInt16LE(eocd + 10);
    let offset = buffer.readUInt32LE(eocd + 16);
    for (let n = 0; n < count && n < ZIP_MAX_ENTRIES; n++) {
      if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) break;
      const method = buffer.readUInt16LE(offset + 10);
      const compSize = buffer.readUInt32LE(offset + 20);
      const nameLen = buffer.readUInt16LE(offset + 28);
      const extraLen = buffer.readUInt16LE(offset + 30);
      const commentLen = buffer.readUInt16LE(offset + 32);
      const localOffset = buffer.readUInt32LE(offset + 42);
      const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLen);
      offset += 46 + nameLen + extraLen + commentLen;

      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) continue;
      const dataStart = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
      if (dataStart + compSize > buffer.length) continue;
      entries.push({ name, content: inflateEntry(method, buffer.subarray(dataStart, dataStart + compSize), budget) });
    }
    return entries;
  }

  // No central directory (truncated archive): walk the local headers.
  let offset = 0;
  while (offset + 30 <= buffer.length && entries.length < ZIP_MAX_ENTRIES) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    entries.push({ name, content: inflateEntry(method, buffer.subarray(dataStart, dataStart + compSize), budget) });
    offset = dataStart + compSize;
  }
  return entries;
}

module.exports = {
  writeFileAtomic,
  quarantineFile,
  readJsonOrQuarantine,
  backupOnce,
  isSafeToRewriteLedger,
  backupLedger,
  localDateTimeParts,
  cleanText,
  cleanCurrency,
  FIELD_LIMITS,
  isValidProfileName,
  hasOwn,
  isSafeStorageRoot,
  safeFileNamePart,
  rememberId,
  parseZipEntries
};
