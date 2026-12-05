/**
 * StreamPe sync protocol v3 — reference phone-side client (Node).
 * Spec: specs/sync-protocol-v3.md. The Android WebSocketManager must
 * behave the same way; tests drive the PC through this class.
 *
 * Single PC per client (StreamPe pairs one phone with one PC).
 */

const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { WebSocket } = require('ws');
const pc = require('./p2p-crypto');

class P2PClient {
  constructor(options = {}) {
    this.deviceId = options.deviceId || `dev_${crypto.randomBytes(6).toString('hex')}`;
    this.deviceName = options.deviceName || 'Test Phone';
    this.now = options.now || Date.now;
    this.ackTimeoutMs = options.ackTimeoutMs || 5000;

    this.server = options.server || null; // { serverId, serverName, deviceKey, endpoints, relayBase, relayTopic, relayToken }
    this.encKey = this.server ? pc.deriveEncKey(this.server.deviceKey) : null;

    this.lan = null;
    this.relayWs = null;
    this.outbox = new Map();   // alertId -> notification (until ACKed)
    this.received = [];        // decrypted s2d messages, for tests
    this.revoked = null;
    this._waiters = [];
    this._seenMids = new Set();
  }

  // ── helpers ──
  static relayBaseFromQr(q) {
    if (!q.relayHost) return '';
    return q.relayHost.includes('://') ? q.relayHost.replace(/\/+$/, '') : `https://${q.relayHost}`;
  }

  /** Resolves with the first message matching pred received at index >= since. */
  _waitFor(pred, since = 0, timeoutMs = this.ackTimeoutMs) {
    const hit = this.received.slice(since).find(pred);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      w.timer = setTimeout(() => { this._waiters = this._waiters.filter(x => x !== w); reject(new Error('timeout')); }, timeoutMs);
      this._waiters.push(w);
    });
  }

  _onFrame(raw, pairing) {
    let env;
    try { env = JSON.parse(raw); } catch (_) { return; }
    if (!pc.isEnvelope(env) || env.dir !== 's2d') return; // drop plaintext / own frames
    let msg;
    if (pairing && env.kid === `pair:${pairing.pid}`) {
      try { msg = pc.open(env, pairing.encKey); } catch (_) { return; }
    } else if (this.encKey && env.kid === this.deviceId) {
      try { msg = pc.open(env, this.encKey); } catch (_) { return; }
    } else {
      return;
    }
    if (this._seenMids.has(msg.mid)) return; // same frame via two routes
    this._seenMids.add(msg.mid);
    this.received.push(msg);
    if (msg.type === 'ACK' && msg.status !== 'rejected') this.outbox.delete(msg.alertId);
    if (msg.type === 'REVOKED') { this.revoked = msg.reason; this.server = null; this.encKey = null; }
    if (msg.type === 'NETWORK_CHANGED' && this.server && Array.isArray(msg.endpoints)) this.server.endpoints = msg.endpoints;
    for (const w of this._waiters.slice()) {
      if (w.pred(msg)) { clearTimeout(w.timer); this._waiters = this._waiters.filter(x => x !== w); w.resolve(msg); }
    }
  }

  _openWs(url, pairing) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
      ws.on('message', d => this._onFrame(d.toString(), pairing));
    });
  }

  async _openRelay(base, topic, token, pairing) {
    const url = `${base.replace(/^http/, 'ws')}/${topic}/ws`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${token}` } });
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
      ws.on('message', d => {
        try { const f = JSON.parse(d.toString()); if (f.event === 'message') this._onFrame(f.message, pairing); } catch (_) { }
      });
    });
  }

  _relayPost(base, topic, token, env) {
    const body = JSON.stringify(env);
    const mod = base.startsWith('https:') ? https : http;
    return new Promise((resolve, reject) => {
      const req = mod.request(`${base}/${topic}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
        res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject);
      req.end(body);
    });
  }

  // ── pairing ──
  /** Pairs using a scanned QR payload. route: 'lan' | 'relay'. */
  async pair(qrString, route = 'lan') {
    const q = JSON.parse(qrString);
    if (q.v !== pc.PROTOCOL_VERSION || !/^[0-9a-f]{64}$/i.test(q.ptk || '') || !q.pid) throw new Error('Invalid or unsupported QR');
    if (q.exp && q.exp < this.now()) throw new Error('QR expired');
    const pairing = { pid: q.pid, encKey: pc.deriveEncKey(pc.derivePairingKey(q.ptk)) };
    const env = pc.seal({ type: 'PAIR_REQ', deviceId: this.deviceId, deviceName: this.deviceName }, pairing.encKey, `pair:${q.pid}`, 'd2s', { now: this.now });
    const relayBase = P2PClient.relayBaseFromQr(q);

    const since = this.received.length;
    let ws;
    if (route === 'lan') {
      ws = await this._openWs(`${q.endpoints[0].replace(/^http/, 'ws')}/android`, pairing);
      ws.send(JSON.stringify(env));
    } else {
      ws = await this._openRelay(relayBase, q.relayTopic, q.relayToken, pairing);
      await this._relayPost(relayBase, q.relayTopic, q.relayToken, env);
    }
    const ack = await this._waitFor(m => m.type === 'PAIR_ACK', since);
    this.server = {
      serverId: ack.serverId, serverName: ack.serverName, deviceKey: ack.deviceKey,
      endpoints: q.endpoints || [], relayBase, relayTopic: q.relayTopic, relayToken: q.relayToken
    };
    this.encKey = pc.deriveEncKey(ack.deviceKey);
    if (route === 'lan') this.lan = ws; else this.relayWs = ws;
    return this.server;
  }

  // ── sessions ──
  async connectLan(endpoint = this.server.endpoints[0]) {
    this.lan = await this._openWs(`${endpoint.replace(/^http/, 'ws')}/android`);
    const since = this.received.length;
    this.send('HELLO', { deviceName: this.deviceName }, 'lan');
    return this._waitFor(m => m.type === 'HELLO_ACK', since);
  }

  async connectRelay() {
    const s = this.server;
    if (this.relayWs) { try { this.relayWs.terminate(); } catch (_) { } }
    this.relayWs = await this._openRelay(s.relayBase, s.relayTopic, s.relayToken);
  }

  /** Builds an envelope (exposed so tests can tamper/replay). */
  seal(type, body = {}) {
    return pc.seal({ type, ...body }, this.encKey, this.deviceId, 'd2s', { now: this.now });
  }

  sendRaw(env, route) {
    if ((route || (this.lan && this.lan.readyState === 1 ? 'lan' : 'relay')) === 'lan') {
      this.lan.send(typeof env === 'string' ? env : JSON.stringify(env));
      return Promise.resolve();
    }
    const s = this.server;
    return this._relayPost(s.relayBase, s.relayTopic, s.relayToken, env);
  }

  send(type, body = {}, route) {
    return this.sendRaw(this.seal(type, body), route);
  }

  /** Sends a payment and resolves with the server's ACK. Kept in outbox until ACKed. */
  async sendPayment(alertId, notification, route) {
    this.outbox.set(alertId, notification);
    const since = this.received.length;
    await this.send('PAYMENT', { alertId, notification }, route);
    return this._waitFor(m => m.type === 'ACK' && m.alertId === alertId, since);
  }

  async close() {
    for (const w of this._waiters) clearTimeout(w.timer);
    this._waiters = [];
    for (const ws of [this.lan, this.relayWs]) { if (ws) { try { ws.terminate(); } catch (_) { } } }
    this.lan = null; this.relayWs = null;
  }
}

module.exports = P2PClient;
