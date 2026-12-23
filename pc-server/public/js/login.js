(function () {
  const form = document.getElementById('login-form');
  const input = document.getElementById('password');
  const button = document.getElementById('submit');
  const error = document.getElementById('error');

  function nextPath() {
    const next = new URLSearchParams(window.location.search).get('next') || '/config';
    return (next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login')) ? next : '/config';
  }

  fetch('/api/auth/status').then(r => r.json()).then(data => {
    if (data && data.authenticated) window.location.replace(nextPath());
  }).catch(() => { });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.value })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        window.location.replace(nextPath());
        return;
      }
      error.textContent = data.error || 'Sign-in failed';
      input.select();
    } catch (err) {
      error.textContent = 'Could not reach the StreamPe server';
    }
    button.disabled = false;
  });
})();
