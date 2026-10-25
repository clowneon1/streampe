package com.clowneon1.streampe

import org.junit.Assert.*
import org.junit.Test

class PairingManagerTest {

    @Test
    fun testParseValidQRCodePayload() {
        val json = """
            {
                "v": 1,
                "sid": "srv_4defd43e75cf",
                "name": "Stream Studio PC",
                "seed": "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
                "topic": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
                "port": 2907,
                "endpoints": ["http://192.168.1.15:2907"],
                "appVersion": "2.5.0"
            }
        """.trimIndent()

        val parsed = PairingManager.parseQRCode(json)
        assertNotNull(parsed)
        assertEquals("srv_4defd43e75cf", parsed?.serverId)
        assertEquals("Stream Studio PC", parsed?.serverName)
        assertEquals("a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90", parsed?.seed)
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", parsed?.topic)
        assertEquals(2907, parsed?.port)
        assertEquals(listOf("http://192.168.1.15:2907"), parsed?.endpoints)
        assertEquals("2.5.0", parsed?.appVersion)
    }

    @Test
    fun testParseInvalidQRPayloadReturnsNull() {
        assertNull(PairingManager.parseQRCode(""))
        assertNull(PairingManager.parseQRCode("not json"))
        assertNull(PairingManager.parseQRCode("{}"))
        assertNull(PairingManager.parseQRCode("""{"v":1,"sid":"test"}"""))
    }
}
