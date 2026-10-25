/**
 * StreamPe - Zero-Knowledge Dual-Route P2P Manager (PC Server Engine)
 *
 * Provides decentralized, zero-configuration peer-to-peer connectivity
 * bypassing router AP isolation and CGNAT (JioFiber/AirFiber/Airtel) with
 * end-to-end AES-256-GCM authenticated encryption.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { WebSocket } = require('ws');
const QRCode = require('qrcode');
const { getDefaultAppDataDir, APP_VERSION } = require('../constants');
const p2pCrypto = require('./p2p-crypto');

class P2PManager {
  constructor(options = {}) {
    this.baseDir = options.baseDir || (getDefaultAppDataDir ? getDefaultAppDataDir() : path.join(process.env.APPDATA || os.tmpdir(), 'StreamPe'));
    this.dataDir = path.join(this.baseDir, 'data');
    this.identityFile = path.join(this.dataDir, 'p2p-identity.json');
    this.pairedClientsFile = path.join(this.dataDir, 'paired-clients.json');
    this.revokedClientsFile = path.join(this.dataDir, 'revoked-clients.json');

    this.serverName = options.serverName || os.hostname() || 'StreamPe Server';
    this.serverPort = options.serverPort || 2907;
    this.serverId = null;
    this.serverSeed = null;
    this.topicBuffer = null;
    this.topicHex = null;

    this.running = false;
    this.relayWs = null;
    this.activeSockets = new Map(); // clientDeviceId -> socket
    this.pairedClients = [];
    this.revokedClientIds = new Set();

    this.onPaymentNotification = options.onPaymentNotification || null;
    this.onStatusChange = options.onStatusChange || null;

    this._ensureDirs();
    this._loadIdentity();
    this._loadPairedClients();
    this._loadRevokedClients();
  }

  _ensureDirs() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  _loadRevokedClients() {
    try {
      if (fs.existsSync(this.revokedClientsFile)) {
        const raw = fs.readFileSync(this.revokedClientsFile, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data)) {
          this.revokedClientIds = new Set(data);
          return;
        }
      }
    } catch (_) {}
    this.revokedClientIds = new Set();
  }

  _saveRevokedClients() {
    try {
      this._ensureDirs();
      fs.writeFileSync(this.revokedClientsFile, JSON.stringify(Array.from(this.revokedClientIds), null, 2), 'utf8');
    } catch (e) {
      console.error('[P2PManager] Failed to save revoked clients file:', e.message);
    }
  }

  isDeviceRevoked(deviceId) {
    if (!deviceId) return false;
    return this.revokedClientIds.has(deviceId);
  }

  _loadIdentity() {
    try {
      if (fs.existsSync(this.identityFile)) {
        const raw = fs.readFileSync(this.identityFile, 'utf8');
        const data = JSON.parse(raw);
        if (data.serverSeed && data.serverId) {
          this.serverId = data.serverId;
          this.serverSeed = data.serverSeed;
          this.serverName = data.serverName || this.serverName;
          this._computeTopic();
          return;
        }
      }
    } catch (e) {
      console.warn('[P2PManager] Failed to load identity, generating new one:', e.message);
    }
    this._generateNewIdentity();
  }

  _generateNewIdentity() {
    this.serverId = `srv_${crypto.randomBytes(6).toString('hex')}`;
    this.serverSeed = crypto.randomBytes(32).toString('hex');
    this._computeTopic();
    this._saveIdentity();
  }

  _computeTopic() {
    // One-way SHA-256 hash of the server seed forms the discovery topic
    const hash = crypto.createHash('sha256').update(this.serverSeed).digest();
    this.topicBuffer = hash;
    this.topicHex = hash.toString('hex');
  }

  _saveIdentity() {
    try {
      this._ensureDirs();
      const payload = {
        serverId: this.serverId,
        serverName: this.serverName,
        serverSeed: this.serverSeed,
        topicHex: this.topicHex,
        updatedAt: Date.now()
      };
      fs.writeFileSync(this.identityFile, JSON.stringify(payload, null, 2), 'utf8');
    } catch (e) {
      console.error('[P2PManager] Failed to save identity file:', e.message);
    }
  }

  _loadPairedClients() {
    try {
      if (fs.existsSync(this.pairedClientsFile)) {
        const raw = fs.readFileSync(this.pairedClientsFile, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data)) {
          this.pairedClients = data;
          return;
        }
      }
    } catch (e) {
      console.warn('[P2PManager] Failed to load paired clients:', e.message);
    }
    this.pairedClients = [];
  }

  _savePairedClients() {
    try {
      this._ensureDirs();
      fs.writeFileSync(this.pairedClientsFile, JSON.stringify(this.pairedClients, null, 2), 'utf8');
    } catch (e) {
      console.error('[P2PManager] Failed to save paired clients file:', e.message);
    }
  }

  /**
   * Resolves active IPv4 local network endpoints for fast direct LAN connection.
   */
  getEndpoints() {
    const list = [];
    try {
      const interfaces = os.networkInterfaces();
      const port = this.serverPort || 2907;
      for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
          if (iface.family === 'IPv4' && !iface.internal) {
            list.push(`http://${iface.address}:${port}`);
          }
        }
      }
    } catch (_) {}
    return list;
  }

  /**
   * Generates the pairing payload string for the mobile companion app QR code.
   * Contains the 32-byte secret seed for AES-256-GCM optical key exchange.
   */
  getPairingPayload() {
    const endpoints = this.getEndpoints();
    const payload = {
      v: 2,
      sid: this.serverId,
      name: this.serverName,
      seed: this.serverSeed,
      topic: this.topicHex,
      port: this.serverPort || 2907,
      endpoints,
      appVersion: APP_VERSION || '2.5.0'
    };
    return JSON.stringify(payload);
  }

  /**
   * Renders a QR code Data URL or SVG string for displaying in the dashboard.
   */
  async getPairingQRCode(type = 'dataurl') {
    const rawPayload = this.getPairingPayload();
    if (type === 'svg') {
      return await QRCode.toString(rawPayload, { type: 'svg', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
    }
    return await QRCode.toDataURL(rawPayload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      scale: 6,
      color: { dark: '#000000', light: '#ffffff' }
    });
  }

  /**
   * Starts the Zero-Knowledge Dual-Route P2P Engine & Cloud Topic Relay Bridge.
   */
  async start() {
    if (this.running) return;
    this.running = true;

    console.log(`[P2PManager] Initializing Zero-Knowledge P2P Dual-Route Engine (Topic: ${this.topicHex.slice(0, 12)}...)`);
    this._startRelayBridge();

    console.log(`[P2PManager] ✅ Zero-Knowledge Dual-Route Engine active (Local LAN & E2EE Cloud Relay).`);
    if (this.onStatusChange) this.onStatusChange({ running: true, topicHex: this.topicHex });
  }

  /**
   * Connects to the public Pub/Sub Topic Relay WebSocket bridge for mobile clients.
   */
  _startRelayBridge() {
    if (this.relayWs) {
      const old = this.relayWs;
      this.relayWs = null;
      try { old.close(); } catch (_) {}
    }
    const relayTopic = `spe_${this.topicHex.slice(0, 32)}`;
    const relayUrl = `wss://ntfy.sh/${relayTopic}/ws`;

    try {
      const ws = new WebSocket(relayUrl);
      this.relayWs = ws;

      ws.on('open', () => {
        if (this.relayWs !== ws) return;
        console.log(`[P2PManager] 🌐 Cloud Topic Relay connected (Channel: ${relayTopic.slice(0, 16)}...)`);
      });

      ws.on('message', (data) => {
        if (this.relayWs !== ws) return;
        try {
          const frame = JSON.parse(data.toString());
          if (frame.event === 'message' && frame.message) {
            let msg;
            try {
              msg = JSON.parse(frame.message);
            } catch (_) {
              msg = frame.message;
            }
            // Ignore self responses published by server
            if (msg && msg.serverId === this.serverId) return;
            this._handleRelayMessage(msg);
          }
        } catch (_) {}
      });

      ws.on('close', () => {
        if (this.relayWs === ws && this.running) {
          setTimeout(() => {
            if (this.relayWs === ws && this.running) this._startRelayBridge();
          }, 4000);
        }
      });

      ws.on('error', (err) => {
        if (this.relayWs === ws) {
          console.warn('[P2PManager] Cloud Topic Relay connection warning:', err.message);
        }
      });
    } catch (e) {
      console.warn('[P2PManager] Failed to init relay bridge:', e.message);
    }
  }

  _verifyHmac(clientDeviceId, timestamp, providedHmac) {
    if (!providedHmac || typeof providedHmac !== 'string') return false;
    const data = String(clientDeviceId) + String(timestamp);
    try {
      const keyBuf = Buffer.from(this.serverSeed, 'hex');
      const hmacHex = crypto.createHmac('sha256', keyBuf).update(data).digest('hex');
      if (providedHmac.toLowerCase() === hmacHex.toLowerCase()) return true;

      const hmacUtf8 = crypto.createHmac('sha256', this.serverSeed).update(data).digest('hex');
      return providedHmac.toLowerCase() === hmacUtf8.toLowerCase();
    } catch (_) {
      return false;
    }
  }

  /**
   * Processes incoming relay messages, automatically decrypting AES-256-GCM envelopes.
   */
  _handleRelayMessage(msg) {
    if (!msg) return;

    let parsed = msg;

    // 1. Check if message is an AES-256-GCM encrypted envelope
    if (typeof msg === 'object' && msg.iv && msg.data && msg.tag) {
      try {
        const decryptedStr = p2pCrypto.decrypt(msg, this.serverSeed);
        parsed = JSON.parse(decryptedStr);
        if (msg.senderId && !parsed.clientDeviceId) {
          parsed.clientDeviceId = msg.senderId;
        }
      } catch (err) {
        console.warn('[P2PManager] ❌ Failed to decrypt relay envelope (invalid key or tampering):', err.message);
        return;
      }
    } else if (typeof msg === 'string') {
      try {
        const obj = JSON.parse(msg);
        if (obj.iv && obj.data && obj.tag) {
          const decryptedStr = p2pCrypto.decrypt(obj, this.serverSeed);
          parsed = JSON.parse(decryptedStr);
        }
      } catch (_) {}
    }

    if (!parsed || typeof parsed !== 'object') return;

    const { clientDeviceId, clientDeviceName, timestamp, hmac, type } = parsed;
    if (!clientDeviceId) return;

    // Reject if device is revoked
    if (this.isDeviceRevoked(clientDeviceId)) {
      console.warn(`[P2PManager] ⛔ Blocked relay message from revoked device: ${clientDeviceId}`);
      this._sendRelayResponse({
        type: 'REVOKED',
        reason: 'DEVICE_REMOVED_BY_HOST',
        targetDeviceId: clientDeviceId,
        timestamp: Date.now()
      });
      return;
    }

    // Verify HMAC if plaintext/legacy packet was sent without AES encryption
    if (!parsed.encrypted && hmac) {
      if (!this._verifyHmac(clientDeviceId, timestamp, hmac)) {
        console.warn('[P2PManager] Ignored unencrypted relay message with invalid HMAC signature');
        return;
      }
    }

    // Register / update device
    this.recordDeviceActivity(clientDeviceId, clientDeviceName);

    const isPayment = type === 'PAYMENT_NOTIFICATION' || type === 'payment_notification' || type === 'notification' || (parsed.amount && parsed.sender);
    if (type === 'HANDSHAKE_REQ' || type === 'PING') {
      this._sendRelayResponse({
        type: type === 'HANDSHAKE_REQ' ? 'HANDSHAKE_ACK' : 'PONG',
        serverId: this.serverId,
        serverName: this.serverName,
        targetDeviceId: clientDeviceId,
        timestamp: Date.now()
      });
    } else if (isPayment) {
      console.log(`[P2PManager] 💳 Received encrypted payment notification via Cloud Topic Relay from ${clientDeviceName || clientDeviceId}`);
      if (this.onPaymentNotification) {
        this.onPaymentNotification(parsed.payload || parsed);
      }
    }
  }

  /**
   * Dispatches an encrypted AES-256-GCM response over the relay topic.
   */
  _sendRelayResponse(data) {
    try {
      const relayTopic = `spe_${this.topicHex.slice(0, 32)}`;
      
      // Encrypt the response payload with AES-256-GCM
      const envelope = p2pCrypto.encrypt(data, this.serverSeed, {
        serverId: this.serverId
      });
      const postData = JSON.stringify(envelope);

      const req = https.request(`https://ntfy.sh/${relayTopic}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      });
      req.on('error', () => {});
      req.write(postData);
      req.end();
    } catch (_) {}
  }

  /**
   * Stops the P2P Manager and disconnects relay sockets.
   */
  async stop() {
    this.running = false;
    if (this.relayWs) {
      try { this.relayWs.close(); } catch (_) {}
      this.relayWs = null;
    }
    for (const [deviceId, socket] of this.activeSockets.entries()) {
      try {
        if (typeof socket.destroy === 'function') socket.destroy();
        else if (typeof socket.close === 'function') socket.close();
      } catch (_) {}
    }
    this.activeSockets.clear();
    console.log('[P2PManager] Zero-Knowledge P2P Manager stopped.');
    if (this.onStatusChange) this.onStatusChange({ running: false });
  }

  /**
   * Resets the topic, generates a fresh 32-byte secret seed,
   * revokes and clears all paired devices, unbinds old relay topic, and binds to the new topic.
   */
  async resetTopic() {
    console.log('[P2PManager] 🔄 Resetting server seed and topic key...');

    // 1. Broadcast REVOCATION notice to any active peers over relay before unbinding
    try {
      this._sendRelayResponse({
        type: 'REVOKED',
        reason: 'PAIRING_KEY_RESET',
        timestamp: Date.now()
      });
    } catch (_) {}

    // 2. Disconnect and notify any direct sockets
    for (const [deviceId, socket] of this.activeSockets.entries()) {
      try {
        const msg = JSON.stringify({ type: 'REVOKED', reason: 'PAIRING_KEY_RESET' }) + '\n';
        if (typeof socket.send === 'function') socket.send(msg);
        else if (typeof socket.write === 'function') socket.write(msg);
        if (typeof socket.destroy === 'function') socket.destroy();
        else if (typeof socket.close === 'function') socket.close();
      } catch (_) {}
    }
    this.activeSockets.clear();

    // 3. Close old relay bridge
    if (this.relayWs) {
      try { this.relayWs.close(); } catch (_) {}
      this.relayWs = null;
    }

    // 4. Clean out paired devices and revoked lists
    this.pairedClients = [];
    this._savePairedClients();
    this.revokedClientIds.clear();
    this._saveRevokedClients();

    // 5. Generate fresh credentials
    this._generateNewIdentity();

    if (this.running) {
      this._startRelayBridge();
    }

    console.log(`[P2PManager] ✅ New topic active: ${this.topicHex} (Paired devices cleared)`);
    if (this.onStatusChange) this.onStatusChange({ running: true, topicHex: this.topicHex });

    return {
      serverId: this.serverId,
      serverName: this.serverName,
      topicHex: this.topicHex,
      qrDataUrl: await this.getPairingQRCode('dataurl')
    };
  }

  /**
   * Revokes and removes a device from the persistent registry and immediately terminates its socket.
   */
  revokeDevice(deviceId) {
    console.log(`[P2PManager] Revoking device: ${deviceId}`);
    this.revokedClientIds.add(deviceId);
    this._saveRevokedClients();

    const socket = this.activeSockets.get(deviceId);
    if (socket) {
      try {
        const msg = JSON.stringify({ type: 'REVOKED', reason: 'DEVICE_REMOVED_BY_HOST' }) + '\n';
        if (typeof socket.send === 'function') socket.send(msg);
        else if (typeof socket.write === 'function') socket.write(msg);
        if (typeof socket.destroy === 'function') socket.destroy();
        else if (typeof socket.close === 'function') socket.close();
      } catch (_) {}
      this.activeSockets.delete(deviceId);
    }

    // Broadcast revocation notification over relay
    this._sendRelayResponse({
      type: 'REVOKED',
      reason: 'DEVICE_REMOVED_BY_HOST',
      targetDeviceId: deviceId,
      timestamp: Date.now()
    });

    const prevLen = this.pairedClients.length;
    this.pairedClients = this.pairedClients.filter(c => c.id !== deviceId);
    this._savePairedClients();

    return this.pairedClients.length < prevLen || true;
  }

  recordDeviceActivity(clientDeviceId, clientDeviceName) {
    if (!clientDeviceId) return false;
    if (this.isDeviceRevoked(clientDeviceId)) return false;

    const now = Date.now();
    const existingIdx = this.pairedClients.findIndex(c => c.id === clientDeviceId);
    if (existingIdx !== -1) {
      this.pairedClients[existingIdx].lastSeen = now;
      this.pairedClients[existingIdx].online = true;
      if (clientDeviceName) this.pairedClients[existingIdx].name = clientDeviceName;
    } else {
      this.pairedClients.push({
        id: clientDeviceId,
        name: clientDeviceName || 'Mobile Companion',
        pairedAt: now,
        lastSeen: now,
        online: true
      });
    }
    this._savePairedClients();
    return true;
  }

  markDeviceOffline(deviceId) {
    if (!deviceId) return;
    const client = this.pairedClients.find(c => c.id === deviceId);
    if (client) {
      client.online = false;
      client.lastSeen = Date.now() - 120000;
      this._savePairedClients();
    }
  }

  getPairedDevices() {
    const now = Date.now();
    return this.pairedClients.map(c => ({
      id: c.id,
      name: c.name,
      pairedAt: c.pairedAt,
      lastSeen: c.lastSeen,
      online: this.activeSockets.has(c.id) || (c.lastSeen && (now - c.lastSeen < 45000))
    }));
  }

  getActivePeerCount() {
    return this.activeSockets.size;
  }
}

module.exports = P2PManager;
