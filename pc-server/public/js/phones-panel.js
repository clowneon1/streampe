// The Phones tab on the config page: the phones connected now, each with Remove.
(function () {
  'use strict';

  const POLL_MS = 3000;
  const el = id => document.getElementById(id);
  const view = window.PhonesView;

  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
  }

  // Names and addresses come from the phone, so they are always set as text.
  function row(phone, passwordEnabled) {
    const item = document.createElement('div');
    item.className = 'phone-row';
    const text = document.createElement('div');
    text.className = 'phone-row-text';
    const name = document.createElement('span');
    name.className = 'phone-row-name';
    name.textContent = phone.name;
    const detail = document.createElement('span');
    detail.className = 'phone-row-detail';
    detail.textContent = phone.outdated ? `${phone.ip}, older StreamPe app` : phone.ip;
    text.append(name, detail);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.textContent = 'Remove';
    button.addEventListener('click', () => removePhone(phone, passwordEnabled));
    item.append(text, button);
    return item;
  }

  async function removePhone(phone, passwordEnabled) {
    const confirmed = await window.confirmDialog({
      title: 'Remove phone',
      message: view.removeMessage(phone, passwordEnabled),
      confirmText: 'Remove',
      cancelText: 'Keep'
    });
    if (!confirmed) return;
    try {
      const res = await fetch('/api/phones/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneId: phone.id })
      });
      const data = await res.json().catch(() => ({}));
      toast(res.ok && data.ok ? `${phone.name} was removed` : (data.error || 'That did not work. Try again.'));
    } catch (_) {
      toast('Could not reach the StreamPe server');
    }
    refresh();
  }

  let shown = '';
  function render(data) {
    el('phones-outdated-notice').hidden = !view.outdatedNoticeVisible(data, Date.now());
    el('phones-open-note').hidden = data.passwordEnabled;
    const phones = Array.isArray(data.phones) ? data.phones : [];
    // Rebuilding unchanged rows would take keyboard focus off the Remove button.
    const key = JSON.stringify([data.passwordEnabled, phones]);
    if (key === shown) return;
    shown = key;
    el('phones-list').replaceChildren(...phones.map(phone => row(phone, data.passwordEnabled)));
    el('phones-empty').hidden = phones.length > 0;
  }

  async function refresh() {
    try {
      const res = await fetch('/api/phones');
      if (res.ok) render(await res.json());
    } catch (_) { }
  }

  refresh();
  setInterval(refresh, POLL_MS);
})();
