// Sends the dashboard to the sign-in page when a session is missing or has expired.
(function () {
  if (typeof window === 'undefined' || !window.fetch) return;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function (...args) {
    const res = await nativeFetch(...args);
    if (res.status === 401 && res.headers.get('X-StreamPe-Login') === 'required') {
      window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
    }
    return res;
  };
})();
