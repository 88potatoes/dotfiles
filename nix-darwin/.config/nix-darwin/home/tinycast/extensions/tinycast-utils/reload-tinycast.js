const { showHUD, closeMainWindow } = require("@raycast/api");
const { spawn } = require("node:child_process");

// This command runs inside TinyCast, so it dies when TinyCast quits. A detached
// shell outlives it: it asks TinyCast to quit, waits until it's gone, then reopens it.
const RELAUNCH = `
osascript -e 'tell application "Tinycast" to quit'
for i in $(seq 1 50); do pgrep -x Tinycast >/dev/null || break; sleep 0.2; done
pkill -x Tinycast 2>/dev/null; sleep 0.5
open -a Tinycast
`;

module.exports = async function reloadTinycast() {
  await closeMainWindow().catch(() => {});
  await showHUD("TinyCast: reloading…");
  spawn("/bin/sh", ["-c", RELAUNCH], { detached: true, stdio: "ignore" }).unref();
};
