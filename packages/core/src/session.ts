// The open vault and the library the desktop and mobile interfaces receive when it opens.
import type { FileSystem } from './fs.ts';
import { Drafts } from './drafts.ts';
import { Relocator } from './relocate.ts';
import { vaultKey, type Draft, type RecoveryStore } from './recovery.ts';
import { SearchIndex } from './search.ts';
import { describe, isManuscriptFolder, isMissing, Vault, type Card } from './vault.ts';
import { visible } from './fs.ts';

export interface Library {
  name: string;
  path: string;
  cards: Card[];
  folders: string[];
  session: number;
  recovery_key: string;
  recovery: Draft | null;
  recovery_error: string | null;
  /** Set when moving the old Workspaces/Exposition folder to Manuscripts left something behind. */
  migration_warning?: string | null;
  /** How many cards iCloud is still bringing to this device. */
  waiting?: number;
}

/** What changed in the vault, in the shape the interfaces apply (Tauri's vault-changed event). */
export interface VaultChanges {
  session: number;
  full: Card[] | null;
  folders: string[] | null;
  updated: Card[];
  removed: string[];
  boards_changed: boolean;
  media_changed: boolean;
  manuscript_order_changed: boolean;
  error: string | null;
  /** With `full`: how many cards iCloud is still bringing to this device. */
  waiting?: number;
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
    let migration: string | null = null;
    try {
      migration = await this.relocator.migrateManuscripts();
    } catch (error) {
      migration = `Could not move the expositions to the Manuscripts folder: ${error instanceof Error ? error.message : error}`;
    }
    const { cards, folders, texts, waiting } = await this.vault.listWithFolders();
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
      recovery_key: this.key, recovery, recovery_error: recoveryError, migration_warning: migration, waiting: waiting.length,
    };
  }

  remember(id: string, text: string) {
    this.index.update(describe(id, text, Date.now()), text);
  }

  forget(id: string) {
    this.index.remove(id);
  }

  /** Reads what changed at the reported vault-relative paths; `full` rescans everything. */
  async changes(paths: string[], full = false): Promise<VaultChanges | null> {
    const change: VaultChanges = {
      session: this.id, full: null, folders: null, updated: [], removed: [],
      boards_changed: full, media_changed: full, manuscript_order_changed: full, error: null,
    };
    const files = new Set<string>();
    for (const id of paths) {
      if (id === '.kaster-boards.json') { change.boards_changed = true; continue; }
      if (id === '.kaster-reader.json') { change.media_changed = true; continue; }
      if (id.endsWith('/.kaster-order') && isManuscriptFolder(id.slice(0, -'/.kaster-order'.length))) { change.manuscript_order_changed = true; continue; }
      if (!id || id.split('/').some(part => !visible(part))) continue;
      const lower = id.toLowerCase();
      if (lower.endsWith('.md')) files.add(id);
      else if (lower.endsWith('.pdf')) change.media_changed = true;
      else if (!/\.[^/]*$/.test(id.split('/').pop()!)) full = true; // a folder came or went
    }
    if (!full && !files.size && !change.boards_changed && !change.media_changed && !change.manuscript_order_changed) return null;
    try {
      if (full) {
        const library = await this.library();
        change.full = library.cards;
        change.folders = library.folders;
        change.waiting = library.waiting;
        return change;
      }
      for (const id of [...files].sort()) {
        try {
          const text = await this.vault.read(id);
          const card = await this.vault.describeFile(id, text);
          this.index.update(card, text);
          change.updated.push(card);
        } catch (error) {
          if (!isMissing(error) && (await this.vault.fs.stat(id))?.kind === 'file') throw error;
          this.forget(id);
          change.removed.push(id);
        }
      }
    } catch (error) {
      change.error = error instanceof Error ? error.message : String(error);
    }
    return change;
  }

  search(query: string, manuscripts: boolean | null): { ids: string[]; ranked: boolean } {
    return this.index.find(query, manuscripts);
  }
}
