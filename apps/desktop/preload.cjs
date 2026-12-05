// Exposes the vault bridge to the shared interface; nothing else from Electron reaches the page.
const { contextBridge, ipcRenderer } = require('electron');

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
    saveAs: (token, folder, suggestion) => request('universal:save-as', token, folder, suggestion),
    readRecovery: key => request('universal:recovery-read', key),
    writeRecovery: (key, text) => request('universal:recovery-write', key, text),
    onClose(handler) {
      ipcRenderer.on('universal:close-requested', () => handler());
      return request('universal:close-handled');
    },
    closeConfirmed: () => request('universal:close-confirmed'),
    onChanged(handler) {
      const listener = (_event, change) => handler(change);
      ipcRenderer.on('universal:changed', listener);
      return () => ipcRenderer.removeListener('universal:changed', listener);
    },
  },
});
