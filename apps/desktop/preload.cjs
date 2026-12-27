// Exposes the vault bridge to the shared interface; nothing else from Electron reaches the page.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// Files dragged in from Finder: the preload reads their paths and tells the main process, which
// moves only those; the page gets the paths and the drop point.
let dropHandler = null;
// A picture dropped on a card (its text or its preview) is the page's: it copies the picture in and shows it there.
const CARD = '#live-editor, .side-card-body, .print-preview';
const isPicture = file => file.type.startsWith('image/') || /\.(heic|heif|tiff?)$/i.test(file.name);
window.addEventListener('dragover', event => {
  if (!event.dataTransfer?.types?.includes('Files')) return;
  event.preventDefault();
  if (event.target.closest?.(CARD)) event.dataTransfer.dropEffect = 'copy';
  if ([...event.dataTransfer.items].some(item => item.type === 'application/pdf')) {
    event.dataTransfer.dropEffect = 'copy';
    event.target.closest?.('.library-folder[data-place]')?.classList.add('library-drop-target');
  }
}, true);
window.addEventListener('drop', event => {
  const all = [...(event.dataTransfer?.files ?? [])];
  const files = event.target.closest?.(CARD) ? all.filter(file => !isPicture(file)) : all;
  if (!files.length || event.target.closest?.('.flash-box')) return; // a picture for a flashcard: the box takes it itself
  event.preventDefault();
  if (files.length === all.length) event.stopPropagation();
  const paths = files.map(file => webUtils.getPathForFile(file)).filter(Boolean);
  if (!paths.length) return;
  const { clientX: x, clientY: y } = event;
  const row = event.target.closest?.('.library-folders [data-path]');
  const folderPath = row?.dataset.path;
  row?.classList.remove('library-drop-target');
  void ipcRenderer.invoke('universal:dropped', paths).then(() => dropHandler?.({ paths, x, y, folderPath }));
}, true);

async function request(channel, ...args) {
  const { value, error } = await ipcRenderer.invoke(channel, ...args);
  if (error) throw new Error(error);
  return value;
}

const windowLabel = process.argv.find(arg => arg.startsWith('--notebauer-window='))?.slice('--notebauer-window='.length) ?? 'main';

contextBridge.exposeInMainWorld('notebauer', {
  universal: {
    windowLabel,
    // The system's spelling checker: what a misspelled word could be, or null if it is spelled well.
    spelling: word => (webFrame.isWordMisspelled(word) ? webFrame.getWordSuggestions(word) : null),
    learnWord: word => request('universal:learn-word', word),
    // Windows: the main page hosts the shared core; other windows relay commands to it.
    openWindow: (label, options) => request('universal:window-open', label, options),
    focusWindow: label => request('universal:window-focus', label),
    destroyWindow: label => request('universal:window-destroy', label),
    setWindowTitle: (label, title) => request('universal:window-title', label, title),
    windowExists: label => request('universal:window-exists', label),
    relay: (command, args) => request('universal:relay', command, args),
    emitTo: (label, name, payload) => request('universal:emit-to', label, name, payload),
    onRelay(handler) {
      ipcRenderer.on('universal:relay-request', async (_event, { id, label, command, args }) => {
        try { ipcRenderer.send('universal:relay-response', { id, value: await handler(command, args, label) }); }
        catch (error) { ipcRenderer.send('universal:relay-response', { id, error: String(error?.message ?? error) }); }
      });
    },
    onWindowEvent(handler) { ipcRenderer.on('universal:event', (_event, { name, payload }) => handler(name, payload)); },
    onWindowClosed(handler) { ipcRenderer.on('universal:window-closed', (_event, label) => handler(label)); },
    choose: () => request('universal:choose'),
    restore: () => request('universal:restore'),
    bulk: true, // tree and readTexts: the vault in a few calls
    fs: (token, op, ...args) => request('universal:fs', token, op, ...args),
    zoom: factor => request('universal:zoom', factor),
    quit: () => request('universal:quit'),
    fullscreen: value => request('universal:fullscreen', value),
    reveal: (token, relative) => request('universal:reveal', token, relative),
    print: job => request('universal:print', job),
    defaultPaper: () => request('universal:default-paper'),
    exportPdf: (pdf, name) => request('universal:export-pdf', pdf, name),
    addonDownload: (id, version) => request('universal:addon-download', id, version),
    library: file => request('universal:library', file ?? null),
    lookupSource: value => request('universal:lookup-source', String(value ?? '')),
    addonToken: (token, id, value) => request('universal:addon-token', token, id, value),
    addonFile: (token, id, action, payload) => request('universal:addon-file', token, id, action, payload),
    addonNetworkGet: (token, id, url) => request('universal:addon-network-get', token, id, url),
    exportTheme: (text, name) => request('universal:export-theme', text, name),
    quickCapture: (title, thought) => request('universal:quick-capture', title, thought),
    captureShortcut: choice => request('universal:capture-shortcut', choice),
    updates: (op, value) => request('universal:updates', op ?? 'read', value),
    snapshots: (op, name, id) => request('universal:snapshots', op, name, id),
    openExternal: url => request('universal:open-external', url),
    openBluetoothSettings: () => request('universal:open-bluetooth-settings'),
    saveAs: (token, folder, suggestion, from) => request('universal:save-as', token, folder, suggestion, from),
    openMarkdown: token => request('universal:open-markdown', token),
    ankiOpen: token => request('universal:anki-open', token),
    ankiMedia: (id, name) => request('universal:anki-media', id, name),
    ankiClose: id => request('universal:anki-close', id),
    importPdfs: (token, folder, pictures) => request('universal:import-pdfs', token, folder, pictures),
    openBook: (token, id, script) => request('universal:book-open', token, id, script),
    zotero: (path, params) => request('universal:zotero', path, params),
    zoteroRequest: request_ => request('universal:zotero-request', request_),
    zoteroLink: (action, payload) => request('universal:zotero-link', action, payload),
    zoteroPlugin: () => request('universal:zotero-plugin'),
    zoteroKey: (action, value) => request('universal:zotero-key', action, value),
    zoteroFile: (attachment, nameOnly) => request('universal:zotero-file', attachment, Boolean(nameOnly)),
    zoteroBook: (attachment, script) => request('universal:zotero-book-open', attachment, script),
    clipperCode: enable => request('universal:clipper-code', enable),
    clipperExtension: () => request('universal:clipper-extension'),
    takeCapture: () => request('universal:take-capture'),
    reopenExternal: file => request('universal:reopen-external', file),
    readRecovery: key => request('universal:recovery-read', key),
    writeRecovery: (key, text) => request('universal:recovery-write', key, text),
    onClose(handler) {
      ipcRenderer.on('universal:close-requested', () => handler());
      return request('universal:close-handled');
    },
    closeConfirmed: (allowed = true) => request('universal:close-confirmed', allowed),
    pictureJpeg: bytes => request('universal:picture-jpeg', bytes),
    importDropped: (token, folder, pdfFolder) => request('universal:import-dropped', token, folder, pdfFolder),
    takeSent: token => request('universal:take-sent', token),
    takeLinks: () => request('universal:take-links'),
    onDrop(handler) { dropHandler = handler; },
    onChanged(handler) {
      const listener = (_event, change) => handler(change);
      ipcRenderer.on('universal:changed', listener);
      return () => ipcRenderer.removeListener('universal:changed', listener);
    },
  },
});
