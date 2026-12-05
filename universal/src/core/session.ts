// The open vault and the library the desktop and mobile interfaces receive when it opens.
import type { FileSystem } from './fs.ts';
import { folded } from './text.ts';
import { describe, Vault, type Card } from './vault.ts';

export interface Library {
  name: string;
  path: string;
  cards: Card[];
  folders: string[];
  session: number;
  recovery_key: string;
  recovery: null;
  recovery_error: string | null;
}

let nextSession = 1;

export class Session {
  readonly vault: Vault;
  readonly id: number;
  /** Lowercased, NFC text per card for search, kept current on save. */
  private texts = new Map<string, string>();
  private cards = new Map<string, Card>();

  constructor(fs: FileSystem) {
    this.vault = new Vault(fs);
    this.id = nextSession++;
  }

  get key() { return this.vault.fs.location; }

  async library(): Promise<Library> {
    const { cards, folders, texts } = await this.vault.listWithFolders();
    this.texts = new Map([...texts].map(([id, text]) => [id, folded(text)]));
    this.cards = new Map(cards.map(card => [card.id, card]));
    return {
      name: this.vault.name, path: this.vault.fs.location, cards, folders, session: this.id,
      recovery_key: this.key, recovery: null, recovery_error: null,
    };
  }

  remember(id: string, text: string) {
    this.texts.set(id, folded(text));
    this.cards.set(id, describe(id, text, Date.now()));
  }

  /** Cards whose title, ID or text contain every word of the query. Manuscripts or cards only.
   * Interim: the Rust index (search.rs) with ranking is ported next. */
  search(query: string, manuscripts: boolean): string[] {
    const words = folded(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const matches: Array<[number, string]> = [];
    for (const [id, card] of this.cards) {
      if (card.manuscript !== manuscripts) continue;
      const title = folded(`${card.title} ${card.number ?? ''}`);
      const text = this.texts.get(id) ?? '';
      if (!words.every(word => title.includes(word) || text.includes(word))) continue;
      matches.push([words.every(word => title.includes(word)) ? 0 : 1, id]);
    }
    return matches.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).map(([, id]) => id);
  }
}
