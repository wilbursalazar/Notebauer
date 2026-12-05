// Exposes the vault bridge to the shared interface; nothing else from Electron reaches the page.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Files dragged in from Finder: the preload reads their paths and tells the main process, which
// moves only those; the page gets the paths and the drop point.
let dropHandler = null;
window.addEventListener('dragover', event => {
  if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
}, true);
window.addEventListener('drop', event => {
  const files = [...(event.dataTransfer?.files ?? [])];
  if (!files.length) return;
  event.preventDefault();
  event.stopPropagation();
  const paths = files.map(file => webUtils.getPathForFile(file)).filter(Boolean);
  if (!paths.length) return;
  const { clientX: x, clientY: y } = event;
  void ipcRenderer.invoke('universal:dropped', paths).then(() => dropHandler?.({ paths, x, y }));
}, true);

async function request(channel, ...args) {
  const { value, error } = await ipcRenderer.invoke(channel, ...args);
  if (error) throw new Error(error);
  return value;
}

contextBridge.exposeInMainWorld('notebauer', {
  universal: {
    choose: () => request('universal:choose'),
    restore: () => request('universal:restore'),
    fs: (token, op, ...args) => request('universal:fs', token, op, ...args),
    zoom: factor => request('universal:zoom', factor),
    quit: () => request('universal:quit'),
    fullscreen: value => request('universal:fullscreen', value),
    reveal: (token, relative) => request('universal:reveal', token, relative),
    print: pages => request('universal:print', pages),
    openExternal: url => request('universal:open-external', url),
    saveAs: (token, folder, suggestion, from) => request('universal:save-as', token, folder, suggestion, from),
    openMarkdown: token => request('universal:open-markdown', token),
    reopenExternal: file => request('universal:reopen-external', file),
    readRecovery: key => request('universal:recovery-read', key),
    writeRecovery: (key, text) => request('universal:recovery-write', key, text),
    onClose(handler) {
      ipcRenderer.on('universal:close-requested', () => handler());
      return request('universal:close-handled');
    },
    closeConfirmed: () => request('universal:close-confirmed'),
    importDropped: (token, folder) => request('universal:import-dropped', token, folder),
    onDrop(handler) { dropHandler = handler; },
    onChanged(handler) {
      const listener = (_event, change) => handler(change);
      ipcRenderer.on('universal:changed', listener);
      return () => ipcRenderer.removeListener('universal:changed', listener);
    },
  },
});
