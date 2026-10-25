package com.clowneon1.streampe

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.fragment.app.Fragment

class HomeActivity : AppCompatActivity() {

    private lateinit var prefs: AppPrefs

    // Header Views
    private lateinit var dotStatus: View
    private lateinit var tvHeaderSubtitle: TextView
    private lateinit var btnHeaderDisconnect: Button
    private lateinit var btnHeaderInfo: Button

    // Bottom Navigation Bar (3 Tabs: Retrigger, Apps, Test)
    private lateinit var layoutBottomNav: LinearLayout
    private lateinit var btnNavLogs: Button
    private lateinit var btnNavApps: Button
    private lateinit var btnNavTest: Button

    private var activeStreamTab = 0 // 0 = Retrigger (Logs), 1 = Apps, 2 = Test

    private val wsListener = object : WebSocketManager.ConnectionStateListener {
        override fun onConnectionStateChanged(isConnected: Boolean, message: String) {
            runOnUiThread {
                syncConnectionUI(isConnected)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES)
        setTheme(R.style.Theme_StreamPe)
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)

        prefs = AppPrefs(this)
        AlertLog.init(this)

        requestPostNotificationsPermission()
        bindViews()
        setupListeners()

        val isAlreadyConnected = WebSocketManager.isConnected()
        if (isAlreadyConnected) {
            syncConnectionUI(true)
            switchStreamTab(0)
        } else if (prefs.isPaired && prefs.isConnected && !prefs.isManualDisconnect) {
            autoReconnect()
            showConnectScreen()
        } else {
            showConnectScreen()
        }
    }

    override fun onResume() {
        super.onResume()
        WebSocketManager.addListener(wsListener)
        syncConnectionUI(WebSocketManager.isConnected())
    }

    override fun onPause() {
        super.onPause()
        WebSocketManager.removeListener(wsListener)
    }

    private fun requestPostNotificationsPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }

    private fun bindViews() {
        dotStatus           = findViewById(R.id.dotStatus)
        tvHeaderSubtitle    = findViewById(R.id.tvHeaderSubtitle)
        btnHeaderDisconnect = findViewById(R.id.btnHeaderDisconnect)
        btnHeaderInfo       = findViewById(R.id.btnHeaderInfo)

        layoutBottomNav     = findViewById(R.id.layoutBottomNav)
        btnNavLogs          = findViewById(R.id.btnNavLogs)
        btnNavApps          = findViewById(R.id.btnNavApps)
        btnNavTest          = findViewById(R.id.btnNavTest)
    }

    private fun setupListeners() {
        btnNavLogs.setOnClickListener { switchStreamTab(0) }
        btnNavApps.setOnClickListener { switchStreamTab(1) }
        btnNavTest.setOnClickListener { switchStreamTab(2) }

        btnHeaderDisconnect.setOnClickListener {
            disconnectFromServer()
        }

        btnHeaderInfo.setOnClickListener {
            startActivity(Intent(this, AboutActivity::class.java))
        }
    }

    fun onConnectedToServer() {
        val currentFrag = supportFragmentManager.findFragmentById(R.id.containerContent)
        val alreadyInConnectedView = currentFrag !is ConnectFragment && currentFrag != null && layoutBottomNav.visibility == View.VISIBLE
        if (!alreadyInConnectedView) {
            val srvName = prefs.pairedServerName.ifBlank { "StreamPe PC" }
            syncConnectionUI(true)
            switchStreamTab(0)
            StudioToast.show(this, "Connected to $srvName", isSuccess = true)
        }
    }

    fun syncConnectionUI(isConnected: Boolean) {
        val cleanHost = prefs.serverUrl.replace("http://", "").replace("https://", "")
        val title = prefs.pairedServerName.ifBlank { if (cleanHost.isNotBlank()) cleanHost else "StreamPe PC" }

        if (isConnected) {
            dotStatus.backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#00F593"))
            tvHeaderSubtitle.text = title
            tvHeaderSubtitle.setTextColor(Color.parseColor("#00F593"))
            btnHeaderDisconnect.visibility = View.VISIBLE
            layoutBottomNav.visibility = View.VISIBLE

            val currentFrag = supportFragmentManager.findFragmentById(R.id.containerContent)
            if (currentFrag is ConnectFragment || currentFrag == null) {
                switchStreamTab(activeStreamTab)
            }
        } else {
            btnHeaderDisconnect.visibility = View.GONE
            layoutBottomNav.visibility = View.GONE

            if (prefs.isPaired) {
                dotStatus.backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#71717a"))
                tvHeaderSubtitle.text = "Not Connected"
                tvHeaderSubtitle.setTextColor(Color.parseColor("#71717a"))
            } else {
                dotStatus.backgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#71717a"))
                tvHeaderSubtitle.text = "Unpaired"
                tvHeaderSubtitle.setTextColor(Color.parseColor("#71717a"))
            }

            val currentFrag = supportFragmentManager.findFragmentById(R.id.containerContent)
            if (currentFrag !is ConnectFragment) {
                showConnectScreen()
            }
        }
    }

    private fun showConnectScreen() {
        supportFragmentManager.beginTransaction()
            .replace(R.id.containerContent, ConnectFragment())
            .commitAllowingStateLoss()
    }

    private fun switchStreamTab(index: Int) {
        activeStreamTab = index
        val targetFragment: Fragment = when (index) {
            0 -> RecentAlertsFragment()
            1 -> AppSelectorFragment()
            else -> TestAlertFragment()
        }

        supportFragmentManager.beginTransaction()
            .replace(R.id.containerContent, targetFragment)
            .commitAllowingStateLoss()

        val activeBg     = ContextCompat.getColor(this, R.color.accent)
        val inactiveBg   = ContextCompat.getColor(this, R.color.surface2)
        val activeText   = Color.WHITE
        val inactiveText = ContextCompat.getColor(this, R.color.textMuted)

        btnNavLogs.setBackgroundColor(if (index == 0) activeBg else inactiveBg)
        btnNavLogs.setTextColor(if (index == 0) activeText else inactiveText)

        btnNavApps.setBackgroundColor(if (index == 1) activeBg else inactiveBg)
        btnNavApps.setTextColor(if (index == 1) activeText else inactiveText)

        btnNavTest.setBackgroundColor(if (index == 2) activeBg else inactiveBg)
        btnNavTest.setTextColor(if (index == 2) activeText else inactiveText)
    }

    private fun disconnectFromServer() {
        prefs.isManualDisconnect = true
        prefs.isConnected = false
        WebSocketManager.disconnect()
        stopService(Intent(this, NotificationForwarderService::class.java))
        syncConnectionUI(false)
        showConnectScreen()
        findViewById<View>(android.R.id.content)?.let {
            StudioToast.show(it, "Disconnected from server")
        }
    }

    private fun autoReconnect() {
        if (!prefs.isPaired) return
        WebSocketManager.connectWithContext(this)

        val serviceIntent = Intent(this, NotificationForwarderService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent)
        } else {
            startService(serviceIntent)
        }
    }
}
