// The open vault and the library the desktop and mobile interfaces receive when it opens.
import type { FileSystem } from './fs.ts';
import { Drafts } from './drafts.ts';
import { vaultKey, type Draft, type RecoveryStore } from './recovery.ts';
import { folded } from './text.ts';
import { describe, Vault, type Card } from './vault.ts';

export interface Library {
  name: string;
  path: string;
  cards: Card[];
  folders: string[];
  session: number;
  recovery_key: string;
  recovery: Draft | null;
  recovery_error: string | null;
}

let nextSession = 1;

export class Session {
  readonly vault: Vault;
  readonly drafts: Drafts;
  readonly id: number;
  /** Lowercased, NFC text per card for search, kept current on save. */
  private texts = new Map<string, string>();
  private cards = new Map<string, Card>();

  readonly recovery: RecoveryStore | null;
  /** Hash of the vault location; set by library(). Tags recovery data and events. */
  key = '';

  constructor(fs: FileSystem, recovery: RecoveryStore | null = null) {
    this.vault = new Vault(fs);
    this.drafts = new Drafts(this.vault);
    this.id = nextSession++;
    this.recovery = recovery;
  }

  async library(): Promise<Library> {
    const { cards, folders, texts } = await this.vault.listWithFolders();
    this.texts = new Map([...texts].map(([id, text]) => [id, folded(text)]));
    this.cards = new Map(cards.map(card => [card.id, card]));
    this.key = await vaultKey(this.vault.fs.location);
    let recovery: Draft | null = null;
    let recoveryError: string | null = this.recovery ? null : 'Vault recovery data is unavailable.';
    try {
      recovery = await this.recovery?.read(this.key) ?? null;
    } catch (error) {
      recoveryError = `Could not read the recovered draft: ${error instanceof Error ? error.message : error}`;
    }
    return {
      name: this.vault.name, path: this.vault.fs.location, cards, folders, session: this.id,
      recovery_key: this.key, recovery, recovery_error: recoveryError,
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
