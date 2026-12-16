// The Sign out button in the dashboard sidebar. The StreamPe PC never signs in, so
// the button shows only on another device, and only when a password is set.
(function () {
  'use strict';

  const button = document.getElementById('btn-sign-out');
  if (!button) return;

  fetch('/api/auth/status').then(r => r.json()).then(data => {
    button.hidden = !(data.passwordEnabled && data.authenticated && !data.isLocal);
  }).catch(() => { });

  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) throw new Error('Sign-out failed');
      window.location.replace('/login');
    } catch (e) {
      button.disabled = false;
      if (typeof window.showToast === 'function') window.showToast('Could not sign out. Try again.', 'error');
    }
  });
})();
