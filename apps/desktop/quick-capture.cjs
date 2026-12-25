// Quick capture from any app (Swift's NotebauerAppDelegate): a global shortcut and a menu-bar item
// open a small floating panel; Return saves a Quick card straight into the last vault, through the
// shared core, whether or not the main window is open. The shortcut is chosen in Settings ▸ General.
const { app, globalShortcut, Menu, nativeImage, Tray } = require('electron');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { nodeFileSystem, Vault, saveCapture } = require('./.build/node-fs.cjs');
const windows = require('./windows.cjs');

// Swift's QuickCaptureHotKey choices, in its order; the default is ⌃⌥Space.
const CHOICES = {
  controlOptionSpace: { label: '⌃⌥Space', accelerator: 'Control+Alt+Space' },
  controlOptionN: { label: '⌃⌥N', accelerator: 'Control+Alt+N' },
  controlOptionK: { label: '⌃⌥K', accelerator: 'Control+Alt+K' },
  controlShiftSpace: { label: '⌃⇧Space', accelerator: 'Control+Shift+Space' },
  off: { label: 'no shortcut', accelerator: null },
};
const DEFAULT = 'controlOptionSpace';

const settingsFile = () => path.join(app.getPath('userData'), 'capture-shortcut.json');
const lastVaultFile = () => path.join(app.getPath('userData'), 'universal-last-vault.json');
let current = DEFAULT;
let registered = null;
let tray = null;
const changed = new Set();

async function savedChoice() {
  try {
    const { choice } = JSON.parse(await readFile(settingsFile(), 'utf8'));
    return Object.hasOwn(CHOICES, choice) ? choice : DEFAULT;
  } catch { return DEFAULT; }
}

/** Registers the shortcut; false when another app owns it. */
function apply(choice) {
  if (registered) globalShortcut.unregister(registered);
  registered = null;
  current = choice;
  const { accelerator } = CHOICES[choice];
  let ok = true;
  if (accelerator) {
    ok = globalShortcut.register(accelerator, show);
    if (ok) registered = accelerator;
    else console.warn(`Notebauer: the capture shortcut ${CHOICES[choice].label} is used by another app`);
  }
  updateTray();
  for (const listener of changed) listener();
  return ok;
}

function menuLabel() { return `New Quick Card (${CHOICES[current].label})`; }

function updateTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: menuLabel(), click: show },
    { label: 'Open Notebauer', click: openMain },
    { type: 'separator' },
    { label: 'Quit Notebauer', click: () => require('./bridge.cjs').requestQuit() },
  ]));
}

function openMain() {
  const main = windows.main();
  if (main && !main.isDestroyed()) {
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  } else {
    windows.create('main', { width: 1120, height: 760, minWidth: 610, minHeight: 460 });
  }
  app.focus({ steal: true });
}

/** Opens the panel over whatever app is in front (or brings it back if it is open). */
function show() {
  const existing = windows.windows.get('capture');
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); return existing; }
  const { screen } = require('electron');
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = 440, height = 230;
  return windows.create('capture', {
    width, height, minWidth: width, minHeight: height, title: 'Quick card',
    x: area.x + area.width / 2 - width / 2, y: area.y + area.height * 0.28 - height / 2,
    window: {
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, titleBarStyle: 'hidden', ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    },
    onCreated(window) {
      window.setAlwaysOnTop(true, 'floating');
      window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    },
  });
}

/** Saves a Quick card in the last vault; returns its name. */
async function save(title, thought) {
  if (typeof title !== 'string' || typeof thought !== 'string' || title.length > 10000 || thought.length > 1_000_000) throw new Error('Invalid capture.');
  if (!(title + thought).trim()) throw new Error('Type a title or a thought first.');
  let root;
  try { root = JSON.parse(await readFile(lastVaultFile(), 'utf8')).path; } catch { root = null; }
  if (typeof root !== 'string' || !root) throw new Error('Choose a vault in Notebauer first.');
  let fs;
  try { fs = await nodeFileSystem(root); } catch { throw new Error('Choose a vault in Notebauer first.'); }
  const card = await saveCapture(new Vault(fs), title, thought);
  return card.id.split('/').pop().replace(/\.md$/i, '');
}

/** `globals: false` (tests) leaves out the menu-bar item and the system-wide shortcut. */
async function start({ globals = true } = {}) {
  current = await savedChoice();
  for (const listener of changed) listener();
  if (!globals) return;
  const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'malletTemplate.png'));
  image.setTemplateImage(true);
  tray = new Tray(image);
  tray.setToolTip('Notebauer');
  apply(current);
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

function register(handle) {
  handle('universal:quick-capture', async (event, title, thought) => {
    if (windows.labelOf(event.sender) !== 'capture') throw new Error('Use the capture panel.');
    return save(title, thought);
  });
  handle('universal:capture-shortcut', async (_event, choice) => {
    if (choice !== undefined) {
      if (!Object.hasOwn(CHOICES, choice)) throw new Error('Unknown shortcut.');
      await mkdir(path.dirname(settingsFile()), { recursive: true });
      await writeFile(settingsFile(), JSON.stringify({ choice }));
      const ok = tray ? apply(choice) : (current = choice, changed.forEach(listener => listener()), true);
      return { choice: current, available: ok };
    }
    return { choice: current, available: true };
  });
}

const currentLabel = () => CHOICES[current].label;
const onChange = listener => changed.add(listener);

module.exports = { CHOICES, start, register, show, save, currentLabel, onChange };
