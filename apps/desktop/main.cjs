// The Electron shell: one window serving the shared interface from packages/ui/dist, with vault
// access, recovery, watching and dialogs in bridge.cjs. Shared logic never runs here.
const { app, BrowserWindow, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const bridge = require('./bridge.cjs');

if (!process.argv.some(arg => arg.startsWith('--user-data-dir='))) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Notebauer Workspace Preview'));
}

const dist = path.join(__dirname, '..', '..', 'packages', 'ui', 'dist');
const ASSET = /^(?:index\.html|assets\/[\w.-]+\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|wasm)|typst-mobile\/(?:manifest\.json|fonts\/[\w.-]+\.(?:otf|ttf)|packages\/[\w.-]+\.tar\.gz))$/;

protocol.registerSchemesAsPrivileged([{ scheme: 'notebauer', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function serveApp(request) {
  const url = new URL(request.url);
  const resource = url.pathname.slice(1);
  if (url.hostname !== 'app' || !ASSET.test(resource)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(path.join(dist, resource)).href);
}

let window;

function createWindow() {
  window = new BrowserWindow({
    width: 1120, height: 760, minWidth: 610, minHeight: 460,
    backgroundColor: '#f8f6f0',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', event => event.preventDefault());
  bridge.attach(window);
  window.on('closed', () => { window = null; });
  window.loadURL('notebauer://app/index.html');
}

app.whenReady().then(() => {
  protocol.handle('notebauer', serveApp);
  bridge.register(event => Boolean(window) && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame);
  createWindow();
});
app.on('activate', () => { if (!window) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
