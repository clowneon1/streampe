document.addEventListener('DOMContentLoaded', () => {
  let configUrl = '/config';

  function showToast(msg) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2200);
  }

  // 0. Tabs: Home (status, connection, shortcuts) and Settings
  function showTab(name) {
    ['home', 'settings'].forEach((tab) => {
      const isActive = tab === name;
      const panel = document.getElementById(`tab-${tab}`);
      const button = document.getElementById(`tab-btn-${tab}`);
      if (panel) panel.hidden = !isActive;
      if (button) {
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-selected', String(isActive));
      }
    });
  }

  function initTabs() {
    ['home', 'settings'].forEach((tab) => {
      const button = document.getElementById(`tab-btn-${tab}`);
      if (button) button.addEventListener('click', () => showTab(tab));
    });
    showTab('home');
  }

  // Home tab: is the phone app connected, and how many overlays are open in OBS
  function showLiveStatus(info) {
    const phones = Number(info.androidClientsCount) || 0;
    const overlays = Number(info.obsClientsCount) || 0;
    const set = (tileId, textId, isOn, text) => {
      const tile = document.getElementById(tileId);
      const label = document.getElementById(textId);
      if (tile) tile.classList.toggle('on', isOn);
      if (label) label.textContent = text;
    };
    set('tile-phone', 'status-phone', phones > 0, phones > 0 ? 'Connected' : 'Not connected');
    set('tile-obs', 'status-obs', overlays > 0, overlays > 0 ? `${overlays} open` : 'None open');
  }

  // 1. Fetch Network Info / Connection URL
  async function fetchNetworkInfo() {
    try {
      const res = await fetch('/api/network-info');
      const data = await res.json();
      const input = document.getElementById('input-connection-url');
      const statusText = document.getElementById('status-text');
      if (data.mobileAppUrl) { if (input) input.value = data.mobileAppUrl; }
      if (statusText && data.port) { statusText.textContent = `Server Active (Port ${data.port})`; }
      if (data.configUrl) { configUrl = data.configUrl; }
      showLiveStatus(data);
    } catch (e) {
      console.warn('[App] Could not fetch network info:', e.message);
    }
  }

  // 2. Copy Connection URL Button
  const copyBtn = document.getElementById('btn-copy-url');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      const input = document.getElementById('input-connection-url');
      if (input && input.value) {
        navigator.clipboard.writeText(input.value)
          .then(() => showToast('Copied Connection URL!'))
          .catch(() => showToast('Copied URL!'));
      }
    });
  }

  // 3. Sync Startup Checkbox with Server & Registry
  async function initStartupCheckbox() {
    const chk = document.getElementById('chk-start-startup');
    if (!chk) return;
    try {
      const res = await fetch('/api/system/startup');
      const data = await res.json();
      chk.checked = !!data.enabled;
    } catch (e) {
      console.warn('[App] Could not fetch startup status:', e.message);
    }
    chk.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      try {
        const res = await fetch('/api/system/startup', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled })
        });
        const data = await res.json();
        if (data.ok) { showToast(enabled ? 'Start on Boot Enabled' : 'Start on Boot Disabled'); }
        else { chk.checked = !enabled; showToast('Failed to update boot setting'); }
      } catch (err) { chk.checked = !enabled; showToast('Failed to update boot setting'); }
    });
  }

  // 4. Start Minimized Setting
  async function initStartMinimizedCheckbox() {
    const chk = document.getElementById('chk-start-minimized');
    if (!chk) return;
    try {
      const res = await fetch('/api/system/start-minimized');
      const data = await res.json();
      chk.checked = !!data.enabled;
    } catch (e) {
      console.warn('[App] Could not fetch start-minimized status:', e.message);
    }
    chk.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      try {
        const res = await fetch('/api/system/start-minimized', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled })
        });
        const data = await res.json();
        if (data.ok) { showToast(enabled ? 'Start Minimized Enabled' : 'Start Minimized Disabled'); }
        else { chk.checked = !enabled; showToast('Failed to update setting'); }
      } catch (err) { chk.checked = !enabled; showToast('Failed to update setting'); }
    });
  }

  // 5. Open Control Panel in Default Browser Button
  const openBtn = document.getElementById('btn-open-control-panel');
  if (openBtn) {
    openBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/system/open-browser', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: configUrl })
        });
      } catch (e) { window.open(configUrl, '_blank'); }
    });
  }

  // 6. Storage Root Directory Setting
  async function initStoragePathSettings() {
    const display   = document.getElementById('display-path-root');
    const browseBtn = document.getElementById('btn-browse-root');
    const resetBtn  = document.getElementById('btn-reset-paths');
    const hint      = document.getElementById('storage-hint');
    if (!display) return;

    let selectedRoot    = '';
    let defaultResolved = { storageRootDir: '', logsDir: '', dataDir: '', configDir: '' };

    function joinPath(root, sub) {
      if (!root) return '';
      const sep = root.includes('/') ? '/' : '\\';
      return root.replace(/[/\\]+$/, '') + sep + sub;
    }

    function applyRoot(root, resolved) {
      selectedRoot = root;
      const rootDisplay = root || (resolved && resolved.storageRootDir) || defaultResolved.storageRootDir || '';
      display.textContent = rootDisplay || 'Default (application folder)';
      display.title = rootDisplay;

      const paths = resolved || (root
        ? { logsDir: joinPath(root, 'logs'), dataDir: joinPath(root, 'data'), configDir: joinPath(root, 'config') }
        : defaultResolved);

      const lb = document.getElementById('btn-open-logs');
      const db = document.getElementById('btn-open-data');
      const cb = document.getElementById('btn-open-config');
      if (lb) { lb.dataset.path = paths.logsDir;   lb.title = paths.logsDir   || ''; }
      if (db) { db.dataset.path = paths.dataDir;   db.title = paths.dataDir   || ''; }
      if (cb) { cb.dataset.path = paths.configDir; cb.title = paths.configDir || ''; }
    }

    async function savePaths(root) {
      try {
        const chkCopy = document.getElementById('chk-copy-data');
        const shouldCopy = chkCopy ? chkCopy.checked : false;
        const res  = await fetch('/api/system/paths', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storageRootDir: root, copyCurrentData: shouldCopy })
        });
        const data = await res.json();
        if (data.ok) {
          defaultResolved = data.resolved || defaultResolved;
          if (hint) hint.style.display = 'block';
          showToast(shouldCopy ? 'Saved & Data Copied' : 'Saved');
        } else { showToast('Failed to save path'); }
      } catch (e) { showToast('Error saving path'); }
    }

    async function loadPaths() {
      try {
        const res  = await fetch('/api/system/paths');
        const data = await res.json();
        if (data.ok) {
          defaultResolved = data.resolved || defaultResolved;
          applyRoot(data.paths.storageRootDir || '', data.resolved);
        }
      } catch (e) { console.warn('[App] Could not load storage paths:', e.message); }
    }

    if (browseBtn) {
      browseBtn.addEventListener('click', async () => {
        browseBtn.disabled = true;
        browseBtn.textContent = '…';
        try {
          const res  = await fetch('/api/system/pick-folder', { method: 'POST' });
          const data = await res.json();
          if (data.ok && data.path) {
            applyRoot(data.path, null);
            await savePaths(data.path);
          }
        } catch (e) { showToast('Could not open folder picker'); }
        finally {
          browseBtn.disabled = false;
          browseBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg> Browse`;
        }
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        applyRoot('', defaultResolved);
        await savePaths('');
      });
    }

    loadPaths();
  }

  // 7. Folder shortcut buttons (Logs / Data / Config) — open in Explorer
  function initFolderShortcuts() {
    ['btn-open-logs', 'btn-open-data', 'btn-open-config'].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('mouseenter', () => {
        btn.style.borderColor = 'var(--accent)';
        btn.style.color       = 'var(--accent)';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.color       = 'var(--text-muted)';
      });
      btn.addEventListener('click', () => {
        const fp = btn.dataset.path;
        if (fp) {
          fetch('/api/system/open-explorer', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folderPath: fp })
          });
        } else {
          showToast('Path not loaded yet');
        }
      });
    });
  }

  // 7. Optional Dashboard Password
  function initDashboardPassword() {
    const status    = document.getElementById('password-status');
    const input     = document.getElementById('input-admin-password');
    const setBtn    = document.getElementById('btn-set-password');
    const removeBtn = document.getElementById('btn-remove-password');
    if (!status || !input || !setBtn || !removeBtn) return;

    function render(enabled) {
      status.textContent = enabled
        ? 'On. Other devices must sign in to open the dashboard'
        : 'Off. Any device on your network can open the dashboard';
      setBtn.textContent = enabled ? 'Change' : 'Set';
      removeBtn.style.display = enabled ? '' : 'none';
    }

    async function save(password) {
      try {
        const res = await fetch('/api/auth/password', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password })
        });
        const data = await res.json();
        if (!data.ok) { showToast(data.error || 'Failed to update password'); return; }
        input.value = '';
        render(data.passwordEnabled);
        showToast(data.passwordEnabled ? 'Dashboard password set' : 'Dashboard password turned off');
      } catch (err) { showToast('Failed to update password'); }
    }

    setBtn.addEventListener('click', () => {
      if (input.value.length < 8) { showToast('Use at least 8 characters'); return; }
      save(input.value);
    });
    removeBtn.addEventListener('click', () => save(''));

    fetch('/api/auth/status').then(r => r.json()).then(d => render(!!d.passwordEnabled))
      .catch(() => { status.textContent = 'Could not load password status'; });
  }

  // Phone pairing: allow or deny a waiting phone, list and remove paired ones
  function phoneRow(name, detail, buttons) {
    const row = document.createElement('div');
    row.className = 'phone-row';
    const text = document.createElement('div');
    text.className = 'phone-row-text';
    const nameEl = document.createElement('span');
    nameEl.className = 'phone-row-name';
    nameEl.textContent = name;
    const detailEl = document.createElement('span');
    detailEl.className = 'phone-row-detail';
    detailEl.textContent = detail;
    text.append(nameEl, detailEl);
    row.append(text);
    for (const [label, onClick] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-copy';
      button.textContent = label;
      button.addEventListener('click', onClick);
      row.append(button);
    }
    return row;
  }

  async function pairingAction(action, phoneId, doneMessage) {
    try {
      const res = await fetch(`/api/pairing/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneId })
      });
      const data = await res.json().catch(() => ({}));
      showToast(res.ok && data.ok ? doneMessage : (data.error || 'That did not work. Try again.'));
    } catch (_) {
      showToast('Could not reach the StreamPe server');
    }
    fetchPairing();
  }

  function showPairing(data) {
    const requestsCard = document.getElementById('pairing-requests-card');
    const requestsList = document.getElementById('pairing-requests-list');
    const pairedList = document.getElementById('paired-phones-list');
    const pairedEmpty = document.getElementById('paired-phones-empty');
    const outdatedCard = document.getElementById('outdated-phone-card');
    if (!requestsCard || !requestsList || !pairedList) return;

    const pending = Array.isArray(data.pending) ? data.pending : [];
    requestsList.replaceChildren(...pending.map(phone => phoneRow(
      phone.name,
      phone.ip ? `Asking from ${phone.ip}` : 'Asking to connect',
      [
        ['Allow', () => pairingAction('approve', phone.id, `${phone.name} can now send payments`)],
        ['Deny', () => pairingAction('deny', phone.id, `${phone.name} was not allowed`)]
      ]
    )));
    requestsCard.hidden = pending.length === 0;

    const phones = Array.isArray(data.phones) ? data.phones : [];
    pairedList.replaceChildren(...phones.map(phone => phoneRow(
      phone.name,
      phone.connected ? 'Connected now' : `Last seen ${new Date(phone.lastSeenAt).toLocaleString()}`,
      [['Remove', () => pairingAction('remove', phone.id, `${phone.name} was removed`)]]
    )));
    if (pairedEmpty) pairedEmpty.hidden = phones.length > 0;

    // Show the update notice for ten minutes after an old phone app tried to connect.
    if (outdatedCard) outdatedCard.hidden = !(data.outdatedPhoneSeenAt && Date.now() - data.outdatedPhoneSeenAt < 10 * 60 * 1000);
  }

  async function fetchPairing() {
    try {
      const res = await fetch('/api/pairing');
      if (res.ok) showPairing(await res.json());
    } catch (_) { }
  }

  // Boot
  initTabs();
  fetchNetworkInfo();
  setInterval(fetchNetworkInfo, 5000);
  fetchPairing();
  setInterval(fetchPairing, 3000);
  initDashboardPassword();
  initStartupCheckbox();
  initStartMinimizedCheckbox();
  initStoragePathSettings();
  initFolderShortcuts();
});
