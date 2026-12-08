package com.clowneon1.streampe

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Phone side of pairing (audit findings N4 and AN4). Server side: pc-server/tests/test-pairing.js. */
class PairingTest {

    private class FakeStore(val keys: MutableMap<String, String> = mutableMapOf()) : Pairing.Store {
        override val phoneId = "phone-id-0001"
        override val phoneName = "Test phone"
        override fun keyFor(serverId: String): String? = keys[serverId]
        override fun save(serverId: String, key: String) { keys[serverId] = key }
    }

    private val key = "k".repeat(43)
    private val serverId = "server-id-0001"
    private val clientNonce = "client-nonce-000001"
    private val serverNonce = "server-nonce-000001"

    private fun challenge(proofKey: String = key, id: String = serverId) = JSONObject()
        .put("type", "challenge")
        .put("serverId", id)
        .put("serverNonce", serverNonce)
        .put("serverProof", Pairing.proof(proofKey, "server", id, "phone-id-0001", clientNonce, serverNonce))

    private fun step(message: JSONObject, store: Pairing.Store, proved: Boolean = false, consent: Boolean = false) =
        Pairing.onServerMessage(message, store, clientNonce, proved, consent)

    @Test
    fun proofMatchesTheServerImplementation() {
        // The same fixed vector is asserted in pc-server/tests/test-pairing.js.
        assertEquals(
            "3cfe595923c3ea0d24ccaf69acbc4f7e237ad193aba2af9c1dc940e8a905064a",
            Pairing.proof(key, "phone", serverId, "phone-id-0001", clientNonce, serverNonce)
        )
        assertEquals(
            "9b57df41e0a1fc77512b73ec33579fe3e98b2e8bbb12fdcb62e697876c0a5784",
            Pairing.proof(key, "server", serverId, "phone-id-0001", clientNonce, serverNonce)
        )
    }

    @Test
    fun helloCarriesWhatTheServerValidates() {
        val nonce = Pairing.newNonce()
        val hello = Pairing.hello("0b6f6f0e-8f0e-4f52-9d4c-2f8f1f1f1f1f", "A".repeat(60), nonce)
        assertEquals("hello", hello.getString("type"))
        assertTrue(Regex("^[A-Za-z0-9-]{8,64}$").matches(hello.getString("phoneId")))
        assertTrue(Regex("^[A-Za-z0-9_-]{16,128}$").matches(hello.getString("clientNonce")))
        assertEquals(40, hello.getString("phoneName").length)
        assertFalse("each connection uses a fresh nonce", nonce == Pairing.newNonce())
    }

    @Test
    fun aPairedPcThatProvesItselfGetsOurProof() {
        val result = step(challenge(), FakeStore(mutableMapOf(serverId to key)))
        assertTrue(result is Pairing.Step.SendAuth)
        assertEquals(
            Pairing.proof(key, "phone", serverId, "phone-id-0001", clientNonce, serverNonce),
            (result as Pairing.Step.SendAuth).proof
        )
    }

    @Test
    fun aDeviceWithoutOurKeyIsNotTrusted() {
        val store = FakeStore(mutableMapOf(serverId to key))
        val wrongKey = step(challenge(proofKey = "x".repeat(43)), store)
        assertEquals(Pairing.Step.Fail(Pairing.MSG_NOT_YOUR_PC, retry = true), wrongKey)

        val unknownPc = step(challenge(id = "some-other-pc-01"), store)
        assertEquals(Pairing.Step.Fail(Pairing.MSG_NEEDS_CONSENT, retry = false), unknownPc)

        val skipsTheCheck = step(JSONObject().put("type", "ready"), store, proved = false)
        assertEquals("a bare 'ready' without proof is refused", Pairing.Step.Fail(Pairing.MSG_NOT_YOUR_PC, retry = true), skipsTheCheck)
        assertEquals(Pairing.Step.Ready, step(JSONObject().put("type", "ready"), store, proved = true))
    }

    @Test
    fun aNewPcIsPairedOnlyWhenTheUserTappedConnect() {
        val paired = JSONObject().put("type", "paired").put("serverId", "new-pc-id-0001").put("key", "n".repeat(43))
        val store = FakeStore(mutableMapOf(serverId to key))

        assertEquals(Pairing.Step.Fail(Pairing.MSG_NEEDS_CONSENT, retry = false), step(paired, store, consent = false))
        assertEquals(Pairing.Step.SaveKey("new-pc-id-0001", "n".repeat(43)), step(paired, store, consent = true))

        val shortKey = JSONObject().put("type", "paired").put("serverId", "new-pc-id-0001").put("key", "short")
        assertEquals(Pairing.Step.Fail(Pairing.MSG_ERROR, retry = false), step(shortKey, store, consent = true))
    }

    @Test
    fun consentIsForOnePcAndRunsOut() {
        val url = "ws://192.168.1.10:2907/android"
        assertTrue(Pairing.hasConsent(url, 1_000L, url, 1_000L + 60_000L))
        assertFalse("another address is not covered", Pairing.hasConsent(url, 1_000L, "ws://192.168.1.99:2907/android", 2_000L))
        assertFalse("consent runs out", Pairing.hasConsent(url, 1_000L, url, 1_000L + Pairing.CONSENT_WINDOW_MS + 1))
        assertFalse("no tap, no consent", Pairing.hasConsent("", 0L, url, 5_000L))
    }

    @Test
    fun waitingDeniedAndRemovedAreReported() {
        val store = FakeStore()
        assertEquals(Pairing.Step.Waiting, step(JSONObject().put("type", "pairing_pending"), store))
        assertEquals(Pairing.Step.Fail(Pairing.MSG_DENIED, retry = false), step(JSONObject().put("type", "pairing_denied"), store))
        assertEquals(Pairing.Step.Fail(Pairing.MSG_REMOVED, retry = false), step(JSONObject().put("type", "pairing_removed"), store, proved = true))
        assertEquals(Pairing.Step.NotPairing, step(JSONObject().put("type", "network_changed"), store))
        for (message in listOf(Pairing.MSG_WAITING, Pairing.MSG_DENIED, Pairing.MSG_NOT_YOUR_PC, Pairing.MSG_OLD_PC, Pairing.MSG_NEEDS_CONSENT)) {
            assertTrue(Pairing.isStatus(message))
        }
        assertFalse(Pairing.isStatus("Server Offline"))
    }

    @Test
    fun paymentsWaitForThePairingCheck() {
        val file = listOf("src/main/java", "app/src/main/java")
            .map { File(it, "com/clowneon1/streampe/WebSocketManager.kt") }
            .first { it.exists() }
        val source = file.readText()
        val onOpen = source.substringAfter("override fun onOpen").substringBefore("override fun onMessage")
        assertFalse("opening the socket must not mark the phone as connected", onOpen.contains("isConnected.set(true)"))
        assertFalse("queued payments must not be sent before the check passes", onOpen.contains("messageQueue.removeFirst()"))
        assertTrue(onOpen.contains("Pairing.hello("))
        val ready = source.substringAfter("is Pairing.Step.Ready ->").substringBefore("is Pairing.Step.Waiting")
        assertTrue(ready.contains("isConnected.set(true)") && ready.contains("messageQueue.removeFirst()"))
    }
}
