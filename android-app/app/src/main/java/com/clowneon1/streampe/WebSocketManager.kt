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

    /** The PC wants its password. [problem] says what was wrong with the last attempt. */
    data class PasswordPrompt(val address: String, val problem: String?)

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

    // "Connected" means the socket is open AND the PC has said it accepts this
    // phone; payments are only ever sent in that state.
    private var store: PhoneAccess.Store? = null
    private val isSocketOpen          = AtomicBoolean(false)
    private var handshakeAttempt      = 0
    @Volatile private var statusOverride: String? = null
    @Volatile private var passwordPrompt: PasswordPrompt? = null
    private val messageQueue          = ArrayDeque<String>(MAX_QUEUE)
    private val handler               = Handler(Looper.getMainLooper())

    var onServerUrlChanged: ((String) -> Unit)? = null

    fun isConnected(): Boolean = isConnected.get()

    /** Set while the user has to enter the PC's password, otherwise null. */
    fun passwordPrompt(): PasswordPrompt? = passwordPrompt

    /** Gives the manager access to the saved tokens. Safe to call often. */
    fun init(context: Context) {
        if (store == null) store = AppPrefs(context.applicationContext).phoneAccessStore()
    }

    fun addListener(listener: ConnectionStateListener) {
        listeners.add(listener)
        listener.onConnectionStateChanged(
            isConnected.get(),
            if (isConnected.get()) "Connected" else statusOverride ?: "Disconnected"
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

    /** The user asked to connect to this PC: the only time the phone may move to another PC. */
    fun connect(url: String) {
        shouldAutoReconnect = true
        if (serverUrl == url && (isConnected.get() || isConnecting.get()) && webSocket != null) {
            Log.d(TAG, "Already connected or connecting to $url — skipping duplicate connection")
            return
        }
        store?.currentPc = ""
        serverUrl = url
        openSocket()
    }

    /** Reconnects to the last PC, also in a fresh process. Callers check `prefs.isConnected` first. */
    fun connectIfNeeded(url: String) {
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
        statusOverride = null
        passwordPrompt = null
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
        statusOverride = null
        passwordPrompt = null
        val attempt = ++handshakeAttempt

        val request = Request.Builder().url(serverUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {

            override fun onOpen(ws: WebSocket, response: Response) {
                Log.d(TAG, "Socket open to $serverUrl, greeting the PC")
                isConnecting.set(false)
                isReconnecting.set(false)
                isSocketOpen.set(true)

                val store = store
                if (store == null) {
                    stopConnecting(ws, PhoneAccess.MSG_NO_PASSWORD)
                    return
                }
                ws.send(PhoneAccess.hello(store.phoneId, store.phoneName).toString())
                notifyState(false, PhoneAccess.MSG_CHECKING)

                // A PC on an older version never answers the hello.
                handler.postDelayed({
                    if (attempt == handshakeAttempt && webSocket == ws && isSocketOpen.get() && !isConnected.get() && statusOverride == null) {
                        // Keep trying: the PC may be updated while payments wait here.
                        statusOverride = PhoneAccess.MSG_OLD_PC
                        notifyState(false, PhoneAccess.MSG_OLD_PC)
                        try { ws.close(1000, "No answer") } catch (_: Exception) {}
                    }
                }, PhoneAccess.HANDSHAKE_TIMEOUT_MS)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                try {
                    val json = org.json.JSONObject(text)
                    if (webSocket != ws) return
                    if (json.optString("type") != "network_changed") {
                        handleAccessMessage(ws, json)
                        return
                    }
                    if (isConnected.get()) {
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
                passwordPrompt = null
                notifyState(false, statusOverride ?: "Server Offline")
                if (shouldAutoReconnect) scheduleReconnect()
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                ws.close(1000, null)
                if (webSocket != null && webSocket != ws) return
                isConnecting.set(false)
                isConnected.set(false)
                isSocketOpen.set(false)
                passwordPrompt = null
                notifyState(false, statusOverride ?: "Server Closed Connection")
                if (shouldAutoReconnect && webSocket == ws) scheduleReconnect()
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (webSocket != null && webSocket != ws) return
                isConnecting.set(false)
                isConnected.set(false)
                isSocketOpen.set(false)
                passwordPrompt = null
                notifyState(false, statusOverride ?: "Disconnected")
                if (shouldAutoReconnect && webSocket == ws) scheduleReconnect()
            }
        })
    }

    private fun handleAccessMessage(ws: WebSocket, json: org.json.JSONObject) {
        val store = store ?: return
        when (val step = PhoneAccess.onServerMessage(json, store)) {
            is PhoneAccess.Step.SendToken -> ws.send(PhoneAccess.auth("token", step.token).toString())
            is PhoneAccess.Step.AskPassword -> {
                isConnected.set(false)
                passwordPrompt = PasswordPrompt(serverUrl.substringAfter("://").substringBefore("/"), step.problem)
                statusOverride = PhoneAccess.MSG_PASSWORD_NEEDED
                notifyState(false, PhoneAccess.MSG_PASSWORD_NEEDED)
            }
            is PhoneAccess.Step.Ready -> {
                isConnected.set(true)
                statusOverride = null
                passwordPrompt = null
                notifyState(true, "Connected to PC Server")
                synchronized(messageQueue) {
                    while (messageQueue.isNotEmpty()) {
                        ws.send(messageQueue.removeFirst())
                    }
                }
            }
            is PhoneAccess.Step.Stop -> stopConnecting(ws, step.message)
            is PhoneAccess.Step.Ignore -> {}
        }
    }

    /** Sends the password the user typed. The PC answers with ready or asks again. */
    fun submitPassword(password: String) {
        if (passwordPrompt == null) return
        passwordPrompt = null
        statusOverride = PhoneAccess.MSG_CHECKING_PASSWORD
        webSocket?.send(PhoneAccess.auth("password", password).toString())
        notifyState(false, PhoneAccess.MSG_CHECKING_PASSWORD)
    }

    /** The user closed the prompt: stay disconnected until they tap Connect. */
    fun cancelPassword() {
        if (passwordPrompt == null) return
        webSocket?.let { stopConnecting(it, PhoneAccess.MSG_NO_PASSWORD) }
    }

    /** Nothing more is sent to this PC until the user taps Connect. Payments stay queued. */
    private fun stopConnecting(ws: WebSocket, message: String) {
        Log.w(TAG, "Not connected: $message")
        isConnected.set(false)
        shouldAutoReconnect = false
        passwordPrompt = null
        statusOverride = message
        store?.stopReconnecting()
        notifyState(false, message)
        try { ws.close(1000, "Stopped") } catch (_: Exception) {}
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
