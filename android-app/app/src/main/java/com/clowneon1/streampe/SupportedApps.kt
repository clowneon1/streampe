package com.clowneon1.streampe

/**
 * Payment apps that are switched off for now. They stay in the app list, greyed
 * out, and their notifications are never forwarded, even if picked in an older version.
 * To support one again, remove it from [DISABLED].
 */
object SupportedApps {
    const val GOOGLE_PAY = "com.google.android.apps.nbu.paisa.user"

    val DISABLED = setOf(GOOGLE_PAY)

    fun isEnabled(packageName: String): Boolean = packageName !in DISABLED

    fun enabledOnly(packages: Set<String>): Set<String> = packages.filterTo(mutableSetOf()) { isEnabled(it) }
}
