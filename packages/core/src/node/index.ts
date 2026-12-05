// What Electron's main process takes from the shared core (bundled into apps/desktop/.build).
export { nodeFileSystem, moveIntoVault } from './node-fs.ts';
export { planImport, importMessage } from '../import.ts';
