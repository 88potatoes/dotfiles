const api = require("@raycast/api");

async function toast({ style, title, message }) {
  const options = { style: api.Toast?.Style?.[style] ?? style.toLowerCase(), title, message };
  try {
    if (typeof api.showToast === "function") return await api.showToast(options);
    if (typeof api.Toast?.show === "function") return await api.Toast.show(options);
  } catch {}
  if (typeof api.showHUD === "function") return api.showHUD(message ? `${title}: ${message}` : title);
}

module.exports = { toast };
