import type { Note } from './vault';

export type Paper = 'portrait' | 'landscape' | 'document';
export type PrintScope = 'current' | 'changed' | 'folder';
export type PrintDocument = Pick<Note, 'id' | 'title'> & { text: string };

export interface PrintOptions {
  fontSize: number;
  margin: number;
  color: 'black' | 'color';
  dotGrid: boolean;
  justify: boolean;
  hyphenate: boolean;
  showLinkNumbers: boolean;
  links?: Record<string, { title?: string; number?: string | null }>;
}

export interface PrintPDF {
  data: Uint8Array;
  engine: 'typst' | 'basic';
}

export interface PrintPreview {
  count: number;
  dispose(): void;
  mount(): void;
}

export interface PrintPreviewOptions {
  fitWidth: boolean;
  zoom: number;
  onError(error: Error): void;
  onFollow(url: string, wiki: boolean): void;
}

export interface PrintScopes {
  folders: string[];
  changed: number;
}

export interface PrintBatch {
  count: number;
  printedJobs: number;
  canceled: boolean;
  error?: string;
}

export interface Printing {
  context(document: PrintDocument, cards: Note[], fallback: Paper): Promise<{ paper: Paper; links: PrintOptions['links'] }>;
  scopes?(dirtyId?: string): Promise<PrintScopes>;
  preview(document: PrintDocument, paper: Paper, options: PrintOptions): Promise<PrintPDF>;
  preparePreview(data: Uint8Array, stage: HTMLElement, options: PrintPreviewOptions): Promise<PrintPreview>;
  exportPDF(document: PrintDocument, paper: Paper, options: PrintOptions): Promise<PrintPDF['engine'] | false>;
  saveBeside(document: PrintDocument, paper: Paper, options: PrintOptions): Promise<{ name: string; engine: PrintPDF['engine'] }>;
  print(document: PrintDocument, paper: Paper, options: PrintOptions): Promise<boolean>;
  batch?(scope: Exclude<PrintScope, 'current'>, folder: string, fallback: Exclude<Paper, 'document'>, options: PrintOptions): Promise<PrintBatch>;
  openExternal(url: string): Promise<void>;
}
