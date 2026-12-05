import type { Board, BoardSnapshot } from './exposition';

export interface Note {
  id: string;
  title: string;
  text?: string;
  cardID?: string | null;
}

export interface OpenNote extends Note {
  text: string;
  revision: string;
}

export interface Library {
  name: string;
  cards: Note[];
  manuscripts: Note[];
}

export interface Vault {
  restore(): Promise<Library | null>;
  choose?(): Promise<Library | null>;
  read(id: string): Promise<OpenNote>;
  save(id: string, text: string, revision: string): Promise<OpenNote>;
  readBoards(): Promise<BoardSnapshot>;
  saveBoards(boards: Board[], revision: string | null): Promise<BoardSnapshot>;
}
