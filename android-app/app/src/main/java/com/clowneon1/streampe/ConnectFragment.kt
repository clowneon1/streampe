package com.clowneon1.streampe

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.*
import androidx.fragment.app.Fragment
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

class ConnectFragment : Fragment() {

    private lateinit var prefs: AppPrefs
    private var barcodeScanner: GmsBarcodeScanner? = null

    // Unpaired UI Elements
    private lateinit var cardUnpaired: LinearLayout
    private lateinit var btnScanQR: Button

    // Paired UI Elements
    private lateinit var cardPaired: LinearLayout
    private lateinit var tvPairedServerName: TextView
    private lateinit var tvPairedServerId: TextView
    private lateinit var layoutConnectingProgress: LinearLayout
    private lateinit var tvConnectingMessage: TextView
    private lateinit var btnConnectPaired: Button
    private lateinit var btnUnpair: Button

    // 5-second connection timeout handler
    private val connectTimeoutHandler = Handler(Looper.getMainLooper())
    private val connectTimeoutRunnable = Runnable {
        if (isAdded && !WebSocketManager.isConnected()) {
            layoutConnectingProgress.visibility = View.GONE
            btnConnectPaired.isEnabled = true
            btnConnectPaired.text = "Connect to PC"
            val errorMsg = "Unable to connect. Make sure PC server is online, or try re-pairing the device."
            view?.let { StudioToast.show(it, errorMsg, isError = true) }
            WebSocketManager.disconnect()
        }
    }

    private val wsListener = object : WebSocketManager.ConnectionStateListener {
        override fun onConnectionStateChanged(isConnected: Boolean, message: String) {
            activity?.runOnUiThread {
                if (isConnected) {
                    connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
                    (activity as? HomeActivity)?.onConnectedToServer()
                } else if (message.isNotBlank() && !message.contains("Connecting", ignoreCase = true)) {
                    if (layoutConnectingProgress.visibility == View.VISIBLE) {
                        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
                        view?.let { StudioToast.show(it, message, isError = true) }
                    }
                }
                updateUIState(isConnected, message)
            }
        }
    }

    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View {
        return inflater.inflate(R.layout.fragment_connect, container, false)
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        prefs = AppPrefs(requireContext())

        // Initialize Google Code Scanner (zero camera permission dialogs needed)
        val scannerOptions = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
        barcodeScanner = GmsBarcodeScanning.getClient(requireContext(), scannerOptions)

        bindViews(view)
        setupListeners()
        updatePairingCardVisibility()

        if (prefs.isPaired) {
            if (WebSocketManager.isConnected()) {
                updateUIState(true, "Connected")
            } else if (!prefs.isManualDisconnect && prefs.isConnected) {
                connectToPairedServer(isManual = false)
            } else {
                updateUIState(false, "")
            }
        }
    }

    override fun onResume() {
        super.onResume()
        WebSocketManager.addListener(wsListener)
        updatePairingCardVisibility()

        if (prefs.isPaired) {
            if (WebSocketManager.isConnected()) {
                updateUIState(true, "Connected")
            } else if (!prefs.isManualDisconnect && prefs.isConnected) {
                // If not already connecting, initiate auto-connect quietly
                if (!WebSocketManager.isConnecting()) {
                    connectToPairedServer(isManual = false)
                } else {
                    val srvName = prefs.pairedServerName.ifBlank { "StreamPe PC" }
                    updateUIState(false, "Connecting to $srvName…")
                }
            } else {
                updateUIState(false, "")
            }
        } else {
            updateUIState(false, "Unpaired")
        }
    }

    override fun onPause() {
        super.onPause()
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        WebSocketManager.removeListener(wsListener)
    }

    override fun onDestroyView() {
        super.onDestroyView()
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
    }

    private fun bindViews(view: View) {
        cardUnpaired             = view.findViewById(R.id.cardUnpaired)
        btnScanQR                = view.findViewById(R.id.btnScanQR)

        cardPaired               = view.findViewById(R.id.cardPaired)
        tvPairedServerName       = view.findViewById(R.id.tvPairedServerName)
        tvPairedServerId         = view.findViewById(R.id.tvPairedServerId)
        layoutConnectingProgress = view.findViewById(R.id.layoutConnectingProgress)
        tvConnectingMessage      = view.findViewById(R.id.tvConnectingMessage)
        btnConnectPaired         = view.findViewById(R.id.btnConnectPaired)
        btnUnpair                = view.findViewById(R.id.btnUnpair)
    }

    private fun setupListeners() {
        btnScanQR.setOnClickListener {
            startQRScan()
        }

        btnConnectPaired.setOnClickListener {
            connectToPairedServer(isManual = true)
        }

        btnUnpair.setOnClickListener {
            unpairDevice()
        }
    }

    private fun startQRScan() {
        val scanner = barcodeScanner ?: run {
            view?.let { StudioToast.show(it, "Barcode scanner unavailable on this device", isError = true) }
            return
        }

        scanner.startScan()
            .addOnSuccessListener { barcode ->
                val rawValue = barcode.rawValue ?: barcode.displayValue ?: ""
                handleScannedPayload(rawValue)
            }
            .addOnCanceledListener {
                // User cancelled the scan sheet
            }
            .addOnFailureListener { e ->
                view?.let { StudioToast.show(it, "Scan failed: ${e.localizedMessage ?: "Unknown error"}", isError = true) }
            }
    }

    private fun handleScannedPayload(rawText: String) {
        val serverInfo = PairingManager.parseQRCode(rawText)
        if (serverInfo == null) {
            view?.let { StudioToast.show(it, "Invalid StreamPe QR Code", isError = true) }
            return
        }

        // Cancel any pending connection timeout and disconnect any existing session
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        WebSocketManager.disconnect()

        // Save pairing credentials and all candidate endpoints
        PairingManager.savePairing(requireContext(), serverInfo)
        prefs.isManualDisconnect = false

        updatePairingCardVisibility()
        val srvName = serverInfo.serverName.ifBlank { "StreamPe PC" }
        view?.let { StudioToast.show(it, "Paired with $srvName! Connecting…", isSuccess = true) }

        // Start connection attempt with timeout
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        connectTimeoutHandler.postDelayed(connectTimeoutRunnable, 12_000L)
        connectToPairedServer(isManual = false)
    }

    private fun updatePairingCardVisibility() {
        val isPaired = prefs.isPaired

        if (isPaired) {
            cardUnpaired.visibility = View.GONE
            cardPaired.visibility = View.VISIBLE

            tvPairedServerName.text = prefs.pairedServerName.ifBlank { "StreamPe PC Server" }
            tvPairedServerId.text = "ID: ${prefs.pairedServerId.ifBlank { "srv_" + prefs.pairedServerTopic.take(8) }}"
        } else {
            cardUnpaired.visibility = View.VISIBLE
            cardPaired.visibility = View.GONE
        }
    }

    private fun updateUIState(isConnected: Boolean, message: String) {
        if (!isAdded) return

        if (isConnected) {
            layoutConnectingProgress.visibility = View.GONE
            btnConnectPaired.text = "Connected"
            btnConnectPaired.isEnabled = false
        } else {
            if (message.contains("Connecting", ignoreCase = true)) {
                layoutConnectingProgress.visibility = View.VISIBLE
                tvConnectingMessage.text = message
                btnConnectPaired.isEnabled = false
            } else {
                layoutConnectingProgress.visibility = View.GONE
                btnConnectPaired.text = "Connect to PC"
                btnConnectPaired.isEnabled = true
            }
        }
    }

    private fun connectToPairedServer(isManual: Boolean = false) {
        if (!prefs.isPaired) {
            if (isManual) {
                view?.let { StudioToast.show(it, "No paired PC found. Please scan the QR code.", isError = true) }
            }
            return
        }

        val srvName = prefs.pairedServerName.ifBlank { "StreamPe PC" }
        updateUIState(false, "Connecting to $srvName…")

        if (isManual) {
            view?.let { StudioToast.show(it, "Connecting to $srvName…") }
            // Enforce 12-second connection try timeout for manual tap (allowing relay handshake)
            connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
            connectTimeoutHandler.postDelayed(connectTimeoutRunnable, 12_000L)
        }

        prefs.isManualDisconnect = false
        prefs.isConnected = true

        val serviceIntent = Intent(requireContext(), NotificationForwarderService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            requireContext().startForegroundService(serviceIntent)
        } else {
            requireContext().startService(serviceIntent)
        }

        WebSocketManager.connectWithContext(requireContext())
    }

    private fun unpairDevice() {
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        PairingManager.unpair(requireContext())
        WebSocketManager.disconnect()
        updatePairingCardVisibility()
        view?.let { StudioToast.show(it, "Device unpaired") }
    }
}
