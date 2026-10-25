/**
 * StreamPe - Zero-Knowledge Dual-Route P2P Client Engine
 *
 * Runs on Mobile Companion / Hybrid test clients to connect directly to paired
 * PC servers over local LAN WebSocket or E2EE Cloud Topic Relay.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { WebSocket } = require('ws');
const p2pCrypto = require('./p2p-crypto');

class P2PClient {
  constructor(options = {}) {
    this.storagePath = options.storagePath || null;
    this.deviceId = options.deviceId || `streampe_${crypto.randomBytes(6).toString('hex')}`;
    this.deviceName = options.deviceName || os.hostname() || 'Mobile Device';

    this.servers = []; // Array of { serverId, serverName, serverSeed, topicHex, active: true, pairedAt }
    this.connections = new Map(); // serverId -> socket
    this.relaySockets = new Map(); // serverId -> ws

    this.onConnectionChange = options.onConnectionChange || null;
    this.onRevoked = options.onRevoked || null;

    this._loadRegistry();
  }

  _loadRegistry() {
    if (this.storagePath && fs.existsSync(this.storagePath)) {
      try {
        const raw = fs.readFileSync(this.storagePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.servers)) this.servers = parsed.servers;
        if (parsed.deviceId) this.deviceId = parsed.deviceId;
        if (parsed.deviceName) this.deviceName = parsed.deviceName;
      } catch (e) {
        console.warn('[P2PClient] Failed to load registry from file:', e.message);
      }
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      try {
        const raw = localStorage.getItem('streampe_paired_servers');
        if (raw) this.servers = JSON.parse(raw);
        const storedId = localStorage.getItem('streampe_client_device_id');
        if (storedId) this.deviceId = storedId;
        else localStorage.setItem('streampe_client_device_id', this.deviceId);
      } catch (e) {
        console.warn('[P2PClient] Failed to load from localStorage:', e.message);
      }
    }
  }

  _saveRegistry() {
    if (this.storagePath) {
      try {
        const dir = path.dirname(this.storagePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(this.storagePath, JSON.stringify({
          deviceId: this.deviceId,
          deviceName: this.deviceName,
          servers: this.servers
        }, null, 2), 'utf8');
      } catch (e) {
        console.error('[P2PClient] Failed to save registry file:', e.message);
      }
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      try {
        localStorage.setItem('streampe_paired_servers', JSON.stringify(this.servers));
        localStorage.setItem('streampe_client_device_id', this.deviceId);
      } catch (e) {
        console.error('[P2PClient] Failed to save to localStorage:', e.message);
      }
    }
  }

  /**
   * Parses scanned QR code payload and registers the paired PC server.
   */
  pairFromQr(qrPayloadStr) {
    try {
      const payload = typeof qrPayloadStr === 'string' ? JSON.parse(qrPayloadStr) : qrPayloadStr;
      if (!payload.sid || !payload.seed || !payload.topic) {
        throw new Error('Invalid StreamPe pairing QR payload format');
      }

      const existingIdx = this.servers.findIndex(s => s.serverId === payload.sid);
      const serverEntry = {
        serverId: payload.sid,
        serverName: payload.name || 'StreamPe Server',
        serverSeed: payload.seed,
        topicHex: payload.topic,
        endpoints: payload.endpoints || [],
        relayHost: payload.relayHost || 'relay.codepenguin.in',
        relayTopic: payload.relayTopic || `spe_${payload.topic.slice(0, 32)}`,
        relayToken: payload.relayToken || '',
        port: payload.port || 2907,
        active: true,
        pairedAt: Date.now()
      };

      if (existingIdx !== -1) {
        this.servers[existingIdx] = serverEntry;
      } else {
        this.servers.push(serverEntry);
      }
      this._saveRegistry();

      return { ok: true, server: serverEntry };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Starts connection monitoring for all registered servers (direct LAN and relay).
   */
  async start() {
    console.log(`[P2PClient] Starting Zero-Knowledge P2P client with ${this.servers.length} paired servers...`);
    for (const server of this.servers) {
      if (server.active && server.topicHex) {
        this._connectServerRelay(server);
      }
    }
  }

  _connectServerRelay(server) {
    const relayHost = server.relayHost || 'relay.codepenguin.in';
    const relayTopic = server.relayTopic || `spe_${server.topicHex.slice(0, 32)}`;
    const relayUrl = `wss://${relayHost}/${relayTopic}/ws`;
    const wsHeaders = {
      'User-Agent': 'StreamPe-Client/2.5.0'
    };
    if (server.relayToken) {
      wsHeaders['Authorization'] = `Bearer ${server.relayToken}`;
    }

    try {
      const ws = new WebSocket(relayUrl, { headers: wsHeaders });
      this.relaySockets.set(server.serverId, ws);

      ws.on('open', () => {
        console.log(`[P2PClient] 🌐 Connected to Relay channel for server "${server.serverName}"`);
        this.connections.set(server.serverId, ws);
        if (this.onConnectionChange) this.onConnectionChange({ serverId: server.serverId, connected: true });

        // Send encrypted handshake request
        this._sendRelayHandshake(server);
      });

      ws.on('message', (data) => {
        try {
          const frame = JSON.parse(data.toString());
          if (frame.event === 'message' && frame.message) {
            let msg;
            try { msg = JSON.parse(frame.message); } catch (_) { msg = frame.message; }

            // Decrypt if AES-256-GCM envelope
            if (typeof msg === 'object' && msg.iv && msg.data && msg.tag) {
              try {
                const decryptedStr = p2pCrypto.decrypt(msg, server.serverSeed);
                msg = JSON.parse(decryptedStr);
              } catch (_) {
                return;
              }
            }

            if (msg.targetDeviceId && msg.targetDeviceId !== this.deviceId) return;

            if (msg.type === 'REVOKED') {
              console.warn('[P2PClient] ⚠️ Device access revoked by host server.');
              this.removeServer(server.serverId);
              if (this.onRevoked) this.onRevoked(server.serverId);
            } else if (msg.type === 'HANDSHAKE_ACK' || msg.type === 'PONG') {
              console.log(`[P2PClient] ✅ Handshake confirmed with "${server.serverName}"`);
            }
          }
        } catch (_) {}
      });

      ws.on('close', () => {
        this.connections.delete(server.serverId);
        this.relaySockets.delete(server.serverId);
        if (this.onConnectionChange) this.onConnectionChange({ serverId: server.serverId, connected: false });
      });

      ws.on('error', (err) => {
        console.warn(`[P2PClient] Relay socket error for ${server.serverId}:`, err.message);
      });
    } catch (e) {
      console.warn(`[P2PClient] Failed to open relay for ${server.serverId}:`, e.message);
    }
  }

  _sendRelayHandshake(server) {
    const handshakeData = {
      type: 'HANDSHAKE_REQ',
      clientDeviceId: this.deviceId,
      clientDeviceName: this.deviceName,
      timestamp: Date.now()
    };
    this._sendEncryptedRelay(server, handshakeData);
  }

  _sendEncryptedRelay(server, data) {
    try {
      const relayHost = server.relayHost || 'relay.codepenguin.in';
      const relayTopic = server.relayTopic || `spe_${server.topicHex.slice(0, 32)}`;
      const envelope = p2pCrypto.encrypt(data, server.serverSeed, {
        senderId: this.deviceId
      });
      const postData = JSON.stringify(envelope);

      const headers = {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
        'User-Agent': 'StreamPe-Client/2.5.0'
      };
      if (server.relayToken) {
        headers['Authorization'] = `Bearer ${server.relayToken}`;
      }

      const req = https.request(`https://${relayHost}/${relayTopic}`, {
        method: 'POST',
        headers
      });
      req.on('error', () => {});
      req.write(postData);
      req.end();
      return true;
    } catch (_) {
      return false;
    }
  }

  async stop() {
    for (const [sid, ws] of this.relaySockets.entries()) {
      try { ws.close(); } catch (_) {}
    }
    this.relaySockets.clear();
    this.connections.clear();
  }

  /**
   * Dispatches an encrypted payment notification to all connected paired servers.
   */
  sendPayment(paymentData) {
    let sentCount = 0;
    const payload = {
      type: 'payment_notification',
      ...paymentData,
      source: 'p2p_companion',
      clientDeviceId: this.deviceId,
      clientDeviceName: this.deviceName,
      timestamp: Date.now()
    };

    for (const server of this.servers) {
      if (server.active && server.serverSeed) {
        if (this._sendEncryptedRelay(server, payload)) {
          sentCount++;
        }
      }
    }
    return sentCount;
  }

  /**
   * Removes a paired server from registry and closes active sockets.
   */
  removeServer(serverId) {
    const ws = this.relaySockets.get(serverId);
    if (ws) {
      try { ws.close(); } catch (_) {}
      this.relaySockets.delete(serverId);
    }
    this.connections.delete(serverId);

    this.servers = this.servers.filter(s => s.serverId !== serverId);
    this._saveRegistry();
    console.log(`[P2PClient] Removed paired server: ${serverId}`);
  }

  getPairedServers() {
    return this.servers.map(s => ({
      serverId: s.serverId,
      serverName: s.serverName,
      pairedAt: s.pairedAt,
      connected: this.connections.has(s.serverId)
    }));
  }
}

module.exports = P2PClient;
