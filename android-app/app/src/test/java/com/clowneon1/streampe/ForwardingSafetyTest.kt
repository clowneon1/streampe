package com.clowneon1.streampe

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File

/** Audit section "Android", findings AN1-AN9. */
class ForwardingSafetyTest {

    private val payment = PaymentParser.ParsedPayment(sender = "Rahul Sharma", amount = "₹500", sourceApp = "PhonePe")

    @Before
    fun reset() = ForwardingSafety.resetForTests()

    private fun source(name: String): String {
        val relative = "src/main/java/com/clowneon1/streampe/$name"
        val file = listOf(File(relative), File("app/$relative")).first { it.exists() }
        return file.readText()
    }

    // -- AN1: private chats never leave the phone -----------------------------

    @Test
    fun whatsAppChatIsNotAPayment() {
        val chat = PaymentParser.parse("Mum", "Call me when you are free", "Call me when you are free", "com.whatsapp", "WhatsApp")
        assertNull("an ordinary chat message must not parse as a payment", chat)
    }

    @Test
    fun servicesForwardOnlyParsedPayments() {
        for (file in listOf("NotificationService.kt", "PaymentAccessibilityService.kt")) {
            val code = source(file)
            assertFalse("$file must not let a test app skip the payment check", code.contains("!isTestApp && parsed == null"))
            assertTrue("$file must drop anything that is not a payment", Regex("""if \(parsed == null\) \{\s+Log\.d\([^\n]*\)\s+return""").containsMatchIn(code))
        }
    }

    @Test
    fun whatsAppAlertsAreAlwaysSimulated() {
        assertTrue(ForwardingSafety.isTestApp("com.whatsapp", "WhatsApp"))
        assertTrue(ForwardingSafety.isTestApp("com.whatsapp.w4b", "WA Business"))
        assertFalse(ForwardingSafety.isTestApp("com.phonepe.app", "PhonePe"))
        assertTrue(source("NotificationService.kt").contains("simulated = isTestApp"))
        assertTrue(source("PaymentAccessibilityService.kt").contains("simulated = ForwardingSafety.isTestApp(pkg, appName)"))
    }

    // -- AN2: only the notification shade is read -----------------------------

    @Test
    fun onlyShadeWindowsAreRead() {
        assertTrue(ForwardingSafety.isShadeWindow("com.android.systemui"))
        assertFalse(ForwardingSafety.isShadeWindow("com.phonepe.app"))
        assertFalse(ForwardingSafety.isShadeWindow("com.whatsapp"))
        assertFalse(ForwardingSafety.isShadeWindow(null))
        assertTrue(
            "every window must be checked before its text is read",
            Regex("""if \(!ForwardingSafety\.isShadeWindow\(root\.packageName\)\) continue\s+harvestNotificationRows""")
                .containsMatchIn(source("PaymentAccessibilityService.kt"))
        )
    }

    // -- AN3: one payment, one alert ------------------------------------------

    @Test
    fun secondPathReportingTheSamePaymentIsDropped() {
        val t = 1_000_000L
        assertTrue(ForwardingSafety.claim("com.phonepe.app", "Rahul Sharma", "₹500", ForwardingSafety.PATH_LISTENER, t))
        assertFalse(ForwardingSafety.claim("com.phonepe.app", "rahul sharma ", "₹500", ForwardingSafety.PATH_SCREEN, t + 3_000))
        ForwardingSafety.resetForTests()
        assertTrue(ForwardingSafety.claim("com.phonepe.app", "Rahul Sharma", "₹500", ForwardingSafety.PATH_SCREEN, t))
        assertFalse(ForwardingSafety.claim("com.phonepe.app", "Rahul Sharma", "₹500", ForwardingSafety.PATH_LISTENER, t + 3_000))
    }

    @Test
    fun reReadingTheShadeDoesNotRepeatAPayment() {
        val t = 1_000_000L
        assertTrue(ForwardingSafety.claim("in.amazon.mShop.android.shopping", "Asha", "₹50", ForwardingSafety.PATH_SCREEN, t))
        assertFalse(ForwardingSafety.claim("in.amazon.mShop.android.shopping", "Asha", "₹50", ForwardingSafety.PATH_SCREEN, t + 60_000))
        assertTrue(
            "after the window the same person paying the same amount counts again",
            ForwardingSafety.claim("in.amazon.mShop.android.shopping", "Asha", "₹50", ForwardingSafety.PATH_SCREEN, t + ForwardingSafety.SHADE_REPEAT_WINDOW_MS + 1)
        )
    }

    @Test
    fun genuineRepeatPaymentsStillCount() {
        val t = 1_000_000L
        assertTrue(ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_LISTENER, t))
        assertTrue("two notifications from the listener are two payments", ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_LISTENER, t + 2_000))
        assertTrue("a different amount is a different payment", ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹20", ForwardingSafety.PATH_SCREEN, t + 2_500))
        assertTrue("a different payer is a different payment", ForwardingSafety.claim("com.phonepe.app", "Priya", "₹10", ForwardingSafety.PATH_SCREEN, t + 2_600))
    }

    @Test
    fun aRowLeftInTheShadeIsNotResentByTheReader() {
        val t = 1_000_000L
        assertTrue(ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_LISTENER, t))
        assertFalse(
            "the listener already sent it; the reader finding it later is not a new payment",
            ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_SCREEN, t + ForwardingSafety.CROSS_PATH_WINDOW_MS + 1)
        )
        assertTrue(
            "a second notification from the listener is still a second payment",
            ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_LISTENER, t + 60_000)
        )
        assertTrue(
            "after the window the reader may report it again",
            ForwardingSafety.claim("com.phonepe.app", "Rahul", "₹10", ForwardingSafety.PATH_SCREEN, t + 60_000 + ForwardingSafety.SHADE_REPEAT_WINDOW_MS + 1)
        )
    }

    // -- AN4: which servers the phone trusts ----------------------------------

    @Test
    fun onlyStreamPeHealthRepliesCount() {
        assertTrue(ForwardingSafety.isStreamPeHealth("""{"status":"ok","app":"StreamPe","version":"2.4.1","port":2907}"""))
        assertTrue("older servers sent no app name", ForwardingSafety.isStreamPeHealth("""{"status":"ok"}"""))
        assertFalse(ForwardingSafety.isStreamPeHealth("""{"status":"ok","app":"SomethingElse"}"""))
        assertFalse(ForwardingSafety.isStreamPeHealth("<html><body>Router login</body></html>"))
        assertFalse(ForwardingSafety.isStreamPeHealth(""))
        assertFalse(ForwardingSafety.isStreamPeHealth(null))
        assertTrue(source("HealthCheck.kt").contains("ForwardingSafety.isStreamPeHealth(body)"))
    }

    @Test
    fun addressChangesAreAcceptedOnlyOnTheLocalNetwork() {
        for (ip in listOf("192.168.1.50", "10.0.0.7", "172.16.4.2", "172.31.255.254", "169.254.83.107", "100.101.102.103")) {
            assertTrue("$ip is a local address", ForwardingSafety.isPrivateLanIp(ip))
        }
        for (ip in listOf("8.8.8.8", "172.32.0.1", "192.169.1.1", "evil.example.com", "192.168.1", "192.168.1.999", "192.168.1.5:80", "", "1.2.3.4.5")) {
            assertFalse("'$ip' must be refused", ForwardingSafety.isPrivateLanIp(ip))
        }
        assertFalse(ForwardingSafety.isPrivateLanIp(null))

        val socket = source("WebSocketManager.kt")
        assertTrue(socket.contains("ForwardingSafety.isPrivateLanIp(newIp)"))
        assertTrue(
            "the new address must pass a health check before the phone switches to it",
            Regex("""HealthCheck\.check\(newHttpUrl\)[\s\S]{0,200}if \(isStreamPe &&[\s\S]{0,300}serverUrl = newUrl""").containsMatchIn(socket)
        )
        assertTrue(source("ServerDiscoveryManager.kt").contains("if (!ForwardingSafety.isPrivateLanIp(targetIp)) continue"))
    }

    @Test
    fun scanRepliesUseTheAddressTheyCameFromAndAreChecked() {
        val discovery = source("ServerDiscoveryManager.kt")
        assertFalse("the address the PC claims may be a virtual adapter", discovery.contains("primaryIp"))
        assertTrue(discovery.contains("val targetIp = receivePacket.address?.hostAddress"))
        assertTrue(
            "a scanned PC is listed only after it answers",
            Regex("""HealthCheck\.check\(httpUrl\) \{ isAlive, _ ->\s+if \(isAlive && discoveredServers\.putIfAbsent""").containsMatchIn(discovery)
        )
    }

    // -- AN6 / AN9: only what the server needs is sent and stored -------------

    @Test
    fun payloadCarriesOnlyWhatTheServerUses() {
        val payload = ForwardingSafety.buildPayload(
            alertId = "id-1", source = "notification", simulated = false,
            packageName = "com.phonepe.app", appName = "PhonePe", parsed = payment,
            timestamp = 1700000000000L, title = "PhonePe", text = "Rahul Sharma has sent ₹500", bigText = "Rahul Sharma has sent ₹500"
        )
        val expected = setOf(
            "alertId", "source", "simulated", "packageName", "appName", "sender", "amount", "message",
            "timestamp", "title", "titleBig", "text", "bigText", "subText"
        )
        assertEquals(expected, payload.keys().asSequence().toSet())
        assertEquals("Rahul Sharma", payload.getString("sender"))
        assertEquals("₹500", payload.getString("amount"))
        assertEquals("PhonePe", payload.getString("titleBig"))
        assertFalse(payload.getBoolean("simulated"))

        for (file in listOf("NotificationService.kt", "PaymentAccessibilityService.kt")) {
            val code = source(file)
            for (dropped in listOf("textLines", "tickerText", "groupKey", "\"actions\"", "\"key\"", "notifId")) {
                assertFalse("$file must not send $dropped", code.contains(dropped))
            }
        }
    }

    // -- AN7: the system log holds no notification text -----------------------

    @Test
    fun filteredNotificationsAreLoggedWithoutTheirText() {
        for (file in listOf("NotificationService.kt", "PaymentAccessibilityService.kt")) {
            val logLines = source(file).lines().filter { it.contains("Log.") }
            for (line in logLines) {
                assertFalse("$file logs notification text: ${line.trim()}", Regex("""\$(title|text|body|bigText)\b|\$\{parsed""").containsMatchIn(line))
            }
        }
    }

    // -- AN8: update links ----------------------------------------------------

    @Test
    fun updateLinksMustPointAtGitHub() {
        val fallback = "https://github.com/clowneon1/streampe/releases/latest"
        val apk = "https://github.com/clowneon1/streampe/releases/download/v2.5.0/StreamPe.apk"
        assertEquals(apk, ForwardingSafety.safeDownloadUrl(apk, fallback))
        for (bad in listOf("http://github.com/x.apk", "https://github.com.evil.example/x.apk", "https://evil.example/x.apk", "intent://scan/#Intent;end", "", null)) {
            assertEquals(fallback, ForwardingSafety.safeDownloadUrl(bad, fallback))
        }
        assertTrue(source("UpdateChecker.kt").contains("ForwardingSafety.safeDownloadUrl(downloadUrl"))
    }
}
