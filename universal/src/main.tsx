import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import Workspace from './workspace';
import { capacitorVault } from './platform/capacitor';
import { electronPrinting, electronVault } from './platform/electron';
import '../../electron/styles.css';
import './workspace.css';

const vault = window.notebauer ? electronVault(window.notebauer) : Capacitor.isNativePlatform() ? capacitorVault : null;
const printing = window.notebauer && electronPrinting(window.notebauer);
createRoot(document.getElementById('app')!).render(vault
  ? <Workspace vault={vault} printing={printing} />
  : <main className="welcome"><h1>Notebauer</h1><p>Open this workspace in Electron or the mobile app.</p></main>);
