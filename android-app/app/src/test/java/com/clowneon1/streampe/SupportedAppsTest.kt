package com.clowneon1.streampe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SupportedAppsTest {

    @Test
    fun googlePayIsOffAndTheOtherAppsAreOn() {
        assertFalse(SupportedApps.isEnabled("com.google.android.apps.nbu.paisa.user"))
        for (pkg in listOf("com.phonepe.app", "in.amazon.mShop.android.shopping", "com.amazon.pay.android", "com.whatsapp")) {
            assertTrue(pkg, SupportedApps.isEnabled(pkg))
        }
    }

    @Test
    fun googlePayPickedInAnOlderVersionIsDropped() {
        assertEquals(
            setOf("com.phonepe.app"),
            SupportedApps.enabledOnly(setOf("com.phonepe.app", SupportedApps.GOOGLE_PAY))
        )
        assertTrue(SupportedApps.enabledOnly(setOf(SupportedApps.GOOGLE_PAY)).isEmpty())
    }
}
