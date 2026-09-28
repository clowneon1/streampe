/**
 * StreamPe Studio - Reactive Alpine.js Store & State Controller
 *
 * Provides a unified, reactive state store ($store.studio) for the StreamPe
 * configuration dashboard, replacing manual DOM queries and sync loops.
 */
(function (root) {
  'use strict';

  function createStudioStore() {
    return {
      // ── Core State ──────────────────────────────────────────────────
      initialized: false,
      saving: false,
      dirty: false,
      currentProfile: 'default',
      profiles: ['default'],
      activeTab: 'alert', // 'alert' | 'list' | 'goal' | 'cycling' | 'transactions' | 'simulator' | 'settings'
      
      // Normalized Config Object
      config: ConfigSchema.normalizeConfig({}),

      // Template & List selection index / pointers
      activeTemplateIndex: 0,
      activeListIndex: 0,

      // Modals & Sub-Studio state
      codeStudio: {
        open: false,
        targetKind: 'alert', // 'alert' | 'goal' | 'list' | 'cycling'
        activePanel: 'html',  // 'html' | 'css' | 'js'
        previewVisible: true
      },
      voiceStudio: {
        open: false,
        testing: false
      },
      manualPaymentModal: {
        open: false
      },

      // ── Getters / Computed ──────────────────────────────────────────
      get activeTemplate() {
        if (!this.config.alertTemplates || !this.config.alertTemplates.length) {
          this.config.alertTemplates = [ConfigSchema.createTemplate('Default Alert', true)];
        }
        const idx = this.activeTemplateIndex >= 0 && this.activeTemplateIndex < this.config.alertTemplates.length
          ? this.activeTemplateIndex
          : 0;
        return this.config.alertTemplates[idx];
      },

      get activeList() {
        if (!this.config.listConfigs || !this.config.listConfigs.length) {
          return null;
        }
        const idx = this.activeListIndex >= 0 && this.activeListIndex < this.config.listConfigs.length
          ? this.activeListIndex
          : 0;
        return this.config.listConfigs[idx];
      },

      // ── Initialization & Data Loading ───────────────────────────────
      async init() {
        console.log('[StudioStore] Initializing StreamPe Alpine reactive store...');
        try {
          await this.loadProfiles();
          await this.loadActiveConfig();
          this.initialized = true;
          this.broadcastConfig();
        } catch (err) {
          console.error('[StudioStore] Initialization error:', err);
        }
      },

      async loadProfiles() {
        try {
          const res = await fetch('/api/profiles');
          if (res.ok) {
            const data = await res.json();
            this.profiles = Array.isArray(data.profiles) && data.profiles.length ? data.profiles : ['default'];
            this.currentProfile = data.currentProfile || this.profiles[0] || 'default';
          }
        } catch (e) {
          console.warn('[StudioStore] Failed to fetch profiles, fallback to default:', e.message);
        }
      },

      async loadActiveConfig() {
        try {
          const res = await fetch(`/api/settings?profile=${encodeURIComponent(this.currentProfile)}`);
          if (res.ok) {
            const data = await res.json();
            this.config = ConfigSchema.normalizeConfig(data);
            this.syncActiveTemplateIndex();
          }
        } catch (e) {
          console.warn('[StudioStore] Failed to load config from server:', e.message);
        }
      },

      syncActiveTemplateIndex() {
        const tpls = this.config.alertTemplates || [];
        const foundIdx = tpls.findIndex(t => t.id === this.config.activeTemplateId);
        this.activeTemplateIndex = foundIdx !== -1 ? foundIdx : 0;
      },

      // ── Live Preview & Broadcast ────────────────────────────────────
      broadcastConfig() {
        const previewIframe = document.getElementById('preview-iframe');
        if (previewIframe && previewIframe.contentWindow) {
          previewIframe.contentWindow.postMessage({
            type: 'SETTINGS_UPDATED',
            payload: Alpine.raw(this.config)
          }, '*');
          previewIframe.contentWindow.postMessage({
            type: 'config',
            config: Alpine.raw(this.config)
          }, '*');
        }

        const studioIframe = document.getElementById('code-studio-iframe');
        if (studioIframe && studioIframe.contentWindow) {
          studioIframe.contentWindow.postMessage({
            type: 'SETTINGS_UPDATED',
            payload: Alpine.raw(this.config)
          }, '*');
          studioIframe.contentWindow.postMessage({
            type: 'config',
            config: Alpine.raw(this.config)
          }, '*');
        }
      },

      triggerTestAlert(customAmount) {
        const tpl = this.activeTemplate;
        const testData = {
          sender: 'Rahul Kumar',
          amount: customAmount ? `₹${customAmount}` : '₹500',
          sourceApp: 'PhonePe',
          message: 'Awesome stream!',
          timestamp: Date.now(),
          alertTemplateId: tpl ? tpl.id : null,
          simulated: true
        };

        const previewIframe = document.getElementById('preview-iframe');
        if (previewIframe && previewIframe.contentWindow) {
          previewIframe.contentWindow.postMessage({
            type: 'TRIGGER_TEST_ALERT',
            data: testData
          }, '*');
        }

        const studioIframe = document.getElementById('code-studio-iframe');
        if (studioIframe && studioIframe.contentWindow) {
          studioIframe.contentWindow.postMessage({
            type: 'TRIGGER_TEST_ALERT',
            data: testData
          }, '*');
        }
      },

      // ── Persistence & Auto-Save ─────────────────────────────────────
      saveTimeout: null,
      scheduleAutoSave() {
        this.dirty = true;
        this.broadcastConfig();
        if (this.saveTimeout) clearTimeout(this.saveTimeout);
        this.saveTimeout = setTimeout(() => {
          this.saveToServer();
        }, 500);
      },

      async saveToServer() {
        this.saving = true;
        try {
          const payload = Alpine.raw(this.config);
          await fetch(`/api/settings?profile=${encodeURIComponent(this.currentProfile)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          this.dirty = false;
        } catch (e) {
          console.error('[StudioStore] Save error:', e);
        } finally {
          this.saving = false;
        }
      },

      // ── Template Operations ─────────────────────────────────────────
      selectTemplate(id) {
        const idx = this.config.alertTemplates.findIndex(t => t.id === id);
        if (idx !== -1) {
          this.activeTemplateIndex = idx;
          this.config.activeTemplateId = id;
          this.scheduleAutoSave();
        }
      },

      addTemplate(name) {
        const newTpl = ConfigSchema.createTemplate(name || 'New Alert Template', false);
        this.config.alertTemplates.push(newTpl);
        this.activeTemplateIndex = this.config.alertTemplates.length - 1;
        this.config.activeTemplateId = newTpl.id;
        this.scheduleAutoSave();
      },

      duplicateTemplate(idx) {
        const source = this.config.alertTemplates[idx];
        if (!source) return;
        const copy = JSON.parse(JSON.stringify(source));
        copy.id = ConfigSchema.generateId('tpl');
        copy.name = `${source.name} (Copy)`;
        copy.isDefault = false;
        this.config.alertTemplates.splice(idx + 1, 0, copy);
        this.activeTemplateIndex = idx + 1;
        this.config.activeTemplateId = copy.id;
        this.scheduleAutoSave();
      },

      deleteTemplate(idx) {
        if (this.config.alertTemplates.length <= 1) return;
        const deleted = this.config.alertTemplates.splice(idx, 1)[0];
        if (deleted.isDefault && this.config.alertTemplates.length) {
          this.config.alertTemplates[0].isDefault = true;
        }
        this.activeTemplateIndex = Math.max(0, idx - 1);
        this.config.activeTemplateId = this.config.alertTemplates[this.activeTemplateIndex].id;
        this.scheduleAutoSave();
      },

      // ── Profile Operations ──────────────────────────────────────────
      async switchProfile(profileName) {
        if (!profileName || profileName === this.currentProfile) return;
        this.currentProfile = profileName;
        await this.loadActiveConfig();
        this.broadcastConfig();
      },

      async createProfile(name) {
        const cleanName = (name || '').trim();
        if (!cleanName) return;
        try {
          const res = await fetch('/api/profiles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: cleanName })
          });
          if (res.ok) {
            await this.loadProfiles();
            await this.switchProfile(cleanName);
          }
        } catch (e) {
          console.error('[StudioStore] Create profile error:', e);
        }
      },

      async cloneProfile(newName) {
        const cleanName = (newName || '').trim();
        if (!cleanName) return;
        try {
          const res = await fetch(`/api/profiles/${encodeURIComponent(this.currentProfile)}/clone`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: cleanName })
          });
          if (res.ok) {
            await this.loadProfiles();
            await this.switchProfile(cleanName);
          }
        } catch (e) {
          console.error('[StudioStore] Clone profile error:', e);
        }
      },

      async deleteProfile(profileName) {
        if (this.profiles.length <= 1) return;
        const target = profileName || this.currentProfile;
        try {
          const res = await fetch(`/api/profiles/${encodeURIComponent(target)}`, {
            method: 'DELETE'
          });
          if (res.ok) {
            await this.loadProfiles();
            await this.switchProfile(this.profiles[0]);
          }
        } catch (e) {
          console.error('[StudioStore] Delete profile error:', e);
        }
      },

      // ── Position Presets ────────────────────────────────────────────
      applyPositionPreset(presetKey) {
        const anchor = ConfigSchema.POSITION_PRESETS[presetKey] || ConfigSchema.POSITION_PRESETS.center;
        const target = this.activeTemplate ? this.activeTemplate.layout : this.config.widgets.alert.layout;
        if (target) {
          target.positionPreset = presetKey;
          target.positionX = anchor.x;
          target.positionY = anchor.y;
          target.anchorX = anchor.anchorX;
          target.anchorY = anchor.anchorY;
          this.scheduleAutoSave();
        }
      }
    };
  }

  // Register Alpine store on 'alpine:init'
  document.addEventListener('alpine:init', () => {
    const store = createStudioStore();
    Alpine.store('studio', store);
    store.init();
    console.log('[StudioStore] $store.studio registered in Alpine and initialized.');
  });

})(typeof window !== 'undefined' ? window : this);
