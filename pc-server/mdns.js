const { Bonjour } = require('bonjour-service');

/**
 * Announces this PC over mDNS from one network adapter, and moves when its
 * address changes. Failed sends are reported through onWarning, once per kind
 * of error: the phone app can also find this PC without mDNS.
 */
function createMdns({ onWarning, BonjourClass = Bonjour, options = {} }) {
  let bonjour = null;
  let address = null;

  function stop() {
    if (!bonjour) return false;
    const old = bonjour;
    bonjour = null;
    try {
      old.unpublishAll();
      old.destroy();
    } catch (_) { }
    return true;
  }

  function open(ip) {
    if (bonjour && ip === address) return bonjour;
    stop();
    address = ip;
    const reported = new Set();
    const warn = (err) => {
      const key = err.code || err.message;
      if (reported.has(key)) return;
      reported.add(key);
      onWarning(err);
    };
    // Without an interface Windows may send from an unplugged or virtual adapter.
    const adapter = ip && ip !== '127.0.0.1' ? { interface: ip, bind: '0.0.0.0' } : {};
    bonjour = new BonjourClass({ ...adapter, ...options }, warn);
    bonjour.server.mdns.on('error', warn);
    bonjour.server.mdns.on('warning', warn);
    return bonjour;
  }

  return { open, stop };
}

module.exports = { createMdns };
