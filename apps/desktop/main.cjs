// The Electron shell: windows (windows.cjs) serving the shared interface from packages/ui/dist, with vault
// access, recovery, watching and dialogs in bridge.cjs. Shared logic never runs here.
const { app, BrowserWindow, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const bridge = require('./bridge.cjs');
const sent = require('./sent-files.cjs'); // listens for Finder's open-file before 'ready'
const links = require('./deep-links.cjs'); // and for notebauer://card links (open-url)

// Release builds (electron-builder.cjs) name their own profile in package.json; checkouts and the
// Preview test drives use the pre-beta one. A release's first launch starts from a copy of the
// pre-beta profile, so testers keep their vault, settings and drafts.
const PREVIEW_PROFILE = 'Notebauer Workspace Preview';
if (!process.argv.some(arg => arg.startsWith('--user-data-dir='))) {
  const profile = require('./package.json').notebauerProfile || PREVIEW_PROFILE;
  const target = path.join(app.getPath('appData'), profile);
  const fs = require('node:fs');
  const preview = path.join(app.getPath('appData'), PREVIEW_PROFILE);
  if (profile !== PREVIEW_PROFILE && !fs.existsSync(target) && fs.existsSync(preview)) {
    try { fs.cpSync(preview, target, { recursive: true, filter: source => !/Singleton|\.lock$|LOCK$/.test(path.basename(source)) }); }
    catch { /* start fresh */ }
  }
  app.setPath('userData', target);
}

// One copy per profile: a second launch (Windows and Linux open card links that way) hands its
// command line to the first and quits.
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.on('second-instance', (_event, argv) => {
  if (links.fromArgs(argv)) return;
  const main = require('./windows.cjs').main();
  if (main) { if (main.isMinimized()) main.restore(); main.show(); main.focus(); }
});

// A packaged app (package-mac.cjs) carries the interface in ./ui; a checkout serves packages/ui/dist.
const bundled = path.join(__dirname, 'ui');
// The mobile check opens the iPhone and iPad build in this shell (never in a packaged app).
const dist = !app.isPackaged && process.env.NOTEBAUER_UI ? process.env.NOTEBAUER_UI : require('node:fs').existsSync(bundled) ? bundled : path.join(__dirname, '..', '..', 'packages', 'ui', 'dist');
const ASSET = /^(?:index\.html|assets\/[\w.-]+\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|wasm)|typst-mobile\/(?:manifest\.json|fonts\/[\w.-]+\.(?:otf|ttf)|packages\/[\w.-]+\.tar\.gz|pdfjs\/(?:cmaps\/[\w.-]+\.bcmap|standard_fonts\/[\w.-]+\.(?:pfb|ttf)|wasm\/[\w.-]+\.(?:wasm|js))))$/;

protocol.registerSchemesAsPrivileged([{ scheme: 'notebauer', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function serveApp(request) {
  const url = new URL(request.url);
  const resource = url.pathname.slice(1);
  if (url.hostname === 'book') return bridge.serveBook(request);
  if (url.hostname !== 'app' || !ASSET.test(resource)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(path.join(dist, resource)).href);
}

const windows = require('./windows.cjs');
windows.onAttach((window, label) => bridge.attach(window, label));

function createWindow() {
  return windows.create('main', { width: 1120, height: 760, minWidth: 610, minHeight: 460 });
}

app.whenReady().then(() => {
  protocol.handle('notebauer', serveApp);
  bridge.register(event => {
    const label = windows.labelOf(event.sender);
    return Boolean(label) && event.senderFrame === event.sender.mainFrame;
  });
  createWindow();
  links.register();
  links.onLink(() => {
    const main = windows.main() ?? createWindow();
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    main.webContents.send('universal:event', { name: 'notebauer-card-link', payload: null });
  });
  sent.onSent(() => {
    const main = windows.main() ?? createWindow();
    if (main.isMinimized()) main.restore();
    main.show();
    main.webContents.send('universal:event', { name: 'notebauer-files-sent', payload: null });
  });
  const capture = require('./quick-capture.cjs');
  const rebuildMenu = require('./menu.cjs').install({ captureLabel: capture.currentLabel, showCapture: () => capture.show() });
  capture.onChange(() => rebuildMenu?.());
  void capture.start({ globals: !process.env.NOTEBAUER_NO_GLOBALS });
  if (!process.env.NOTEBAUER_NO_GLOBALS) bridge.scheduleSnapshots();
  require('./updates.cjs').start();
  require('./finder-service.cjs').install();
});
app.on('activate', () => { if (!windows.main()) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
