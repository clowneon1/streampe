package com.clowneon1.streampe

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import okhttp3.*
import java.util.ArrayDeque
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

object WebSocketManager {

    private const val TAG          = "WebSocketManager"
    private const val MAX_QUEUE    = 100
    private const val RECONNECT_MS = 3_000L

    interface ConnectionStateListener {
        fun onConnectionStateChanged(isConnected: Boolean, message: String)
    }

    private val listeners = CopyOnWriteArrayList<ConnectionStateListener>()

    private val client = OkHttpClient.Builder()
        .pingInterval(10, TimeUnit.SECONDS)
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private var serverUrl: String     = ""
    private var shouldAutoReconnect   = false
    private val isConnected           = AtomicBoolean(false)
    private val isConnecting          = AtomicBoolean(false)
    private val isReconnecting        = AtomicBoolean(false)

    // Pairing. "Connected" means the socket is open AND the PC has passed the
    // pairing check; payments are only ever sent in that state.
    private var pairingStore: Pairing.Store? = null
    private val isSocketOpen          = AtomicBoolean(false)
    private var clientNonce           = ""
    private var serverProved          = false
    private var handshakeAttempt      = 0
    private var consentUrl            = ""   // the PC the user last tapped Connect for
    private var consentAt             = 0L
    private var blockedUrl            = ""   // pairing was refused here; wait for the user
    private var statusOverride: String? = null
    private val messageQueue          = ArrayDeque<String>(MAX_QUEUE)
    private val handler               = Handler(Looper.getMainLooper())

    var onServerUrlChanged: ((String) -> Unit)? = null

    fun isConnected(): Boolean = isConnected.get()

    /** Gives the manager access to the saved pairing keys. Safe to call often. */
    fun init(context: Context) {
        if (pairingStore == null) pairingStore = AppPrefs(context.applicationContext).pairingStore()
    }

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

    private fun notifyState(connected: Boolean, message: String) {
        handler.post {
            for (l in listeners) {
                try { l.onConnectionStateChanged(connected, message) } catch (_: Exception) {}
            }
        }
    }

    /** The user asked to connect to this PC: the only time a new PC may be paired. */
    fun connect(url: String) {
        consentUrl = url
        consentAt = System.currentTimeMillis()
        blockedUrl = ""
        shouldAutoReconnect = true
        if (serverUrl == url && (isConnected.get() || isConnecting.get()) && webSocket != null) {
            Log.d(TAG, "Already connected or connecting to $url — skipping duplicate connection")
            return
        }
        serverUrl = url
        openSocket()
    }

    fun connectIfNeeded(url: String) {
        if (!shouldAutoReconnect && serverUrl.isBlank()) return
        if (blockedUrl == url) return
        shouldAutoReconnect = true
        if (serverUrl == url && (isConnected.get() || isConnecting.get()) && webSocket != null) return
        serverUrl = url
        openSocket()
    }

    fun send(message: String) {
        if (message.isBlank()) return
        if (isConnected.get() && webSocket != null) {
            val sent = webSocket?.send(message) ?: false
            if (!sent) {
                queueMessage(message)
                if (shouldAutoReconnect) scheduleReconnect()
            }
        } else {
            queueMessage(message)
            if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get() && !isSocketOpen.get()) {
                scheduleReconnect()
            }
        }
    }

    private fun queueMessage(message: String) {
        synchronized(messageQueue) {
            if (messageQueue.size >= MAX_QUEUE) messageQueue.removeFirst()
            messageQueue.addLast(message)
        }
    }

    fun ping() {
        if (isConnected.get()) {
            val sent = webSocket?.send("{\"type\":\"ping\"}") ?: false
            if (!sent) {
                isConnected.set(false)
                notifyState(false, "Server ping failed — Reconnecting...")
                if (shouldAutoReconnect) scheduleReconnect()
            }
        } else if (shouldAutoReconnect && !isReconnecting.get() && !isConnecting.get() && !isSocketOpen.get() && serverUrl.isNotBlank()) {
            scheduleReconnect()
        }
    }

    fun disconnect() {
        shouldAutoReconnect = false
        serverUrl = ""
        consentUrl = ""
        blockedUrl = ""
        statusOverride = null
        isSocketOpen.set(false)
        handler.removeCallbacksAndMessages(null)
        val oldWs = webSocket
        webSocket     = null
        isConnecting.set(false)
        isConnected.set(false)
        isReconnecting.set(false)
        try { oldWs?.close(1000, "User disconnected") } catch (_: Exception) {}
        try { oldWs?.cancel() } catch (_: Exception) {}
        synchronized(messageQueue) {
            messageQueue.clear()
        }
        notifyState(false, "Disconnected by user")
    }

    private fun openSocket() {
        if (serverUrl.isBlank()) return
        if (isConnecting.getAndSet(true)) {
            Log.d(TAG, "Connection attempt already in progress — skipping duplicate openSocket call")
            return
        }

        val oldWs = webSocket
        webSocket = null
        try { oldWs?.close(1000, "Replaced by new connection") } catch (_: Exception) {}
        try { oldWs?.cancel() } catch (_: Exception) {}

        isSocketOpen.set(false)
        isConnected.set(false)
        serverProved = false
        statusOverride = null
        val attempt = ++handshakeAttempt

        val request = Request.Builder().url(serverUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {

            override fun onOpen(ws: WebSocket, response: Response) {
                Log.d(TAG, "Socket open to $serverUrl, starting the pairing check")
                isConnecting.set(false)
                isReconnecting.set(false)
                isSocketOpen.set(true)

                val store = pairingStore
                if (store == null) {
                    failPairing(ws, Pairing.Step.Fail(Pairing.MSG_ERROR, retry = false))
                    return
                }
                clientNonce = Pairing.newNonce()
                ws.send(Pairing.hello(store.phoneId, store.phoneName, clientNonce).toString())
                notifyState(false, Pairing.MSG_CHECKING)

                // A PC from before pairing never answers the hello.
                handler.postDelayed({
                    if (attempt == handshakeAttempt && webSocket == ws && isSocketOpen.get() && !isConnected.get() && statusOverride == null) {
                        failPairing(ws, Pairing.Step.Fail(Pairing.MSG_OLD_PC, retry = true))
                    }
                }, Pairing.HANDSHAKE_TIMEOUT_MS)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                try {
                    val json = org.json.JSONObject(text)
                    if (!isConnected.get() || json.optString("type") == "pairing_removed") {
                        handlePairingMessage(ws, json)
                        return
                    }
                    if (json.optString("type") == "network_changed") {
                        val newIp = json.optString("primaryIp")
                        // Follow the PC to a new address only if it is on the local
                        // network and a StreamPe server really answers there.
                        if (ForwardingSafety.isPrivateLanIp(newIp) && serverUrl.isNotBlank() && shouldAutoReconnect) {
                            val uri = java.net.URI(serverUrl)
                            val port = if (uri.port > 0) uri.port else 2907
                            val newUrl = "ws://$newIp:$port/android"
                            val newHttpUrl = "http://$newIp:$port"
                            HealthCheck.check(newHttpUrl) { isStreamPe, _ ->
                                handler.post {
                                    if (isStreamPe && shouldAutoReconnect && serverUrl.isNotBlank()) {
                                        Log.d(TAG, "🌐 PC Server IP changed mid-session: reconnecting to $newUrl")
                                        serverUrl = newUrl
                                        onServerUrlChanged?.invoke(newHttpUrl)
                                        openSocket()
                                    } else {
                                        Log.w(TAG, "Ignored address change: no StreamPe server answered there")
                                    }
                                }
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "Connection failure to $serverUrl: ${t.message}")
                if (webSocket != null && webSocket != ws) return
                isConnecting.set(false)
                isConnected.set(false)
                isSocketOpen.set(false)
                notifyState(false, statusOverride ?: "Server Offline")
                if (shouldAutoReconnect) scheduleReconnect()
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                ws.close(1000, null)
                if (webSocket != null && webSocket != ws) return
                isConnecting.set(false)
                isConnected.set(false)
                isSocketOpen.set(false)
                notifyState(false, statusOverride ?: "Server Closed Connection")
                if (shouldAutoReconnect && webSocket == ws) scheduleReconnect()
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (webSocket != null && webSocket != ws) return
                isConnecting.set(false)
                isConnected.set(false)
                isSocketOpen.set(false)
                notifyState(false, statusOverride ?: "Disconnected")
                if (shouldAutoReconnect && webSocket == ws) scheduleReconnect()
            }
        })
    }

    private fun handlePairingMessage(ws: WebSocket, json: org.json.JSONObject) {
        val store = pairingStore ?: return
        val consent = Pairing.hasConsent(consentUrl, consentAt, serverUrl, System.currentTimeMillis())
        when (val step = Pairing.onServerMessage(json, store, clientNonce, serverProved, consent)) {
            is Pairing.Step.SendAuth -> {
                serverProved = true
                ws.send(org.json.JSONObject().put("type", "auth").put("proof", step.proof).toString())
            }
            is Pairing.Step.SaveKey -> {
                store.save(step.serverId, step.key)
                serverProved = true
                consentUrl = ""
                Log.d(TAG, "Paired with a new PC")
            }
            is Pairing.Step.Ready -> {
                isConnected.set(true)
                statusOverride = null
                notifyState(true, "Connected to PC Server")
                synchronized(messageQueue) {
                    while (messageQueue.isNotEmpty()) {
                        ws.send(messageQueue.removeFirst())
                    }
                }
            }
            is Pairing.Step.Waiting -> {
                statusOverride = Pairing.MSG_WAITING
                notifyState(false, Pairing.MSG_WAITING)
            }
            is Pairing.Step.Fail -> failPairing(ws, step)
            is Pairing.Step.NotPairing -> {}
        }
    }

    /** Pairing did not succeed: nothing is sent to this PC. */
    private fun failPairing(ws: WebSocket, step: Pairing.Step.Fail) {
        Log.w(TAG, "Pairing check failed: ${step.message}")
        isConnected.set(false)
        statusOverride = step.message
        if (!step.retry) {
            shouldAutoReconnect = false
            blockedUrl = serverUrl
        }
        notifyState(false, step.message)
        try { ws.close(1000, "Pairing check failed") } catch (_: Exception) {}
    }

    private fun scheduleReconnect() {
        if (!shouldAutoReconnect || serverUrl.isBlank()) return
        if (isReconnecting.getAndSet(true)) return
        handler.postDelayed({
            isReconnecting.set(false)
            if (shouldAutoReconnect && !isConnected.get() && !isConnecting.get() && !isSocketOpen.get() && serverUrl.isNotBlank()) {
                Log.d(TAG, "Attempting auto-reconnect to $serverUrl...")
                notifyState(false, statusOverride ?: "Reconnecting to server...")
                openSocket()
            }
        }, RECONNECT_MS)
    }
}
