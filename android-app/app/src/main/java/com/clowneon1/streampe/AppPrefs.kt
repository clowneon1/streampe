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
        get() = SupportedApps.enabledOnly(prefs.getStringSet("selected_packages", emptySet()) ?: emptySet())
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

    /** What [PhoneAccess] remembers: this phone's id, the current PC and one token per PC. */
    fun phoneAccessStore(): PhoneAccess.Store = object : PhoneAccess.Store {
        override val phoneId: String
            get() {
                val saved = prefs.getString("phone_id", "") ?: ""
                if (saved.isNotBlank()) return saved
                val created = java.util.UUID.randomUUID().toString()
                prefs.edit().putString("phone_id", created).apply()
                return created
            }

        override val phoneName: String get() = android.os.Build.MODEL ?: "Android phone"

        override var currentPc: String
            get() = prefs.getString("current_pc", "") ?: ""
            set(value) = prefs.edit().putString("current_pc", value).apply()

        override fun tokenFor(serverId: String): String? =
            prefs.getString("phone_token_$serverId", null)?.takeIf { it.isNotBlank() }

        override fun saveToken(serverId: String, token: String?) {
            prefs.edit().putString("phone_token_$serverId", token).apply()
        }

        override fun stopReconnecting() { isConnected = false }
    }

    fun removeSavedServer(url: String) {
        val current = savedServers.toMutableList()
        if (current.remove(url.trim())) {
            savedServers = current
        }
    }
}
