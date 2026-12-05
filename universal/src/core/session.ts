// The open vault and the library the desktop and mobile interfaces receive when it opens.
import type { FileSystem } from './fs.ts';
import { Drafts } from './drafts.ts';
import { Relocator } from './relocate.ts';
import { vaultKey, type Draft, type RecoveryStore } from './recovery.ts';
import { SearchIndex } from './search.ts';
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
  readonly relocator: Relocator;
  readonly id: number;
  /** Search, links and index subjects, kept current on save. */
  readonly index = new SearchIndex();

  readonly recovery: RecoveryStore | null;
  /** Hash of the vault location; set by library(). Tags recovery data and events. */
  key = '';

  constructor(fs: FileSystem, recovery: RecoveryStore | null = null) {
    this.vault = new Vault(fs);
    this.drafts = new Drafts(this.vault);
    this.relocator = new Relocator(this.vault, { forget: id => this.forget(id), remember: (id, text) => this.remember(id, text) });
    this.id = nextSession++;
    this.recovery = recovery;
  }

  async library(): Promise<Library> {
    const { cards, folders, texts } = await this.vault.listWithFolders();
    this.index.clear();
    for (const card of cards) this.index.update(card, texts.get(card.id) ?? '');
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
    this.index.update(describe(id, text, Date.now()), text);
  }

  forget(id: string) {
    this.index.remove(id);
  }

  search(query: string, manuscripts: boolean): string[] {
    return this.index.find(query, manuscripts);
  }
}
