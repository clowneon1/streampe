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
    private const val RELAY_HEARTBEAT_TIMEOUT_MS = 35_000L
    private const val RELAY_HANDSHAKE_TIMEOUT_MS = 6_000L

    interface ConnectionStateListener {
        fun onConnectionStateChanged(isConnected: Boolean, message: String)
    }

    private val listeners = CopyOnWriteArrayList<ConnectionStateListener>()

    private val client = OkHttpClient.Builder()
        .pingInterval(15, TimeUnit.SECONDS)
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .build()

    private var appContext: Context? = null

    private var localWebSocket: WebSocket? = null
    private var relayWebSocket: WebSocket? = null

    private var serverUrl: String     = ""
    private var topicHex: String      = ""
    private var serverSeed: String    = ""
    private var deviceId: String      = ""
    private var deviceName: String    = ""

    private var shouldAutoReconnect   = false
    private val isConnected           = AtomicBoolean(false)
    private val isConnecting          = AtomicBoolean(false)
    private val isReconnecting        = AtomicBoolean(false)

    private val isLocalConnected      = AtomicBoolean(false)
    private val isRelayConnected      = AtomicBoolean(false)
    private var lastRelayHeartbeatTime = 0L

    private val messageQueue          = ArrayDeque<String>(MAX_QUEUE)
    private val handler               = Handler(Looper.getMainLooper())

    private val relayHandshakeTimeoutRunnable = Runnable {
        if (!isRelayConnected.get()) {
            Log.w(TAG, "Relay handshake timed out — no response from PC Server")
            if (!isLocalConnected.get()) {
                notifyDisconnected("Server Offline")
                if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get()) {
                    scheduleReconnect()
                }
            }
        }
    }

    var onServerUrlChanged: ((String) -> Unit)? = null

    fun isConnected(): Boolean = isConnected.get()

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

        val url = prefs.serverUrl.trim().trimEnd('/')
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
        if (topicHex.isBlank()) return
        val relayTopic = "spe_${topicHex.take(32)}"

        // Encrypt with AES-256-GCM if serverSeed is available
        val bodyToSend = if (serverSeed.isNotBlank()) {
            val envelope = AesCrypto.encrypt(payloadText, serverSeed, deviceId)
            envelope?.toJsonString() ?: payloadText
        } else {
            payloadText
        }

        val request = Request.Builder()
            .url("https://ntfy.sh/$relayTopic")
            .post(bodyToSend.toRequestBody("application/json".toMediaType()))
            .build()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: java.io.IOException) {
                Log.w(TAG, "Relay publish error: ${e.message}")
            }
            override fun onResponse(call: Call, response: Response) {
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
            }
            if (topicHex.isNotBlank() && serverSeed.isNotBlank()) {
                // Heartbeat watchdog for Relay route: check if PC stopped responding
                if (isRelayConnected.get()) {
                    val elapsed = System.currentTimeMillis() - lastRelayHeartbeatTime
                    if (lastRelayHeartbeatTime > 0 && elapsed > RELAY_HEARTBEAT_TIMEOUT_MS) {
                        Log.w(TAG, "Relay heartbeat expired (${elapsed}ms without PC response). PC Server is offline.")
                        isRelayConnected.set(false)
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
                sendHandshakeOverRelay(isPing = true)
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
        if (serverUrl.isBlank() && topicHex.isBlank()) return

        // 1. Connect Local WebSocket if URL is present and not currently connected
        if (serverUrl.isNotBlank() && !isLocalConnected.get()) {
            openLocalSocket()
        }

        // 2. Connect Topic Relay WebSocket if Topic is present and not currently connected
        if (topicHex.isNotBlank() && !isRelayConnected.get()) {
            openRelaySocket()
        }
    }

    private fun openLocalSocket() {
        if (serverUrl.isBlank()) return
        val oldWs = localWebSocket
        localWebSocket = null
        try { oldWs?.close(1000, "Replacing socket") } catch (_: Exception) {}

        val request = Request.Builder().url(serverUrl).build()
        val currentWs = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (localWebSocket !== ws) return
                Log.d(TAG, "Local WebSocket Connected: $serverUrl")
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
                Log.w(TAG, "Local WebSocket offline: ${t.message}")
                isLocalConnected.set(false)
                if (!isRelayConnected.get()) {
                    notifyDisconnected("Server Offline")
                    if (shouldAutoReconnect) scheduleReconnect()
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                if (localWebSocket !== ws) return
                ws.close(1000, null)
                isLocalConnected.set(false)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (localWebSocket !== ws) return
                isLocalConnected.set(false)
                if (code == 4001 || reason.contains("Revoked", ignoreCase = true)) {
                    handleRevocation(reason)
                    return
                }
                if (!isRelayConnected.get()) {
                    notifyDisconnected("Disconnected")
                    if (shouldAutoReconnect) scheduleReconnect()
                }
            }
        })
        localWebSocket = currentWs
    }

    private fun openRelaySocket() {
        if (topicHex.isBlank()) return
        val oldRelay = relayWebSocket
        relayWebSocket = null
        try { oldRelay?.close(1000, "Replacing relay") } catch (_: Exception) {}

        val relayTopic = "spe_${topicHex.take(32)}"
        val relayUrl = "wss://ntfy.sh/$relayTopic/ws"
        val request = Request.Builder().url(relayUrl).build()

        val currentRelay = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (relayWebSocket !== ws) return
                Log.d(TAG, "🌐 Cloud Topic Relay connected to broker. Awaiting PC Server Handshake ACK...")
                // Wait for cryptographic HANDSHAKE_ACK from the PC Server before setting isRelayConnected = true
                isRelayConnected.set(false)
                sendHandshakeOverRelay(isPing = false)
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                handler.postDelayed(relayHandshakeTimeoutRunnable, RELAY_HANDSHAKE_TIMEOUT_MS)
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
                Log.w(TAG, "Relay socket warning: ${t.message}")
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
                if (!isLocalConnected.get()) {
                    notifyDisconnected("Server Offline")
                    if (shouldAutoReconnect) scheduleReconnect()
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                if (relayWebSocket !== ws) return
                ws.close(1000, null)
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (relayWebSocket !== ws) return
                handler.removeCallbacks(relayHandshakeTimeoutRunnable)
                isRelayConnected.set(false)
                if (!isLocalConnected.get()) {
                    notifyDisconnected("Disconnected")
                    if (shouldAutoReconnect) scheduleReconnect()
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
        if (isConnected.get()) return
        if (serverUrl.isBlank() && topicHex.isBlank()) return
        if (isReconnecting.getAndSet(true)) return

        handler.postDelayed({
            isReconnecting.set(false)
            if (shouldAutoReconnect && !isConnected.get()) {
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
}
