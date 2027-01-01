// Picks the address a phone should use to reach this PC.

// A Hyper-V "external" switch carries the real LAN address, so the name
// "vEthernet" alone does not make an adapter virtual.
const VIRTUAL_NAME = /wsl|default switch|docker|vmware|virtualbox|vbox|tailscale|zerotier|wireguard|openvpn|nordlynx|surfshark|hamachi|radmin|vpn|bluetooth|^(br-|veth|virbr|utun|tun|tap)/i;
// Hyper-V, VirtualBox, VMware and Docker MAC prefixes. Tunnels report an all-zero MAC.
const VIRTUAL_MAC = /^(00:15:5d|0a:00:27|00:50:56|00:0c:29|02:42|00:00:00:00:00:00)/i;

function rank({ name, address, mac }) {
  const linkLocal = address.startsWith('169.254.');
  const virtual = VIRTUAL_NAME.test(name) || VIRTUAL_MAC.test(mac || '');
  return (linkLocal ? 2 : 0) + (virtual ? 1 : 0);
}

/** This PC's IPv4 addresses, real network adapters first. Virtual ones stay as a last resort. */
function listAddresses(interfaces) {
  const list = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const { family, internal, address, netmask, mac } of entries || []) {
      if (family === 'IPv4' && !internal) list.push({ name, address, netmask, mac });
    }
  }
  return list.sort((a, b) => rank(a) - rank(b));
}

function toNumber(ip) {
  return ip.split('.').reduce((n, part) => ((n << 8) | Number(part)) >>> 0, 0);
}

/** The address on the same network as the device that asked, otherwise the best one. */
function addressForPeer(list, peerIp) {
  const peer = String(peerIp || '').replace(/^::ffff:/i, '');
  const match = /^\d+(\.\d+){3}$/.test(peer) && list.find(({ address, netmask }) => {
    if (!netmask) return false;
    const mask = toNumber(netmask);
    return ((toNumber(address) & mask) >>> 0) === ((toNumber(peer) & mask) >>> 0);
  });
  const best = match || list[0];
  return best ? best.address : '127.0.0.1';
}

module.exports = { listAddresses, addressForPeer };
