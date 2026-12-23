// The vault: scanning, describing, reading and saving cards. Ported from tauri/vault-core/src/lib.rs.
import { checkPath, ConflictError, NOTEBAUER_FOLDER, visible, type FileSystem, type FileText, type TreeEntry } from './fs.ts';
import {
  authoredTitle, cardId, header, isIndexSubject, label, legacyFilenameId, LUHMANN_ROOT, metadata,
  previewText, tags, validNumber,
} from './text.ts';
import { filenamePolicy, withFilenamePolicy } from './filename-policy.ts';

export interface Card {
  id: string;
  title: string;
  manuscript: boolean;
  kind: string;
  external: boolean;
  number: string | null;
  uid: string | null;
  zettel: boolean;
  theme: string | null;
  tags: string[];
  portrait: boolean | null;
  order: number | null;
  modified_at: number | null;
  preview: string;
  color: string | null;
  index_subject: boolean;
  /** A flashcard of its own (made with New Flashcard), not a note: it stays out of the card lists. */
  flashcard?: boolean;
}

export { MANUSCRIPT_ROOT, LEGACY_MANUSCRIPT_ROOT } from './fs.ts';
export const isManuscript = (id: string) => id.toLowerCase().startsWith('manuscripts/');
export const isManuscriptFolder = (path: string) =>
  path.toLowerCase() === 'manuscripts' || isManuscript(path);

function folderCardKind(id: string): string | null {
  const slash = id.indexOf('/');
  if (slash < 0) return null;
  const folder = id.slice(0, slash).toLowerCase();
  return ['zettel', 'quick', 'research', 'bibliography'].includes(folder) ? folder : null;
}

const stemOf = (id: string) => {
  const filename = id.slice(id.lastIndexOf('/') + 1);
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? filename : filename.slice(0, dot);
};

function safeCardId(text: string): string | null {
  try { return cardId(text); } catch { return null; }
}

function kindOverride(text: string) {
  const stored = metadata(text, 'notebauer_kind:');
  return stored && ['quick', 'research', 'zettel', 'bibliography', 'manuscript'].includes(stored) ? stored : null;
}

/** A card New Source made: in the Bibliography folder, a title, then its Source line, then Notes. */
export function isSourceCard(id: string, text: string): boolean {
  return folderCardKind(id) === 'bibliography' && /^# [^\r\n]+\s+Source:[ \t]*\S[^\r\n]*[^]*^## Notes\b/m.test(text);
}

export function describe(id: string, text: string, modifiedAt: number | null): Card {
  // Versions 1.0.20 to 1.0.31 marked new sources as Quick cards.
  const stored = kindOverride(text);
  const override = stored === 'quick' && isSourceCard(id, text) ? null : stored;
  const manuscript = override ? override === 'manuscript' : isManuscript(id);
  const stem = stemOf(id);
  const title = authoredTitle(text, manuscript) ?? stem;
  const metadataId = safeCardId(text);
  const inferredZettel = metadataId !== null && LUHMANN_ROOT.test(metadataId);
  const number = metadataId ?? legacyFilenameId(stem);
  const known = ['quick', 'research', 'zettel', 'bibliography'];
  const declared = metadata(text, 'card_type:');
  const kind = override ?? (manuscript ? 'manuscript'
    : folderCardKind(id) ?? (declared && known.includes(declared) ? declared : inferredZettel ? 'zettel' : 'quick'));
  const orientation = metadata(text, 'orientation:');
  const orderValue = metadata(text, 'order:');
  const order = orderValue !== null && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(orderValue) ? Number(orderValue) : null;
  const zettel = kind === 'zettel' && number !== null && validNumber(number);
  const cardTags = tags(text);
  return {
    id,
    title,
    manuscript,
    kind,
    external: false,
    number,
    uid: metadata(text, 'uid:'),
    zettel,
    theme: zettel ? cardTags[0] ?? null : null,
    tags: cardTags,
    portrait: orientation === null ? null : orientation.toLowerCase() === 'portrait',
    order: order !== null && Number.isFinite(order) ? order : null,
    modified_at: modifiedAt,
    preview: previewText(text.slice(header(text)?.length ?? 0)),
    color: label(metadata(text, 'color:')),
    ...(!manuscript && metadata(text, 'notebauer_kind:') === 'flashcard' ? { flashcard: true } : {}),
    index_subject: !manuscript && id !== 'Register.md' && isIndexSubject(text),
  };
}

const sortKey = (id: string) => id.toLowerCase();

export interface Listing {
  cards: Card[];
  folders: string[];
  texts: Map<string, string>;
  /** Cards that exist but can't be read yet: iCloud is still bringing them. */
  waiting: string[];
}

const READ_AT_ONCE = 200;

function sorted(listing: Listing): Listing {
  listing.cards.sort((a, b) => (sortKey(a.id) < sortKey(b.id) ? -1 : sortKey(a.id) > sortKey(b.id) ? 1 : 0));
  listing.folders.sort();
  return listing;
}

/** For work that must see every card (following links, choosing the next number). */
export function requireAll(listing: Listing): Listing {
  const count = listing.waiting.length;
  if (count) throw new Error(`${count === 1 ? 'One card is' : `${count} cards are`} still downloading from iCloud. Try again when ${count === 1 ? 'it is' : 'they are'} here.`);
  return listing;
}

export class Vault {
  readonly fs: FileSystem;
  constructor(fs: FileSystem) { this.fs = fs; }

  get name() { return this.fs.name; }

  /** What each card held when last read, for file systems with `tree`: only changed files are read again. */
  private readonly known = new Map<string, { size: number; modifiedAt: number | null; text: string; card: Card }>();

  /** listWithFolders in a few calls. Cards iCloud hasn't brought here are named in `waiting`, not waited for. */
  private async listTree(): Promise<Listing> {
    const folders: string[] = [], waiting: string[] = [];
    const files: TreeEntry[] = [];
    for (const entry of await this.fs.tree!()) {
      const parts = entry.path.split('/');
      if (!parts.every(visible) || parts[0] === NOTEBAUER_FOLDER && (parts.length > 1 || entry.kind === 'directory')) continue;
      if (entry.kind === 'directory') { folders.push(entry.path); if (entry.waiting) waiting.push(entry.path); }
      else if (entry.kind === 'file' && entry.path.toLowerCase().endsWith('.md')) files.push(entry);
    }
    const same = (entry: TreeEntry) => {
      const before = this.known.get(entry.path);
      return before && entry.modifiedAt !== null && before.size === entry.size && before.modifiedAt === entry.modifiedAt ? before : null;
    };
    const wanted = files.filter(entry => !entry.waiting && !same(entry)).map(entry => entry.path);
    const read = new Map<string, FileText | null>();
    for (let start = 0; start < wanted.length; start += READ_AT_ONCE) {
      const paths = wanted.slice(start, start + READ_AT_ONCE);
      const found = await this.fs.readTexts!(paths);
      paths.forEach((path, index) => read.set(path, found[index] ?? null));
    }
    const cards: Card[] = [], texts = new Map<string, string>();
    for (const entry of files) {
      const before = same(entry);
      if (before) { cards.push(before.card); texts.set(entry.path, before.text); continue; }
      const found = read.get(entry.path);
      if (!found) { if (entry.waiting) waiting.push(entry.path); continue; }
      const { text } = found, card = describe(entry.path, text, entry.modifiedAt);
      cards.push(card);
      texts.set(entry.path, text);
      if (found.stale) this.known.delete(entry.path);
      else this.known.set(entry.path, { size: entry.size, modifiedAt: entry.modifiedAt, text, card });
    }
    for (const path of this.known.keys()) if (!texts.has(path)) this.known.delete(path);
    return sorted({ cards, folders, texts, waiting });
  }

  /** Every Markdown card and every visible folder. Unreadable files are skipped. */
  async listWithFolders(): Promise<Listing> {
    if (this.fs.tree && this.fs.readTexts) return this.listTree();
    const cards: Card[] = [], folders: string[] = [];
    const texts = new Map<string, string>();
    const scan = async (folder: string) => {
      for (const entry of await this.fs.list(folder)) {
        if (!visible(entry.name) || (!folder && entry.kind === 'directory' && entry.name === NOTEBAUER_FOLDER)) continue;
        const id = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.kind === 'directory') {
          try { await scan(id); folders.push(id); } catch (error) {
            if (!isMissing(error)) folders.push(id);
          }
        } else if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.md')) {
          let text: string;
          try { text = await this.fs.readText(id); } catch { continue; }
          const stat = await this.fs.stat(id).catch(() => null);
          cards.push(describe(id, text, stat?.modifiedAt ?? null));
          texts.set(id, text);
        }
      }
    };
    await scan('');
    return sorted({ cards, folders, texts, waiting: [] });
  }

  async list(): Promise<Card[]> {
    return (await this.listWithFolders()).cards;
  }

  async read(id: string): Promise<string> {
    return this.fs.readText(checkPath(id.toLowerCase().endsWith('.md') ? id : '', 'Invalid vault card path.'));
  }

  async describeFile(id: string, text: string): Promise<Card> {
    const stat = await this.fs.stat(id).catch(() => null);
    return describe(id, text, stat?.modifiedAt ?? null);
  }

  /** Card IDs used anywhere in the vault except `except` and manuscripts, lowercased. */
  async usedNumbers(except?: string): Promise<Set<string>> {
    const used = new Set<string>();
    const { texts } = await this.listWithFolders();
    for (const [path, text] of texts) {
      if (path === except || isManuscript(path)) continue;
      const id = safeCardId(text) ?? legacyFilenameId(stemOf(path));
      if (id) used.add(id.toLowerCase());
    }
    return used;
  }

  async checkNumber(number: string, except?: string) {
    if (!validNumber(number)) throw new Error('Enter a Zettel ID such as 21/3a, 02-12-26 or 02-12-26-0945.');
    if ((await this.usedNumbers(except)).has(number.toLowerCase())) throw new Error(`Zettel ID ${number} is already in use.`);
  }

  /**
   * Saves `text` over `expected`, keeping a BOM and CRLF line endings. Returns what was written.
   * `trackFilename` (the editor's saves) records Swift's kaster_filename policy; rewrites don't.
   */
  async save(id: string, expected: string, text: string, { trackFilename = false } = {}): Promise<string> {
    const path = checkPath(id.toLowerCase().endsWith('.md') ? id : '', 'Invalid vault card path.');
    const conflict = () => new ConflictError('This card changed on disk. Copy your edits before reopening it.');
    if (await this.fs.readText(path) !== expected) throw conflict();
    const original = expected.replace(/^﻿/, '');
    const incoming = text.replace(/^﻿/, '');
    const normalized = incoming.replaceAll('\r\n', '\n');
    if (original.replaceAll('\r\n', '\n') === normalized) return expected;
    const override = kindOverride(original);
    const manuscript = override ? override === 'manuscript' : isManuscript(id);
    if (!manuscript) {
      const number = cardId(incoming);
      if (number !== null && validNumber(number) && safeCardId(original) !== number) await this.checkNumber(number, id);
    }
    const crlf = original.includes('\r\n') && !original.replaceAll('\r\n', '').includes('\n');
    // Swift records whether the filename follows the title (CardStore, trackCardFilename).
    const tracked = !trackFilename || manuscript ? normalized : withFilenamePolicy(normalized, filenamePolicy(id, original));
    const body = crlf ? tracked.replaceAll('\n', '\r\n') : tracked;
    const content = expected.startsWith('﻿') ? `﻿${body}` : body;
    try {
      await this.fs.writeText(path, content, { expected });
    } catch (error) {
      if (error instanceof ConflictError || (error instanceof Error && /changed on disk/i.test(error.message))) throw conflict();
      throw error;
    }
    return content;
  }
}

export function isMissing(error: unknown) {
  return error instanceof Error && /ENOENT|not found|does not exist/i.test(`${(error as { code?: string }).code ?? ''} ${error.message}`);
}
