// Main-process side of the universal app's platform layer. The renderer runs the shared core and
// reaches the vault only through these file primitives, confined to a folder the user chose.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { nodeFileSystem } = require('./.build/node-fs.cjs');

const vaults = new Map(); // token -> FileSystem
let nextToken = 1;

const OPS = new Set(['list', 'stat', 'readText', 'readBytes', 'writeText', 'writeBytes', 'mkdir', 'rename', 'remove', 'trash']);
const lastVaultFile = () => path.join(app.getPath('userData'), 'universal-last-vault.json');

async function open(folder, remember) {
  const fs = await nodeFileSystem(folder, absolute => shell.trashItem(absolute));
  const token = nextToken++;
  vaults.set(token, fs);
  if (remember) {
    await mkdir(path.dirname(lastVaultFile()), { recursive: true });
    await writeFile(lastVaultFile(), JSON.stringify({ path: fs.location }));
  }
  return { token, name: fs.name, location: fs.location };
}

function register(isTrusted) {
  const handle = (channel, action) => ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) return { error: 'Unknown vault request.' };
    try { return { value: await action(event, ...args) }; } catch (error) { return { error: error.message, code: error.code }; }
  });
  handle('universal:choose', async event => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(owner, { title: 'Open Notebauer Vault', properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    return open(result.filePaths[0], true);
  });
  handle('universal:restore', async () => {
    let saved;
    try { saved = JSON.parse(await readFile(lastVaultFile(), 'utf8')); } catch { return null; }
    if (!saved?.path) return null;
    return open(saved.path, false);
  });
  handle('universal:fs', async (_event, token, op, ...args) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    if (!OPS.has(op)) throw new Error('Unknown file operation.');
    return fs[op](...args);
  });
  handle('universal:zoom', async (event, factor) => { event.sender.setZoomFactor(Number(factor) || 1); });
  handle('universal:quit', async event => { BrowserWindow.fromWebContents(event.sender)?.close(); });
  handle('universal:fullscreen', async (event, value) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (typeof value === 'boolean') owner?.setFullScreen(value);
    return owner?.isFullScreen() ?? false;
  });
  handle('universal:reveal', async (_event, token, relative) => {
    const fs = vaults.get(token);
    if (!fs) throw new Error('The vault is no longer open.');
    shell.showItemInFolder(relative ? path.join(fs.location, ...relative.split('/')) : fs.location);
  });
}

module.exports = { register };
