/**
 * Persisted, bounded store of processed payment alertIds (spec R5/R6).
 * Survives restarts so a replayed or re-delivered payment is never shown twice.
 */

const { writeJsonAtomic, readJsonSafe } = require('./secure-file');

class AlertDedupe {
  constructor({ file = null, max = 5000, ttlMs = 7 * 24 * 3600 * 1000, flushDelayMs = 1000, now = Date.now } = {}) {
    this.file = file;
    this.max = max;
    this.ttlMs = ttlMs;
    this.flushDelayMs = flushDelayMs;
    this.now = now;
    this.ids = new Map(); // alertId -> seenAt (insertion ordered)
    this._timer = null;
    if (file) {
      const { data } = readJsonSafe(file, d => Array.isArray(d));
      if (data) {
        const cutoff = this.now() - this.ttlMs;
        for (const [id, at] of data) if (typeof id === 'string' && at >= cutoff) this.ids.set(id, at);
      }
    }
  }

  has(id) {
    if (!id) return false;
    const at = this.ids.get(id);
    if (at === undefined) return false;
    if (at < this.now() - this.ttlMs) { this.ids.delete(id); return false; }
    return true;
  }

  add(id) {
    if (!id) return;
    this.ids.delete(id);
    this.ids.set(id, this.now());
    while (this.ids.size > this.max) this.ids.delete(this.ids.keys().next().value);
    this._scheduleFlush();
  }

  _scheduleFlush() {
    if (!this.file || this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this.flush(); }, this.flushDelayMs);
    if (this._timer.unref) this._timer.unref();
  }

  flush() {
    if (!this.file) return;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    try { writeJsonAtomic(this.file, Array.from(this.ids.entries())); } catch (e) {
      console.error('[AlertDedupe] persist failed:', e.message);
    }
  }
}

module.exports = AlertDedupe;
