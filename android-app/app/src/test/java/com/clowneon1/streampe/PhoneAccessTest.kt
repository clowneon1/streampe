package com.clowneon1.streampe

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Phone side of connecting to a PC. Server side: pc-server/tests/test-phone-access.js. */
class PhoneAccessTest {

    private class FakeStore(override var currentPc: String = "", val tokens: MutableMap<String, String> = mutableMapOf()) : PhoneAccess.Store {
        override val phoneId = "phone-id-0001"
        override val phoneName = "Test phone"
        override fun tokenFor(serverId: String): String? = tokens[serverId]
        override fun saveToken(serverId: String, token: String?) { if (token == null) tokens.remove(serverId) else tokens[serverId] = token }
        override fun stopReconnecting() {}
    }

    private val pc = "server-id-0001"
    private val otherPc = "server-id-0002"

    private fun message(type: String, vararg fields: Pair<String, String>) =
        JSONObject().put("type", type).also { json -> fields.forEach { json.put(it.first, it.second) } }

    private fun passwordRequired(error: String? = null, serverId: String = pc) =
        message("password_required", "serverId" to serverId).also { if (error != null) it.put("error", error) }

    private fun source(name: String): String = listOf("src/main/java", "app/src/main/java")
        .map { File(it, "com/clowneon1/streampe/$name") }.first { it.exists() }.readText()

    @Test
    fun helloCarriesWhatTheServerValidates() {
        val hello = PhoneAccess.hello("0b6f6f0e-8f0e-4f52-9d4c-2f8f1f1f1f1f", "A".repeat(60))
        assertEquals("hello", hello.getString("type"))
        assertEquals(2, hello.getInt("protocol"))
        assertTrue(Regex("^[A-Za-z0-9-]{8,64}$").matches(hello.getString("phoneId")))
        assertEquals(40, hello.getString("phoneName").length)
    }

    @Test
    fun withoutAPasswordThePhoneIsReadyAndRemembersThePc() {
        val store = FakeStore()
        assertEquals(PhoneAccess.Step.Ready, PhoneAccess.onServerMessage(message("ready", "serverId" to pc), store))
        assertEquals(pc, store.currentPc)
        assertTrue(store.tokens.isEmpty())
    }

    @Test
    fun theFirstConnectionAsksAndLaterOnesUseTheToken() {
        val store = FakeStore()
        assertEquals(PhoneAccess.Step.AskPassword(null), PhoneAccess.onServerMessage(passwordRequired(), store))
        assertEquals(PhoneAccess.Step.Ready, PhoneAccess.onServerMessage(message("ready", "serverId" to pc, "token" to "token-1"), store))
        assertEquals(PhoneAccess.Step.SendToken("token-1"), PhoneAccess.onServerMessage(passwordRequired(), store))
        assertEquals("token-1", PhoneAccess.auth("token", "token-1").getString("token"))
    }

    @Test
    fun wrongLockedAndExpiredAreExplained() {
        val store = FakeStore(pc, mutableMapOf(pc to "token-1"))
        assertEquals(PhoneAccess.Step.AskPassword(PhoneAccess.PROMPT_INCORRECT), PhoneAccess.onServerMessage(passwordRequired("incorrect"), store))
        assertEquals(PhoneAccess.Step.AskPassword(PhoneAccess.PROMPT_LOCKED), PhoneAccess.onServerMessage(passwordRequired("locked"), store))
        assertEquals(PhoneAccess.Step.AskPassword(null), PhoneAccess.onServerMessage(passwordRequired("expired"), store))
        assertNull("a refused token is forgotten, so it is not sent in a loop", store.tokenFor(pc))
    }

    @Test
    fun aRemovedPhoneForgetsItsTokenAndStops() {
        val store = FakeStore(pc, mutableMapOf(pc to "token-1"))
        assertEquals(PhoneAccess.Step.Stop(PhoneAccess.MSG_REMOVED), PhoneAccess.onServerMessage(message("removed"), store))
        assertNull(store.tokenFor(pc))
    }

    @Test
    fun onlyATapOnConnectMovesThePhoneToAnotherPc() {
        val store = FakeStore(pc, mutableMapOf(otherPc to "token-2"))
        val stop = PhoneAccess.Step.Stop(PhoneAccess.MSG_OTHER_PC)
        assertEquals(stop, PhoneAccess.onServerMessage(message("ready", "serverId" to otherPc), store))
        assertEquals("no token goes to a PC the user did not pick", stop, PhoneAccess.onServerMessage(passwordRequired(serverId = otherPc), store))
        assertEquals(pc, store.currentPc)

        store.currentPc = "" // what a tap on Connect does
        assertEquals(PhoneAccess.Step.Ready, PhoneAccess.onServerMessage(message("ready", "serverId" to otherPc), store))
        assertEquals(otherPc, store.currentPc)
    }

    @Test
    fun otherMessagesAreIgnoredAndAMissingPcIdIsAnOldPc() {
        assertEquals(PhoneAccess.Step.Ignore, PhoneAccess.onServerMessage(message("network_changed"), FakeStore()))
        assertEquals(PhoneAccess.Step.Stop(PhoneAccess.MSG_OLD_PC), PhoneAccess.onServerMessage(message("ready"), FakeStore()))
    }

    @Test
    fun statusTextsAreRecognised() {
        for (text in listOf(PhoneAccess.MSG_CHECKING, PhoneAccess.MSG_PASSWORD_NEEDED, PhoneAccess.MSG_CHECKING_PASSWORD)) {
            assertTrue(PhoneAccess.isStatus(text) && PhoneAccess.isInProgress(text))
        }
        for (text in listOf(PhoneAccess.MSG_NO_PASSWORD, PhoneAccess.MSG_REMOVED, PhoneAccess.MSG_OTHER_PC, PhoneAccess.MSG_OLD_PC)) {
            assertTrue(PhoneAccess.isStatus(text) && !PhoneAccess.isInProgress(text))
        }
        assertFalse(PhoneAccess.isStatus("Server Offline"))
    }

    @Test
    fun paymentsWaitUntilThePcSaysReady() {
        val manager = source("WebSocketManager.kt")
        val onOpen = manager.substringAfter("override fun onOpen").substringBefore("override fun onMessage")
        assertFalse("opening the socket must not mark the phone as connected", onOpen.contains("isConnected.set(true)"))
        assertFalse("queued payments must not be sent before the PC is ready", onOpen.contains("messageQueue.removeFirst()"))
        assertTrue(onOpen.contains("PhoneAccess.hello("))
        assertEquals("connected is set in one place only", 1, manager.split("isConnected.set(true)").size - 1)
        val ready = manager.substringAfter("is PhoneAccess.Step.Ready ->").substringBefore("is PhoneAccess.Step.Stop")
        assertTrue(ready.contains("isConnected.set(true)") && ready.contains("messageQueue.removeFirst()"))
        val ask = manager.substringAfter("is PhoneAccess.Step.AskPassword ->").substringBefore("is PhoneAccess.Step.Ready")
        assertTrue("a phone asked for the password mid-stream stops sending", ask.contains("isConnected.set(false)"))
    }

    @Test
    fun thePhoneReconnectsAfterAnAppRestart() {
        // A fresh process has no address and no reconnect flag yet, so neither may block this call.
        val reconnect = source("WebSocketManager.kt").substringAfter("fun connectIfNeeded").substringBefore("\n    }")
        assertFalse(reconnect.contains("serverUrl.isBlank()") || reconnect.contains("!shouldAutoReconnect"))
        for (caller in listOf("HomeActivity.kt", "NotificationForwarderService.kt")) {
            assertTrue("$caller reconnects only if the user is still connected", source(caller).contains("prefs.serverUrl.isNotBlank() && prefs.isConnected"))
        }
    }

    @Test
    fun thePasswordIsNeverSaved() {
        assertFalse(source("AppPrefs.kt").contains("putString(\"password", ignoreCase = true))
        assertFalse(source("HomeActivity.kt").contains("prefs.password"))
        val submit = source("WebSocketManager.kt").substringAfter("fun submitPassword").substringBefore("\n    }")
        assertFalse(submit.contains("Store") || submit.contains("Log."))
    }
}
