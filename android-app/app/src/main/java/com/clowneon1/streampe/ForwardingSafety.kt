package com.clowneon1.streampe

import org.json.JSONObject

/**
 * Rules that decide what leaves the phone and which servers it talks to.
 * Kept free of Android classes so every rule can be unit tested.
 */
object ForwardingSafety {

    /** System packages that draw the notification shade. */
    val SHADE_PACKAGES = setOf("com.android.systemui", "android")

    /** A second path reporting the same payment within this time is the same payment. */
    const val CROSS_PATH_WINDOW_MS = 15_000L

    /** The shade is re-read whenever it redraws; the same row is not re-sent within this time. */
    const val SHADE_REPEAT_WINDOW_MS = 5 * 60_000L

    const val PATH_LISTENER = "listener"
    const val PATH_SCREEN = "screen"

    // -- What may be forwarded ------------------------------------------------

    /**
     * WhatsApp is offered as a test app: a message worded like a payment
     * triggers a test alert. It is always marked simulated, so a chat message
     * can never be recorded as real income.
     */
    fun isTestApp(packageName: String, appName: String): Boolean =
        packageName.contains("whatsapp", ignoreCase = true) || appName.contains("whatsapp", ignoreCase = true)

    /** Only the notification shade is read, never another app's window. */
    fun isShadeWindow(windowPackage: CharSequence?): Boolean =
        windowPackage != null && windowPackage.toString() in SHADE_PACKAGES

    /**
     * The payload sent to the PC: what the server uses to parse and show an
     * alert, and nothing else from the notification.
     */
    fun buildPayload(
        alertId: String,
        source: String,
        simulated: Boolean,
        packageName: String,
        appName: String,
        parsed: PaymentParser.ParsedPayment?,
        timestamp: Long,
        title: String,
        text: String,
        bigText: String,
        titleBig: String = title,
        subText: String = ""
    ): JSONObject = JSONObject().apply {
        put("alertId", alertId)
        put("source", source)
        put("simulated", simulated)
        put("packageName", packageName)
        put("appName", appName)
        put("sender", parsed?.sender ?: "")
        put("amount", parsed?.amount ?: "")
        put("message", parsed?.message ?: "")
        put("timestamp", timestamp)
        put("title", title)
        put("titleBig", titleBig)
        put("text", text)
        put("bigText", bigText)
        put("subText", subText)
    }

    // -- One payment, one alert -----------------------------------------------

    private data class Sent(val time: Long, val path: String)

    private val recent = HashMap<String, Sent>()

    /**
     * The notification listener and the screen reader can both see the same
     * payment. Returns false when this payment was already forwarded:
     *  - by the other path in the last [CROSS_PATH_WINDOW_MS], or
     *  - by either path in the last [SHADE_REPEAT_WINDOW_MS], when the screen
     *    reader is asking (a row left in the shade is read again and again).
     * Two notifications from the listener are always two payments.
     */
    @Synchronized
    fun claim(packageName: String, sender: String, amount: String, path: String, now: Long): Boolean {
        recent.entries.removeAll { now - it.value.time > SHADE_REPEAT_WINDOW_MS }

        val key = "$packageName|${sender.trim().lowercase()}|${amount.trim()}"
        val last = recent[key]
        if (last != null) {
            val age = now - last.time
            if (path != last.path && age < CROSS_PATH_WINDOW_MS) return false
            if (path == PATH_SCREEN && age < SHADE_REPEAT_WINDOW_MS) return false
        }
        recent[key] = Sent(now, path)
        return true
    }

    @Synchronized
    fun resetForTests() = recent.clear()

    // -- Which servers to trust -----------------------------------------------

    /**
     * True when a /health reply comes from a StreamPe server. Older servers
     * sent no "app" field, so only a different app name is refused.
     */
    fun isStreamPeHealth(body: String?): Boolean {
        if (body.isNullOrBlank()) return false
        return try {
            val json = JSONObject(body)
            val app = json.optString("app", "")
            json.optString("status") == "ok" && (app.isEmpty() || app == AppConstants.APP_NAME)
        } catch (_: Exception) {
            false
        }
    }

    /** True for an IPv4 address on a home or private network (including link-local and Tailscale). */
    fun isPrivateLanIp(ip: String?): Boolean {
        val parts = ip?.trim()?.split(".") ?: return false
        if (parts.size != 4) return false
        val n = parts.map { part ->
            if (part.isEmpty() || part.length > 3 || !part.all { it in '0'..'9' }) return false
            part.toInt().also { if (it > 255) return false }
        }
        return when {
            n[0] == 10 -> true
            n[0] == 172 && n[1] in 16..31 -> true
            n[0] == 192 && n[1] == 168 -> true
            n[0] == 169 && n[1] == 254 -> true
            n[0] == 100 && n[1] in 64..127 -> true
            else -> false
        }
    }

    /** Update links are opened only when they point at github.com over https. */
    fun safeDownloadUrl(url: String?, fallback: String): String {
        val value = url?.trim() ?: return fallback
        return if (value.startsWith("https://github.com/")) value else fallback
    }
}
