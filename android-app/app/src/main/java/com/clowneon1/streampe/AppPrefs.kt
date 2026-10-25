package com.clowneon1.streampe

import android.content.Context
import android.content.SharedPreferences

class AppPrefs(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("streampe_prefs", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = prefs.getString("server_url", "") ?: ""
        set(value) = prefs.edit().putString("server_url", value).apply()

    var isConnected: Boolean
        get() = prefs.getBoolean("is_connected", false)
        set(value) = prefs.edit().putBoolean("is_connected", value).apply()

    var isManualDisconnect: Boolean
        get() = prefs.getBoolean("is_manual_disconnect", false)
        set(value) = prefs.edit().putBoolean("is_manual_disconnect", value).apply()

    var isOnboardingComplete: Boolean
        get() = prefs.getBoolean("onboarding_complete", false)
        set(value) = prefs.edit().putBoolean("onboarding_complete", value).apply()

    var selectedPackages: Set<String>
        get() = prefs.getStringSet("selected_packages", emptySet()) ?: emptySet()
        set(value) = prefs.edit().putStringSet("selected_packages", value).apply()

    // ── QR Pairing Credentials ───────────────────────────────────────────
    var pairedServerId: String
        get() = prefs.getString("paired_server_id", "") ?: ""
        set(value) = prefs.edit().putString("paired_server_id", value).apply()

    var pairedServerName: String
        get() = prefs.getString("paired_server_name", "") ?: ""
        set(value) = prefs.edit().putString("paired_server_name", value).apply()

    var pairedServerTopic: String
        get() = prefs.getString("paired_server_topic", "") ?: ""
        set(value) = prefs.edit().putString("paired_server_topic", value).apply()

    var pairedServerSeed: String
        get() = prefs.getString("paired_server_seed", "") ?: ""
        set(value) = prefs.edit().putString("paired_server_seed", value).apply()

    var relayHost: String
        get() = prefs.getString("relay_host", "relay.codepenguin.in") ?: "relay.codepenguin.in"
        set(value) = prefs.edit().putString("relay_host", value).apply()

    var relayTopic: String
        get() = prefs.getString("relay_topic", "") ?: ""
        set(value) = prefs.edit().putString("relay_topic", value).apply()

    var relayToken: String
        get() = prefs.getString("relay_token", "") ?: ""
        set(value) = prefs.edit().putString("relay_token", value).apply()

    val isPaired: Boolean
        get() = pairedServerTopic.isNotBlank() || serverUrl.isNotBlank()

    var deviceId: String
        get() {
            var id = prefs.getString("client_device_id", "") ?: ""
            if (id.isBlank() || id.startsWith("dev_")) {
                id = "streampe_" + java.util.UUID.randomUUID().toString().replace("-", "").take(12)
                prefs.edit().putString("client_device_id", id).apply()
            }
            return id
        }
        set(value) = prefs.edit().putString("client_device_id", value).apply()

    var deviceName: String
        get() = prefs.getString("client_device_name", android.os.Build.MODEL ?: "Android Device") ?: (android.os.Build.MODEL ?: "Android Device")
        set(value) = prefs.edit().putString("client_device_name", value).apply()

    fun clearPairing() {
        prefs.edit()
            .remove("paired_server_id")
            .remove("paired_server_name")
            .remove("paired_server_topic")
            .remove("paired_server_seed")
            .remove("relay_topic")
            .remove("relay_token")
            .remove("server_url")
            .putBoolean("is_connected", false)
            .putBoolean("is_manual_disconnect", false)
            .apply()
    }

    var savedServers: List<String>
        get() {
            val csv = prefs.getString("recent_servers_list", "") ?: ""
            if (csv.isNotBlank()) {
                return csv.split(",").filter { it.isNotBlank() }.take(AppConstants.MAX_RECENT_SERVERS)
            }
            val oldSet = prefs.getStringSet("saved_servers", emptySet()) ?: emptySet()
            return oldSet.toList().take(AppConstants.MAX_RECENT_SERVERS)
        }
        set(value) {
            val trimmedList = value.map { it.trim() }.filter { it.isNotBlank() }.distinct().take(AppConstants.MAX_RECENT_SERVERS)
            prefs.edit().putString("recent_servers_list", trimmedList.joinToString(",")).apply()
        }

    fun addSavedServer(url: String) {
        val trimmed = url.trim()
        if (trimmed.isNotBlank()) {
            val current = savedServers.toMutableList()
            current.remove(trimmed)
            current.add(0, trimmed)
            savedServers = current.take(AppConstants.MAX_RECENT_SERVERS)
        }
    }

    fun removeSavedServer(url: String) {
        val current = savedServers.toMutableList()
        if (current.remove(url.trim())) {
            savedServers = current
        }
    }
}
