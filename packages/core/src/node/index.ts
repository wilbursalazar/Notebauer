// What Electron's main process takes from the shared core (bundled into apps/desktop/.build).
export { nodeFileSystem, moveIntoVault, copyPdfsIntoVault } from './node-fs.ts';
export { planImport, importMessage } from '../import.ts';
export { ZOTERO_PATH } from '../zotero.ts';
export { validateClip, MAX_CLIP } from '../capture.ts';
