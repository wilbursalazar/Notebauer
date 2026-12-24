// The file access every platform provides to core. Paths are vault-relative, separated by "/".
// Electron implements it over Node in the main process; Capacitor over a native folder plugin.

export interface Entry {
  name: string;
  kind: 'file' | 'directory' | 'other';
}

export interface Stat {
  kind: 'file' | 'directory' | 'other';
  size: number;
  modifiedAt: number | null;
  createdAt: number | null;
  /** Identifies the file across names (device and inode), to tell a case-only rename from a clash. */
  identity?: string;
}

/** One visible file or folder of the vault, as `tree` finds it without opening it. */
export interface TreeEntry {
  path: string;
  kind: 'file' | 'directory' | 'other';
  size: number;
  modifiedAt: number | null;
  /** In iCloud and not on this device yet; it has been asked for. */
  waiting?: boolean;
}

/** A file's text; `stale` when iCloud has a newer one on its way (readable, not worth remembering). */
export interface FileText { text: string; stale?: boolean }

export interface FileSystem {
  /** Display name of the vault folder. */
  readonly name: string;
  /** Absolute location, shown to the user and used as the recovery key. */
  readonly location: string;
  list(path: string): Promise<Entry[]>;
  /** null when the path does not exist. Does not follow a final symlink. */
  stat(path: string): Promise<Stat | null>;
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  /** The whole vault's files and folders in one call, as every call is a round trip. (iPhone and iPad: never waiting for iCloud.) */
  tree?(): Promise<TreeEntry[]>;
  /** Many files' texts in one call; null for one that can't be read now. */
  readTexts?(paths: string[]): Promise<Array<FileText | null>>;
  /** Replaces the file through a temporary file and rename, keeping its permissions. With
   * `expected`, fails without writing when the file's current text differs. */
  writeText(path: string, text: string, options?: { expected?: string; createOnly?: boolean }): Promise<void>;
  writeBytes(path: string, data: Uint8Array, options?: { createOnly?: boolean }): Promise<void>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Moves to the system Trash where there is one. */
  trash(path: string): Promise<void>;
}

export class ConflictError extends Error {}
/** A createOnly write found the file already there. */
export class ExistsError extends Error {}

export function visible(name: string): boolean {
  return name !== '' && !name.startsWith('.') && !/[\\:\0]/.test(name);
}

/** Notebauer's own metadata files, the only hidden names a path may end in. */
export const METADATA_FILES = new Set(['.kaster-order', '.kaster-boards.json', '.kaster-reader.json', '.notebauer-maps.json']);

/** Manuscripts live in a visible top-level folder (Swift and the 1.0 betas kept them in Workspaces/Exposition). */
export const MANUSCRIPT_ROOT = 'Manuscripts';
/** Where manuscripts were kept before; moved to MANUSCRIPT_ROOT when the vault opens. */
export const LEGACY_MANUSCRIPT_ROOT = 'Workspaces/Exposition';

/** The vault's settings folder (Obsidian's .obsidian): which snippets and add-ons are on, flashcard history. */
export const CONFIG_FOLDER = '.notebauer';
/** The visible folder for what you install: Themes, Add-ons and Snippets (kept out of the card library). */
export const NOTEBAUER_FOLDER = 'Notebauer';
export const THEMES_FOLDER = `${NOTEBAUER_FOLDER}/Themes`;

/**
 * Validates a vault-relative path: visible parts only (or a final metadata file, or the settings
 * folder as the first part), no traversal.
 */
export function checkPath(id: string, message: string): string {
  const parts = id.split('/');
  if (!id || parts.some((part, index) => !visible(part) && !(index === parts.length - 1 && METADATA_FILES.has(part))
    && !(index === 0 && part === CONFIG_FOLDER))) throw new Error(message);
  return id;
}
