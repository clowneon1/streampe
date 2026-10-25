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

    // Status / Error
    private lateinit var tvConnectError: TextView

    // 5-second connection timeout handler
    private val connectTimeoutHandler = Handler(Looper.getMainLooper())
    private val connectTimeoutRunnable = Runnable {
        if (isAdded && !WebSocketManager.isConnected()) {
            layoutConnectingProgress.visibility = View.GONE
            btnConnectPaired.isEnabled = true
            btnConnectPaired.text = "Connect to PC"
            val errorMsg = "Unable to connect. Make sure PC server is online."
            tvConnectError.text = errorMsg
            tvConnectError.setTextColor(Color.parseColor("#FFFFFF"))
            context?.let {
                Toast.makeText(it, errorMsg, Toast.LENGTH_SHORT).show()
            }
            WebSocketManager.disconnect()
        }
    }

    private val wsListener = object : WebSocketManager.ConnectionStateListener {
        override fun onConnectionStateChanged(isConnected: Boolean, message: String) {
            activity?.runOnUiThread {
                if (isConnected) {
                    connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
                    val srvName = prefs.pairedServerName.ifBlank { "StreamPe PC" }
                    Toast.makeText(context, "Connected to $srvName ✓", Toast.LENGTH_SHORT).show()
                    (activity as? HomeActivity)?.onConnectedToServer()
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
                connectToPairedServer()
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
                connectToPairedServer()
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

        tvConnectError           = view.findViewById(R.id.tvConnectError)
    }

    private fun setupListeners() {
        btnScanQR.setOnClickListener {
            startQRScan()
        }

        btnConnectPaired.setOnClickListener {
            connectToPairedServer()
        }

        btnUnpair.setOnClickListener {
            unpairDevice()
        }
    }

    private fun startQRScan() {
        tvConnectError.text = ""
        val scanner = barcodeScanner ?: run {
            tvConnectError.text = "Barcode scanner unavailable on this device."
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
                tvConnectError.text = "Scan failed: ${e.localizedMessage ?: "Unknown error"}"
            }
    }

    private fun handleScannedPayload(rawText: String) {
        val serverInfo = PairingManager.parseQRCode(rawText)
        if (serverInfo == null) {
            tvConnectError.text = "Invalid StreamPe QR code. Please scan the QR code from the PC Connections tab."
            tvConnectError.setTextColor(Color.parseColor("#FFFFFF"))
            Toast.makeText(requireContext(), "Invalid StreamPe QR Code", Toast.LENGTH_SHORT).show()
            return
        }

        // Cancel any pending connection timeout and disconnect any existing session
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        WebSocketManager.disconnect()

        // Save pairing only — user must explicitly tap "Connect to PC" to initiate connection
        PairingManager.savePairing(requireContext(), serverInfo)
        prefs.isManualDisconnect = false
        prefs.isConnected = false

        tvConnectError.text = ""
        updatePairingCardVisibility()
        updateUIState(false, "")
        val srvName = serverInfo.serverName.ifBlank { "StreamPe PC" }
        Toast.makeText(requireContext(), "Paired with $srvName! Tap 'Connect to PC' to connect.", Toast.LENGTH_SHORT).show()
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
            tvConnectError.text = ""
        } else {
            if (message.contains("Connecting", ignoreCase = true)) {
                layoutConnectingProgress.visibility = View.VISIBLE
                tvConnectingMessage.text = message
                btnConnectPaired.isEnabled = false
            } else {
                layoutConnectingProgress.visibility = View.GONE
                btnConnectPaired.text = "Connect to PC"
                btnConnectPaired.isEnabled = true
                if (message.isNotBlank() && message != "Offline" && message != "Disconnected") {
                    tvConnectError.text = message
                    tvConnectError.setTextColor(Color.parseColor("#FFFFFF"))
                }
            }
        }
    }

    private fun connectToPairedServer() {
        if (!prefs.isPaired) {
            tvConnectError.text = "No paired PC found. Please scan the QR code."
            tvConnectError.setTextColor(Color.parseColor("#FFFFFF"))
            return
        }

        val srvName = prefs.pairedServerName.ifBlank { "StreamPe PC" }
        updateUIState(false, "Connecting to $srvName…")
        Toast.makeText(context, "Connecting to $srvName…", Toast.LENGTH_SHORT).show()

        prefs.isManualDisconnect = false
        prefs.isConnected = true

        // Enforce 5-second connection try timeout
        connectTimeoutHandler.removeCallbacks(connectTimeoutRunnable)
        connectTimeoutHandler.postDelayed(connectTimeoutRunnable, 5_000L)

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
        tvConnectError.text = "Device unpaired"
        tvConnectError.setTextColor(Color.parseColor("#71717a"))
        Toast.makeText(context, "Device unpaired", Toast.LENGTH_SHORT).show()
    }
}
