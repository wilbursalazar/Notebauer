// Card deep links (notebauer://card/<uid>?path=…&vault=…, made by core/deep-links.ts). macOS hands
// them over with 'open-url'; Windows and Linux start the app (or a second copy, which passes them to
// the first) with the link on the command line; a link clicked inside a card comes from the bridge.
// They wait here until the main window takes them and opens the card in the open vault.
const { app } = require('electron');

const CARD_LINK = /^notebauer:\/\/card(?:[/?]|$)/i;
const pending = [];
let notify = null;

/** Queues a card link; anything else is ignored. True when it was a card link. */
function receive(value) {
  if (typeof value !== 'string' || value.length > 4096 || !CARD_LINK.test(value.trim())) return false;
  pending.push(value.trim());
  if (pending.length > 10) pending.shift();
  notify?.();
  return true;
}

// Registered at load (before 'ready'): a link that launches the app arrives before the window exists.
app.on('open-url', (event, url) => { if (receive(url)) event.preventDefault(); });
if (process.platform !== 'darwin') for (const arg of process.argv.slice(1)) receive(arg);

/** The command line of a second launch (Windows and Linux): any card links in it. */
function fromArgs(argv) { let found = false; for (const arg of argv ?? []) found = receive(arg) || found; return found; }

/** Calls back whenever links arrive (and at once if some are waiting). */
function onLink(callback) { notify = callback; if (pending.length) callback(); }

/** The waiting links, oldest first; the window opens the last. */
function take() { return pending.splice(0); }

/** Makes the installed app the handler for notebauer:// links (a checkout would register Electron). */
function register() {
  if (!app.isPackaged) return;
  try { if (!app.isDefaultProtocolClient('notebauer')) app.setAsDefaultProtocolClient('notebauer'); } catch { /* the OS said no */ }
}

module.exports = { receive, fromArgs, onLink, take, register, CARD_LINK };
