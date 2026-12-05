import type { Library, OpenNote, Vault } from '../vault';
import type { Board, BoardSnapshot } from '../exposition';

interface DesktopBridge {
  restoreVault(): Promise<Library | null>;
  openVault(): Promise<Library | null>;
  readCard(id: string): Promise<OpenNote>;
  saveCard(id: string, text: string, revision: string): Promise<OpenNote>;
  readBoards(): Promise<BoardSnapshot>;
  writeBoards(boards: Board[], revision: string | null): Promise<BoardSnapshot>;
}

export function electronVault(bridge: DesktopBridge): Vault {
  return {
    restore: () => bridge.restoreVault(),
    choose: () => bridge.openVault(),
    read: id => bridge.readCard(id),
    save: (id, text, revision) => bridge.saveCard(id, text, revision),
    readBoards: () => bridge.readBoards(),
    saveBoards: (boards, revision) => bridge.writeBoards(boards, revision),
  };
}

declare global {
  interface Window { notebauer?: DesktopBridge }
}
