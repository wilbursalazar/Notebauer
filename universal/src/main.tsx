import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import Workspace from './workspace';
import { capacitorVault } from './platform/capacitor';
import { electronVault } from './platform/electron';
import '../../electron/styles.css';
import './workspace.css';

const vault = window.notebauer ? electronVault(window.notebauer) : Capacitor.isNativePlatform() ? capacitorVault : null;
createRoot(document.getElementById('app')!).render(vault
  ? <Workspace vault={vault} />
  : <main className="welcome"><h1>Notebauer</h1><p>Open this workspace in Electron or the mobile app.</p></main>);
