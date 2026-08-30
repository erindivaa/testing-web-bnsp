const os = require("os");

// Ambil semua alamat IPv4 lokal (non-internal) — biasanya inilah IP yang
// bisa diakses HP lain selama satu jaringan WiFi/LAN yang sama.
function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        results.push({ iface: name, address: net.address });
      }
    }
  }
  return results;
}

module.exports = { getLocalIPs };
