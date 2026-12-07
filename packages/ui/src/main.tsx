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
  // The formatting bar replaces iOS's own ‹ › Done bar above the keyboard (two bars stacked otherwise).
  if (Capacitor.getPlatform() === 'ios') void import('@capacitor/keyboard').then(({ Keyboard }) => Keyboard.setAccessoryBarVisible({ isVisible: false })).catch(() => {});
}
// iPhone and iPad get the native mobile interface; NOTEBAUER_DESKTOP_LAYOUT keeps the desktop one
// reachable there. In Electron, ?layout=phone or ?layout=tablet shows the mobile interface (tests).
const requested = new URLSearchParams(location.search).get('layout');
const mobile = (Capacitor.isNativePlatform() && !localStorage.getItem('NOTEBAUER_DESKTOP_LAYOUT')) || requested === 'phone' || requested === 'tablet';
if (window.notebauer && 'universal' in window.notebauer && mobile) {
  void import('./mobile/app.jsx').then(({ boot: start }) => start(document.getElementById('app')!));
} else if (window.notebauer && 'universal' in window.notebauer) {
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
