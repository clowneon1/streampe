package com.clowneon1.streampe

import android.content.Context
import org.json.JSONObject

data class PairedServerInfo(
    val serverId: String,
    val serverName: String,
    val seed: String,
    val topic: String,
    val port: Int = 2907,
    val endpoints: List<String> = emptyList(),
    val relayHost: String = "relay.codepenguin.in",
    val relayTopic: String = "",
    val relayToken: String = "",
    val appVersion: String = "2.5.0"
)

object PairingManager {

    /**
     * Parses the QR code JSON string produced by StreamPe PC.
     * Expected format:
     * {
     *   "v": 2,
     *   "sid": "srv_xxx",
     *   "name": "Stream Studio PC",
     *   "seed": "hex...",
     *   "topic": "hex...",
     *   "port": 2907,
     *   "endpoints": ["http://192.168.1.15:2907"],
     *   "relayHost": "relay.codepenguin.in",
     *   "appVersion": "2.5.0"
     * }
     */
    fun parseQRCode(rawText: String): PairedServerInfo? {
        val trimmed = rawText.trim()
        if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
            return null
        }
        return try {
            val json = JSONObject(trimmed)
            val sid = json.optString("sid").ifBlank { json.optString("serverId") }
            val name = json.optString("name").ifBlank { json.optString("serverName", "StreamPe PC") }
            val seed = json.optString("seed")
            val topic = json.optString("topic").ifBlank { json.optString("topicHex") }
            val port = json.optInt("port", 2907)
            val relayHost = json.optString("relayHost").ifBlank { json.optString("relay", "relay.codepenguin.in") }
            val relayTopic = json.optString("relayTopic").ifBlank { if (topic.isNotBlank()) "spe_${topic.take(32)}" else "" }
            val relayToken = json.optString("relayToken")
            val appVersion = json.optString("appVersion", "2.5.0")

            val endpointsList = mutableListOf<String>()
            val endpointsJson = json.optJSONArray("endpoints")
            if (endpointsJson != null) {
                for (i in 0 until endpointsJson.length()) {
                    val ep = endpointsJson.optString(i)
                    if (ep.isNotBlank()) endpointsList.add(ep)
                }
            }

            if (topic.isNotBlank() && seed.isNotBlank()) {
                PairedServerInfo(
                    serverId = sid.ifBlank { "srv_" + topic.take(8) },
                    serverName = name,
                    seed = seed,
                    topic = topic,
                    port = port,
                    endpoints = endpointsList,
                    relayHost = relayHost,
                    relayTopic = relayTopic,
                    relayToken = relayToken,
                    appVersion = appVersion
                )
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun savePairing(context: Context, info: PairedServerInfo) {
        val prefs = AppPrefs(context)
        // Refresh deviceId on new pairing scan so revoked devices can re-pair cleanly
        prefs.deviceId = "streampe_" + java.util.UUID.randomUUID().toString().replace("-", "").take(12)
        prefs.pairedServerId = info.serverId
        prefs.pairedServerName = info.serverName
        prefs.pairedServerSeed = info.seed
        prefs.pairedServerTopic = info.topic
        prefs.relayHost = info.relayHost.ifBlank { "relay.codepenguin.in" }
        prefs.relayTopic = info.relayTopic.ifBlank { "spe_${info.topic.take(32)}" }
        prefs.relayToken = info.relayToken

        // Store all candidate endpoints from QR code for seamless adapter failover
        if (info.endpoints.isNotEmpty()) {
            val validEndpoints = info.endpoints.filter {
                !it.contains("127.0.0.1") && !it.contains("localhost") && !it.contains("169.254.")
            }
            val endpointsToSave = validEndpoints.ifEmpty { info.endpoints }
            prefs.savedServers = endpointsToSave
            prefs.serverUrl = endpointsToSave.first()
        }
    }

    fun unpair(context: Context) {
        val prefs = AppPrefs(context)
        prefs.clearPairing()
    }
}
