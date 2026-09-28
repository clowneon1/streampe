/**
 * StreamPe - Hyperswarm DHT P2P Client Engine
 *
 * Runs on Mobile Companion / Web Hybrid apps to connect directly to paired
 * PC servers over Hyperswarm DHT without local IP or mDNS discovery.
 */

const Hyperswarm = require('hyperswarm');
const b4a = require('b4a');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

class P2PClient {
  constructor(options = {}) {
    this.storagePath = options.storagePath || null;
    this.deviceId = options.deviceId || `dev_${crypto.randomBytes(6).toString('hex')}`;
    this.deviceName = options.deviceName || os.hostname() || 'Mobile Device';

    this.servers = []; // Array of { serverId, serverName, serverSeed, topicHex, active: true, pairedAt }
    this.swarm = null;
    this.connections = new Map(); // serverId -> socket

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
    } else if (typeof localStorage !== 'undefined') {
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
    } else if (typeof localStorage !== 'undefined') {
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
        active: true,
        pairedAt: Date.now()
      };

      if (existingIdx !== -1) {
        this.servers[existingIdx] = serverEntry;
      } else {
        this.servers.push(serverEntry);
      }
      this._saveRegistry();

      // If swarm is active, join this topic immediately
      if (this.swarm) {
        const topicBuffer = Buffer.from(payload.topic, 'hex');
        this.swarm.join(topicBuffer, { client: true, server: false });
      }

      return { ok: true, server: serverEntry };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Starts DHT discovery and attempts parallel connections to all paired servers.
   */
  async start() {
    if (this.swarm) return;
    console.log(`[P2PClient] Starting Hyperswarm client with ${this.servers.length} paired servers...`);
    this.swarm = new Hyperswarm();

    this.swarm.on('connection', (socket, info) => {
      this._handlePeerConnection(socket, info);
    });

    // Join all active server topics concurrently
    const joinPromises = [];
    for (const server of this.servers) {
      if (server.active && server.topicHex) {
        const topicBuffer = Buffer.from(server.topicHex, 'hex');
        const discovery = this.swarm.join(topicBuffer, { client: true, server: false });
        joinPromises.push(discovery.flushed().catch(() => {}));
      }
    }
    await Promise.all(joinPromises);
    console.log('[P2PClient] DHT Swarm lookup active for all registered topics.');
  }

  async stop() {
    if (!this.swarm) return;
    for (const [sid, socket] of this.connections.entries()) {
      try { socket.destroy(); } catch (_) {}
    }
    this.connections.clear();
    await this.swarm.destroy();
    this.swarm = null;
  }

  _handlePeerConnection(socket, info) {
    console.log(`[P2PClient] Established P2P socket to host (Direct hole punch: ${info.holepunched ? 'YES' : 'RELAY'})`);
    let targetServer = null;
    let authenticated = false;
    let buffer = '';

    // Find candidate server by trying handshakes with known servers
    const timestamp = Date.now();
    for (const s of this.servers) {
      if (s.active && s.serverSeed) {
        const hmac = crypto.createHmac('sha256', s.serverSeed)
          .update(String(this.deviceId) + String(timestamp))
          .digest('hex');

        socket.write(JSON.stringify({
          type: 'HANDSHAKE_REQ',
          clientDeviceId: this.deviceId,
          clientDeviceName: this.deviceName,
          timestamp,
          hmac
        }) + '\n');
        break;
      }
    }

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line.trim());
          if (msg.type === 'HANDSHAKE_RES') {
            if (msg.status === 'ACCEPTED') {
              authenticated = true;
              targetServer = this.servers.find(s => s.serverId === msg.serverId) || { serverId: msg.serverId, serverName: msg.serverName };
              this.connections.set(msg.serverId, socket);
              console.log(`[P2PClient] ✅ Connected and authenticated with server "${msg.serverName}" (${msg.serverId})`);
              if (this.onConnectionChange) this.onConnectionChange({ serverId: msg.serverId, connected: true });
            } else {
              console.warn('[P2PClient] ❌ Server rejected connection:', msg.reason);
              socket.destroy();
            }
          } else if (msg.type === 'REVOKED') {
            console.warn('[P2PClient] ⚠️ Device was removed/revoked by host server.');
            if (targetServer) {
              this.removeServer(targetServer.serverId);
              if (this.onRevoked) this.onRevoked(targetServer.serverId);
            }
            socket.destroy();
          }
        } catch (err) {
          console.warn('[P2PClient] Error parsing message:', err.message);
        }
      }
    });

    socket.on('close', () => {
      if (targetServer) {
        this.connections.delete(targetServer.serverId);
        console.log(`[P2PClient] Disconnected from server: ${targetServer.serverId}`);
        if (this.onConnectionChange) this.onConnectionChange({ serverId: targetServer.serverId, connected: false });
      }
    });

    socket.on('error', (err) => {
      console.warn('[P2PClient] Socket error:', err.message);
    });
  }

  /**
   * Dispatches a payment notification to all connected paired servers.
   */
  sendPayment(paymentData) {
    let sentCount = 0;
    const payloadStr = JSON.stringify({
      type: 'payment_notification',
      ...paymentData,
      source: 'p2p_companion',
      clientDeviceId: this.deviceId,
      timestamp: Date.now()
    }) + '\n';

    for (const [serverId, socket] of this.connections.entries()) {
      if (!socket.destroyed) {
        try {
          socket.write(payloadStr);
          sentCount++;
        } catch (e) {
          console.warn(`[P2PClient] Failed to send to server ${serverId}:`, e.message);
        }
      }
    }
    return sentCount;
  }

  /**
   * Removes a paired server from registry, leaves its DHT topic, and destroys its socket.
   */
  removeServer(serverId) {
    const socket = this.connections.get(serverId);
    if (socket) {
      try { socket.destroy(); } catch (_) {}
      this.connections.delete(serverId);
    }

    const targetServer = this.servers.find(s => s.serverId === serverId);
    if (targetServer && this.swarm && targetServer.topicHex) {
      const topicBuffer = Buffer.from(targetServer.topicHex, 'hex');
      this.swarm.leave(topicBuffer).catch(() => {});
    }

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
