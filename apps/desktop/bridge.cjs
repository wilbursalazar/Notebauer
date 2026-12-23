// Main-process side of the universal app's platform layer. The renderer runs the shared core and
// reaches the vault only through these file primitives, confined to a folder the user chose.
const { app, BrowserWindow, dialog, ipcMain, net, safeStorage, shell } = require('electron');
const { watch } = require('node:fs');
const { readFile, writeFile, mkdir, open: openFile, rename, rm, realpath, mkdtemp, lstat, stat } = require('node:fs/promises');
const path = require('node:path');
const { VaultSnapshots, snapshotName, nodeFileSystem, moveIntoVault, copyPdfsIntoVault, planImport, importMessage, ZOTERO_PATH, ZOTERO_ANNOTATION_PATH, ZOTERO_LINK, readZip, LIBRARY_CATALOG, libraryFileURL, THEME_EXTENSION, readAnkiPackage } = require('./.build/node-fs.cjs');
const http = require('node:http');
const { ADDONS_FOLDER, ENABLED_ADDONS_FILE, parseManifest, addonNetworkURL } = require('./.build/node-fs.cjs');
const { readwiseExport, instapaperList, notionPage, addonToken } = require('./addon-credentials.cjs');
const { getAddonPage } = require('./addon-network.cjs');
const ADDON_LIBRARY = 'https://raw.githubusercontent.com/wilbursalazar/notebauer-library/main/addons/';
const { BUILTIN_MANIFESTS } = require('./builtin-addons.cjs');

// Chromium's PDF viewer prints a blank page until the document has loaded; its viewer element
// reports the load state (Electron's bundled viewer, checked with Electron 45).
async function pdfLoaded(contents) {
  const viewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
  for (let attempt = 0; attempt < 300; attempt++) {
    const frame = contents.mainFrame.framesInSubtree.find(candidate => candidate.url.startsWith(viewer));
    const state = frame ? await frame.executeJavaScript(
      "(() => { const v = document.querySelector('pdf-viewer'); return v ? (v.loadState_ ?? v.loadState ?? null) : null })()").catch(() => null) : null;
    if (state === 'success') return;
    if (state === 'failed') throw new Error('The PDF could not be prepared for printing.');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('The PDF took too long to prepare for printing.');
}

// The default printer's paper in points, as AppKit's shared print info gives Swift: the CUPS
// default PageSize on macOS and Linux; null when there is none (the caller falls back to Letter).
const PAPERS = {
  letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224], executive: [522, 756], statement: [396, 612],
  a3: [842, 1191], a4: [595, 842], a5: [420, 595], a6: [298, 420], b5: [516, 729], isob5: [499, 709],
};
let paperCache;
function lookupPaper(name) {
  const custom = /^Custom\.([\d.]+)x([\d.]+)$/i.exec(name);
  if (custom) return [Number(custom[1]), Number(custom[2])];
  const key = name.toLowerCase().replace(/\.(fullbleed|borderless)$/, '').replace(/^(na|iso|jis)[_-]/, '').split(/[_.]/)[0];
  return PAPERS[key] ?? null;
}
function run(command, args) {
  return new Promise(resolve => require('node:child_process').execFile(command, args, { timeout: 3000 }, (error, stdout) => resolve(error ? '' : stdout)));
}
async function defaultPaper() {
  if (paperCache !== undefined) return paperCache;
  paperCache = null;
  if (process.platform === 'darwin' || process.platform === 'linux') {
    const printer = /:\s*(\S+)\s*$/.exec(await run('lpstat', ['-d']))?.[1];
    if (printer) {
      const line = (await run('lpoptions', ['-p', printer, '-l'])).split('\n').find(row => /^(PageSize|media)\b/i.test(row));
      const choice = /\*(\S+)/.exec(line ?? '')?.[1];
      paperCache = choice ? lookupPaper(choice) : null;
    }
  }
  return paperCache;
}

// Zotero's local API (zotero.rs): GET only, to this computer, no proxy or redirects, 2 s to
// connect, 10 s in all, 8 MB at most. NOTEBAUER_ZOTERO_PORT (tests only) points at a stand-in.
function zoteroGet(apiPath, params) {
  if (typeof apiPath !== 'string' || !ZOTERO_PATH.test(apiPath) || !Array.isArray(params)
    || params.some(pair => !Array.isArray(pair) || pair.length !== 2 || pair.some(value => typeof value !== 'string'))) {
    return Promise.reject(new Error('Invalid Zotero request.'));
  }
  const query = new URLSearchParams(params).toString();
  const port = Number(process.env.NOTEBAUER_ZOTERO_PORT) || 23119;
  return new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port, path: `/api/${apiPath}${query ? `?${query}` : ''}`,
      headers: { 'Zotero-API-Version': '3', Accept: 'application/json' }, timeout: 2000 }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024 + 1) { request.destroy(); resolve({ status: response.statusCode, text: 'x'.repeat(8 * 1024 * 1024 + 1) }); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    const overall = setTimeout(() => request.destroy(new Error('Zotero timed out.')), 10000);
    request.on('close', () => clearTimeout(overall));
    request.on('timeout', () => request.destroy(new Error('Zotero timed out.')));
    request.on('error', reject);
  });
}

// Zotero annotations (Swift's ZoteroAnnotationService): reads and writes of annotation items and the
// permission request, to this computer only, limited to those paths and headers.
const ZOTERO_HEADERS = new Set(['content-type', 'zotero-api-key', 'zotero-server-id', 'if-unmodified-since-version']);
function zoteroRequest(request) {
  const { method, path: apiPath, headers = {}, body, timeout } = request ?? {};
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method) || typeof apiPath !== 'string' || !ZOTERO_ANNOTATION_PATH.test(apiPath)
    || (apiPath === 'local/authorize' && method !== 'POST')
    || typeof headers !== 'object' || Object.entries(headers).some(([name, value]) => !ZOTERO_HEADERS.has(name.toLowerCase()) || typeof value !== 'string' || /[\r\n]/.test(value))
    || (body != null && (typeof body !== 'string' || body.length > 1024 * 1024))) {
    return Promise.reject(new Error('Invalid Zotero request.'));
  }
  const port = Number(process.env.NOTEBAUER_ZOTERO_PORT) || 23119;
  const limit = Math.min(Math.max(Number(timeout) || 10000, 1000), 120000);
  return new Promise((resolve, reject) => {
    const outgoing = http.request({ host: '127.0.0.1', port, method, path: `/api/${apiPath}`, timeout: 2000,
      headers: { 'Zotero-API-Version': '3', Accept: 'application/json', ...headers, ...(body != null ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) { outgoing.destroy(new Error('Zotero sent too much.')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => {
        const names = {};
        for (const [name, value] of Object.entries(response.headers)) if (typeof value === 'string') names[name.toLowerCase()] = value;
        resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8'), headers: names });
      });
      response.on('error', reject);
    });
    const overall = setTimeout(() => outgoing.destroy(new Error('Zotero timed out.')), limit);
    outgoing.on('close', () => clearTimeout(overall));
    outgoing.on('timeout', () => { if (method !== 'POST' || apiPath !== 'local/authorize') outgoing.destroy(new Error('Zotero timed out.')); });
    outgoing.on('error', reject);
    outgoing.end(body ?? undefined);
  });
}
/** The Notebauer plugin's addresses in Zotero (packages/zotero-plugin): the answer's text, or null when Zotero
 * is closed or the plugin isn't installed. `events` waits in Zotero for up to 20 s. */
function zoteroLink(action, payload) {
  const route = Object.hasOwn(ZOTERO_LINK, action) ? ZOTERO_LINK[action] : null;
  const body = route?.method === 'POST' ? JSON.stringify(payload ?? {}) : null;
  if (!route) return Promise.reject(new Error('Invalid Zotero request.'));
  const port = Number(process.env.NOTEBAUER_ZOTERO_PORT) || 23119;
  return new Promise(resolve => {
    const outgoing = http.request({ host: '127.0.0.1', port, method: route.method, path: route.path,
      headers: body == null ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => { size += chunk.length; if (size > 32 * 1024 * 1024) outgoing.destroy(); else chunks.push(chunk); });
      response.on('end', () => resolve(response.statusCode === 200 ? Buffer.concat(chunks).toString('utf8') : null));
      response.on('error', () => resolve(null));
    });
    const overall = setTimeout(() => outgoing.destroy(), action === 'events' ? 30000 : 10000);
    outgoing.on('close', () => { clearTimeout(overall); resolve(null); });
    outgoing.on('error', () => resolve(null));
    outgoing.end(body ?? undefined);
  });
}
const zoteroKeyFile = () => path.join(app.getPath('userData'), 'zotero-local-key.json');

/** Zotero's data folder (Swift's ZoteroStyle.dataDirectory): prefs.js in the profile, else ~/Zotero.
 * NOTEBAUER_ZOTERO_DATA (tests only) points at a stand-in. */
async function zoteroDataDirectory() {
  if (process.env.NOTEBAUER_ZOTERO_DATA) return process.env.NOTEBAUER_ZOTERO_DATA;
  const home = app.getPath('home');
  const profiles = process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Zotero', 'Profiles')
    : process.platform === 'win32' ? path.join(app.getPath('appData'), 'Zotero', 'Zotero', 'Profiles') : path.join(home, '.zotero', 'zotero');
  try {
    const { readdir } = require('node:fs/promises');
    for (const profile of await readdir(profiles)) {
      const prefs = await readFile(path.join(profiles, profile, 'prefs.js'), 'utf8').catch(() => '');
      const line = prefs.split('\n').find(row => row.includes('"extensions.zotero.dataDir"'));
      const value = line && /,\s*"(.*)"\s*\)/.exec(line)?.[1];
      if (value) return value.replace(/\\\\/g, '\\');
    }
  } catch { /* no profile */ }
  return path.join(home, 'Zotero');
}

/** The PDF or EPUB of a Zotero attachment in its storage folder (Swift's ZoteroPageOpener.localFile). */
async function zoteroAttachmentFile(attachment) {
  if (typeof attachment !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(attachment)) throw new Error('Invalid Zotero attachment.');
  const folder = path.join(await zoteroDataDirectory(), 'storage', attachment);
  const { readdir } = require('node:fs/promises');
  const files = await readdir(folder).catch(() => []);
  const name = files.find(file => /\.pdf$/i.test(file)) ?? files.find(file => /\.epub$/i.test(file));
  if (!name) throw new Error("Couldn't find this PDF or EPUB in Zotero's storage folder.");
  return path.join(folder, name);
}

const ankiDecks = new Map(); // deck files open for an import preview, by ID
const vaults = new Map(); // token -> FileSystem
const activeAddonVaults = new WeakMap(); // webContents -> active vault token
const addonRequests = new WeakMap(); // webContents -> pending approval or request
// Paths of the last Finder drop per window, recorded by the preload (the page cannot add to it).
const drops = new Map(); // webContents id -> string[]
let nextToken = 1;

const OPS = new Set(['list', 'stat', 'readText', 'readBytes', 'writeText', 'writeBytes', 'mkdir', 'rename', 'remove', 'trash']);
const recoveryFile = key => {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/i.test(key)) throw new Error('Invalid recovery key.');
  return path.join(app.getPath('userData'), 'recovery', `${key}.json`);
};
let nextDraft = 0;

// Written beside the target, flushed, then renamed over it, readable only by this user.
async function persistPrivate(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.draft-${process.pid}-${nextDraft++}`);
  try {
    const handle = await openFile(temporary, 'wx', 0o600);
    try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

const lastVaultFile = () => path.join(app.getPath('userData'), 'universal-last-vault.json');
const externalFile = () => path.join(app.getPath('userData'), 'universal-external.json');

// External cards (Markdown files outside the vault, as in Swift and Tauri): the file's folder opens
// as its own token, one per window. Only a file the person chose in a dialog is opened; it is
// remembered so a recovered draft of it can reopen after a restart.
const externals = new Map(); // webContents id -> token
async function openExternal(sender, file) {
  const folder = await realpath(path.dirname(file));
  const name = path.basename(file);
  if (!/\.md$/i.test(name)) throw new Error('Choose a Markdown file.');
  const fs = await nodeFileSystem(folder, absolute => shell.trashItem(absolute));
  const previous = externals.get(sender.id);
  if (previous) vaults.delete(previous);
  const token = nextToken++;
  vaults.set(token, fs);
  externals.set(sender.id, token);
  const absolute = path.join(folder, name);
  await mkdir(path.dirname(externalFile()), { recursive: true });
  await writeFile(externalFile(), JSON.stringify({ path: absolute }));
  return { token, name: fs.name, location: fs.location, file: absolute, entry: name };
}
// Inside the vault: its vault path; otherwise the file opened as an external card.
async function placeFile(sender, fs, chosen) {
  const parent = await realpath(path.dirname(chosen));
  const relative = path.relative(fs.location, parent);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return { outside: await openExternal(sender, path.join(parent, path.basename(chosen))) };
  return { path: [...relative.split(path.sep).filter(Boolean), path.basename(chosen)].join('/') };
}

// The snapshots of the last vault opened, or null when none is set.
async function currentSnapshots() {
  let saved;
  try { saved = JSON.parse(await readFile(lastVaultFile(), 'utf8')); } catch { return null; }
  if (typeof saved?.path !== 'string') return null;
  const root = await realpath(saved.path).catch(() => saved.path);
  return new VaultSnapshots(root, path.join(app.getPath('userData'), 'Snapshots'));
}
let snapshotting = false;
/** Today's snapshot, if it hasn't been taken (Swift: 20 s after launch, then checked hourly). */
async function takeSnapshotIfDue() {
  if (snapshotting) return;
  snapshotting = true;
  try {
    const snapshots = await currentSnapshots();
    const outcome = snapshots && await snapshots.takeIfDue();
    if (outcome && 'failed' in outcome) console.warn(`Notebauer snapshot failed: ${outcome.failed}`);
  } finally { snapshotting = false; }
}
function scheduleSnapshots() {
  setTimeout(() => void takeSnapshotIfDue(), 20_000).unref?.();
  setInterval(() => void takeSnapshotIfDue(), 3_600_000).unref?.();
}

let watching = null; // { token, watcher, timer }

// Reports changed vault paths to the window in 250 ms batches; the shared core reads what changed.
function startWatching(token, location, sender) {
  stopWatching();
  const pending = new Set();
  let full = false;
  const current = { token, watcher: null, timer: null };
  const flush = () => {
    current.timer = null;
    if (sender.isDestroyed()) return stopWatching();
    sender.send('universal:changed', { token, paths: [...pending], full });
    pending.clear();
    full = false;
  };
  try {
    current.watcher = watch(location, { recursive: true }, (_event, name) => {
      if (name == null) full = true;
      else pending.add(String(name).split(path.sep).join('/'));
      current.timer ??= setTimeout(flush, 250);
    });
    current.watcher.on('error', () => { full = true; current.timer ??= setTimeout(flush, 250); });
  } catch (error) {
    return `Could not watch vault changes: ${error.message}`;
  }
  watching = current;
  return null;
}

function stopWatching() {
  if (!watching) return;
  clearTimeout(watching.timer);
  watching.watcher?.close();
  watching = null;
}

async function open(folder, remember, sender) {
  const fs = await nodeFileSystem(folder, absolute => shell.trashItem(absolute));
  const token = nextToken++;
  vaults.set(token, fs);
  addonRequests.get(sender)?.abort();
  activeAddonVaults.set(sender, token);
  const watchError = startWatching(token, fs.location, sender);
  if (remember) {
    await mkdir(path.dirname(lastVaultFile()), { recursive: true });
    await writeFile(lastVaultFile(), JSON.stringify({ path: fs.location }));
  }
  return { token, name: fs.name, location: fs.location, watchError };
}

// System Quit and the app menu both need to resume after the editor checks unsaved work.
let quitting = false;
function requestQuit() {
  app.quit();
}

const closeHandlers = new Set(); // webContents ids whose page decides about closing
const confirmed = new Set(); // window ids allowed to close

/** Lets the page check for unsaved work before its window closes (Tauri's onCloseRequested). */
function attach(window, label = 'main') {
  const contents = window.webContents;
  const contentsId = contents.id;
  window.on('close', event => {
    if (confirmed.has(window.id) || !closeHandlers.has(contentsId) || window.webContents.isDestroyed()) return;
    event.preventDefault();
    window.webContents.send('universal:close-requested');
  });
  window.on('closed', () => {
    const approved = confirmed.delete(window.id);
    closeHandlers.delete(contentsId);
    drops.delete(contentsId);
    addonRequests.get(contents)?.abort();
    activeAddonVaults.delete(contents);
    const external = externals.get(contentsId);
    if (external) { vaults.delete(external); externals.delete(contentsId); }
    if (label === 'main') stopWatching();
    if (approved && quitting) setImmediate(() => { if (quitting) app.quit(); });
  });
  // A reloaded or crashed page has to ask again; until then the window closes normally.
  window.webContents.on('did-navigate', () => closeHandlers.delete(contentsId));
  window.webContents.on('render-process-gone', () => closeHandlers.delete(contentsId));
}

const books = new Map(); // token -> { archive, script }
const BOOK_TYPES = { xhtml: 'application/xhtml+xml', html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', otf: 'font/otf', ttf: 'font/ttf', woff: 'font/woff',
  woff2: 'font/woff2', xml: 'application/xml', opf: 'application/xml', ncx: 'application/xml', mp3: 'audio/mpeg', mp4: 'video/mp4' };
/** Serves notebauer://book/<token>/<path in the archive>; chapters (HTML) carry the reader script. */
async function serveBook(request) {
  const url = new URL(request.url);
  const [, token, ...rest] = url.pathname.split('/');
  const book = books.get(token);
  const headers = {
    'Access-Control-Allow-Origin': '*',
    // Nothing from the network: a book is read offline, as in Swift.
    'Content-Security-Policy': "default-src notebauer: data: blob: 'unsafe-inline'; script-src notebauer: 'unsafe-inline'",
  };
  if (!book) return new Response('Not found', { status: 404, headers });
  if (rest.join('/') === '__notebauer-book.js') return new Response(book.script, { headers: { ...headers, 'Content-Type': 'text/javascript' } });
  let entry;
  try { entry = decodeURIComponent(rest.join('/')); } catch { return new Response('Not found', { status: 404, headers }); }
  if (!book.archive.has(entry)) return new Response('Not found', { status: 404, headers });
  let data = await book.archive.read(entry);
  const extension = entry.split('.').pop().toLowerCase();
  const type = BOOK_TYPES[extension] ?? 'application/octet-stream';
  if (type === 'application/xhtml+xml' || type === 'text/html') {
    const text = new TextDecoder().decode(data);
    const tag = `<script src="/${token}/__notebauer-book.js"></script>`;
    const at = text.search(/<\/body\s*>/i);
    data = new TextEncoder().encode(at >= 0 ? text.slice(0, at) + tag + text.slice(at) : text + tag);
  }
  return new Response(data, { headers: { ...headers, 'Content-Type': type } });
}

function register(isTrusted) {
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { quitting = false; });
  const handle = (channel, action) => ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) return { error: 'Unknown vault request.' };
    try { return { value: await action(event, ...args) }; } catch (error) { return { error: error.message, code: error.code }; }
  });
  require('./windows.cjs').register(handle);
  require('./quick-capture.cjs').register(handle);
  require('./updates.cjs').register(handle);
  const credentials = (fs, id) => addonToken(app.getPath('userData'), fs.location, safeStorage, id);
  handle('universal:addon-token', async (event, token, id, value) => {
    const fs = vaults.get(token);
    if (!fs || activeAddonVaults.get(event.sender) !== token) throw new Error('The vault is no longer open.');
    if (value === null) return credentials(fs, id).clear();
    return credentials(fs, id).save(value);
  });
  async function addonRequest(event, token, id, run) {
    const sender = event.sender;
    const fs = vaults.get(token);
    if (!fs || activeAddonVaults.get(sender) !== token) throw new Error('The vault is no longer open.');
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(id)) throw new Error('Invalid add-on ID.');
    if (addonRequests.has(sender)) throw new Error('Finish the current add-on request first.');
    const controller = new AbortController();
    addonRequests.set(sender, controller);
    const inspect = async () => {
      // A built-in add-on (Flashcards' Anki tools) is checked against the manifest the app ships.
      if (Object.hasOwn(BUILTIN_MANIFESTS, id)) { controller.signal.throwIfAborted(); return BUILTIN_MANIFESTS[id]; }
      const enabled = JSON.parse(await fs.readText(ENABLED_ADDONS_FILE));
      if (!Array.isArray(enabled) || !enabled.includes(id)) throw new Error('The add-on is off.');
      const manifest = parseManifest(await fs.readText(`${ADDONS_FOLDER}/${id}/manifest.json`), id);
      if (manifest.apiVersion !== 2) throw new Error('This request requires API 2.');
      controller.signal.throwIfAborted();
      return manifest;
    };
    try { return await run(sender, controller, inspect); }
    finally { addonRequests.delete(sender); }
  }
  handle('universal:addon-file', (event, token, id, action, payload) => addonRequest(event, token, id, async (sender, controller, inspect) => {
    const check = async () => {
      const manifest = await inspect();
      if (!manifest.permissions?.files?.includes(action)) throw new Error('File access was not declared.');
    };
    await check();
    return require('./addon-files.cjs').chooseFile(dialog, BrowserWindow.fromWebContents(sender), id, action, payload, check, controller.signal);
  }));
  handle('universal:addon-network-get', (event, token, id, input) => addonRequest(event, token, id, async (sender, controller, inspect) => {
    const fs = vaults.get(token);
    const network = async () => {
      const manifest = await inspect();
      return { manifest, url: addonNetworkURL(input, manifest.permissions?.network ?? []) };
    };
    const { manifest, url } = await network();
    let privateRequest;
    if (notionPage(manifest, url)) {
      privateRequest = `Notion / Excel will receive the contents of page ${url.pathname.split('/')[3]} using your saved Notion token. Allow this page once?`;
    } else if (instapaperList(manifest, url)) {
      privateRequest = 'The Instapaper add-on will receive up to 25 private bookmark changes using your saved token. Allow this page?';
    } else if (readwiseExport(manifest, url)) {
      privateRequest = 'The readwise add-on will receive private highlights and notes using your saved token. Allow this export request once?';
    }
    controller.signal.throwIfAborted();
    const answer = await dialog.showMessageBox(BrowserWindow.fromWebContents(sender), {
      type: 'question', title: 'Add-on network request',
      message: `Allow a connection to ${url.hostname}?`,
      detail: privateRequest ?? `${manifest.name.replace(/[\p{Cc}\p{Cf}]/gu, '')} (${id}) can send information to this host in the request URL. This choice applies to one request.`,
      buttons: ['Don’t Allow', 'Allow Once'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (answer.response !== 1) throw new Error('Network access was declined.');
    const checked = await network();
    if (JSON.stringify(checked.manifest) !== JSON.stringify(manifest)) throw new Error('The add-on permissions changed. Try again.');
    controller.signal.throwIfAborted();
    const authorization = privateRequest ? await credentials(fs, id).authorization() : undefined;
    controller.signal.throwIfAborted();
    return await getAddonPage(url, { authorization, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
  }));
  handle('universal:choose', async event => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(owner, { title: 'Open Notebauer Vault', properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    return open(result.filePaths[0], true, event.sender);
  });
  handle('universal:restore', async event => {
    let saved;
    try { saved = JSON.parse(await readFile(lastVaultFile(), 'utf8')); } catch { return null; }
    if (!saved?.path) return null;
    return open(saved.path, false, event.sender);
  });
  handle('universal:fs', async (_event, token, op, ...args) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    if (!OPS.has(op)) throw new Error('Unknown file operation.');
    return fs[op](...args);
  });
  handle('universal:recovery-read', async (_event, key) => {
    try { return await readFile(recoveryFile(key), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  });
  handle('universal:recovery-write', async (_event, key, text) => {
    if (text == null) return rm(recoveryFile(key), { force: true });
    if (typeof text !== 'string') throw new Error('Invalid draft.');
    return persistPrivate(recoveryFile(key), text);
  });
  handle('universal:close-handled', async event => { closeHandlers.add(event.sender.id); });
  handle('universal:close-confirmed', async (event, allowed = true) => {
    if (!allowed) { quitting = false; return; }
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return;
    confirmed.add(owner.id);
    owner.close();
  });
  handle('universal:zoom', async (event, factor) => { event.sender.setZoomFactor(Number(factor) || 1); });
  handle('universal:quit', async () => { requestQuit(); });
  handle('universal:fullscreen', async (event, value) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (typeof value === 'boolean') owner?.setFullScreen(value);
    return owner?.isFullScreen() ?? false;
  });
  // Save As: the native dialog, starting in the card's folder (or the external card's). Answers with
  // the chosen vault path, or `outside` with the chosen file's folder opened as an external card.
  handle('universal:save-as', async (event, token, folder, suggestion, from) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    const source = from != null ? vaults.get(from) : null;
    if (from != null && (!source || externals.get(event.sender.id) !== from)) throw new Error('The card is no longer open.');
    const start = source ? source.location : path.join(fs.location, ...String(folder || '').split('/').filter(Boolean));
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Save As', defaultPath: path.join(start, String(suggestion || 'Untitled.md')),
      filters: [{ name: 'Markdown', extensions: ['md'] }], properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return null;
    let chosen = result.filePath;
    if (!path.extname(chosen)) chosen += '.md';
    return placeFile(event.sender, fs, chosen);
  });
  handle('universal:open-markdown', async (event, token) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Open Markdown File', defaultPath: fs.location, properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return placeFile(event.sender, fs, result.filePaths[0]);
  });
  // An Anki deck file or text export. A deck file stays open while its preview is up, so pictures and
  // recordings are read one at a time as cards are written.
  handle('universal:anki-open', async (event, token) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Import from Anki', properties: ['openFile'], filters: [{ name: 'Anki decks, text and CSV', extensions: ['apkg', 'colpkg', 'txt', 'csv', 'tsv'] }],
    });
    const file = result.filePaths[0];
    if (result.canceled || !file) return null;
    const name = path.basename(file);
    if (!/\.(apkg|colpkg)$/i.test(file)) {
      const bytes = await readFile(file);
      const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
      return { name, text: bytes.toString(wide ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '') };
    }
    const deck = await readAnkiPackage(file);
    const id = crypto.randomUUID();
    ankiDecks.set(id, { deck, sender: event.sender.id });
    event.sender.once('destroyed', () => { if (ankiDecks.delete(id)) void deck.close().catch(() => {}); });
    return { name, id, notes: deck.notes, media: deck.media };
  });
  const ankiDeck = (event, id) => { const open = ankiDecks.get(id); return open?.sender === event.sender.id ? open.deck : null; };
  handle('universal:anki-media', async (event, id, name) => {
    const deck = ankiDeck(event, id);
    if (!deck) throw new Error('The Anki file was closed. Choose it again.');
    return deck.readMedia(String(name));
  });
  handle('universal:anki-close', async (event, id) => {
    const deck = ankiDeck(event, id);
    if (deck) { ankiDecks.delete(id); await deck.close(); }
  });
  // A recovered draft of an external card: only the file last chosen in a dialog reopens.
  handle('universal:reopen-external', async (event, file) => {
    let saved;
    try { saved = JSON.parse(await readFile(externalFile(), 'utf8')); } catch { return null; }
    if (typeof file !== 'string' || saved?.path !== file) return null;
    try { return await openExternal(event.sender, file); } catch { return null; }
  });
  // Printing: the typeset PDF itself, opened in Chromium's PDF viewer in a hidden window and sent to
  // the system print dialog at its own paper size, so text and lines stay vector.
  // NOTEBAUER_PRINT_TO_PDF (tests only) writes the job to that file instead of asking.
  handle('universal:print', async (event, job) => {
    const { pdf, width, height } = job ?? {};
    if (!(pdf instanceof Uint8Array) || Buffer.from(pdf.subarray(0, 5)).toString('latin1') !== '%PDF-' || !(width > 0) || !(height > 0)) {
      throw new Error('There is nothing to print.');
    }
    const staging = await mkdtemp(path.join(app.getPath('temp'), 'notebauer-print-'));
    let sheet;
    try {
      await writeFile(path.join(staging, 'print.pdf'), pdf);
      sheet = new BrowserWindow({ show: false, parent: BrowserWindow.fromWebContents(event.sender) ?? undefined,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true } });
      await sheet.loadFile(path.join(staging, 'print.pdf'));
      await pdfLoaded(sheet.webContents);
      const microns = inches => Math.round(inches * 25400);
      const pageSize = { width: microns(Math.min(width, height)), height: microns(Math.max(width, height)) };
      const landscape = width > height;
      if (process.env.NOTEBAUER_PRINT_TO_PDF) {
        await writeFile(process.env.NOTEBAUER_PRINT_TO_PDF, await sheet.webContents.printToPDF({
          pageSize: { width: Math.min(width, height), height: Math.max(width, height) }, landscape, margins: { marginType: 'none' } }));
        return true;
      }
      return await new Promise(resolve => sheet.webContents.print(
        { silent: false, printBackground: true, margins: { marginType: 'none' }, pageSize, landscape },
        success => resolve(success)));
    } finally {
      if (sheet && !sheet.isDestroyed()) sheet.destroy();
      await rm(staging, { recursive: true, force: true });
    }
  });
  handle('universal:default-paper', async () => defaultPaper());
  // Daily snapshots of the vault (Swift's VaultSnapshots), kept in the app's data folder.
  handle('universal:snapshots', async (event, op, name, id) => {
    const snapshots = await currentSnapshots();
    if (!snapshots) throw new Error('Choose a vault in Notebauer first.');
    if (op === 'list') return (await snapshots.list()).map(({ name: file, date, bytes }) => ({ name: file, date, bytes }));
    if (op === 'take') {
      // Take Snapshot Now replaces today's.
      await rm(path.join(snapshots.folder, snapshotName(new Date())), { force: true });
      const outcome = await snapshots.takeIfDue();
      if ('failed' in outcome) throw new Error(outcome.failed);
      return true;
    }
    const chosen = (await snapshots.list()).find(snapshot => snapshot.name === name);
    if (!chosen) throw new Error('That snapshot is gone.');
    if (op === 'readMarkdown') return snapshots.readMarkdown(chosen.file, id);
    if (op === 'reveal') { shell.showItemInFolder(chosen.file); return true; }
    if (op === 'restore') {
      // The page has saved its writing; stop watching while the folders change places.
      stopWatching();
      return snapshots.restore(chosen.file);
    }
    throw new Error('Unknown snapshot request.');
  });
  // Export PDF: the typeset card saved wherever the person chooses (Tauri's export_pdf).
  handle('universal:export-pdf', async (event, pdf, name) => {
    if (!(pdf instanceof Uint8Array) || Buffer.from(pdf.subarray(0, 5)).toString('latin1') !== '%PDF-') throw new Error('There is nothing to export.');
    const suggestion = `${path.basename(String(name || 'Card')).replace(/\.pdf$/i, '') || 'Card'}.pdf`;
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Export PDF', defaultPath: suggestion, filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return false;
    const chosen = path.extname(result.filePath) ? result.filePath : `${result.filePath}.pdf`;
    const staging = `${chosen}.${process.pid}.tmp`;
    await writeFile(staging, pdf, { flag: 'wx' });
    try { await rename(staging, chosen); } catch (error) { await rm(staging, { force: true }); throw error; }
    return true;
  });
  // The notebauer Library (Swift's CommunityLibrary): its catalog, or one file inside it; nothing else.
  handle('universal:addon-download', async (_event, id, version) => {
    const catalog = id === null;
    if (!catalog && (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
        typeof version !== 'string' || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version))) throw new Error('Invalid add-on release.');
    // Community add-ons live in the notebauer Library (the GitHub repository the themes come from), not in the
    // app: addons/catalog.json lists each release with its sha256, which the install checks main.js against.
    const file = catalog ? 'catalog.json' : `${id}/main.js`;
    const response = await getAddonPage(new URL(ADDON_LIBRARY + file));
    if (response.status !== 200) throw new Error(`Add-on download unavailable (HTTP ${response.status}).`);
    return response.text;
  });
  handle('universal:library', async (_event, file) => {
    const url = file == null ? LIBRARY_CATALOG : libraryFileURL(String(file));
    if (!url) throw new Error("The library listed a file in a place notebauer won't download from.");
    const response = await net.fetch(url, { headers: { 'User-Agent': 'notebauer' }, cache: 'no-store' });
    if (!response.ok) throw new Error(`The library couldn't be reached (error ${response.status}).`);
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024) throw new Error("The library's answer was too large.");
    return text;
  });
  // New Source… lookup: an ISBN (Open Library), DOI (Crossref), arXiv ID (arXiv) or web page's citation tags as source fields.
  handle('universal:lookup-source', async (_event, value) => {
    const { lookupRequest, fromOpenLibrary, fromCrossref, fromArxiv, fromPage } = require('./source-lookup.cjs');
    const host = { isbn: 'Open Library', doi: 'Crossref', arxiv: 'arXiv', page: 'That page' };
    async function fetchText(lookup, accept) {
      let response;
      try {
        response = await net.fetch(lookup.url, { headers: { 'User-Agent': 'notebauer (source lookup)', Accept: accept },
          cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(15000) });
      } catch { throw new Error(`${host[lookup.kind]} couldn't be reached. Check the connection, or fill in the fields.`); }
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`The lookup failed (error ${response.status}).`);
      const text = await response.text();
      if (text.length > 4 * 1024 * 1024) throw new Error("The lookup's answer was too large.");
      return text;
    }
    const lookup = lookupRequest(value);
    if (!lookup) throw new Error('Enter an ISBN, a DOI, an arXiv ID or a web address.');
    const text = await fetchText(lookup, lookup.kind === 'page' ? 'text/html,application/xhtml+xml' : lookup.kind === 'arxiv' ? 'application/atom+xml' : 'application/json');
    if (text === null) return null;
    if (lookup.kind === 'isbn') return fromOpenLibrary(JSON.parse(text), lookup.id);
    if (lookup.kind === 'doi') return fromCrossref(JSON.parse(text), lookup.id);
    if (lookup.kind === 'arxiv') return fromArxiv(text, lookup.id);
    const found = fromPage(text, lookup.id);
    if (!found?.doi || found.title) return found;
    // The page names its DOI: Crossref's record is the better one; keep the page's own address.
    const doi = lookupRequest(found.doi);
    const record = doi && await fetchText(doi, 'application/json').catch(() => null);
    return record ? fromCrossref(JSON.parse(record), doi.id) : null;
  });
  // Export Current Theme…: a .notebauer-theme file wherever the user chooses.
  handle('universal:export-theme', async (event, text, name) => {
    if (typeof text !== 'string' || text.length > 16_384) throw new Error('There is no theme to export.');
    const suggestion = `${path.basename(String(name || 'Theme')).replace(/\.notebauer-theme$/i, '') || 'Theme'}.${THEME_EXTENSION}`;
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Export Theme', defaultPath: suggestion, filters: [{ name: 'notebauer theme', extensions: [THEME_EXTENSION] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(path.extname(result.filePath) ? result.filePath : `${result.filePath}.${THEME_EXTENSION}`, text);
    return true;
  });
  handle('universal:open-external', async (_event, value) => {
    // A notebauer://card link inside a card opens that card here (deep-links.cjs), not via the OS.
    if (require('./deep-links.cjs').receive(String(value))) return;
    const url = new URL(String(value).trim());
    const web = ['http:', 'https:'].includes(url.protocol) && url.hostname;
    const zotero = url.protocol === 'zotero:' && ['select', 'open-pdf', 'open'].includes(url.hostname.toLowerCase());
    if (!web && !zotero) throw new Error('This link type is not supported.');
    await shell.openExternal(url.href);
  });
  // Controllers pair in the system's Bluetooth settings; this opens them (Flashcards ▸ Controller).
  handle('universal:open-bluetooth-settings', async () => {
    if (process.platform === 'darwin') return void await shell.openExternal('x-apple.systempreferences:com.apple.BluetoothSettings');
    if (process.platform === 'win32') return void await shell.openExternal('ms-settings:bluetooth');
    const { spawn } = require('node:child_process');
    for (const [command, args] of [['gnome-control-center', ['bluetooth']], ['blueman-manager', []], ['systemsettings', ['kcm_bluetooth']]]) {
      try { const child = spawn(command, args, { detached: true, stdio: 'ignore' }); child.on('error', () => {}); child.unref(); return; } catch { /* next */ }
    }
  });
  handle('universal:dropped', async (event, paths) => {
    if (!Array.isArray(paths) || paths.some(value => typeof value !== 'string' || !path.isAbsolute(value))) throw new Error('Invalid drop.');
    drops.set(event.sender.id, paths);
  });
  // Finder drops (Swift's importDroppedFiles): only the paths of the window's last drop can move in.
  handle('universal:import-dropped', async (event, token, folder, pdfFolder) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    const paths = drops.get(event.sender.id) ?? [];
    drops.delete(event.sender.id);
    const dropped = [], pdfs = [];
    for (const source of paths) {
      const info = await lstat(source).catch(() => null);
      if (!info) continue;
      const real = await realpath(source).catch(() => source);
      const relative = path.relative(fs.location, real);
      const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.split(path.sep).join('/') : null;
      if (!inside && info.isFile() && /\.pdf$/i.test(source)) pdfs.push(source);
      else dropped.push({ path: source, directory: info.isDirectory(), inside });
    }
    const plan = await planImport(fs, dropped, String(folder ?? ''));
    const imported = [];
    for (const item of plan.imported) {
      try {
        await moveIntoVault(fs.location, [item]);
        imported.push(item);
      } catch (error) {
        const done = importMessage(imported, plan.skipped);
        return { ...plan, imported, message: [done, `Move failed for ${path.basename(item.from)}. Remaining files were not processed. ${error}`].filter(Boolean).join(' ') };
      }
    }
    const message = importMessage(imported, plan.skipped);
    if (!pdfs.length) return { ...plan, message };
    let added;
    try {
      added = await copyPdfsIntoVault(fs.location, pdfs, pdfFolder);
    } catch (error) {
      return { ...plan, message: [message, `PDF copy failed. ${error}`].filter(Boolean).join(' ') };
    }
    added.forEach((to, i) => plan.imported.push({ from: pdfs[i], to, kind: 'attachment' }));
    return { ...plan, message: [message, `Copied ${added.length} PDF${added.length === 1 ? '' : 's'} to ${pdfFolder || 'Attachments'}.`].filter(Boolean).join(' ') };
  });
  // Books (Swift's EPUBBook): a vault EPUB is opened in memory and served at notebauer://book/<token>/,
  // its own origin, so a book's scripts can't reach the app. Chapters get the reader script.
  handle('universal:book-open', async (_event, token, id, script) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    if (typeof id !== 'string' || !/\.epub$/i.test(id) || id.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid vault EPUB path.');
    const root = await realpath(fs.location);
    const file = await realpath(path.join(root, ...id.split('/')));
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid vault EPUB path.');
    return openBookFile(file, script);
  });
  // A Zotero attachment's EPUB, served the same way.
  handle('universal:zotero-book-open', async (_event, attachment, script) => {
    const file = await zoteroAttachmentFile(attachment);
    if (!/\.epub$/i.test(file)) throw new Error('This Zotero attachment is not an EPUB.');
    return openBookFile(file, script);
  });
  async function openBookFile(file, script) {
    const info = await stat(file);
    const key = require('node:crypto').createHash('sha256').update(`${file}|${info.size}|${info.mtimeMs}`).digest('hex').slice(0, 24);
    if (!books.has(key)) books.set(key, { archive: readZip(new Uint8Array(await readFile(file))), script: String(script ?? '') });
    while (books.size > 8) books.delete(books.keys().next().value);
    return `notebauer://book/${key}/`;
  }
  // Add PDFs (reader.rs reader_import): copies into Attachments; PDFs already inside are linked.
  handle('universal:import-pdfs', async (event, token, folder) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Add PDFs', defaultPath: path.join(fs.location, 'Attachments'),
      properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF or EPUB', extensions: ['pdf', 'epub'] }],
    });
    if (result.canceled) return [];
    return copyPdfsIntoVault(fs.location, result.filePaths, folder);
  });
  // Web capture (capture.rs): the clipper endpoint and its queue live here; the main page takes clips.
  const clipper = require('./clipper.cjs');
  const windows = require('./windows.cjs');
  clipper.onReady(clip => {
    const main = windows.main();
    if (!main || main.isDestroyed()) return;
    // A finished clip saves itself, so the browser stays in front; one that starts a flashcard needs the window.
    if (!clip.direct || clip.make) {
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
    }
    main.webContents.send('universal:event', { name: 'notebauer-capture-ready', payload: null });
  });
  // Send to notebauer: the files Finder handed the app (sent-files.cjs), for the open vault.
  handle('universal:take-sent', async (_event, token) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    return require('./sent-files.cjs').take(fs.location);
  });
  // Card deep links waiting for the main window (deep-links.cjs).
  handle('universal:take-links', async () => require('./deep-links.cjs').take());
  handle('universal:clipper-code', async (_event, enable) => clipper.clipperCode(typeof enable === 'boolean' ? enable : undefined));
  handle('universal:take-capture', async () => clipper.takeCapture());
  // The browser extension ships inside the app (browser-clipper/); Settings shows its folder to load it.
  handle('universal:clipper-extension', async () => {
    const folder = path.join(__dirname, 'browser-clipper');
    const problem = await shell.openPath(folder);
    if (problem) throw new Error(problem);
    return folder;
  });
  handle('universal:zotero', async (_event, apiPath, params) => zoteroGet(apiPath, params));
  handle('universal:zotero-link', async (_event, action, payload) => zoteroLink(action, payload));
  // The plugin ships inside the app; Zotero installs it from the file.
  handle('universal:zotero-plugin', async () => { shell.showItemInFolder(path.join(__dirname, '.build', 'zotero', 'Notebauer for Zotero.xpi')); return null; });
  handle('universal:zotero-request', async (_event, request) => zoteroRequest(request));
  handle('universal:zotero-key', async (_event, action, value) => {
    if (action === 'get') {
      try { const key = JSON.parse(await readFile(zoteroKeyFile(), 'utf8')).key; return typeof key === 'string' ? key : null; } catch { return null; }
    }
    if (action !== 'set' || (value != null && (typeof value !== 'string' || !/^[A-Za-z0-9]{1,128}$/.test(value)))) throw new Error('Invalid Zotero key.');
    if (value == null) { await rm(zoteroKeyFile(), { force: true }); return null; }
    await persistPrivate(zoteroKeyFile(), JSON.stringify({ key: value }));
    return null;
  });
  // The attachment's file in Zotero's storage folder: its name, and its bytes unless only the name is asked for.
  handle('universal:zotero-file', async (_event, attachment, nameOnly) => {
    const file = await zoteroAttachmentFile(attachment);
    return { name: path.basename(file), bytes: nameOnly ? null : new Uint8Array(await readFile(file)) };
  });
  handle('universal:reveal', async (_event, token, relative) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    shell.showItemInFolder(relative ? path.join(fs.location, ...relative.split('/')) : fs.location);
  });
}

module.exports = { register, attach, scheduleSnapshots, requestQuit, serveBook };
