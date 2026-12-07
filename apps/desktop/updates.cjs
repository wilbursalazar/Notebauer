// Update check (Sparkle-style; an unsigned Mac app can't use Electron's Squirrel updater, and 1.0 ships
// unsigned). Release builds read a small feed 30 s after launch and then daily; when a newer version is
// listed, a dialog offers Download (opens the site's download page), Later, or Skip This Version. Help ▸
// Check for Updates… (and Settings on Windows and Linux) checks on demand and says when it's current.
// The only request is a GET of the feed; nothing about the person or their vault is sent.
// Feed: {"version": "1.0.0", "notes": "…", "url": "https://notebauer.com/#download"}
const { app, dialog, net, shell, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// NOTEBAUER_UPDATE_FEED: tests point the check at a local feed.
const FEEDS = process.env.NOTEBAUER_UPDATE_FEED ? [process.env.NOTEBAUER_UPDATE_FEED]
  : ['https://notebauer.com/latest.json', 'https://raw.githubusercontent.com/wilbursalazar/notebauer-site/main/latest.json'];
const DAY = 24 * 60 * 60 * 1000;
// From package.json: app.getVersion() is Electron's own when run from a checkout.
const VERSION = require('./package.json').version;
const { compareVersions, newerRelease } = require('./update-versions.cjs');

const settingsFile = () => path.join(app.getPath('userData'), 'updates.json');
function readSettings() {
  try { return { auto: true, skipped: null, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return { auto: true, skipped: null }; }
}
function writeSettings(settings) {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* not worth failing over */ }
}

async function fetchFeed() {
  for (const url of FEEDS) {
    try {
      const response = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;
      const text = await response.text();
      if (text.length > 16384) continue;
      return JSON.parse(text);
    } catch { /* try the next feed */ }
  }
  return null;
}

let checking = false;
async function check({ manual = false } = {}) {
  if (checking) return;
  checking = true;
  try {
    const settings = readSettings();
    const feed = await fetchFeed();
    const parent = BrowserWindow.getFocusedWindow() ?? undefined;
    if (!feed) {
      if (manual) await dialog.showMessageBox(parent, { type: 'warning', message: "Couldn't check for updates", detail: 'Notebauer could not reach notebauer.com. Check your connection and try again.' });
      return;
    }
    const update = newerRelease(feed, VERSION);
    if (!update) {
      if (manual) await dialog.showMessageBox(parent, { type: 'info', message: 'Notebauer is up to date', detail: `Version ${VERSION} is the newest version.` });
      return;
    }
    if (!manual && settings.skipped === update.version) return;
    const { response, checkboxChecked } = await dialog.showMessageBox(parent, {
      type: 'info',
      message: `Notebauer ${update.version} is available`,
      detail: `You have ${VERSION}.${update.notes ? `\n\n${update.notes}` : ''}\n\nDownload it from notebauer.com and replace this copy; your vault and settings stay as they are.`,
      buttons: ['Download…', 'Later', 'Skip This Version'],
      defaultId: 0, cancelId: 1,
      checkboxLabel: 'Check for updates automatically', checkboxChecked: settings.auto,
    });
    writeSettings({ ...settings, auto: checkboxChecked, skipped: response === 2 ? update.version : settings.skipped });
    if (response === 0) await shell.openExternal(update.url);
  } finally { checking = false; }
}

/** Release builds only (they name their own profile); never during tests. */
function start() {
  if (!require('./package.json').notebauerProfile || process.env.NOTEBAUER_NO_GLOBALS) return;
  const automatic = () => { if (readSettings().auto) void check(); };
  setTimeout(automatic, 30000).unref?.();
  setInterval(automatic, DAY).unref?.();
}

/** Settings ▸ General ▸ Updates: read or change automatic checks, or check now. */
function register(handle) {
  handle('universal:updates', async (_event, op, value) => {
    if (op === 'check') { await check({ manual: true }); }
    else if (op === 'auto') writeSettings({ ...readSettings(), auto: value === true });
    return { auto: readSettings().auto, version: VERSION, release: Boolean(require('./package.json').notebauerProfile) };
  });
}

module.exports = { start, check, register, compareVersions, newerRelease };
