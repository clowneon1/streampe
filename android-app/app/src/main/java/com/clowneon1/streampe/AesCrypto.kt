package com.clowneon1.streampe

import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

data class EncryptedEnvelope(
    val version: Int = 2,
    val iv: String,
    val data: String,
    val tag: String,
    val timestamp: Long = System.currentTimeMillis(),
    val senderId: String = ""
) {
    fun toJsonString(): String {
        return JSONObject().apply {
            put("v", version)
            put("iv", iv)
            put("data", data)
            put("tag", tag)
            put("timestamp", timestamp)
            if (senderId.isNotBlank()) put("senderId", senderId)
        }.toString()
    }

    companion object {
        fun fromJsonString(jsonStr: String): EncryptedEnvelope? {
            return try {
                val json = JSONObject(jsonStr)
                val iv = json.optString("iv")
                val data = json.optString("data")
                val tag = json.optString("tag")
                if (iv.isNotBlank() && data.isNotBlank() && tag.isNotBlank()) {
                    EncryptedEnvelope(
                        version = json.optInt("v", 2),
                        iv = iv,
                        data = data,
                        tag = tag,
                        timestamp = json.optLong("timestamp", System.currentTimeMillis()),
                        senderId = json.optString("senderId", "")
                    )
                } else null
            } catch (_: Exception) {
                null
            }
        }
    }
}

object AesCrypto {

    private const val ALGORITHM = "AES/GCM/NoPadding"
    private const val TAG_LENGTH_BITS = 128
    private const val TAG_LENGTH_BYTES = 16
    private const val IV_LENGTH_BYTES = 12

    private val secureRandom = SecureRandom()

    /**
     * Converts a 64-char hex string (32 bytes) or raw seed into an AES SecretKeySpec.
     */
    private fun toSecretKey(seedHex: String): SecretKeySpec? {
        val trimmed = seedHex.trim()
        if (trimmed.length != 64) return null
        return try {
            val keyBytes = hexToBytes(trimmed)
            SecretKeySpec(keyBytes, "AES")
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Encrypts a plaintext string using AES-256-GCM.
     *
     * @param plaintext The JSON string or message to encrypt.
     * @param seedHex The 32-byte (64 hex characters) secret key from the QR code.
     * @param senderId Optional device ID of the sender.
     * @return EncryptedEnvelope containing { iv, data, tag } in hexadecimal format.
     */
    fun encrypt(plaintext: String, seedHex: String, senderId: String = ""): EncryptedEnvelope? {
        val secretKey = toSecretKey(seedHex) ?: return null
        return try {
            val iv = ByteArray(IV_LENGTH_BYTES)
            secureRandom.nextBytes(iv)

            val cipher = Cipher.getInstance(ALGORITHM)
            val gcmSpec = GCMParameterSpec(TAG_LENGTH_BITS, iv)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey, gcmSpec)

            val encryptedWithTag = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
            if (encryptedWithTag.size < TAG_LENGTH_BYTES) return null

            val cipherLength = encryptedWithTag.size - TAG_LENGTH_BYTES
            val cipherBytes = ByteArray(cipherLength)
            val tagBytes = ByteArray(TAG_LENGTH_BYTES)

            System.arraycopy(encryptedWithTag, 0, cipherBytes, 0, cipherLength)
            System.arraycopy(encryptedWithTag, cipherLength, tagBytes, 0, TAG_LENGTH_BYTES)

            EncryptedEnvelope(
                version = 2,
                iv = bytesToHex(iv),
                data = bytesToHex(cipherBytes),
                tag = bytesToHex(tagBytes),
                timestamp = System.currentTimeMillis(),
                senderId = senderId
            )
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Decrypts an AES-256-GCM envelope and verifies its authentication tag.
     *
     * @param envelope The EncryptedEnvelope { iv, data, tag }.
     * @param seedHex The 32-byte secret key from the QR code.
     * @return Decrypted UTF-8 plaintext string, or null if key/tag verification fails.
     */
    fun decrypt(envelope: EncryptedEnvelope, seedHex: String): String? {
        val secretKey = toSecretKey(seedHex) ?: return null
        return try {
            val iv = hexToBytes(envelope.iv)
            val dataBytes = hexToBytes(envelope.data)
            val tagBytes = hexToBytes(envelope.tag)

            val combined = ByteArray(dataBytes.size + tagBytes.size)
            System.arraycopy(dataBytes, 0, combined, 0, dataBytes.size)
            System.arraycopy(tagBytes, 0, combined, dataBytes.size, tagBytes.size)

            val cipher = Cipher.getInstance(ALGORITHM)
            val gcmSpec = GCMParameterSpec(TAG_LENGTH_BITS, iv)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, gcmSpec)

            val decryptedBytes = cipher.doFinal(combined)
            String(decryptedBytes, Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun hexToBytes(hex: String): ByteArray {
        val len = hex.length
        val data = ByteArray(len / 2)
        var i = 0
        while (i < len) {
            data[i / 2] = ((Character.digit(hex[i], 16) shl 4) + Character.digit(hex[i + 1], 16)).toByte()
            i += 2
        }
        return data
    }

    fun bytesToHex(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }
}
