import { Capacitor } from '@capacitor/core';

// On iPhone and iPad the vault is reached through the NotebauerVault plugin; the mobile check runs in Electron and
// already has its bridge.
if (Capacitor.isNativePlatform()) {
  const { capacitorBridge } = await import('../platform/capacitor-bridge.ts');
  window.notebauer = { universal: capacitorBridge };
  // The formatting bar replaces iOS's own ‹ › Done bar above the keyboard (two bars stacked otherwise).
  if (Capacitor.getPlatform() === 'ios') void import('@capacitor/keyboard').then(({ Keyboard }) => Keyboard.setAccessoryBarVisible({ isVisible: false })).catch(() => {});
}
const { boot } = await import('./app.jsx');
boot(document.getElementById('app')!);
