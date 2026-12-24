// FileSystem for the renderer in Electron: every call goes to the main process, which confines it
// to the vault folder the user chose (electron/universal-bridge.cjs).
import { ConflictError, ExistsError, type FileSystem, type FileText, type TreeEntry } from '@notebauer/core/fs.ts';
import { checkKey, parseDraft, type RecoveryStore } from '@notebauer/core/recovery.ts';

export interface UniversalBridge {
  /** The bridge answers `tree` and `readTexts` (Mac, Windows, Linux, iPhone, iPad): the vault is read in a few calls. */
  bulk?: boolean;
  addonToken?(token: number, id: string, value: string | null): Promise<void>;
  addonAccountGet?(token: number, addon: { id: string }, url: string, signal: AbortSignal): Promise<{ status: number; contentType: string; text: string }>;
  addonSearchHosts?: Record<string, string>;
  addonNetworkGet?(token: number, id: string, url: string): Promise<{ status: number; contentType: string; text: string }>;
  addonTableFile?(token: number, id: string, action: string, payload: unknown, signal: AbortSignal): Promise<unknown>;
  choose(): Promise<OpenedVault | null>;
  restore(): Promise<OpenedVault | null>;
  fs(token: number, op: string, ...args: unknown[]): Promise<unknown>;
  zoom(factor: number): Promise<void>;
  quit(): Promise<void>;
  fullscreen(value?: boolean): Promise<boolean>;
  reveal(token: number, relative?: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** New Source… lookup: an ISBN, DOI, arXiv ID or web address → the work's fields. */
  lookupSource?(value: string): Promise<unknown>;
  /** The notebauer Library: its catalog (null) or one of its files; the add-on catalog (null) or one release's code. */
  library?(file: string | null): Promise<string>;
  addonDownload?(id: string | null, version?: string): Promise<string>;
  /** Card deep links (notebauer://card/…) waiting for the window, oldest first. */
  takeLinks?(): Promise<string[]>;
  /** iPhone and iPad: what was shared from other apps, waiting to become cards. */
  sharedClips?(): Promise<{ id: string; clip: string }[]>;
  removeShared?(id: string): Promise<void>;
  /** Opens the system print dialog for a typeset PDF (its page size in inches); false when cancelled. Absent where printing isn't available. */
  print?(job: { pdf: Uint8Array; width: number; height: number }): Promise<boolean>;
  /** Saves a PDF where the person chooses (desktop: a save dialog; iPhone and iPad: the share sheet). */
  exportPdf?(pdf: Uint8Array, name: string): Promise<unknown>;
  /** `from` is the external card's token when saving it under a new name. */
  saveAs(token: number, folder: string, suggestion: string, from?: number): Promise<{ path: string } | { outside: ExternalFile } | null>;
  /** The Open Markdown File dialog: a vault path, or the file's folder opened as an external card. */
  openMarkdown?(token: number): Promise<{ path: string } | { outside: ExternalFile } | null>;
  /** Reopens the external card last chosen in a dialog (for a recovered draft); null otherwise. */
  reopenExternal?(file: string): Promise<ExternalFile | null>;
  readRecovery(key: string): Promise<string | null>;
  writeRecovery(key: string, text: string | null): Promise<void>;
  onClose(handler: () => void): Promise<void>;
  closeConfirmed(allowed?: boolean): Promise<void>;
  onChanged(handler: (change: { token: number; paths: string[]; full: boolean }) => void): () => void;
  /** Moves the files of the window's last Finder drop into `folder` (absent where there are no drops). */
  importDropped?(token: number, folder: string): Promise<{ imported: Array<{ from: string; to: string; kind: string }>; skipped: string[]; inside: string[]; message: string }>;
  /** Hears Finder drops: their paths and the drop point in CSS pixels. */
  onDrop?(handler: (drop: { paths: string[]; x: number; y: number }) => void): void;
}

/** Drafts kept in the app's profile folder by the main process. */
export function electronRecovery(bridge: UniversalBridge): RecoveryStore {
  return {
    async read(key) {
      const text = await bridge.readRecovery(checkKey(key));
      return text == null ? null : parseDraft(JSON.parse(text));
    },
    write: (key, draft) => bridge.writeRecovery(checkKey(key), draft ? JSON.stringify(draft) : null),
  };
}

/** A Markdown file outside the vault: its folder opened as its own token, `entry` the file in it. */
export interface ExternalFile extends OpenedVault { file: string; entry: string }

export interface OpenedVault {
  token: number;
  name: string;
  location: string;
  watchError?: string | null;
}

export function electronFileSystem(bridge: UniversalBridge, vault: OpenedVault): FileSystem & { token: number } {
  const call = async <T>(op: string, ...args: unknown[]) => {
    try {
      return await bridge.fs(vault.token, op, ...args) as T;
    } catch (error) {
      if (error instanceof Error && /changed on disk/i.test(error.message)) throw new ConflictError(error.message);
      if (error instanceof Error && /already exists\.$/.test(error.message)) throw new ExistsError(error.message);
      throw error;
    }
  };
  return {
    token: vault.token,
    name: vault.name,
    location: vault.location,
    list: path => call('list', path),
    stat: path => call('stat', path),
    readText: path => call('readText', path),
    readBytes: path => call('readBytes', path),
    ...(bridge.bulk && {
      tree: () => call<TreeEntry[]>('tree'),
      readTexts: (paths: string[]) => call<Array<FileText | null>>('readTexts', paths),
    }),
    writeText: (path, text, options) => call('writeText', path, text, options),
    writeBytes: (path, data, options) => call('writeBytes', path, data, options),
    mkdir: path => call('mkdir', path),
    rename: (from, to) => call('rename', from, to),
    remove: path => call('remove', path),
    trash: path => call('trash', path),
  };
}

declare global {
  interface Window { notebauer?: { universal?: UniversalBridge } }
}
