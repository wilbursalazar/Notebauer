// What Electron's main process takes from the shared core (bundled into apps/desktop/.build).
export { nodeFileSystem, moveIntoVault, copyPdfsIntoVault } from './node-fs.ts';
export { planImport, importMessage } from '../import.ts';
export { ZOTERO_PATH } from '../zotero.ts';
export { validateClip, MAX_CLIP } from '../capture.ts';
export { Vault } from '../vault.ts';
export { ADDONS_FOLDER, ENABLED_ADDONS_FILE, parseManifest } from '../addons.ts';
export { addonNetworkURL } from '../addon-network.ts';
export { saveCapture } from '../quick-capture.ts';
export { VaultSnapshots, snapshotName } from './snapshots.ts';
export { readZip } from '../zip.ts';
export { ZOTERO_ANNOTATION_PATH } from '../zotero-annotations.ts';
export { ZOTERO_LINK } from '../zotero-link.ts';
export { LIBRARY_CATALOG, libraryFileURL, THEME_EXTENSION } from '../themes.ts';
export { readAnkiPackage } from './anki-package.ts';
