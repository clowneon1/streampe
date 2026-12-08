// Phone pairing on the config page: a dialog when a phone asks to connect, and the
// Pairing tab that lists waiting and paired phones. Uses the same /api/pairing routes the
// desktop window used before, so the server rules are unchanged.
(function () {
  'use strict';

  const POLL_MS = 3000;
  const el = id => document.getElementById(id);
  const PR = window.PairingRequests;

  let dismissedKey = '';
  let dialogKey = null;

  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
  }

  // Names and addresses come from the phone, so they are always set as text.
  function row(name, detail, buttons) {
    const item = document.createElement('div');
    item.className = 'phone-row';
    const text = document.createElement('div');
    text.className = 'phone-row-text';
    const nameEl = document.createElement('span');
    nameEl.className = 'phone-row-name';
    nameEl.textContent = name;
    const detailEl = document.createElement('span');
    detailEl.className = 'phone-row-detail';
    detailEl.textContent = detail;
    text.append(nameEl, detailEl);
    item.append(text);
    for (const [label, variant, onClick] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn ${variant}`;
      button.textContent = label;
      button.addEventListener('click', onClick);
      item.append(button);
    }
    return item;
  }

  async function act(action, phoneId, doneMessage) {
    try {
      const res = await fetch(`/api/pairing/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneId })
      });
      const data = await res.json().catch(() => ({}));
      toast(res.ok && data.ok ? doneMessage : (data.error || 'That did not work. Try again.'));
    } catch (_) {
      toast('Could not reach the StreamPe server');
    }
    refresh();
  }

  function allowRow(phone) {
    return row(phone.name, phone.ip ? `Asking from ${phone.ip}` : 'Asking to connect', [
      ['Allow', 'btn-primary', () => act('approve', phone.id, `${phone.name} can now send payments`)],
      ['Deny', 'btn-secondary', () => act('deny', phone.id, `${phone.name} was not allowed`)]
    ]);
  }

  function renderDialog(pending) {
    const modal = el('pairing-request-modal');
    if (!modal) return;
    if (!PR.shouldShowRequests(pending, dismissedKey)) {
      modal.style.display = 'none';
      return;
    }
    const key = PR.requestKey(pending);
    if (dialogKey !== key) {
      el('pairing-request-list').replaceChildren(...pending.map(allowRow));
      dialogKey = key;
    }
    modal.style.display = 'flex';
  }

  function renderTab(data) {
    const pending = Array.isArray(data.pending) ? data.pending : [];
    const phones = Array.isArray(data.phones) ? data.phones : [];

    const waiting = el('pairing-waiting-list');
    if (waiting) {
      waiting.replaceChildren(...pending.map(allowRow));
      el('pairing-waiting-empty').hidden = pending.length > 0;
    }

    const paired = el('pairing-paired-list');
    if (paired) {
      paired.replaceChildren(...phones.map(phone => row(
        phone.name,
        phone.connected ? 'Connected now' : `Last seen ${new Date(phone.lastSeenAt).toLocaleString()}`,
        [['Remove', 'btn-secondary', () => removePhone(phone)]]
      )));
      el('pairing-paired-empty').hidden = phones.length > 0;
    }

    const notice = el('pairing-outdated-notice');
    if (notice) notice.hidden = !PR.outdatedNoticeVisible(data, Date.now());
  }

  async function removePhone(phone) {
    const confirmed = typeof window.confirmDialog === 'function'
      ? await window.confirmDialog({
        title: 'Remove phone',
        message: `${phone.name} will stop sending payments until it is paired again.`,
        confirmText: 'Remove',
        cancelText: 'Keep'
      })
      : true;
    if (confirmed) act('remove', phone.id, `${phone.name} was removed`);
  }

  async function refresh() {
    try {
      const res = await fetch('/api/pairing');
      if (!res.ok) return;
      const data = await res.json();
      const pending = Array.isArray(data.pending) ? data.pending : [];
      renderDialog(pending);
      renderTab(data);
    } catch (_) { }
  }

  function initDialog() {
    const later = () => {
      dismissedKey = dialogKey || '';
      el('pairing-request-modal').style.display = 'none';
    };
    el('pairing-request-later')?.addEventListener('click', later);
    el('pairing-request-close')?.addEventListener('click', later);
  }

  initDialog();
  refresh();
  setInterval(refresh, POLL_MS);
})();
