import type { Library, Note, OpenNote, Vault } from '../vault';
import type { Board, BoardSnapshot } from '../exposition';
import type { Paper, PrintOptions, Printing } from '../printing';

interface DesktopBridge {
  restoreVault(): Promise<Library | null>;
  openVault(): Promise<Library | null>;
  readCard(id: string): Promise<OpenNote>;
  saveCard(id: string, text: string, revision: string): Promise<OpenNote>;
  readBoards(): Promise<BoardSnapshot>;
  writeBoards(boards: Board[], revision: string | null): Promise<BoardSnapshot>;
  printContext(id: string, text: string, cards: Note[], fallback: Paper): ReturnType<Printing['context']>;
  printScopes(dirtyId?: string): ReturnType<NonNullable<Printing['scopes']>>;
  previewPDF(id: string, text: string, paper: Paper, options: PrintOptions): ReturnType<Printing['preview']>;
  exportPDF(id: string, text: string, paper: Paper, options: PrintOptions): ReturnType<Printing['exportPDF']>;
  savePDFBesideCard(id: string, text: string, paper: Paper, options: PrintOptions): ReturnType<Printing['saveBeside']>;
  print(id: string, text: string, paper: Paper, options: PrintOptions): ReturnType<Printing['print']>;
  printBatch(...args: Parameters<NonNullable<Printing['batch']>>): ReturnType<NonNullable<Printing['batch']>>;
  openExternal(url: string): ReturnType<Printing['openExternal']>;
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

export function electronPrinting(bridge: DesktopBridge): Printing {
  return {
    context: ({ id, text }, cards, fallback) => bridge.printContext(id, text, cards.map(({ id, title, cardID }) => ({ id, title, cardID })), fallback),
    scopes: id => bridge.printScopes(id),
    preview: ({ id, text }, paper, options) => bridge.previewPDF(id, text, paper, options),
    async preparePreview(data, stage, options) {
      const url = new URL('/pdf-preview.mjs', window.location.href).href;
      const { preparePreview } = await import(/* @vite-ignore */ url) as Pick<Printing, 'preparePreview'>;
      return preparePreview(data, stage, options);
    },
    exportPDF: ({ id, text }, paper, options) => bridge.exportPDF(id, text, paper, options),
    saveBeside: ({ id, text }, paper, options) => bridge.savePDFBesideCard(id, text, paper, options),
    print: ({ id, text }, paper, options) => bridge.print(id, text, paper, options),
    batch: (...args) => bridge.printBatch(...args),
    openExternal: url => bridge.openExternal(url),
  };
}

declare global {
  interface Window { notebauer?: DesktopBridge }
}
