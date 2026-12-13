// notebauer add-on API, versions 1 and 2. An add-on's main.js runs in a worker with `notebauer` and
// `module` in scope. There is no DOM, no Node, no direct network and no other script loading.
// Version 1 is stable: calls may be added, never changed or removed.

export interface Notebauer {
  readonly apiVersion: 1;
  readonly commands: {
    /** Adds a command to ⌘⇧P (Add-on Commands) and Settings ▸ Add-ons. Resolves to its full ID ("addon-id:command-id"). */
    add(command: { id: string; name: string; callback: () => void | Promise<void> }): Promise<string>;
    remove(id: string): Promise<null>;
  };
  readonly templates: {
    /** Adds a card template to the new-card picker. The Markdown must start with "# Title" and be at most 32 KB. */
    add(template: { id: string; name: string; kind: 'quick' | 'research' | 'zettel'; markdown: string }): Promise<string>;
  };
  readonly vault: {
    /** The vault's cards: path relative to the vault, and title. */
    list(): Promise<Array<{ path: string; title: string }>>;
    read(path: string): Promise<string>;
    /** Writes a new Markdown card (.md). Fails if the file exists or its folder doesn't. Resolves to the path. */
    create(path: string, text: string): Promise<string>;
    /** Replaces a card's text, the way an edit in notebauer saves it. */
    modify(path: string, text: string): Promise<string>;
  };
  readonly data: {
    /** The add-on's saved settings (.notebauer/addons/<id>/data.json), or null. */
    load(): Promise<unknown>;
    /** Saves JSON of at most 1 MB. */
    save(value: unknown): Promise<null>;
  };
  readonly ui: {
    /** Shows a short message in the window's status line, prefixed with the add-on's name. */
    notice(message: string): Promise<null>;
  };
  readonly events: {
    /** Each returns a function that stops listening. Paths are relative to the vault. */
    /** "card-saved" ({ path }): a card was saved in notebauer. */
    on(name: 'card-saved', callback: (card: { path: string }) => void | Promise<void>): () => void;
    /** "card-created" ({ path }): a new card was written (New Card, Quick Capture, templates). */
    on(name: 'card-created', callback: (card: { path: string }) => void | Promise<void>): () => void;
    /** "card-moved" ({ from, to }): a card was renamed or moved to another folder. */
    on(name: 'card-moved', callback: (move: { from: string; to: string }) => void | Promise<void>): () => void;
    /** "card-deleted" ({ path }): a card was moved to the Trash. */
    on(name: 'card-deleted', callback: (card: { path: string }) => void | Promise<void>): () => void;
  };
}

export interface AddonModule<T extends Notebauer | NotebauerV2 = Notebauer> {
  onload?(notebauer: T): void | Promise<void>;
  onunload?(): void | Promise<void>;
}

export interface AddonManifest {
  /** Lower-case letters, digits and hyphens; the add-on's folder must have this name. */
  id: string;
  name: string;
  /** Like 1.0.0. */
  version: string;
  /** 1 (the default). */
  apiVersion?: 1 | 2;
  /** API v2 only. Exact HTTPS hostnames the add-on can ask to contact. */
  permissions?: { network?: string[]; credential?: 'readwise' | 'instapaper' | 'notion'; files?: ('openCsv' | 'saveCsv' | 'openXlsx' | 'saveXlsx' | 'openDocument' | 'saveDocument')[] };
  description?: string;
  author?: string;
}

export interface NotebauerV2 extends Omit<Notebauer, 'apiVersion'> {
  readonly apiVersion: 2;
  readonly vault: Notebauer['vault'] & {
    /** Write only if the card on disk still matches the text previously read. */
    replace(path: string, expected: string, text: string): Promise<string>;
    /** Match title or path, Markdown content, folder subtree, kind and all tags. Limit defaults to 50 (maximum 100). */
    query(filters?: {
      match?: string; body?: string; folder?: string; kind?: string; tags?: string[]; offset?: number; limit?: number;
    }): Promise<{
      cards: Array<{ path: string; title: string; kind: string; number: string | null; tags: string[] }>;
      hasMore: boolean;
    }>;
  };
  readonly ui: Notebauer['ui'] & {
    /** During a command, ask for non-secret text or a zero-based choice. Cancel returns null. */
    prompt(label: string): Promise<string | null>;
    prompt(label: string, choices: string[]): Promise<number | null>;
  };
  readonly network: {
    /** Requests permission for one public HTTPS GET. Resolves for HTTP errors such as 404. */
    get(url: string): Promise<{ status: number; contentType: string; text: string }>;
  };
  readonly files: {
    /** User-selected UTF-8 CSV, including the header. Cancel returns null. */
    openCsv(): Promise<string[][] | null>;
    /** Save to a new user-selected file. Cancel returns null. */
    saveCsv(rows: string[][]): Promise<true | null>;
    /** Nonempty worksheets from a user-selected workbook, with values as text. */
    openXlsx(): Promise<Array<{ name: string; rows: string[][] }> | null>;
    /** Save a new single-sheet Excel workbook with literal text cells. */
    saveXlsx(rows: string[][]): Promise<true | null>;
    /** Convert a user-selected DOCX or ODT to Markdown with local Pandoc. */
    openDocument(): Promise<string | null>;
    /** Convert Markdown to a new document at a user-selected destination. */
    saveDocument(markdown: string, format: 'docx' | 'odt'): Promise<true | null>;
  };
  readonly tables: {
    blocks(markdown: string): Promise<string[]>;
    /**
     * Reads a table. A `<br>` in a cell comes back as a newline. Null when it isn't a table, or when
     * a row has more cells than the header (so an edit can never drop the extra cells).
     */
    parse(markdown: string): Promise<{
      header: string[];
      align: Array<'left' | 'center' | 'right' | null>;
      rows: string[][];
    } | null>;
  };
}

declare global {
  const notebauer: Notebauer;
  const module: { exports: AddonModule };
}
