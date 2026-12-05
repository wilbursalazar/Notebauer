const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require('electron');
const { readFile, realpath, stat, writeFile, rename, rm } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');
const vault = require('./vault.cjs');
const { watchVault } = require('./vault-watch.cjs');
const printing = require('./printing.cjs');
const boards = require('./boards.cjs');
const reader = require('./pdf-reader.cjs');
const { addPDFs, attachmentPath, moveDropped } = require('./vault-import.cjs');
const { orientation, printLinkLookup, printLinkMetadata } = require('./card-format');
const universalBridge = require('./universal-bridge.cjs');
const printOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const useSharedWorkspace = process.argv.includes('--shared-workspace');
if (useSharedWorkspace && !process.argv.some(arg => arg.startsWith('--user-data-dir='))) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Notebauer Workspace Preview'));
}

protocol.registerSchemesAsPrivileged([{ scheme: 'notebauer', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const files = new Set(['index.html', 'styles.css', 'card-format.js', 'artifacts.js', 'board-view.js', 'renderer.js', 'pdf-view.mjs', 'pdf-preview.mjs', 'preview-links.mjs', '.build/live-editor.js',
  'node_modules/markdown-it/dist/browser/markdown-it.umd.min.js',
  'node_modules/markdown-it-footnote/dist/markdown-it-footnote.min.js',
  'node_modules/pdfjs-dist/build/pdf.min.mjs', 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  'node_modules/pdfjs-dist/web/pdf_viewer.css']);

async function serveApp(request) {
  const url = new URL(request.url);
  const resource = url.pathname.slice(1);
  if (url.hostname !== 'app') return new Response('Not found', { status: 404 });
  if (useSharedWorkspace && /^workspace\/(?:index\.html|assets\/[\w.-]+\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|wasm)|typst-mobile\/(?:manifest\.json|fonts\/[\w.-]+\.(?:otf|ttf)|packages\/[\w.-]+\.tar\.gz))$/.test(resource)) {
    return net.fetch(pathToFileURL(path.join(__dirname, '..', 'universal', 'dist', resource.slice('workspace/'.length))).href);
  }
  const pdfAsset = /^node_modules\/pdfjs-dist\/(?:cmaps|standard_fonts|wasm)\/[\w.-]+\.(?:bcmap|pfb|ttf|wasm|js)$/.test(resource);
  if (!files.has(resource) && !pdfAsset) return new Response('Not found', { status: 404 });
  if (resource === 'index.html') {
    const nonce = randomBytes(18).toString('base64');
    const html = await readFile(path.join(__dirname, resource), 'utf8');
    return new Response(html.replaceAll('__EDITOR_STYLE_NONCE__', nonce), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return net.fetch(pathToFileURL(path.join(__dirname, resource)).href);
}

let window;
let root;
let watcher;
let pending = Promise.resolve();

function handle(channel, action, serialize = true) {
  ipcMain.handle(channel, (event, ...args) => {
    const sender = window;
    if (!sender || event.sender !== sender.webContents || event.senderFrame !== sender.webContents.mainFrame) {
      throw new Error('Unknown vault request.');
    }
    const invoke = async () => {
      try {
        if (sender !== window) throw new Error('The vault window has closed.');
        return { value: await action(...args) };
      } catch (error) {
        return { error: error.message };
      }
    };
    if (!serialize) return invoke();
    const result = pending.then(invoke);
    pending = result.then(() => {});
    return result;
  });
}

function withVault(action) {
  return (...args) => {
    if (!root) throw new Error('Open a vault first.');
    return action(root, ...args);
  };
}

function savedVaultPath() {
  return path.join(app.getPath('userData'), 'last-vault.json');
}

async function recentVaults() {
  const saved = await readFile(savedVaultPath(), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (saved === null) return [];
  let data;
  try { data = JSON.parse(saved); }
  catch { return []; }
  const paths = typeof data === 'string' ? [data] : Array.isArray(data) ? data : [];
  const readable = await Promise.all([...new Set(paths)].slice(0, 8).map(async folder => {
    if (typeof folder !== 'string' || !path.isAbsolute(folder)) return null;
    try {
      const resolved = await realpath(folder);
      return (typeof data === 'string' || resolved === folder) && (await stat(resolved)).isDirectory() ? resolved : null;
    }
    catch { return null; }
  }));
  return readable.filter(Boolean);
}

async function activateVault(folder, recent, owner, remember) {
  let nextWatcher;
  let watchError;
  const report = (changes, error) => {
    if (nextWatcher === watcher && owner === window) owner.webContents.send('vault:changed', folder, changes, error?.message);
    else if (error) watchError = error.message;
  };
  try { nextWatcher = watchVault(folder, report); }
  catch (error) { watchError = error.message; }
  try {
    const listing = await vault.listCards(folder);
    if (owner !== window) return null;
    const paths = [folder, ...recent.filter(item => item !== folder)].slice(0, 8);
    if (remember) {
      const file = savedVaultPath();
      await writeFile(`${file}.tmp`, JSON.stringify(paths));
      await rename(`${file}.tmp`, file);
    }
    if (owner !== window) return null;
    watcher?.close();
    watcher = nextWatcher;
    root = folder;
    watcher?.start();
    return { ...listing, watchError, recentVaults: paths.map(item => ({ id: item, name: path.basename(item) || item })) };
  } finally {
    if (nextWatcher !== watcher) nextWatcher?.close();
  }
}

handle('vault:restore', async () => {
  const owner = window;
  const recent = await recentVaults();
  return recent.length ? activateVault(recent[0], recent, owner, false) : null;
});
handle('vault:open', async () => {
  const owner = window;
  const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
    title: 'Open Notebauer vault',
    properties: ['openDirectory'],
  });
  if (canceled) return null;
  const folder = await realpath(filePaths[0]);
  return activateVault(folder, await recentVaults(), owner, true);
});
handle('vault:switch', async folder => {
  const owner = window;
  if (folder === root) return null;
  const recent = await recentVaults();
  if (!recent.includes(folder)) throw new Error('That vault is no longer available.');
  return activateVault(folder, recent, owner, true);
});
handle('vault:reveal', withVault(async folder => {
  const error = await shell.openPath(folder);
  if (error) throw new Error(error);
}));
handle('vault:list', withVault(vault.listCards));
handle('vault:drop', withVault(moveDropped));
handle('vault:changes', async (folder, paths) => {
  if (root !== folder) return null;
  if (paths === null) return { listing: await vault.listCards(folder) };
  if (!Array.isArray(paths) || paths.length > 128 || paths.some(id => typeof id !== 'string' || !/\.(?:md|pdf)$/i.test(id))) {
    throw new Error('Invalid vault changes.');
  }
  return vault.readChanges(folder, paths);
});
handle('card:read', withVault(vault.readCard));
handle('card:save', withVault(vault.saveCard));
handle('card:create', withVault(vault.createCard));
handle('boards:read', withVault(boards.readBoards));
handle('boards:write', withVault(boards.writeBoards));
handle('pdf:import', withVault(async rootPath => {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Add or Open PDFs', properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  return canceled ? [] : addPDFs(rootPath, filePaths);
}));
handle('pdf:open', withVault(reader.openPDF));
handle('attachment:open', withVault(async (rootPath, id) => {
  const file = await attachmentPath(rootPath, id);
  const error = await shell.openPath(file);
  if (error) throw new Error(error);
}));
handle('pdf:highlight', withVault(reader.addHighlight));
handle('pdf:card', withVault(reader.makeCard));
handle('card:print-context', (id, text, cards, fallback) => ({
  paper: /^Workspaces\/Exposition\//i.test(id) ? 'document' : orientation(text, fallback === 'portrait' ? 'portrait' : 'landscape'),
  links: printLinkMetadata(text, printLinkLookup(cards)),
}), false);
handle('card:pdf', async (id, text, format, options) => {
  const filename = path.posix.basename(id).replace(/\.md$/i, '.pdf');
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Export PDF', defaultPath: filename, filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled) return false;
  const { data, engine } = await printing.makePDF(text, format, id, options);
  await writeFile(filePath, data);
  return engine;
});
handle('card:preview', (id, text, format, options) => printing.makePDF(text, format, id, options, true), false);
handle('card:save-pdf', withVault(async (rootPath, id, text, format, options) => {
  const source = await vault.regularPath(rootPath, id);
  const { data, engine } = await printing.makePDF(text, format, id, options);
  const file = source.replace(/\.md$/i, '.pdf');
  const temporary = path.join(path.dirname(source), `.notebauer-${randomBytes(12).toString('hex')}.tmp`);
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
  return { name: path.basename(file), engine };
}));
function printHistoryPath() {
  return path.join(app.getPath('userData'), 'last-print.json');
}

async function lastPrint() {
  const data = await readFile(printHistoryPath(), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '0';
    throw error;
  });
  const time = Number(data);
  return Number.isFinite(time) && time > 0 ? time : 0;
}

async function recordPrint() {
  const file = printHistoryPath();
  await writeFile(`${file}.tmp`, String(Date.now()));
  await rename(`${file}.tmp`, file);
}

handle('card:print', async (id, text, format, options) => {
  if (!await printing.printCards([{ id, text }], format, options)) return false;
  if (format !== 'document' || !/^Workspaces\/Exposition\//i.test(id)) await recordPrint();
  return true;
});

handle('vault:print-scopes', withVault(async (rootPath, pendingID) => {
  const since = await lastPrint();
  const { cards } = await vault.listCards(rootPath, { modified: true });
  const folders = [...new Set(cards.map(card => path.posix.dirname(card.id)).filter(folder => folder !== '.'))].sort(printOrder.compare);
  return { folders, changed: cards.filter(card => card.modified > since || card.id === pendingID).length };
}), false);

handle('vault:print', withVault(async (rootPath, scope, folder, fallback, options) => {
  if (!['changed', 'folder'].includes(scope) || !['landscape', 'portrait'].includes(fallback)) throw new Error('Choose a batch print scope.');
  if (scope === 'folder') await vault.regularPath(rootPath, folder, true);
  const since = scope === 'changed' ? await lastPrint() : 0;
  const { cards } = await vault.listCards(rootPath, { modified: scope === 'changed' });
  const selected = cards.filter(card => scope === 'folder' ? card.id.startsWith(`${folder}/`) : card.modified > since);
  selected.sort((a, b) => printOrder.compare(a.cardID ?? `~${a.title}`, b.cardID ?? `~${b.title}`));
  const jobs = { landscape: [], portrait: [] };
  const lookup = printLinkLookup(cards);
  for (const card of selected) {
    jobs[orientation(card.text, fallback)].push({ ...card, links: printLinkMetadata(card.text, lookup) });
  }
  let count = 0;
  let printedJobs = 0;
  for (const [format, cards] of Object.entries(jobs)) {
    if (!cards.length) continue;
    try {
      const sent = await printing.printCards(cards, format, options, async error => {
        const { response } = await dialog.showMessageBox(window, {
          type: 'warning', message: 'Some cards couldn’t be typeset', detail: error.message,
          buttons: ['Use Basic Renderer', 'Cancel'], defaultId: 1, cancelId: 1,
        });
        return response === 0;
      });
      if (!sent) return { count, printedJobs, canceled: true };
      count += cards.length;
      printedJobs++;
      await recordPrint();
    } catch (error) {
      if (!count) throw error;
      return { count, printedJobs, error: error.message };
    }
  }
  return { count, printedJobs, canceled: false };
}));
handle('link:external', async value => {
  const url = new URL(value);
  const web = ['http:', 'https:'].includes(url.protocol) && url.hostname;
  const zotero = url.protocol === 'zotero:' && ['select', 'open-pdf'].includes(url.hostname);
  if (!web && !zotero) throw new Error('This link type is not supported.');
  await shell.openExternal(url.href);
});

function createWindow() {
  window = new BrowserWindow({
    width: 1120, height: 760, minWidth: 610, minHeight: 460,
    backgroundColor: '#f8f6f0',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning', message: 'Discard unsaved changes?', buttons: ['Keep Editing', 'Discard Changes'],
      defaultId: 0, cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  universalBridge.attach(window);
  window.on('closed', () => { watcher?.close(); watcher = null; window = null; root = null; });
  window.loadURL(useSharedWorkspace ? 'notebauer://app/workspace/index.html' : 'notebauer://app/index.html');
}

app.whenReady().then(() => {
  protocol.handle('notebauer', serveApp);
  universalBridge.register(event => Boolean(window) && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame);
  createWindow();
});
app.on('activate', () => { if (!window) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
