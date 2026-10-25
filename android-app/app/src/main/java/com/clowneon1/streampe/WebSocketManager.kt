package com.clowneon1.streampe

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.ArrayDeque
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object WebSocketManager {

    private const val TAG          = "WebSocketManager"
    private const val MAX_QUEUE    = 100
    private const val RECONNECT_MS = 4_000L
    private const val RELAY_HEARTBEAT_TIMEOUT_MS = 45_000L
    private const val RELAY_HANDSHAKE_TIMEOUT_MS = 10_000L

    interface ConnectionStateListener {
        fun onConnectionStateChanged(isConnected: Boolean, message: String)
    }

    private val listeners = CopyOnWriteArrayList<ConnectionStateListener>()

    private val client = OkHttpClient.Builder()
        .pingInterval(10, TimeUnit.SECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .build()

    private var appContext: Context? = null

    private var localWebSocket: WebSocket? = null
    private var relayWebSocket: WebSocket? = null

    private var serverUrl: String     = ""
    private var topicHex: String      = ""
    private var serverSeed: String    = ""
    private var relayHost: String     = "relay.codepenguin.in"
    private var relayTopic: String    = ""
    private var relayToken: String    = ""
    private var deviceId: String      = ""
    private var deviceName: String    = ""
    private var candidateEndpoints    = listOf<String>()
    private var candidateIndex        = 0

    private var shouldAutoReconnect   = false
    private val isConnected           = AtomicBoolean(false)
    private val isConnecting          = AtomicBoolean(false)
    private val isReconnecting        = AtomicBoolean(false)

    private val isLocalConnected      = AtomicBoolean(false)
    private val isRelayConnected      = AtomicBoolean(false)
    private var lastRelayHeartbeatTime = 0L
    private var lastRelayPingTime     = 0L
    private var lastLocalProbeTime    = 0L

    private val messageQueue          = ArrayDeque<String>(MAX_QUEUE)
    private val handler               = Handler(Looper.getMainLooper())

    private val relayHandshakeTimeoutRunnable = Runnable {
        if (!isRelayConnected.get()) {
            Log.w(TAG, "Relay handshake timed out — no response from PC Server")
            val stale = relayWebSocket
            relayWebSocket = null
            try { stale?.close(1000, "Handshake timeout") } catch (_: Exception) {}
            checkAndUpdateOverallState("relay_handshake_timeout")
            if (!isLocalConnected.get() && localWebSocket == null) {
                notifyDisconnected("Server Offline")
                if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                    scheduleReconnect()
                }
            }
        }
    }

    var onServerUrlChanged: ((String) -> Unit)? = null

    fun isConnected(): Boolean = isConnected.get()
    fun isConnecting(): Boolean = isConnecting.get() || (relayWebSocket != null && !isRelayConnected.get()) || (localWebSocket != null && !isLocalConnected.get())

    fun addListener(listener: ConnectionStateListener) {
        listeners.add(listener)
        listener.onConnectionStateChanged(
            isConnected.get(),
            if (isConnected.get()) "Connected" else "Disconnected"
        )
    }

    fun removeListener(listener: ConnectionStateListener) {
        listeners.remove(listener)
    }

    private fun checkAndUpdateOverallState(source: String) {
        val anyConnected = isLocalConnected.get() || isRelayConnected.get()
        val prev = isConnected.getAndSet(anyConnected)
        if (anyConnected) {
            isConnecting.set(false)
            isReconnecting.set(false)
        }
        if (anyConnected != prev || anyConnected) {
            val msg = if (isLocalConnected.get()) "Connected to PC Server (LAN Direct)" else "Connected to PC Server (E2EE Relay)"
            handler.post {
                for (l in listeners) {
                    try { l.onConnectionStateChanged(anyConnected, msg) } catch (_: Exception) {}
                }
            }
        }
    }

    private fun notifyDisconnected(message: String) {
        if (!isLocalConnected.get() && !isRelayConnected.get()) {
            isConnected.set(false)
            isConnecting.set(false)
            handler.post {
                for (l in listeners) {
                    try { l.onConnectionStateChanged(false, message) } catch (_: Exception) {}
                }
            }
        }
    }

    fun connectWithContext(context: Context) {
        appContext = context.applicationContext
        val prefs = AppPrefs(context)
        deviceId = prefs.deviceId
        deviceName = prefs.deviceName
        topicHex = prefs.pairedServerTopic
        serverSeed = prefs.pairedServerSeed
        relayHost = prefs.relayHost.ifBlank { "relay.codepenguin.in" }
        relayTopic = prefs.relayTopic.ifBlank { if (topicHex.isNotBlank()) "spe_${topicHex.take(32)}" else "" }
        relayToken = prefs.relayToken

        val endpointsList = prefs.savedServers.filter { it.isNotBlank() }.toMutableList()
        val primary = prefs.serverUrl.trim().trimEnd('/')
        if (primary.isNotBlank() && !endpointsList.contains(primary)) {
            endpointsList.add(0, primary)
        }
        candidateEndpoints = endpointsList
        candidateIndex = 0

        val url = primary
        val urlWithoutAndroid = if (url.endsWith("/android")) url.substringBeforeLast("/android") else url
        serverUrl = if (urlWithoutAndroid.isNotBlank()) {
            urlWithoutAndroid.replace("http://", "ws://").replace("https://", "wss://") + "/android"
        } else ""

        shouldAutoReconnect = true

        if (isConnected.get()) {
            Log.d(TAG, "Already connected — skipping reconnect")
            return
        }

        openSockets()
    }

    fun connect(url: String) {
        val clean = url.trim().trimEnd('/')
        val base = if (clean.endsWith("/android")) clean.substringBeforeLast("/android") else clean
        serverUrl = if (base.isNotBlank()) {
            base.replace("http://", "ws://").replace("https://", "wss://") + "/android"
        } else ""
        shouldAutoReconnect = true
        openSockets()
    }

    fun connectIfNeeded(url: String) {
        if (isConnected.get()) return
        connect(url)
    }

    fun send(rawMessage: String) {
        if (rawMessage.isBlank()) return

        val payloadToSend = wrapWithAuthIfNeeded(rawMessage)

        var sent = false
        if (isLocalConnected.get() && localWebSocket != null) {
            sent = localWebSocket?.send(rawMessage) ?: false
        }

        if (topicHex.isNotBlank()) {
            sendOverRelay(payloadToSend)
            sent = true
        }

        if (!sent) {
            queueMessage(rawMessage)
            if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                scheduleReconnect()
            }
        }
    }

    private fun wrapWithAuthIfNeeded(text: String): String {
        return try {
            val json = JSONObject(text)
            if (json.has("type") && json.optString("type") == "PAYMENT_NOTIFICATION") {
                text
            } else {
                val now = System.currentTimeMillis()
                val hmac = computeHmac(deviceId + now, serverSeed)
                val wrapper = JSONObject().apply {
                    put("type", "PAYMENT_NOTIFICATION")
                    put("clientDeviceId", deviceId)
                    put("clientDeviceName", deviceName)
                    put("timestamp", now)
                    put("hmac", hmac)
                    put("payload", json)
                }
                wrapper.toString()
            }
        } catch (_: Exception) {
            text
        }
    }

    private fun sendOverRelay(payloadText: String) {
        val effectiveTopic = relayTopic.ifBlank { if (topicHex.isNotBlank()) "spe_${topicHex.take(32)}" else "" }
        if (effectiveTopic.isBlank()) return

        // Encrypt with AES-256-GCM if serverSeed is available
        val bodyToSend = if (serverSeed.isNotBlank()) {
            val envelope = AesCrypto.encrypt(payloadText, serverSeed, deviceId)
            envelope?.toJsonString() ?: payloadText
        } else {
            payloadText
        }

        val cleanHost = getCleanRelayHost()
        val reqBuilder = Request.Builder()
            .url("https://$cleanHost/$effectiveTopic")
            .header("User-Agent", "StreamPe-Android/2.5.0")
            .post(bodyToSend.toRequestBody("application/json".toMediaType()))
        if (relayToken.isNotBlank()) {
            reqBuilder.header("Authorization", "Bearer $relayToken")
        }
        val request = reqBuilder.build()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: java.io.IOException) {
                Log.w(TAG, "Relay publish error: ${e.message}")
            }
            override fun onResponse(call: Call, response: Response) {
                if (!response.isSuccessful) {
                    Log.w(TAG, "Relay publish HTTP error ${response.code}: ${response.message}")
                }
                response.close()
            }
        })
    }

    private fun queueMessage(message: String) {
        synchronized(messageQueue) {
            if (messageQueue.size >= MAX_QUEUE) messageQueue.removeFirst()
            messageQueue.addLast(message)
        }
    }

    fun ping() {
        if (isConnected.get()) {
            if (isLocalConnected.get()) {
                try {
                    val now = System.currentTimeMillis()
                    val hmac = computeHmac(deviceId + now, serverSeed)
                    val pingMsg = JSONObject().apply {
                        put("type", "ping")
                        put("clientDeviceId", deviceId)
                        put("clientDeviceName", deviceName)
                        put("timestamp", now)
                        put("hmac", hmac)
                    }.toString()
                    localWebSocket?.send(pingMsg)
                } catch (_: Exception) {
                    localWebSocket?.send("{\"type\":\"ping\"}")
                }
            } else if (candidateEndpoints.isNotEmpty() || serverUrl.isNotBlank()) {
                // If on Relay, periodically probe local socket every 15s to restore fast LAN route if PC server returned
                val now = System.currentTimeMillis()
                if (now - lastLocalProbeTime >= 15_000L && localWebSocket == null) {
                    lastLocalProbeTime = now
                    openLocalSocket()
                }
            }

            if (!isLocalConnected.get() && topicHex.isNotBlank() && serverSeed.isNotBlank()) {
                // Heartbeat watchdog for Relay route: check if PC stopped responding
                if (isRelayConnected.get()) {
                    val elapsed = System.currentTimeMillis() - lastRelayHeartbeatTime
                    if (lastRelayHeartbeatTime > 0 && elapsed > RELAY_HEARTBEAT_TIMEOUT_MS) {
                        Log.w(TAG, "Relay heartbeat expired (${elapsed}ms without PC response). PC Server is offline.")
                        isRelayConnected.set(false)
                        val staleRelay = relayWebSocket
                        relayWebSocket = null
                        try { staleRelay?.close(1000, "Relay heartbeat expired") } catch (_: Exception) {}
                        checkAndUpdateOverallState("relay_heartbeat_timeout")
                        if (!isLocalConnected.get()) {
                            notifyDisconnected("Server Offline")
                            if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                                scheduleReconnect()
                            }
                        }
                        return
                    }
                }
                // Send relay application ping every 15 seconds to keep PC Server's 45s activity window refreshed
                val now = System.currentTimeMillis()
                if (now - lastRelayPingTime >= 15_000L) {
                    lastRelayPingTime = now
                    sendHandshakeOverRelay(isPing = true)
                }
            }
        } else if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
            scheduleReconnect()
        }
    }

    fun disconnect() {
        shouldAutoReconnect = false
        serverUrl = ""
        topicHex = ""
        serverSeed = ""
        relayTopic = ""
        relayToken = ""
        handler.removeCallbacksAndMessages(null)
        handler.removeCallbacks(relayHandshakeTimeoutRunnable)
        lastRelayHeartbeatTime = 0L

        val oldLocal = localWebSocket
        localWebSocket = null
        val oldRelay = relayWebSocket
        relayWebSocket = null

        isConnecting.set(false)
        isLocalConnected.set(false)
        isRelayConnected.set(false)
        isConnected.set(false)
        isReconnecting.set(false)

        try { oldLocal?.close(1000, "User disconnected") } catch (_: Exception) {}
        try { oldRelay?.close(1000, "User disconnected") } catch (_: Exception) {}

        synchronized(messageQueue) {
            messageQueue.clear()
        }
        notifyDisconnected("Disconnected")
    }

    private fun handleRevocation(reason: String) {
        Log.w(TAG, "⛔ Device access revoked by host server: $reason")
        shouldAutoReconnect = false
        appContext?.let {
            try { PairingManager.unpair(it) } catch (_: Exception) {}
        }
        disconnect()
        handler.post {
            for (l in listeners) {
                try { l.onConnectionStateChanged(false, "Device access revoked by PC") } catch (_: Exception) {}
            }
        }
    }

    private fun openSockets() {
        val hasLocal = candidateEndpoints.isNotEmpty() || serverUrl.isNotBlank()
        if (!hasLocal && topicHex.isBlank()) return

        // 1. Connect Local WebSocket if candidate endpoints exist and not currently connected/connecting
        if (hasLocal && !isLocalConnected.get() && localWebSocket == null) {
            openLocalSocket()
        }

        // 2. Connect Topic Relay WebSocket if Topic is present and not currently connected/connecting
        if (topicHex.isNotBlank() && !isRelayConnected.get() && relayWebSocket == null) {
            openRelaySocket()
        }
    }

    private fun openLocalSocket() {
        val targetRaw = if (candidateEndpoints.isNotEmpty()) {
            candidateEndpoints[candidateIndex % candidateEndpoints.size]
        } else serverUrl

        if (targetRaw.isBlank()) return
        val oldWs = localWebSocket
        localWebSocket = null
        try { oldWs?.close(1000, "Replacing socket") } catch (_: Exception) {}

        val trimmed = targetRaw.trim().trimEnd('/')
        val urlWithoutAndroid = if (trimmed.endsWith("/android")) trimmed.substringBeforeLast("/android") else trimmed
        val wsUrl = urlWithoutAndroid.replace("http://", "ws://").replace("https://", "wss://") + "/android"

        val request = Request.Builder().url(wsUrl).build()
        val currentWs = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (localWebSocket != null && localWebSocket !== ws) return
                localWebSocket = ws
                Log.d(TAG, "Local WebSocket Connected: $wsUrl")
                serverUrl = wsUrl
                appContext?.let { ctx ->
                    AppPrefs(ctx).serverUrl = targetRaw
                }
                isLocalConnected.set(true)
                sendLocalIdent(ws)
                checkAndUpdateOverallState("local_open")
                flushQueue()
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (localWebSocket !== ws) return
                handleLocalMessage(text)
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (localWebSocket !== ws) return
                Log.w(TAG, "Local WebSocket offline on $wsUrl: ${t.message}")
                isLocalConnected.set(false)
                localWebSocket = null

                // If other candidate LAN endpoints exist from the QR scan, cycle through them!
                if (candidateEndpoints.isNotEmpty()) {
                    candidateIndex = (candidateIndex + 1) % candidateEndpoints.size
                    if (candidateIndex != 0) {
                        Log.d(TAG, "Failing over to candidate LAN endpoint #${candidateIndex + 1}: ${candidateEndpoints[candidateIndex]}")
                        openLocalSocket()
                        return
                    }
                }

                checkAndUpdateOverallState("local_failure")
                if (!isRelayConnected.get() && relayWebSocket == null) {
                    notifyDisconnected("Server Offline")
                }
                if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                    scheduleReconnect()
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                if (localWebSocket !== ws) return
                ws.close(1000, null)
                isLocalConnected.set(false)
                localWebSocket = null
                checkAndUpdateOverallState("local_closing")
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (localWebSocket !== ws) return
                isLocalConnected.set(false)
                localWebSocket = null
                if (code == 4001 || reason.contains("Revoked", ignoreCase = true)) {
                    handleRevocation(reason)
                    return
                }
                checkAndUpdateOverallState("local_closed")
                if (!isRelayConnected.get() && relayWebSocket == null) {
                    notifyDisconnected("Disconnected")
                }
                if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                    scheduleReconnect()
                }
            }
        })
        localWebSocket = currentWs
    }

    private fun openRelaySocket() {
        val effectiveTopic = relayTopic.ifBlank { if (topicHex.isNotBlank()) "spe_${topicHex.take(32)}" else "" }
        if (effectiveTopic.isBlank()) return
        val oldRelay = relayWebSocket
        relayWebSocket = null
        try { oldRelay?.close(1000, "Replacing relay") } catch (_: Exception) {}

        val cleanHost = getCleanRelayHost()
        val relayUrl = "wss://$cleanHost/$effectiveTopic/ws"
        val reqBuilder = Request.Builder()
            .url(relayUrl)
            .header("User-Agent", "StreamPe-Android/2.5.0")
        if (relayToken.isNotBlank()) {
            reqBuilder.header("Authorization", "Bearer $relayToken")
        }
        val request = reqBuilder.build()

        val currentRelay = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (relayWebSocket != null && relayWebSocket !== ws) return
                relayWebSocket = ws
                Log.d(TAG, "🌐 Cloud Topic Relay connected to broker. Awaiting PC Server Handshake ACK...")
                // Wait for cryptographic HANDSHAKE_ACK from the PC Server before setting isRelayConnected = true
                isRelayConnected.set(false)
                sendHandshakeOverRelay(isPing = false)
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                handler.postDelayed(relayHandshakeTimeoutRunnable, RELAY_HANDSHAKE_TIMEOUT_MS)

                // Resend handshake request at 2.5s if not yet acknowledged (handles network jitter)
                handler.postDelayed({
                    if (relayWebSocket === ws && !isRelayConnected.get()) {
                        Log.d(TAG, "Retrying relay handshake request...")
                        sendHandshakeOverRelay(isPing = false)
                    }
                }, 2500L)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (relayWebSocket !== ws) return
                try {
                    val frame = JSONObject(text)
                    if (frame.optString("event") == "message") {
                        val messageStr = frame.optString("message", "{}")
                        var inner: JSONObject? = null

                        // Attempt AES-256-GCM envelope decryption
                        val envelope = EncryptedEnvelope.fromJsonString(messageStr)
                        if (envelope != null && serverSeed.isNotBlank()) {
                            val decrypted = AesCrypto.decrypt(envelope, serverSeed)
                            if (decrypted != null) {
                                inner = JSONObject(decrypted)
                            }
                        }
                        if (inner == null) {
                            inner = JSONObject(messageStr)
                        }

                        val type = inner.optString("type")
                        val targetDev = inner.optString("targetDeviceId")

                        if (type == "REVOKED" && (targetDev.isBlank() || targetDev == deviceId)) {
                            handleRevocation(inner.optString("reason", "REVOKED"))
                            return
                        }

                        if (type == "HANDSHAKE_ACK" || type == "PONG") {
                            if (targetDev.isNotBlank() && targetDev != deviceId) return
                            handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                            lastRelayHeartbeatTime = System.currentTimeMillis()
                            val wasConnected = isRelayConnected.getAndSet(true)
                            if (!wasConnected) {
                                Log.d(TAG, "✅ Cryptographic Handshake confirmed with PC Server via Relay!")
                            }
                            checkAndUpdateOverallState("relay_ack")
                            flushQueue()
                        }
                    }
                } catch (_: Exception) {}
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (relayWebSocket !== ws) return
                val is403 = response?.code == 403 || (t.message?.contains("403", ignoreCase = true) == true)
                Log.w(TAG, "Relay socket warning: ${t.message} (HTTP ${response?.code})")
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
                relayWebSocket = null
                checkAndUpdateOverallState("relay_failure")
                if (!isLocalConnected.get() && localWebSocket == null) {
                    val errMsg = if (is403) "Relay Authorization Failed (Re-scan QR Code)" else "Server Offline"
                    notifyDisconnected(errMsg)
                    if (shouldAutoReconnect && !is403 && !isReconnecting.get() && !isConnecting.get()) {
                        scheduleReconnect()
                    }
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                if (relayWebSocket !== ws) return
                ws.close(1000, null)
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
                relayWebSocket = null
                checkAndUpdateOverallState("relay_closing")
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (relayWebSocket !== ws) return
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
                relayWebSocket = null
                checkAndUpdateOverallState("relay_closed")
                if (!isLocalConnected.get() && localWebSocket == null) {
                    notifyDisconnected("Disconnected")
                    if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                        scheduleReconnect()
                    }
                }
            }
        })
        relayWebSocket = currentRelay
    }

    private fun sendLocalIdent(ws: WebSocket) {
        try {
            val now = System.currentTimeMillis()
            val hmac = computeHmac(deviceId + now, serverSeed)
            val ident = JSONObject().apply {
                put("type", "IDENT")
                put("clientDeviceId", deviceId)
                put("clientDeviceName", deviceName)
                put("timestamp", now)
                put("hmac", hmac)
            }.toString()
            ws.send(ident)
        } catch (_: Exception) {}
    }

    private fun sendHandshakeOverRelay(isPing: Boolean = false) {
        if (topicHex.isBlank() || serverSeed.isBlank()) return
        val now = System.currentTimeMillis()
        val hmac = computeHmac(deviceId + now, serverSeed)
        val msg = JSONObject().apply {
            put("type", if (isPing) "PING" else "HANDSHAKE_REQ")
            put("clientDeviceId", deviceId)
            put("clientDeviceName", deviceName)
            put("timestamp", now)
            put("hmac", hmac)
        }.toString()
        sendOverRelay(msg)
    }

    private fun handleLocalMessage(text: String) {
        try {
            val json = JSONObject(text)
            val type = json.optString("type")
            if (type == "REVOKED" || (type == "HANDSHAKE_RES" && json.optString("status") == "REJECTED")) {
                handleRevocation(json.optString("reason", "REVOKED"))
                return
            }
            if (type == "network_changed") {
                val newIp = json.optString("primaryIp")
                if (newIp.isNotBlank() && serverUrl.isNotBlank() && shouldAutoReconnect) {
                    val uri = java.net.URI(serverUrl)
                    val port = if (uri.port > 0) uri.port else 2907
                    val newUrl = "ws://$newIp:$port/android"
                    val newHttpUrl = "http://$newIp:$port"
                    serverUrl = newUrl
                    onServerUrlChanged?.invoke(newHttpUrl)
                    openLocalSocket()
                }
            }
        } catch (_: Exception) {}
    }

    private fun flushQueue() {
        synchronized(messageQueue) {
            while (messageQueue.isNotEmpty()) {
                val msg = messageQueue.removeFirst()
                send(msg)
            }
        }
    }

    private fun scheduleReconnect() {
        if (!shouldAutoReconnect) return
        if (isLocalConnected.get() && isRelayConnected.get()) return
        if (serverUrl.isBlank() && topicHex.isBlank() && candidateEndpoints.isEmpty()) return
        if (isReconnecting.getAndSet(true)) return

        handler.postDelayed({
            isReconnecting.set(false)
            if (shouldAutoReconnect && (!isLocalConnected.get() || !isRelayConnected.get())) {
                openSockets()
            }
        }, RECONNECT_MS)
    }

    private fun computeHmac(data: String, keyHex: String): String {
        return try {
            val keyBytes = hexStringToByteArray(keyHex)
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(keyBytes, "HmacSHA256"))
            val hash = mac.doFinal(data.toByteArray(Charsets.UTF_8))
            hash.joinToString("") { "%02x".format(it) }
        } catch (_: Exception) {
            ""
        }
    }

    private fun hexStringToByteArray(s: String): ByteArray {
        val len = s.length
        val data = ByteArray(len / 2)
        var i = 0
        while (i < len) {
            data[i / 2] = ((Character.digit(s[i], 16) shl 4) + Character.digit(s[i + 1], 16)).toByte()
            i += 2
        }
        return data
    }

    private fun getCleanRelayHost(): String {
        return relayHost.trim().trimEnd('/')
            .removePrefix("https://")
            .removePrefix("http://")
            .removePrefix("wss://")
            .removePrefix("ws://")
            .ifBlank { "relay.codepenguin.in" }
    }
}
