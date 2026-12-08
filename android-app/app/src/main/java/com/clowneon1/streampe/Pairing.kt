package com.clowneon1.streampe

import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Phone pairing. The phone sends payments only to a PC it is paired with, and
 * checks on every connection that the PC still holds the shared key.
 *
 * Pure logic with no Android dependencies, so it is unit tested directly.
 * The matching server side is pc-server/pairing.js.
 */
object Pairing {

    const val PROTOCOL = 1

    /** How long a tap on Connect counts as consent to pair with a new PC. */
    const val CONSENT_WINDOW_MS = 5 * 60_000L

    /** How long to wait for the PC's answer to our hello. */
    const val HANDSHAKE_TIMEOUT_MS = 8_000L

    const val MSG_CHECKING = "Checking pairing with the PC..."
    const val MSG_WAITING = "Waiting for you to allow this phone in the StreamPe window on the PC"
    const val MSG_NEEDS_CONSENT = "Pairing needed: tap Connect to pair with this PC"
    const val MSG_NOT_YOUR_PC = "Pairing failed: this is not the PC this phone is paired with"
    const val MSG_DENIED = "Pairing failed: the PC did not allow this phone"
    const val MSG_REMOVED = "Pairing removed on the PC: tap Connect to pair again"
    const val MSG_OLD_PC = "Pairing failed: update StreamPe on the PC to the same version as this app"
    const val MSG_ERROR = "Pairing failed: tap Connect to try again"

    /** True for the status texts above, so screens can show them as they are. */
    fun isStatus(message: String): Boolean =
        message.startsWith("Pairing") || message == MSG_WAITING || message == MSG_CHECKING

    /** Where the phone keeps its own id and the key of each PC it paired with. */
    interface Store {
        val phoneId: String
        val phoneName: String
        fun keyFor(serverId: String): String?
        fun save(serverId: String, key: String)
    }

    sealed class Step {
        /** The PC proved itself; answer with our own proof. */
        data class SendAuth(val proof: String) : Step()
        /** Newly paired: remember the key. Payments may be sent. */
        data class SaveKey(val serverId: String, val key: String) : Step()
        /** Payments may be sent. */
        object Ready : Step()
        /** The PC is asking its user to allow this phone. */
        object Waiting : Step()
        /** Stop. `retry` says whether reconnecting by itself makes sense. */
        data class Fail(val message: String, val retry: Boolean) : Step()
        /** Not a pairing message. */
        object NotPairing : Step()
    }

    fun newNonce(): String {
        val bytes = ByteArray(18)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    fun proof(key: String, role: String, serverId: String, phoneId: String, clientNonce: String, serverNonce: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal("$role|$serverId|$phoneId|$clientNonce|$serverNonce".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }

    fun hello(phoneId: String, phoneName: String, clientNonce: String): JSONObject = JSONObject().apply {
        put("type", "hello")
        put("protocol", PROTOCOL)
        put("phoneId", phoneId)
        put("phoneName", phoneName.take(40))
        put("clientNonce", clientNonce)
    }

    /**
     * Decides what to do with a message from the PC during the handshake.
     *
     * @param serverProved true once this connection's PC has shown it holds our key
     *                     (or has just paired with us). `ready` counts only then.
     * @param userAskedToConnect true if the user tapped Connect for this PC recently.
     *                     Only then may a PC hand us a new key.
     */
    fun onServerMessage(
        message: JSONObject,
        store: Store,
        clientNonce: String,
        serverProved: Boolean,
        userAskedToConnect: Boolean
    ): Step {
        return when (message.optString("type")) {
            "challenge" -> {
                val serverId = message.optString("serverId")
                val serverNonce = message.optString("serverNonce")
                val key = store.keyFor(serverId)
                    ?: return Step.Fail(MSG_NEEDS_CONSENT, retry = false)
                if (serverNonce.isBlank()) return Step.Fail(MSG_ERROR, retry = true)
                val expected = proof(key, "server", serverId, store.phoneId, clientNonce, serverNonce)
                if (!sameText(expected, message.optString("serverProof"))) {
                    return Step.Fail(MSG_NOT_YOUR_PC, retry = true)
                }
                Step.SendAuth(proof(key, "phone", serverId, store.phoneId, clientNonce, serverNonce))
            }
            "paired" -> {
                val serverId = message.optString("serverId")
                val key = message.optString("key")
                if (!userAskedToConnect) return Step.Fail(MSG_NEEDS_CONSENT, retry = false)
                if (serverId.isBlank() || key.length < 32) return Step.Fail(MSG_ERROR, retry = false)
                Step.SaveKey(serverId, key)
            }
            "ready" -> if (serverProved) Step.Ready else Step.Fail(MSG_NOT_YOUR_PC, retry = true)
            "pairing_pending" -> Step.Waiting
            "pairing_denied" -> Step.Fail(MSG_DENIED, retry = false)
            "pairing_removed" -> Step.Fail(MSG_REMOVED, retry = false)
            "pairing_error" -> when (message.optString("reason")) {
                "bad_proof" -> Step.Fail(MSG_NEEDS_CONSENT, retry = false)
                else -> Step.Fail(MSG_ERROR, retry = false)
            }
            else -> Step.NotPairing
        }
    }

    /** Whether a tap on Connect at [consentAt] for [consentUrl] still covers [url] at [now]. */
    fun hasConsent(consentUrl: String, consentAt: Long, url: String, now: Long): Boolean =
        consentUrl.isNotBlank() && consentUrl == url && now - consentAt in 0..CONSENT_WINDOW_MS

    private fun sameText(a: String, b: String): Boolean =
        MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))
}
