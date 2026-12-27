// Windows of the universal app. The main window's page hosts the shared core (one vault session,
// as Tauri's single Rust state); card, board and reader windows run the same interface and relay
// their commands to it through here, and the main page sends them events back.
const { app, screen, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const windows = new Map(); // label -> BrowserWindow
let attachWindow = () => {};
let nextRelay = 1;
const relays = new Map(); // id -> { resolve, reject, child }

const LABEL = /^(main|boards|capture|editor-\d+|reader-[\w-]{1,64})$/;

function create(label, options = {}) {
  const boundsFile = label === 'main' && path.join(app.getPath('userData'), 'main-bounds.json');
  if (boundsFile && fs.existsSync(boundsFile)) {
    try {
      const { x, y, width, height } = JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
      if ([x, y, width, height].every(Number.isInteger) && width >= 610 && height >= 460) {
        const area = screen.getDisplayMatching({ x, y, width, height }).workArea;
        options = { ...options, width: Math.min(width, area.width), height: Math.min(height, area.height),
          x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
          y: Math.max(area.y, Math.min(y, area.y + area.height - height)) };
      }
    } catch { /* Use default bounds if preferences cannot be read. */ }
  }
  const window = new BrowserWindow({
    width: options.width ?? 1120, height: options.height ?? 760,
    minWidth: options.minWidth ?? 610, minHeight: options.minHeight ?? 460,
    ...(Number.isFinite(options.x) && Number.isFinite(options.y) ? { x: Math.round(options.x), y: Math.round(options.y) } : {}),
    ...(options.title ? { title: options.title } : {}),
    center: Boolean(options.center),
    backgroundColor: '#f8f6f0',
    // On the Mac the main window draws its own 38-point title bar with the window buttons inside it
    // (Swift's unified toolbar), instead of the system title bar stacked above the app's own.
    // Card windows do the same (Swift's torn-off windows put their tab in the title bar).
    ...(process.platform === 'darwin' && (label === 'main' || label.startsWith('editor-')) ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 12 } } : {}),
    ...(options.window ?? {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      additionalArguments: [`--notebauer-window=${label}`],
    },
  });
  if (boundsFile) window.on('close', () => {
    try { fs.writeFileSync(boundsFile, JSON.stringify(window.getNormalBounds())); }
    catch { /* Closing must work even on a full disk. */ }
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', event => event.preventDefault());
  // The page sets its own title from the card; a child keeps the one it was given.
  if (label !== 'main') window.on('page-title-updated', event => event.preventDefault());
  attachWindow(window, label);
  windows.set(label, window);
  window.on('closed', () => {
    if (windows.get(label) === window) windows.delete(label);
    for (const [id, relay] of relays) if (relay.child === label) { relays.delete(id); relay.reject(new Error('The window has closed.')); }
    if (label === 'main') {
      for (const [id, relay] of relays) { relays.delete(id); relay.reject(new Error('The main window has closed.')); }
      for (const child of windows.values()) if (!child.isDestroyed()) child.destroy();
    } else {
      const main = windows.get('main');
      if (main && !main.isDestroyed()) main.webContents.send('universal:window-closed', label);
    }
  });
  options.onCreated?.(window);
  window.loadURL('notebauer://app/index.html');
  return window;
}

const labelOf = contents => [...windows].find(([, window]) => !window.isDestroyed() && window.webContents === contents)?.[0] ?? null;
const isMain = event => labelOf(event.sender) === 'main';

function focus(window) {
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/** Registers the window channels; `handle` is bridge.cjs's trusted handler. */
function register(handle) {
  handle('universal:window-open', async (event, label, options) => {
    if (!isMain(event)) throw new Error('Use the main workspace to open a window.');
    if (typeof label !== 'string' || !LABEL.test(label) || label === 'main') throw new Error('Unknown window.');
    const existing = windows.get(label);
    if (existing && !existing.isDestroyed()) { focus(existing); return false; }
    create(label, options && typeof options === 'object' ? options : {});
    return true;
  });
  handle('universal:window-focus', async (event, label) => {
    const window = windows.get(label);
    if (!window || window.isDestroyed()) return false;
    focus(window);
    return true;
  });
  handle('universal:window-destroy', async (event, label) => {
    const target = label == null ? labelOf(event.sender) : label;
    if (target !== labelOf(event.sender) && !isMain(event)) throw new Error('This window belongs to the main workspace.');
    const window = windows.get(target);
    if (window && !window.isDestroyed()) window.destroy();
  });
  handle('universal:learn-word', (event, word) => {
    if (typeof word === 'string' && /^[\p{L}\p{M}'’]{1,64}$/u.test(word)) event.sender.session.addWordToSpellCheckerDictionary(word);
  });
  handle('universal:window-title', async (event, label, title) => {
    if (!isMain(event)) throw new Error('This window belongs to the main workspace.');
    const window = windows.get(label);
    if (window && !window.isDestroyed()) window.setTitle(String(title));
  });
  handle('universal:window-exists', async (_event, label) => Boolean(windows.get(label) && !windows.get(label).isDestroyed()));
  // A child's command, answered by the main page's shared core.
  handle('universal:relay', async (event, command, args) => {
    const child = labelOf(event.sender);
    if (!child || child === 'main') throw new Error('Unknown window.');
    const main = windows.get('main');
    if (!main || main.isDestroyed()) throw new Error('The main window has closed.');
    const id = nextRelay++;
    return new Promise((resolve, reject) => {
      relays.set(id, { resolve, reject, child });
      main.webContents.send('universal:relay-request', { id, label: child, command: String(command), args });
    });
  });
  ipcMain.on('universal:relay-response', (event, { id, value, error }) => {
    if (!isMain(event)) return;
    const relay = relays.get(id);
    if (!relay) return;
    relays.delete(id);
    if (error != null) relay.reject(new Error(String(error)));
    else relay.resolve(value);
  });
  // An event from the main page to one window, or to every other window with '*'.
  handle('universal:emit-to', async (event, label, name, payload) => {
    if (!isMain(event)) throw new Error('Only the main workspace sends window events.');
    for (const [target, window] of windows) {
      if (target === 'main' || window.isDestroyed() || (label !== '*' && label !== target)) continue;
      window.webContents.send('universal:event', { name: String(name), payload });
    }
  });
}

module.exports = {
  create, register, windows, labelOf,
  onAttach(callback) { attachWindow = callback; },
  main: () => windows.get('main') ?? null,
};
