/**
 * StreamPe Unified Widget Runtime (widget-runtime.js)
 *
 * Provides a standardized client runtime for all OBS overlays and widgets:
 * - WebSocket connection with automatic backoff reconnection
 * - Live Preview PostMessage protocol with parent dashboard
 * - Canvas fitting and coordinate matrix transform anchoring
 * - Audio unlocking, sound chimes, and Microsoft Edge Neural TTS
 * - CSS custom properties and custom code styling injector
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.WidgetRuntime = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function hexToRgb(hex) {
    if (!hex) return { r: 19, g: 19, b: 21 };
    let c = String(hex).replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return { r: 19, g: 19, b: 21 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  const WidgetRuntime = {
    // ── Configuration & State ───────────────────────────────────────
    config: null,
    widgetKind: 'alert', // 'alert' | 'list' | 'goal' | 'cycling'
    ws: null,
    wsReconnectTimeout: null,
    wsRetryCount: 0,
    isIframePreview: false,
    onRenderCallback: null,
    onSettingsCallback: null,

    // Audio / TTS state
    audioCtxUnlocked: false,
    activeAudio: null,
    activeTTSAudio: null,
    activeTTSTimeout: null,

    // ── Initialization ──────────────────────────────────────────────
    init(options) {
      options = options || {};
      this.widgetKind = options.widgetKind || 'alert';
      this.onRenderCallback = options.onRender || null;
      this.onSettingsCallback = options.onSettings || null;
      this.isIframePreview = window.parent && window.parent !== window;

      console.log(`[WidgetRuntime] Initializing runtime for "${this.widgetKind}" (PreviewMode: ${this.isIframePreview})`);

      this.setupAudioUnlock();
      this.setupPostMessageListener();
      this.loadInitialSettings();
      this.connectWebSocket();
    },

    // ── Settings & CSS Application ──────────────────────────────────
    loadInitialSettings() {
      if (typeof StorageHelper !== 'undefined') {
        this.config = StorageHelper.getDefaultSettings();
      }
      // Fetch active settings from server
      fetch('/api/settings')
        .then(r => r.json())
        .then(data => {
          if (data) {
            this.applySettings(data);
          }
        })
        .catch(e => console.warn('[WidgetRuntime] Initial settings fetch fallback:', e.message));
    },

    applySettings(newSettings) {
      if (!newSettings) return;
      if (typeof StorageHelper !== 'undefined') {
        this.config = StorageHelper.mergeWithDefaults(newSettings);
      } else {
        this.config = newSettings;
      }

      if (this.onSettingsCallback) {
        this.onSettingsCallback(this.config);
      }
    },

    applyLayoutVars(layout) {
      const root = document.documentElement;
      layout = layout || {};
      const posX = layout.positionX !== undefined ? layout.positionX : 50;
      const posY = layout.positionY !== undefined ? layout.positionY : 50;

      root.style.setProperty('--position-x', posX);
      root.style.setProperty('--position-y', posY);
      root.style.setProperty('--anchor-x', layout.anchorX || (posX === 50 ? '-50%' : (posX < 50 ? '0%' : '-100%')));
      root.style.setProperty('--anchor-y', layout.anchorY || (posY === 50 ? '-50%' : (posY < 50 ? '0%' : '-100%')));
      root.style.setProperty('--margin-x', (layout.marginX || 0) + 'px');
      root.style.setProperty('--margin-y', (layout.marginY || 0) + 'px');
      root.style.setProperty('--width', (layout.width || 400) + 'px');
    },

    applyCustomCss(cssText) {
      let customStyleEl = document.getElementById('custom-widget-css');
      if (!customStyleEl) {
        customStyleEl = document.createElement('style');
        customStyleEl.id = 'custom-widget-css';
        document.head.appendChild(customStyleEl);
      }
      customStyleEl.textContent = cssText || '';
    },

    setCustomCodeIsolation(isCustom) {
      const active = Boolean(isCustom);
      const baseStylesheet = document.getElementById('base-widget-stylesheet')
        || document.querySelector('link[rel="stylesheet"][href*="/css/overlay.css"]')
        || document.querySelector('link[rel="stylesheet"][href*="/css/goal.css"]')
        || document.querySelector('link[rel="stylesheet"][href*="/css/list.css"]')
        || document.querySelector('link[rel="stylesheet"][href*="/css/leaderboard.css"]')
        || document.querySelector('link[rel="stylesheet"][href*="/css/recent.css"]')
        || document.querySelector('link[rel="stylesheet"][href*="/css/cycling-widget.css"]');

      if (baseStylesheet) {
        baseStylesheet.disabled = active;
      }
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.toggle('custom-code-active', active);
      }
    },

    // ── PostMessage Live Preview Protocol ───────────────────────────
    setupPostMessageListener() {
      window.addEventListener('message', (event) => {
        if (!event.data || typeof event.data !== 'object') return;
        const msg = event.data;

        if (msg.type === 'SETTINGS_UPDATED' || msg.type === 'config') {
          const cfg = msg.payload || msg.config;
          if (cfg) {
            console.log('[WidgetRuntime] Received live settings update via postMessage');
            this.applySettings(cfg);
          }
        } else if (msg.type === 'TRIGGER_TEST_ALERT') {
          if (this.onRenderCallback && msg.data) {
            console.log('[WidgetRuntime] Received test alert trigger via postMessage:', msg.data);
            this.onRenderCallback(msg.data, true);
          }
        }
      });
    },

    // ── WebSocket Connection & Reconnect ────────────────────────────
    connectWebSocket() {
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }

      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${location.host}/obs`;

      try {
        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          console.log('[WidgetRuntime] WebSocket connected to server');
          this.wsRetryCount = 0;
        };

        this.ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            this.handleIncomingMessage(data);
          } catch (err) {
            console.warn('[WidgetRuntime] WS message parsing error:', err.message);
          }
        };

        this.ws.onclose = () => {
          console.warn('[WidgetRuntime] WebSocket disconnected. Reconnecting...');
          this.scheduleReconnect();
        };

        this.ws.onerror = () => {
          try { this.ws.close(); } catch (_) {}
        };
      } catch (err) {
        console.error('[WidgetRuntime] WebSocket connection error:', err);
        this.scheduleReconnect();
      }
    },

    scheduleReconnect() {
      if (this.wsReconnectTimeout) clearTimeout(this.wsReconnectTimeout);
      this.wsRetryCount++;
      const delay = Math.min(10000, 1000 * Math.pow(1.5, this.wsRetryCount));
      this.wsReconnectTimeout = setTimeout(() => this.connectWebSocket(), delay);
    },

    handleIncomingMessage(msg) {
      if (!msg) return;

      // Filter duplicate test alerts in preview iframe if already triggered locally
      if (this.isIframePreview && msg.simulated) return;

      if (msg.type === 'payment_notification' || msg.type === 'test_alert') {
        if (this.onRenderCallback) {
          this.onRenderCallback(msg, !!msg.simulated);
        }
      } else if (msg.type === 'config_updated') {
        if (msg.config) {
          this.applySettings(msg.config);
        }
      }
    },

    // ── Web Audio & Sound Helpers ───────────────────────────────────
    setupAudioUnlock() {
      const unlock = () => {
        if (this.audioCtxUnlocked) return;
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            if (ctx.state === 'suspended') {
              ctx.resume().catch(() => {});
            }
          }
          this.audioCtxUnlocked = true;
        } catch (_) {}
      };

      ['click', 'keydown', 'touchstart', 'pointerdown'].forEach(evt => {
        window.addEventListener(evt, unlock, { once: true, passive: true });
      });
    },

    playSound(url, volume) {
      if (!url) return;
      try {
        if (this.activeAudio) {
          this.activeAudio.pause();
          this.activeAudio = null;
        }
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, volume !== undefined ? volume : 0.8));
        this.activeAudio = audio;
        audio.play().catch(e => console.warn('[WidgetRuntime] Audio playback error:', e.message));
      } catch (e) {
        console.warn('[WidgetRuntime] Sound player error:', e.message);
      }
    }
  };

  return WidgetRuntime;
});
