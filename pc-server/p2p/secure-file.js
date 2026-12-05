/**
 * Atomic, owner-only JSON persistence with .bak recovery (spec R10).
 */

const fs = require('fs');
const path = require('path');

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(value, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.existsSync(file)) {
    try { fs.copyFileSync(file, `${file}.bak`); fs.chmodSync(`${file}.bak`, 0o600); } catch (_) { }
  }
  fs.renameSync(tmp, file);
}

function tryRead(file) {
  if (!fs.existsSync(file)) return { exists: false };
  try {
    return { exists: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { exists: true, error: e };
  }
}

/**
 * Reads JSON, falling back to `.bak`. A corrupt primary is moved aside as
 * `.corrupt-<ts>` (never deleted). Returns { data, source } where source is
 * 'primary' | 'backup' | 'none' | 'corrupt'.
 */
function readJsonSafe(file, validate = () => true) {
  const primary = tryRead(file);
  if (primary.exists && !primary.error && validate(primary.data)) {
    return { data: primary.data, source: 'primary' };
  }
  if (primary.exists) {
    try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch (_) { }
  }
  const backup = tryRead(`${file}.bak`);
  if (backup.exists && !backup.error && validate(backup.data)) {
    try { writeJsonAtomic(file, backup.data); } catch (_) { }
    return { data: backup.data, source: 'backup' };
  }
  return { data: null, source: primary.exists ? 'corrupt' : 'none' };
}

module.exports = { writeJsonAtomic, readJsonSafe };
