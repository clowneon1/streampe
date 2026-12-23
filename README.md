# 💸 StreamPe

A free, open-source, ultra-fast, and self-hosted solution to display real-time mobile payment alerts, donation goal bars, top supporter leaderboards, recent donation history, and auto-cycling widgets directly on your **OBS Studio** or **Streamlabs** live stream.

---

## 📸 Previews & Screenshots

### 💻 Desktop Client & Web Control Panel

| 📊 Earning Overview & Analytics | 🎛️ Live Alert Customizer & OBS Preview |
| :---: | :---: |
| <img src="readme-assets/earning-overview-dashboard.png" width="420" alt="StreamPe Earning Overview" /> | <img src="readme-assets/live-alert-customizer.png" width="420" alt="Live Alert Customizer" /> |
| *Interactive earnings dashboard with income charts & payment breakdowns* | *Real-time alert customizer with live transparent OBS overlay grid* |

| 💻 Fullscreen Code Studio & Live Sandbox | 🎯 Payment Goal Bar Widget |
| :---: | :---: |
| <img src="readme-assets/code-studio.png" width="420" alt="Fullscreen Code Studio" /> | <img src="readme-assets/payment-goal-bar.png" width="420" alt="Payment Goal Bar" /> |
| *Code editor with real-time HTML/CSS preview sandbox* | *Configurable donation goal track, fill colors, and progress overflow* |

| 🏆 Unified List Widget System | 🔄 Auto-Cycling Info Widget |
| :---: | :---: |
| <img src="readme-assets/unified-list-widget.png" width="420" alt="Top Supporters & Recent List" /> | <img src="readme-assets/auto-cycling-widget.png" width="420" alt="Auto Cycling Widget" /> |
| *Modular list widget system for Top Supporters and Recent Donations* | *Rotational info widget cycling through custom cards & recent alerts* |

| 🎙️ Voice Studio | 📋 Phone Setup |
| :---: | :---: |
| <img src="readme-assets/voice-studio.png" width="420" alt="Voice Studio" /> | <img src="readme-assets/mobile-permission-step2.png" width="200" alt="Phone Setup Step 2" /> |
| *Ten offline Hindi and English voices, with a preview of what the voice will say* | *Keep the phone app running while the screen is off* |

| ⚡ Native Tauri v2 Desktop Client | 🎛️ Settings, Password & Storage Root |
| :---: | :---: |
| <img src="readme-assets/native-desktop-app.png" width="340" alt="Native Desktop Client" /> | <img src="readme-assets/native-system-tray.png" width="340" alt="Desktop Settings Tab" /> |
| *Home tab: live server status, connected phone & overlays, 1-click URL copy* | *Settings tab: start on boot, optional password & custom storage root* |

### 📱 Android Companion App Features

| 📡 Server Auto-Discovery (mDNS) | 📋 3-Slide Permission Setup | 🎯 App Selector |
| :---: | :---: | :---: |
| <img src="readme-assets/mobile-server-discovery.png" width="240" alt="Server Auto Discovery" /> | <img src="readme-assets/mobile-permission-setup.png" width="240" alt="Permission Setup" /> | <img src="readme-assets/mobile-app-selector.png" width="240" alt="App Selector" /> |
| *Finds the PC on your Wi-Fi, or type its address* | *Three short steps; only the first is required* | *Choose PhonePe and Amazon Pay. Google Pay is coming soon* |

| 🔔 Notification Tester & Presets | 📜 Alert History & Retrigger Log |
| :---: | :---: |
| <img src="readme-assets/mobile-notification-tester.png" width="240" alt="Notification Tester" /> | <img src="readme-assets/mobile-alert-history.png" width="240" alt="Alert History Log" /> |
| *Test payment alerts for PhonePe and Amazon Pay* | *Permanent local log of received alerts with 1-click retriggering* |

---

## 📌 Key Highlights & Features

### ⚡ Ultra-Lightweight Desktop Client (Tauri v2 + Bun)
- **Small Native Window**: Built with **Tauri v2** and **Bun**, without bundling a browser.
- **Zero-Install Portable ZIP (`.zip`)**: Extract it to any folder and run it. Nothing to install.
- **System Tray Integration**: Minimizes cleanly to the taskbar system tray so your server stays running invisibly in the background.
- **Start Minimized & Start on Boot**: Option to launch silently into the system tray or on Windows startup automatically.
- **One-Click Control Panel**: Launch the full web control panel in your default web browser at `http://127.0.0.1:2907/config`.

### 🎨 Fully Customizable Overlays & Live Preview
- **Live Transparent Grid Preview**: Real-time live preview iframe with transparent checkerboard background.
- **Dynamic Background & Backdrop Blur**: Adjust background opacity from 0% to 100% with automatic backdrop blur scaling (blurs to 0px at 0% opacity to reveal crisp transparency).
- **Customizable Borders**: Adjustable border width (px) and border color for all widgets (set border width to `0` to turn off borders completely).
- **Lucide Icon Picker**: Access 60+ vector icons for Cycling Widgets and custom overlay templates.
- **Cycling Widget**: Automatically cycles between Recent Donation & Top Supporter with configurable In/Out animation effects and duration timings.
- **Fullscreen Code Studio**: Live HTML/CSS sandbox with Handlebars templating and real-time preview (see **[Overlay Template Variables Guide](VARIABLES.md)**).

### 🎙️ Spoken Alerts That Work Offline
- **Ten Built-in Voices**: Read alerts aloud in Hindi or English. Hinglish text and names are converted to Hindi script so they sound natural.
- **One Download, Then No Internet**: Choose **Download voice engine** in the voice studio once (133 MB). You can remove it there too.
- **Free, No Account or Key**: The voices run on your PC. Until you download them, your computer's own voice reads the alerts.

### 🔒 100% Private & Safe (Local Network Only)
- **Runs Completely Local**: Operates entirely within your local network (`http://<YOUR-PC-IP>:2907`).
- **No External Cloud Servers**: Zero third-party payment gateways, intermediate cloud servers, or subscription fees.
- **Optional Password**: Set one in the StreamPe window under **Settings**. Phones and browsers on other devices then ask for it once. Without one, any device on your network can connect.
- **Connected Phones**: The **Phones** tab lists connected phones and lets you remove one. If a password is set, a removed phone must enter it again.
- **Data Security**: Your payment amounts, bank notifications, and financial details stay 100% private and secure on your own devices.

---

## 📱 Supported Payment Apps

> [!TIP]
> - **PhonePe (recommended)**: Needs only Notification Access. Shows the donor name and amount. PhonePe notifications do not include the donor's message.
> - **Amazon Pay**: Supported. May also need the Accessibility permission if Android hides the amount.
> - **Google Pay**: Coming soon. It is switched off in the phone app for now.

### 🔒 Android Permissions & Security Explained

| Permission | Required For | Security & Privacy Note |
| :--- | :--- | :--- |
| **`android.permission.INTERNET`** | **Local Network Communication** | Required by Android OS to open WebSocket TCP connections to your PC (`ws://<YOUR-PC-IP>:2907`). **Zero data is sent to external internet/cloud servers.** |
| **`BIND_NOTIFICATION_LISTENER_SERVICE`** | **Payment Notification Reader** | Allows the companion app to detect incoming payment notifications (PhonePe, Amazon Pay). |
| **`FOREGROUND_SERVICE`** | **Background Stream Connection** | Keeps the local WebSocket connection active in the background while streaming. |
| **`RECEIVE_BOOT_COMPLETED`** | **Auto Start on Boot** | Automatically restarts the local background service when your Android phone reboots. |
| **`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`** | **Uninterrupted Alert Service** | Prevents Android OS battery saver from putting the background connection to sleep during long streams. |

---

## ⬇️ How to Install & Use (Streamer Setup)

### 1. Download Pre-Built Release
- Visit the official [GitHub Releases Page](https://github.com/clowneon1/streampe/releases).
- Download the latest **`StreamPe-v<version>-Portable.zip`** (Zero-install portable archive).
- Extract the ZIP file to any folder on your PC.

### 2. Launch the Application
- Run **`StreamPe.exe`**.
- **Run as Administrator**: If network discovery isn't working, right-click the app and select **Run as Administrator**.
- **Firewall Permission**: When Windows Security Alert appears, check **both Private and Public networks** and click **Allow Access**.
- The app starts on **port 2907** by default.
- Click **Open Control Panel** to open the full dashboard in Chrome/Edge/Brave.

### 3. Connect Your Android Phone
- Install the companion **Android App APK** on your phone.
- Enter your PC's **Connection URL** displayed in the desktop app (e.g., `http://192.168.1.5:2907`).
- If you set a password in StreamPe, enter it once when the phone asks.
- Grant **Notification Access** when prompted.

### 4. Add Overlays in OBS Studio
In OBS Studio, click **+ (Add Source)** ➔ **Browser**:

| Overlay Type | URL | Recommended Size |
| :--- | :--- | :--- |
| 📡 **Payment Alert Widget** | `http://<YOUR-PC-IP>:2907/overlay/alerts` | `800 x 600` |
| 🎯 **Payment Goal Bar** | `http://<YOUR-PC-IP>:2907/overlay/goal` | `800 x 120` |
| 🏆 **Top Leaderboard** | `http://<YOUR-PC-IP>:2907/overlay/list?id=top-supporters` | `400 x 600` |
| 📜 **Recent Donations List** | `http://<YOUR-PC-IP>:2907/overlay/list?id=recent-donations` | `400 x 600` |
| 🔄 **Cycling Widget** | `http://<YOUR-PC-IP>:2907/overlay/cycling-widget` | `400 x 140` |

---

## 🐛 Report Issues, FAQ & Feedback

Check our **[Frequently Asked Questions (FAQ) & Troubleshooting Guide](FAQ.md)** for step-by-step help with Android Play Protect, Android 13+ Restricted Settings, battery optimization, and network setup!

- ❓ **FAQ & Troubleshooting**: [Read FAQ.md](FAQ.md)
- 🎛️ **Overlay Template Variables**: [Read VARIABLES.md](VARIABLES.md)
- 🐛 **Report a Bug**: [Submit an Issue on GitHub](https://github.com/clowneon1/streampe/issues)
- 💡 **Feature Requests**: [Propose a Feature](https://github.com/clowneon1/streampe/issues/new?title=[Feature]+Your+Feature+Idea)
- 💬 **Discord Support**: Join our [Discord Community Server](https://partially-practical.codepenguin.in/) for live setup assistance.

---

## 🛠️ How to Build from Source (Developer Guide)

```bash
git clone https://github.com/clowneon1/streampe.git
cd streampe/pc-server
npm install
```

### Development Server:
```bash
# Start local Node.js server (with auto-reload)
npm run dev
```

### Run Tauri Desktop Client in Dev Mode:
```bash
npm run app:dev
```

### Build Final Portable Release ZIP:
```bash
npm run app:dist
```
*Outputs `StreamPe-v<version>-Portable.zip` into `dist/`.*

---

## 📄 License & Credits
Developed with ❤️ by [clowneon1](https://github.com/clowneon1).  
Distributed under the [MIT License](LICENSE). ⭐ If you like this project, please give it a star on GitHub!

