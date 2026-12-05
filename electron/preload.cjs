const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  restoreVault: () => request('vault:restore'),
  openVault: () => request('vault:open'),
  switchVault: id => request('vault:switch', id),
  revealVault: () => request('vault:reveal'),
  listCards: () => request('vault:list'),
  vaultChanges: (folder, paths) => request('vault:changes', folder, paths),
  onVaultChange: callback => {
    ipcRenderer.on('vault:changed', (_event, folder, paths, error) => callback(folder, paths, error));
  },
  onFileDrop: (destination, receive) => {
    window.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = destination(event.clientX, event.clientY) ? 'move' : 'none';
    }, true);
    window.addEventListener('drop', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted) return;
      const target = destination(event.clientX, event.clientY);
      if (!target) return;
      const files = Array.from(event.dataTransfer.files, file => webUtils.getPathForFile(file)).filter(Boolean);
      if (!files.length) return;
      receive(target, () => request('vault:drop', target.folder, files));
    }, true);
  },
  readCard: id => request('card:read', id),
  saveCard: (id, text, revision) => request('card:save', id, text, revision),
  createCard: draft => request('card:create', draft),
  readBoards: () => request('boards:read'),
  writeBoards: (boards, revision) => request('boards:write', boards, revision),
  importPDF: () => request('pdf:import'),
  openPDF: id => request('pdf:open', id),
  openAttachment: id => request('attachment:open', id),
  highlightPDF: (id, draft) => request('pdf:highlight', id, draft),
  makeHighlightCard: (id, highlight) => request('pdf:card', id, highlight),
  printContext: (id, text, cards, fallback) => request('card:print-context', id, text, cards, fallback),
  exportPDF: (id, text, format, options) => request('card:pdf', id, text, format, options),
  savePDFBesideCard: (id, text, format, options) => request('card:save-pdf', id, text, format, options),
  previewPDF: (id, text, format, options) => request('card:preview', id, text, format, options),
  print: (id, text, format, options) => request('card:print', id, text, format, options),
  printScopes: pendingID => request('vault:print-scopes', pendingID),
  printBatch: (scope, folder, orientation, options) => request('vault:print', scope, folder, orientation, options),
  openExternal: link => request('link:external', link),
});
