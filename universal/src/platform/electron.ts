import type { Library, OpenNote, Vault } from '../vault';

interface DesktopBridge {
  restoreVault(): Promise<Library | null>;
  openVault(): Promise<Library | null>;
  readCard(id: string): Promise<OpenNote>;
  saveCard(id: string, text: string, revision: string): Promise<OpenNote>;
}

export function electronVault(bridge: DesktopBridge): Vault {
  return {
    restore: () => bridge.restoreVault(),
    choose: () => bridge.openVault(),
    read: id => bridge.readCard(id),
    save: (id, text, revision) => bridge.saveCard(id, text, revision),
  };
}

declare global {
  interface Window { notebauer?: DesktopBridge }
}
