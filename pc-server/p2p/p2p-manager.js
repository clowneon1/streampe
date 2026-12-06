/**
 * StreamPe sync protocol v3 — PC side.
 * Spec: specs/sync-protocol-v3.md
 *
 * Two routes, one envelope format:
 *   LAN   : ws://<pc>:<port>/android  (attachLanSocket)
 *   Relay : ntfy-style pub/sub at relayHost (WS subscribe + HTTP POST)
 * Every inbound frame must be a v3 envelope that authenticates under a
 * per-device key (or a live one-time pairing key). Everything else is dropped.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { WebSocket } = require('ws');
const QRCode = require('qrcode');
const { getDefaultAppDataDir, APP_VERSION } = require('../constants');
const pc = require('./p2p-crypto');
const { writeJsonAtomic, readJsonSafe } = require('./secure-file');

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MAX_RELAY_FRAME = 64 * 1024;
const USER_AGENT = `StreamPe-PC/${APP_VERSION || 'dev'}`;

class P2PManager {
  constructor(options = {}) {
    this.baseDir = options.baseDir || (getDefaultAppDataDir ? getDefaultAppDataDir() : path.join(os.tmpdir(), 'StreamPe'));
    this.dataDir = path.basename(this.baseDir).toLowerCase() === 'data' ? this.baseDir : path.join(this.baseDir, 'data');
    this.identityFile = path.join(this.dataDir, 'p2p-identity.json');
    this.pairedClientsFile = path.join(this.dataDir, 'paired-clients.json');

    this.serverName = options.serverName || os.hostname() || 'StreamPe Server';
    this.serverPort = options.serverPort || 2907;
    this.relayHost = String(options.relayHost || process.env.STREAMPE_RELAY_HOST || 'relay.codepenguin.in').trim();
    this.relayEnabled = options.relayEnabled !== false;

    this.now = options.now || Date.now;
    this.replayWindowMs = options.replayWindowMs || 5 * 60 * 1000;
    this.pairingTtlMs = options.pairingTtlMs || 10 * 60 * 1000;
    this.helloTimeoutMs = options.helloTimeoutMs || 5000;
    this.presenceFlushMs = options.presenceFlushMs || 60 * 1000;
    this.maxPendingPairings = 5;

    this.onPaymentNotification = options.onPaymentNotification || null; // (notification) => 'accepted'|'duplicate'|'rejected'
    this.onStatusChange = options.onStatusChange || null;
    this.onDevicesChanged = options.onDevicesChanged || null;

    this.serverId = null;
    this.serverSeed = null; // local-only; used for the display fingerprint
    this.topicHex = null;
    this.relayTopic = null;
    this.relayToken = null;

    this.devices = new Map();          // deviceId -> { id, name, key, encKey, pairedAt, lastSeen }
    this.pendingPairings = new Map();  // pid -> { encKey, exp }
    this.seenMids = new Map();         // mid -> expiry
    this.activeSockets = new Map();    // deviceId -> LAN ws

    this.running = false;
    this.relayWs = null;
    this._relayAttempts = 0;
    this._relayOpenedAt = 0;
    this._reconnectTimer = null;
    this._presenceTimer = null;
    this._presenceDirty = false;

    fs.mkdirSync(this.dataDir, { recursive: true });
    this._loadIdentity();
    this._loadDevices();
  }

  // ── Persistence ────────────────────────────────────────────────────────
  _loadIdentity() {
    const { data, source } = readJsonSafe(this.identityFile, d => d && typeof d.serverId === 'string' && /^[0-9a-f]{64}$/i.test(d.serverSeed || ''));
    if (source === 'corrupt') console.error('[P2P] p2p-identity.json was corrupt and had no usable backup; quarantined and regenerated.');
    if (data) {
      this.serverId = data.serverId;
      this.serverSeed = data.serverSeed;
      this.serverName = data.serverName || this.serverName;
      this.relayTopic = data.relayTopic || null;
      this.relayToken = data.relayToken || null;
    } else {
      this.serverId = `srv_${pc.randomHex(6)}`;
      this.serverSeed = pc.randomHex(32);
    }
    this.topicHex = pc.deriveTopicHex(this.serverSeed);
    if (source !== 'primary') this._saveIdentity();
  }

  _saveIdentity() {
    try {
      writeJsonAtomic(this.identityFile, {
        serverId: this.serverId,
        serverName: this.serverName,
        serverSeed: this.serverSeed,
        relayTopic: this.relayTopic,
        relayToken: this.relayToken,
        protocol: pc.PROTOCOL_VERSION,
        updatedAt: this.now()
      });
    } catch (e) {
      console.error('[P2P] Failed to save identity:', e.message);
    }
  }

  _loadDevices() {
    const { data, source } = readJsonSafe(this.pairedClientsFile, d => Array.isArray(d));
    if (source === 'corrupt') console.error('[P2P] paired-clients.json was corrupt and had no usable backup; quarantined. Phones must re-pair.');
    if (source === 'backup') console.warn('[P2P] paired-clients.json restored from backup.');
    this.devices.clear();
    for (const d of data || []) {
      // v2 records have no per-device key: they cannot talk v3 and must re-pair.
      if (!d || !DEVICE_ID_RE.test(d.id || '') || !/^[0-9a-f]{64}$/i.test(d.key || '')) continue;
      this.devices.set(d.id, { id: d.id, name: d.name || 'Mobile Companion', key: d.key, encKey: pc.deriveEncKey(d.key), pairedAt: d.pairedAt || 0, lastSeen: d.lastSeen || 0 });
    }
  }

  _saveDevices() {
    this._presenceDirty = false;
    try {
      writeJsonAtomic(this.pairedClientsFile, Array.from(this.devices.values()).map(d => ({
        id: d.id, name: d.name, key: d.key, pairedAt: d.pairedAt, lastSeen: d.lastSeen
      })));
    } catch (e) {
      console.error('[P2P] Failed to save paired devices:', e.message);
    }
    if (this.onDevicesChanged) { try { this.onDevicesChanged(); } catch (_) { } }
  }

  _touchPresence(device) {
    device.lastSeen = this.now();
    this._presenceDirty = true;
    if (!this._presenceTimer) {
      this._presenceTimer = setTimeout(() => {
        this._presenceTimer = null;
        if (this._presenceDirty) this._saveDevices();
      }, this.presenceFlushMs);
      if (this._presenceTimer.unref) this._presenceTimer.unref();
    }
  }

  // ── Pairing ────────────────────────────────────────────────────────────
  getEndpoints() {
    const list = [];
    try {
      for (const ifaces of Object.values(os.networkInterfaces())) {
        for (const i of ifaces || []) {
          if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) list.push(`http://${i.address}:${this.serverPort}`);
        }
      }
    } catch (_) { }
    return list;
  }

  createPairingToken() {
    this._prunePairings();
    while (this.pendingPairings.size >= this.maxPendingPairings) {
      this.pendingPairings.delete(this.pendingPairings.keys().next().value);
    }
    const pid = pc.randomHex(8);
    const ptk = pc.randomHex(32);
    const exp = this.now() + this.pairingTtlMs;
    this.pendingPairings.set(pid, { encKey: pc.deriveEncKey(pc.derivePairingKey(ptk)), exp });
    return { pid, ptk, exp };
  }

  _prunePairings() {
    const t = this.now();
    for (const [pid, p] of this.pendingPairings) if (p.exp <= t) this.pendingPairings.delete(pid);
  }

  /** Creates a fresh one-time pairing token and returns the QR JSON string. */
  getPairingPayload() {
    const { pid, ptk, exp } = this.createPairingToken();
    return JSON.stringify({
      v: pc.PROTOCOL_VERSION,
      sid: this.serverId,
      name: this.serverName,
      seed: this.serverSeed,
      topic: this.topicHex,
      pid, ptk, exp,
      port: this.serverPort,
      endpoints: this.getEndpoints(),
      relayHost: this.relayTopic ? this.relayHost : '',
      relayTopic: this.relayTopic || '',
      relayToken: this.relayToken || '',
      appVersion: APP_VERSION || ''
    });
  }

  async createPairing() {
    if (this.relayEnabled) await this._ensureRelayRegistration();
    const payload = this.getPairingPayload();
    const qrDataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, scale: 6 });
    return { payload, qrDataUrl, expiresAt: JSON.parse(payload).exp };
  }

  // Back-compat for callers that only want the image.
  async getPairingQRCode(type = 'dataurl') {
    const { payload, qrDataUrl } = await this.createPairing();
    if (type === 'svg') return QRCode.toString(payload, { type: 'svg', margin: 2 });
    return qrDataUrl;
  }

  // ── Envelope handling (shared by both routes) ───────────────────────────
  _checkFresh(msg) {
    const t = this.now();
    if (Math.abs(t - msg.ts) > this.replayWindowMs) return 'stale';
    for (const [mid, exp] of this.seenMids) { if (exp > t) break; this.seenMids.delete(mid); }
    if (this.seenMids.has(msg.mid)) return 'replay';
    this.seenMids.set(msg.mid, t + 2 * this.replayWindowMs);
    return null;
  }

  /**
   * Authenticates and dispatches one inbound frame.
   * `reply(type, body)` sends back on the same route. Returns the deviceId on success, else null.
   */
  handleEnvelope(env, route) {
    if (!pc.isEnvelope(env) || env.dir !== 'd2s') return null;

    if (env.kid.startsWith('pair:')) return this._handlePairRequest(env, route);

    const device = this.devices.get(env.kid);
    if (!device) return null;
    let msg;
    try { msg = pc.open(env, device.encKey); } catch (_) { return null; }
    if (this._checkFresh(msg)) return null;

    this._touchPresence(device);
    const reply = (type, body) => this._sendTo(device, type, body, route);

    switch (msg.type) {
      case 'HELLO':
        if (typeof msg.deviceName === 'string' && msg.deviceName && msg.deviceName.length <= 64 && msg.deviceName !== device.name) {
          device.name = msg.deviceName;
          this._saveDevices();
        }
        reply('HELLO_ACK', { serverId: this.serverId, serverName: this.serverName });
        break;
      case 'PING':
        reply('PONG', {});
        break;
      case 'PAYMENT': {
        const alertId = typeof msg.alertId === 'string' ? msg.alertId.slice(0, 128) : '';
        if (!alertId || !msg.notification || typeof msg.notification !== 'object') {
          reply('ACK', { alertId, status: 'rejected' });
          break;
        }
        let status = 'accepted';
        if (this.onPaymentNotification) {
          try {
            status = this.onPaymentNotification({ ...msg.notification, alertId, clientDeviceId: device.id }) || 'accepted';
          } catch (e) {
            console.error('[P2P] payment handler error:', e.message);
            status = 'rejected';
          }
        }
        reply('ACK', { alertId, status });
        break;
      }
      default:
        break;
    }
    return device.id;
  }

  _handlePairRequest(env, route) {
    const pid = env.kid.slice(5);
    this._prunePairings();
    const pending = this.pendingPairings.get(pid);
    if (!pending) return null;
    let msg;
    try { msg = pc.open(env, pending.encKey); } catch (_) { return null; }
    if (msg.type !== 'PAIR_REQ' || this._checkFresh(msg)) return null;
    if (!DEVICE_ID_RE.test(msg.deviceId || '')) return null;

    this.pendingPairings.delete(pid); // single use

    const existing = this.devices.get(msg.deviceId);
    if (existing) this._closeLan(existing.id, 4000, 'Re-paired');
    const key = pc.randomHex(32);
    const now = this.now();
    const device = {
      id: msg.deviceId,
      name: (typeof msg.deviceName === 'string' && msg.deviceName.slice(0, 64)) || 'Mobile Companion',
      key, encKey: pc.deriveEncKey(key), pairedAt: now, lastSeen: now
    };
    this.devices.set(device.id, device);
    this._saveDevices();
    console.log(`[P2P] Paired device ${device.name} (${device.id})`);

    const ack = pc.seal({ type: 'PAIR_ACK', deviceId: device.id, deviceKey: key, serverId: this.serverId, serverName: this.serverName },
      pending.encKey, env.kid, 's2d', { now: this.now });
    this._deliver(ack, route);
    return device.id;
  }

  // ── Outbound ───────────────────────────────────────────────────────────
  _sendTo(device, type, body, route) {
    const env = pc.seal({ type, ...body }, device.encKey, device.id, 's2d', { now: this.now });
    this._deliver(env, route || { kind: this.activeSockets.has(device.id) ? 'lan' : 'relay', ws: this.activeSockets.get(device.id) });
  }

  _deliver(env, route) {
    const frame = JSON.stringify(env);
    if (route && route.kind === 'lan' && route.ws) {
      try { if (route.ws.readyState === 1) route.ws.send(frame); } catch (_) { }
    } else {
      this._relayPost(frame);
    }
  }

  sendToDevice(deviceId, type, body = {}) {
    const device = this.devices.get(deviceId);
    if (!device) return false;
    this._sendTo(device, type, body);
    return true;
  }

  broadcastNetworkChanged(endpoints = this.getEndpoints()) {
    for (const id of this.devices.keys()) this.sendToDevice(id, 'NETWORK_CHANGED', { endpoints });
  }

  // ── LAN route ──────────────────────────────────────────────────────────
  /** Takes ownership of a /android WebSocket. Unauthenticated sockets are closed after helloTimeoutMs. */
  attachLanSocket(ws) {
    ws.deviceId = null;
    const timer = setTimeout(() => {
      if (!ws.deviceId) { try { ws.close(4401, 'Authentication required'); } catch (_) { } }
    }, this.helloTimeoutMs);
    if (timer.unref) timer.unref();

    ws.on('message', (data) => {
      if (data.length > MAX_RELAY_FRAME) return;
      let env;
      try { env = JSON.parse(data.toString()); } catch (_) { return; }
      const deviceId = this.handleEnvelope(env, { kind: 'lan', ws });
      if (deviceId && ws.deviceId !== deviceId) {
        clearTimeout(timer);
        const prev = this.activeSockets.get(deviceId);
        if (prev && prev !== ws) { try { prev.close(4000, 'Replaced by newer connection'); } catch (_) { } }
        ws.deviceId = deviceId;
        this.activeSockets.set(deviceId, ws);
      }
    });
    ws.on('close', () => {
      clearTimeout(timer);
      if (ws.deviceId && this.activeSockets.get(ws.deviceId) === ws) this.activeSockets.delete(ws.deviceId);
    });
  }

  _closeLan(deviceId, code, reason) {
    const ws = this.activeSockets.get(deviceId);
    if (!ws) return;
    this.activeSockets.delete(deviceId);
    try { ws.close(code, reason); } catch (_) { }
  }

  // ── Relay route ────────────────────────────────────────────────────────
  _relayBase() {
    return this.relayHost.includes('://') ? this.relayHost.replace(/\/+$/, '') : `https://${this.relayHost}`;
  }

  _httpRequest(url, method, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const mod = url.startsWith('https:') ? https : http;
      const req = mod.request(url, {
        method,
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body || ''), ...headers },
        timeout: 8000
      }, (res) => {
        let buf = '';
        res.on('data', c => { if (buf.length < MAX_RELAY_FRAME) buf += c; });
        res.on('end', () => resolve({ statusCode: res.statusCode, body: buf }));
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('timeout')));
      if (body) req.write(body);
      req.end();
    });
  }

  async _ensureRelayRegistration() {
    if (!this.relayEnabled || (this.relayToken && this.relayTopic)) return;
    try {
      const res = await this._httpRequest(`${this._relayBase()}/register`, 'POST',
        JSON.stringify({ app_name: 'streampe', instance_id: this.serverId }));
      const data = JSON.parse(res.body || '{}');
      if (res.statusCode === 200 && data.success && data.topic && data.token) {
        this.relayTopic = data.topic;
        this.relayToken = data.token;
        this._saveIdentity();
        console.log(`[P2P] Registered with relay ${this.relayHost}`);
      } else {
        console.warn(`[P2P] Relay registration returned ${res.statusCode}; relay route disabled until next attempt.`);
      }
    } catch (err) {
      // R13: no fallback topic — LAN keeps working.
      console.warn('[P2P] Relay registration failed; relay route disabled until next attempt:', err.message);
    }
  }

  _relayPost(frame) {
    if (!this.relayTopic || !this.relayToken) return;
    this._httpRequest(`${this._relayBase()}/${this.relayTopic}`, 'POST', frame, { Authorization: `Bearer ${this.relayToken}` })
      .then(res => {
        if (res.statusCode === 401 || res.statusCode === 403) this._invalidateRelayCredentials();
        else if (res.statusCode >= 400) console.warn(`[P2P] Relay POST HTTP ${res.statusCode}`);
      })
      .catch(err => console.warn('[P2P] Relay POST failed:', err.message));
  }

  _invalidateRelayCredentials() {
    console.warn('[P2P] Relay rejected credentials; will re-register.');
    this.relayToken = null;
    this.relayTopic = null;
    this._saveIdentity();
  }

  _scheduleRelayReconnect() {
    if (!this.running || this._reconnectTimer) return;
    if (this._relayOpenedAt && this.now() - this._relayOpenedAt > 30000) this._relayAttempts = 0;
    this._relayOpenedAt = 0;
    const base = Math.min(60000, 1000 * 2 ** this._relayAttempts);
    const delay = Math.round(base * (0.5 + Math.random() * 0.5));
    this._relayAttempts = Math.min(this._relayAttempts + 1, 16);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this._startRelay().catch(() => this._scheduleRelayReconnect());
    }, delay);
    if (this._reconnectTimer.unref) this._reconnectTimer.unref();
  }

  async _startRelay() {
    if (!this.running || !this.relayEnabled) return;
    await this._ensureRelayRegistration();
    if (!this.relayTopic || !this.relayToken) { this._scheduleRelayReconnect(); return; }

    if (this.relayWs) { const old = this.relayWs; this.relayWs = null; try { old.terminate(); } catch (_) { } }
    const url = `${this._relayBase().replace(/^http/, 'ws')}/${this.relayTopic}/ws`;
    const ws = new WebSocket(url, { headers: { 'User-Agent': USER_AGENT, Authorization: `Bearer ${this.relayToken}` }, maxPayload: MAX_RELAY_FRAME });
    this.relayWs = ws;

    ws.on('open', () => {
      if (this.relayWs !== ws) return;
      this._relayOpenedAt = this.now();
      console.log('[P2P] Relay connected.');
    });
    ws.on('unexpected-response', (req, res) => {
      if (res.statusCode === 401 || res.statusCode === 403) this._invalidateRelayCredentials();
      res.resume();
      try { req.destroy(); } catch (_) { }
      if (this.relayWs === ws) { this.relayWs = null; this._scheduleRelayReconnect(); }
    });
    ws.on('message', (data) => {
      if (this.relayWs !== ws) return;
      let frame;
      try { frame = JSON.parse(data.toString()); } catch (_) { return; }
      if (!frame || frame.event !== 'message' || typeof frame.message !== 'string') return;
      let env;
      try { env = JSON.parse(frame.message); } catch (_) { return; }
      this.handleEnvelope(env, { kind: 'relay' });
    });
    ws.on('close', () => {
      if (this.relayWs === ws) { this.relayWs = null; this._scheduleRelayReconnect(); }
    });
    ws.on('error', (err) => {
      if (this.relayWs === ws) console.warn('[P2P] Relay socket error:', err.message);
    });
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────
  async start() {
    if (this.running) return;
    this.running = true;
    await this._startRelay().catch(e => console.warn('[P2P] relay start:', e.message));
    if (this.onStatusChange) this.onStatusChange({ running: true, topicHex: this.topicHex });
  }

  async stop() {
    this.running = false;
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    if (this._presenceTimer) { clearTimeout(this._presenceTimer); this._presenceTimer = null; }
    if (this._presenceDirty) this._saveDevices();
    if (this.relayWs) { try { this.relayWs.terminate(); } catch (_) { } this.relayWs = null; }
    for (const id of Array.from(this.activeSockets.keys())) this._closeLan(id, 1001, 'Server stopping');
    if (this.onStatusChange) this.onStatusChange({ running: false });
  }

  /** Revokes one device: notify it (encrypted), close its socket, delete its key. */
  revokeDevice(deviceId, reason = 'DEVICE_REMOVED_BY_HOST') {
    const device = this.devices.get(deviceId);
    if (!device) return false;
    this._sendTo(device, 'REVOKED', { reason });
    this._closeLan(deviceId, 4001, 'Device revoked');
    this.devices.delete(deviceId);
    this._saveDevices();
    console.log(`[P2P] Revoked device ${deviceId}`);
    return true;
  }

  /** Revokes every device, invalidates pairing tokens and rotates relay credentials. */
  async resetTopic() {
    for (const id of Array.from(this.devices.keys())) this.revokeDevice(id, 'PAIRING_KEY_RESET');
    this.pendingPairings.clear();
    this.seenMids.clear();
    this.serverSeed = pc.randomHex(32);
    this.topicHex = pc.deriveTopicHex(this.serverSeed);
    this.relayTopic = null;
    this.relayToken = null;
    this._saveIdentity();
    if (this.running) {
      if (this.relayWs) { const old = this.relayWs; this.relayWs = null; try { old.terminate(); } catch (_) { } }
      this._relayAttempts = 0;
      await this._startRelay().catch(() => { });
    }
    if (this.onStatusChange) this.onStatusChange({ running: this.running, topicHex: this.topicHex });
    const { qrDataUrl } = await this.createPairing();
    return { serverId: this.serverId, serverName: this.serverName, topicHex: this.topicHex, qrDataUrl };
  }

  getPairedDevices() {
    const t = this.now();
    return Array.from(this.devices.values()).map(d => ({
      id: d.id,
      name: d.name,
      pairedAt: d.pairedAt,
      lastSeen: d.lastSeen,
      online: this.activeSockets.has(d.id) || (d.lastSeen && t - d.lastSeen < 45000)
    }));
  }

  getActivePeerCount() {
    return this.activeSockets.size;
  }
}

module.exports = P2PManager;
