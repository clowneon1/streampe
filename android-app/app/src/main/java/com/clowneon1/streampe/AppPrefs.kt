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

    var isOnboardingComplete: Boolean
        get() = prefs.getBoolean("onboarding_complete", false)
        set(value) = prefs.edit().putBoolean("onboarding_complete", value).apply()

    var selectedPackages: Set<String>
        get() = prefs.getStringSet("selected_packages", emptySet()) ?: emptySet()
        set(value) = prefs.edit().putStringSet("selected_packages", value).apply()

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

    /** This phone's own id for pairing, created once and kept. */
    val phoneId: String
        get() {
            val saved = prefs.getString("pairing_phone_id", "") ?: ""
            if (saved.isNotBlank()) return saved
            val created = java.util.UUID.randomUUID().toString()
            prefs.edit().putString("pairing_phone_id", created).apply()
            return created
        }

    /** The key shared with a paired PC, by that PC's id. */
    fun pairingKey(serverId: String): String? =
        prefs.getString("pairing_key_$serverId", null)?.takeIf { it.isNotBlank() }

    fun savePairingKey(serverId: String, key: String) {
        prefs.edit().putString("pairing_key_$serverId", key).apply()
    }

    /** Pairing storage as [Pairing] expects it. */
    fun pairingStore(): Pairing.Store = object : Pairing.Store {
        override val phoneId: String get() = this@AppPrefs.phoneId
        override val phoneName: String get() = android.os.Build.MODEL ?: "Android phone"
        override fun keyFor(serverId: String): String? = pairingKey(serverId)
        override fun save(serverId: String, key: String) = savePairingKey(serverId, key)
    }

    fun removeSavedServer(url: String) {
        val current = savedServers.toMutableList()
        if (current.remove(url.trim())) {
            savedServers = current
        }
    }
}
