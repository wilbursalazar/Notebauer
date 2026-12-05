import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import Workspace from './mobile/workspace';
import { capacitorVault } from './platform/capacitor';
import './shared/styles.css';
import './mobile/workspace.css';

// The Notebauer interface on the shared core: Electron provides the vault bridge in its preload;
// on iPhone, iPad and Android the NotebauerVault plugin does. NOTEBAUER_WORKSPACE keeps Codex's
// mobile workspace reachable while the native mobile interface is built.
if (Capacitor.isNativePlatform() && !localStorage.getItem('NOTEBAUER_WORKSPACE')) {
  const { capacitorBridge } = await import('./platform/capacitor-bridge.ts');
  window.notebauer = { universal: capacitorBridge };
}
if (window.notebauer && 'universal' in window.notebauer) {
  document.getElementById('app')!.id = 'root';
  void import('./desktop/main.jsx');
} else boot();

function boot() {
const vault = Capacitor.isNativePlatform() ? capacitorVault : null;
const root = createRoot(document.getElementById('app')!);
if (vault) {
  root.render(<Workspace vault={vault} />);
  if (import.meta.env.MODE === 'mobile' && Capacitor.isNativePlatform()) {
    void import('./platform/capacitor-printing').then(({ capacitorPrinting }) => {
      root.render(<Workspace vault={vault} printing={capacitorPrinting} />);
    });
  }
} else {
  root.render(<main className="welcome"><h1>Notebauer</h1><p>Open this workspace in Electron or the mobile app.</p></main>);
}
}
