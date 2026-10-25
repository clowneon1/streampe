package com.clowneon1.streampe

/**
 * Legacy ServerDiscoveryManager (mDNS & UDP broadcast) has been deprecated and removed.
 * StreamPe companion now uses the unified QR Code Pairing & Dual-Route P2P Engine (PairingManager + WebSocketManager).
 */
@Deprecated("Use PairingManager and WebSocketManager instead")
object ServerDiscoveryManager
