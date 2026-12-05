import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import Workspace from './workspace';
import { capacitorVault } from './platform/capacitor';
import { electronPrinting, electronVault } from './platform/electron';
import '../../electron/styles.css';
import './workspace.css';

// Electron: the full desktop interface (moved from tauri/src) on the shared core.
if (window.notebauer && 'universal' in window.notebauer) {
  document.getElementById('app')!.id = 'root';
  void import('./desktop/main.jsx');
} else boot();

function boot() {
const vault = window.notebauer ? electronVault(window.notebauer) : Capacitor.isNativePlatform() ? capacitorVault : null;
const root = createRoot(document.getElementById('app')!);
if (vault) {
  root.render(<Workspace vault={vault} printing={window.notebauer && electronPrinting(window.notebauer)} />);
  if (import.meta.env.MODE === 'mobile' && Capacitor.isNativePlatform()) {
    void import('./platform/capacitor-printing').then(({ capacitorPrinting }) => {
      root.render(<Workspace vault={vault} printing={capacitorPrinting} />);
    });
  }
} else {
  root.render(<main className="welcome"><h1>Notebauer</h1><p>Open this workspace in Electron or the mobile app.</p></main>);
}
}
