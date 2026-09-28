/**
 * StreamPe - Hyperswarm DHT P2P Network Manager (PC Server Engine)
 *
 * Provides decentralized, zero-configuration peer-to-peer connectivity
 * bypassing router AP isolation and CGNAT (JioFiber/AirFiber/Airtel).
 */

const Hyperswarm = require('hyperswarm');
const b4a = require('b4a');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');
const { getDefaultAppDataDir, APP_VERSION } = require('../constants');

class P2PManager {
  constructor(options = {}) {
    this.baseDir = options.baseDir || (getDefaultAppDataDir ? getDefaultAppDataDir() : path.join(process.env.APPDATA || os.tmpdir(), 'StreamPe'));
    this.dataDir = path.join(this.baseDir, 'data');
    this.identityFile = path.join(this.dataDir, 'p2p-identity.json');
    this.pairedClientsFile = path.join(this.dataDir, 'paired-clients.json');

    this.serverName = options.serverName || os.hostname() || 'StreamPe Server';
    this.serverId = null;
    this.serverSeed = null;
    this.topicBuffer = null;
    this.topicHex = null;

    this.swarm = null;
    this.activeSockets = new Map(); // clientDeviceId -> socket
    this.pairedClients = [];

    this.onPaymentNotification = options.onPaymentNotification || null;
    this.onStatusChange = options.onStatusChange || null;

    this._ensureDirs();
    this._loadIdentity();
    this._loadPairedClients();
  }

  _ensureDirs() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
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
    // One-way SHA-256 hash of the server seed forms the DHT discovery topic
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
   * Generates the pairing payload string for the mobile companion app QR code.
   */
  getPairingPayload() {
    const payload = {
      v: 1,
      sid: this.serverId,
      name: this.serverName,
      seed: this.serverSeed,
      topic: this.topicHex,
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
   * Starts the Hyperswarm DHT P2P Listener.
   */
  async start() {
    if (this.swarm) return;

    console.log(`[P2PManager] Initializing Hyperswarm P2P DHT Node for topic: ${this.topicHex.slice(0, 12)}...`);
    this.swarm = new Hyperswarm();

    this.swarm.on('connection', (socket, info) => {
      this._handleIncomingPeer(socket, info);
    });

    const discovery = this.swarm.join(this.topicBuffer, { server: true, client: false });
    await discovery.flushed();

    console.log(`[P2PManager] ✅ DHT Swarm listening for incoming client connections.`);
    if (this.onStatusChange) this.onStatusChange({ running: true, topicHex: this.topicHex });
  }

  /**
   * Stops the Hyperswarm node and disconnects active peer sockets.
   */
  async stop() {
    if (!this.swarm) return;
    for (const [deviceId, socket] of this.activeSockets.entries()) {
      try {
        socket.destroy();
      } catch (_) {}
    }
    this.activeSockets.clear();
    await this.swarm.destroy();
    this.swarm = null;
    console.log('[P2PManager] Hyperswarm P2P Node stopped.');
    if (this.onStatusChange) this.onStatusChange({ running: false });
  }

  /**
   * Manually resets the topic, generates a fresh 32-byte secret seed,
   * unbinds from old DHT topic and binds to the new topic.
   */
  async resetTopic() {
    console.log('[P2PManager] 🔄 Resetting server seed and DHT topic key...');
    const oldTopic = this.topicBuffer;

    if (this.swarm && oldTopic) {
      await this.swarm.leave(oldTopic);
    }

    // Terminate all existing peer connections
    for (const [deviceId, socket] of this.activeSockets.entries()) {
      try {
        socket.destroy();
      } catch (_) {}
    }
    this.activeSockets.clear();

    // Generate fresh credentials
    this._generateNewIdentity();

    if (this.swarm) {
      const discovery = this.swarm.join(this.topicBuffer, { server: true, client: false });
      await discovery.flushed();
    }

    console.log(`[P2PManager] ✅ New DHT topic active: ${this.topicHex}`);
    if (this.onStatusChange) this.onStatusChange({ running: true, topicHex: this.topicHex });

    return {
      serverId: this.serverId,
      serverName: this.serverName,
      topicHex: this.topicHex,
      qrDataUrl: await this.getPairingQRCode('dataurl')
    };
  }

  /**
   * Handles an incoming raw P2P socket connection and conducts the handshake.
   */
  _handleIncomingPeer(socket, info) {
    console.log(`[P2PManager] Peer socket connection established (Direct hole punch: ${info.holepunched ? 'YES' : 'RELAY'})`);
    let authenticatedDeviceId = null;
    let buffer = '';

    // Handshake timeout: 5 seconds to authenticate
    const handshakeTimeout = setTimeout(() => {
      if (!authenticatedDeviceId) {
        console.warn('[P2PManager] Peer handshake timed out. Closing socket.');
        socket.destroy();
      }
    }, 5000);

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep last incomplete line in buffer

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line.trim());
          if (!authenticatedDeviceId) {
            // Must be HANDSHAKE_REQ
            if (msg.type === 'HANDSHAKE_REQ') {
              const { clientDeviceId, clientDeviceName, timestamp, hmac } = msg;
              const expectedHmac = crypto.createHmac('sha256', this.serverSeed)
                .update(String(clientDeviceId) + String(timestamp))
                .digest('hex');

              if (hmac === expectedHmac) {
                // Check if device is in paired clients or register as new
                const existingIdx = this.pairedClients.findIndex(c => c.id === clientDeviceId);
                const now = Date.now();
                if (existingIdx !== -1) {
                  this.pairedClients[existingIdx].lastSeen = now;
                  this.pairedClients[existingIdx].name = clientDeviceName || this.pairedClients[existingIdx].name;
                  this.pairedClients[existingIdx].online = true;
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

                authenticatedDeviceId = clientDeviceId;
                clearTimeout(handshakeTimeout);
                this.activeSockets.set(clientDeviceId, socket);

                console.log(`[P2PManager] ✅ Client authenticated: "${clientDeviceName}" (${clientDeviceId})`);
                socket.write(JSON.stringify({
                  type: 'HANDSHAKE_RES',
                  status: 'ACCEPTED',
                  serverId: this.serverId,
                  serverName: this.serverName
                }) + '\n');
              } else {
                console.warn('[P2PManager] ❌ Invalid handshake HMAC from peer. Terminating.');
                socket.write(JSON.stringify({ type: 'HANDSHAKE_RES', status: 'REJECTED', reason: 'INVALID_CREDENTIALS' }) + '\n');
                socket.destroy();
              }
            }
          } else {
            // Authorized payload streaming
            this._handlePeerMessage(authenticatedDeviceId, msg);
          }
        } catch (err) {
          console.warn('[P2PManager] Failed to parse message chunk:', err.message);
        }
      }
    });

    socket.on('close', () => {
      clearTimeout(handshakeTimeout);
      if (authenticatedDeviceId) {
        console.log(`[P2PManager] Client disconnected: ${authenticatedDeviceId}`);
        this.activeSockets.delete(authenticatedDeviceId);
        const client = this.pairedClients.find(c => c.id === authenticatedDeviceId);
        if (client) {
          client.online = false;
          client.lastSeen = Date.now();
          this._savePairedClients();
        }
      }
    });

    socket.on('error', (err) => {
      console.warn('[P2PManager] Peer socket error:', err.message);
    });
  }

  _handlePeerMessage(deviceId, msg) {
    if (msg.type === 'payment_notification' || msg.type === 'notification') {
      console.log(`[P2PManager] 💰 Payment notification received from device ${deviceId}:`, msg.text || msg.sender);
      if (this.onPaymentNotification) {
        this.onPaymentNotification(msg);
      }
    }
  }

  /**
   * Revokes and removes a device from the persistent registry and immediately terminates its socket.
   */
  revokeDevice(deviceId) {
    console.log(`[P2PManager] Revoking device: ${deviceId}`);
    const socket = this.activeSockets.get(deviceId);
    if (socket) {
      try {
        socket.write(JSON.stringify({ type: 'REVOKED', reason: 'DEVICE_REMOVED_BY_HOST' }) + '\n');
        socket.destroy();
      } catch (_) {}
      this.activeSockets.delete(deviceId);
    }

    const prevLen = this.pairedClients.length;
    this.pairedClients = this.pairedClients.filter(c => c.id !== deviceId);
    this._savePairedClients();

    return this.pairedClients.length < prevLen;
  }

  getPairedDevices() {
    return this.pairedClients.map(c => ({
      id: c.id,
      name: c.name,
      pairedAt: c.pairedAt,
      lastSeen: c.lastSeen,
      online: this.activeSockets.has(c.id)
    }));
  }

  getActivePeerCount() {
    return this.activeSockets.size;
  }
}

module.exports = P2PManager;
