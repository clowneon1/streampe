package com.clowneon1.streampe

import android.app.Notification
import android.content.pm.PackageManager
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import java.util.UUID

class NotificationService : NotificationListenerService() {

    companion object {
        private const val TAG = "StreamPeNotifService"
        var allowedPackages: Set<String>? = null
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        allowedPackages = AppPrefs(applicationContext).selectedPackages
        AlertLog.init(applicationContext)
        WebSocketManager.init(applicationContext)
        Log.d(TAG, "Listener connected — allowedPackages loaded: ${allowedPackages?.size} entries")
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName
        if (pkg == packageName) return

        val allowed = allowedPackages ?: AppPrefs(applicationContext).selectedPackages
        if (pkg !in allowed) return

        val notif       = sbn.notification
        val extras      = notif.extras

        val title       = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()        ?: ""
        val text        = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()         ?: ""
        val bigText     = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()     ?: text
        val subText     = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()     ?: ""
        val titleBig    = extras.getCharSequence(Notification.EXTRA_TITLE_BIG)?.toString()    ?: title

        if (title.isBlank() && text.isBlank()) return

        val appName: String = try {
            packageManager.getApplicationLabel(
                packageManager.getApplicationInfo(pkg, PackageManager.GET_META_DATA)
            ).toString()
        } catch (e: Exception) { pkg }

        val parsed = PaymentParser.parse(
            title = title,
            text = text,
            bigText = bigText,
            packageName = pkg,
            appName = appName
        )

        // Only payments leave the phone. Everything else (chats, OTPs, promos)
        // is dropped here, whichever app it came from.
        if (parsed == null) {
            Log.d(TAG, "Filtered out non-payment notification from $pkg")
            return
        }

        // The screen reader may already have forwarded this payment.
        if (!ForwardingSafety.claim(pkg, parsed.sender, parsed.amount, ForwardingSafety.PATH_LISTENER, System.currentTimeMillis())) {
            Log.d(TAG, "Skipped $pkg payment already forwarded by the screen reader")
            return
        }

        val isTestApp = ForwardingSafety.isTestApp(pkg, appName)
        val alertId = UUID.randomUUID().toString()

        val payload = ForwardingSafety.buildPayload(
            alertId = alertId,
            source = if (isTestApp) "tester" else "notification",
            simulated = isTestApp,
            packageName = pkg,
            appName = appName,
            parsed = parsed,
            timestamp = sbn.postTime,
            title = title,
            text = text,
            bigText = bigText,
            titleBig = titleBig,
            subText = subText
        )

        AlertLog.add(AlertLog.fromJson(payload))

        Log.d(TAG, "Forwarding [$appName] alertId=$alertId")
        WebSocketManager.send(payload.toString())
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) {}
}
