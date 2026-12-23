package com.clowneon1.streampe

import org.json.JSONObject

/**
 * How this phone connects to a PC. With no password on the PC it is let in at
 * once. With one, the user enters it on the first connection and the PC gives
 * the phone a token, so later connections need no prompt.
 *
 * Pure logic with no Android dependencies, so it is unit tested directly.
 * The matching server side is pc-server/phone-access.js.
 */
object PhoneAccess {

    const val PROTOCOL = 2

    /** How long to wait for the PC's answer to our hello. */
    const val HANDSHAKE_TIMEOUT_MS = 8_000L

    const val MSG_CHECKING = "Connecting to the PC..."
    const val MSG_PASSWORD_NEEDED = "Enter the StreamPe password to connect"
    const val MSG_CHECKING_PASSWORD = "Checking the password..."
    const val MSG_NO_PASSWORD = "Not connected: tap Connect to enter the password"
    const val MSG_REMOVED = "This phone was removed on the PC: tap Connect to use it again"
    const val MSG_OTHER_PC = "A different PC answered at this address: tap Connect to use it"
    const val MSG_OLD_PC = "Update StreamPe on the PC to the same version as this app"

    const val PROMPT_INCORRECT = "Incorrect password. Try again."
    const val PROMPT_LOCKED = "Too many wrong attempts. Wait a minute and try again."

    private val inProgress = setOf(MSG_CHECKING, MSG_PASSWORD_NEEDED, MSG_CHECKING_PASSWORD)
    private val stopped = setOf(MSG_NO_PASSWORD, MSG_REMOVED, MSG_OTHER_PC, MSG_OLD_PC)

    /** True for the status texts above, so screens can show them as they are. */
    fun isStatus(message: String): Boolean = message in inProgress || message in stopped

    fun isInProgress(message: String): Boolean = message in inProgress

    /** What the phone remembers. The password itself is never stored. */
    interface Store {
        val phoneId: String
        val phoneName: String
        /** Id of the PC the user connected to, or blank right after tapping Connect. */
        var currentPc: String
        fun tokenFor(serverId: String): String?
        fun saveToken(serverId: String, token: String?)
        /** Do not connect again by itself, also after an app restart. */
        fun stopReconnecting()
    }

    sealed class Step {
        data class SendToken(val token: String) : Step()
        /** Ask the user. [problem] says what was wrong with the last attempt. */
        data class AskPassword(val problem: String?) : Step()
        /** Payments may be sent. */
        object Ready : Step()
        /** Stop until the user taps Connect. */
        data class Stop(val message: String) : Step()
        object Ignore : Step()
    }

    fun hello(phoneId: String, phoneName: String): JSONObject = JSONObject().apply {
        put("type", "hello")
        put("protocol", PROTOCOL)
        put("phoneId", phoneId)
        put("phoneName", phoneName.take(40))
    }

    fun auth(key: String, value: String): JSONObject = JSONObject().put("type", "auth").put(key, value)

    /** Decides what to do with a message from the PC, and updates what is remembered. */
    fun onServerMessage(message: JSONObject, store: Store): Step {
        val type = message.optString("type")
        if (type == "removed") {
            store.saveToken(store.currentPc, null)
            return Step.Stop(MSG_REMOVED)
        }
        if (type != "ready" && type != "password_required") return Step.Ignore

        val serverId = message.optString("serverId")
        if (serverId.isBlank()) return Step.Stop(MSG_OLD_PC)
        // Only a tap on Connect may move this phone to another PC.
        if (store.currentPc.isNotBlank() && store.currentPc != serverId) return Step.Stop(MSG_OTHER_PC)

        if (type == "ready") {
            store.currentPc = serverId
            message.optString("token").takeIf { it.isNotBlank() }?.let { store.saveToken(serverId, it) }
            return Step.Ready
        }
        return when (message.optString("error")) {
            "incorrect" -> Step.AskPassword(PROMPT_INCORRECT)
            "locked" -> Step.AskPassword(PROMPT_LOCKED)
            "expired" -> {
                store.saveToken(serverId, null)
                Step.AskPassword(null)
            }
            else -> store.tokenFor(serverId)?.let { Step.SendToken(it) } ?: Step.AskPassword(null)
        }
    }
}
