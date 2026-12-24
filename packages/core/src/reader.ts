// The Reader's vault data: `.kaster-reader.json` (citations, highlights and the cards made from
// them, keyed by the PDF's vault path), as Swift's ReaderVaultFile (Reader.swift) and Tauri's
// reader.rs keep it. Written in Swift's JSONEncoder format so either app can read the other's.
import { IMAGE_FORMATS } from './assets.ts';
import { SOUND_FORMATS } from './flashcard-cards.ts';
import { checkPath, ConflictError, ExistsError, visible, type FileSystem } from './fs.ts';
import { cleanTitle, FOLDERS, nextRelatedNumber, type DraftKind, type Drafts } from './drafts.ts';
import { swiftJSON } from './swift-json.ts';
import type { Card, Vault } from './vault.ts';

export const READER_FILE = '.kaster-reader.json';
export const READER_COLORS = ['#ffd400', '#ff6666', '#5fb236', '#2ea8e5', '#a28ae5'];
const ATTACHMENTS = 'Attachments';

export interface Citation { author: string; title: string; year: string; url?: string }
export interface Highlight {
  id: string; kind: 'text' | 'area'; pageIndex: number; pageLabel: string; text: string;
  rects: [[number, number], [number, number]][]; color: string; created: string; note: string;
  /** EPUB only: where the passage is ("epubcfi(/6/4!/4/2,/1:0,/1:20)"); pageIndex is the chapter. */
  cfi?: string;
  /** On a web page saved in Zotero, which only Zotero opens; there are no pages. */
  web?: boolean;
}
export type ReaderChange =
  | { action: 'citation'; citation: Citation }
  | { action: 'add'; highlight: Highlight }
  | { action: 'edit'; id: string; note: string; color: string }
  | { action: 'remove'; id: string };

type Entry = Record<string, any>;
interface Notes { settings: { pdfs: Record<string, Entry> } & Record<string, unknown>; before: string | null }

/** Files the Reader opens (Swift's ReaderLinks.isReadable): PDFs and EPUBs. */
export const isReadable = (name: string) => /\.(pdf|epub)$/i.test(name);
export const isBook = (name: string) => /\.epub$/i.test(name);
const readableName = (name: string) => visible(name) && isReadable(name);
const CFI = /^epubcfi\(\/6\/\d+(\[[^\]]*\])?!.+\)$/;

/** Checks a vault PDF or EPUB path (Rust's pdf_path): a regular file inside the vault. */
export async function checkPdf(fs: FileSystem, id: string): Promise<void> {
  const message = 'Invalid vault PDF path.';
  if (!isReadable(id)) throw new Error(message);
  checkPath(id, message);
  if ((await fs.stat(id))?.kind !== 'file') throw new Error(message);
}

export async function readNotes(fs: FileSystem): Promise<Notes> {
  const info = await fs.stat(READER_FILE);
  if (info && info.kind !== 'file') throw new Error('Reader settings are not a regular file.');
  const before = info ? await fs.readText(READER_FILE) : null;
  const settings = before == null ? { pdfs: {} } : JSON.parse(before);
  if (!settings || typeof settings.pdfs !== 'object' || settings.pdfs === null || Array.isArray(settings.pdfs)) {
    throw new Error('Reader settings are invalid.');
  }
  return { settings, before };
}

/** Saves the notes unless someone changed them since they were read. */
export async function writeNotes(fs: FileSystem, notes: Notes): Promise<void> {
  const conflict = 'Reader notes changed on disk. Reopen the PDF before editing.';
  const text = swiftJSON(notes.settings);
  try {
    if (notes.before == null) await fs.writeText(READER_FILE, text, { createOnly: true });
    else await fs.writeText(READER_FILE, text, { expected: notes.before });
  } catch (error) {
    if (error instanceof ConflictError || error instanceof ExistsError) throw new Error(conflict);
    throw error;
  }
  notes.before = text;
}

/** Files kept beside the notes: pictures and recordings anywhere, and anything but a note inside Attachments. */
export function isAttachment(id: string): boolean {
  const format = id.slice(id.lastIndexOf('.') + 1).toLowerCase();
  return isReadable(id) || format === 'webclip' || IMAGE_FORMATS.has(format) || Object.hasOwn(SOUND_FORMATS, format)
    || /^Attachments\//i.test(id) && !/\.(md|markdown|txt)$/i.test(id);
}

/** Every visible PDF and EPUB in the vault with its highlight count (Swift's VaultPDFs.list); `all`: every attachment. */
export async function listMedia(fs: FileSystem, all = false): Promise<{ path: string; highlights: number }[]> {
  const { settings } = await readNotes(fs);
  const files: { path: string; highlights: number }[] = [];
  const consider = (id: string, name: string) => {
    if (!readableName(name) && !name.endsWith('.webclip') && !(all && visible(name) && isAttachment(id))) return;
    const highlights = settings.pdfs[id]?.highlights;
    files.push({ path: id, highlights: Array.isArray(highlights) ? highlights.length : 0 });
  };
  if (fs.tree) {
    for (const entry of await fs.tree()) {
      const parts = entry.path.split('/');
      if (entry.kind === 'file' && parts.every(visible)) consider(entry.path, parts[parts.length - 1]);
    }
    return files;
  }
  const walk = async (folder: string) => {
    let entries;
    try { entries = await fs.list(folder); } catch (error) { if (folder) return; throw error; }
    for (const entry of entries) {
      if (!visible(entry.name)) continue;
      const id = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.kind === 'directory') await walk(id);
      else if (entry.kind === 'file') consider(id, entry.name);
    }
  };
  await walk('');
  return files;
}

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Applies a citation or highlight change to one PDF's entry and saves; returns the entry. */
export async function updateReader(fs: FileSystem, id: string, change: ReaderChange): Promise<Entry> {
  const notes = await readNotes(fs);
  const pdfs = notes.settings.pdfs;
  pdfs[id] ??= { highlights: [] };
  const entry = pdfs[id];
  if (typeof entry !== 'object' || Array.isArray(entry)) throw new Error("This PDF's Reader settings are invalid.");
  if (change.action === 'citation') {
    const { author, title, year, url } = change.citation;
    entry.citation = { author: String(author ?? ''), title: String(title ?? ''), year: String(year ?? ''), ...(url ? { url: String(url) } : {}) };
  } else {
    entry.highlights ??= [];
    const highlights = entry.highlights;
    if (!Array.isArray(highlights)) throw new Error("This PDF's highlights are invalid.");
    if (change.action === 'add') {
      const mark = change.highlight;
      const rects = Array.isArray(mark?.rects) ? mark.rects : [];
      const book = isBook(id);
      // A book's passage is placed by its CFI, with no rectangles; a PDF's by its rectangles.
      const validKind = book ? mark.kind === 'text' && String(mark.text ?? '').trim() !== '' && !rects.length && CFI.test(String(mark.cfi ?? ''))
        : mark.kind === 'text' ? String(mark.text ?? '').trim() !== '' && rects.length > 0
        : mark.kind === 'area' ? rects.length === 1 && rects[0][1].every(size => size > 8) : false;
      const validRects = rects.every(rect => rect.flat().every(Number.isFinite) && rect[1].every(size => size > 0));
      if (!UUID.test(String(mark.id)) || !validKind || !validRects || !READER_COLORS.includes(mark.color)
        || highlights.some(item => item?.id === mark.id) || !Number.isInteger(mark.pageIndex) || mark.pageIndex < 0) {
        throw new Error(book ? 'Select text in the book to highlight it.' : 'Select text on a PDF page to highlight it.');
      }
      // Swift reads dates as ISO 8601 without fractional seconds.
      const created = new Date(mark.created);
      highlights.push({
        id: mark.id, kind: mark.kind, pageIndex: mark.pageIndex, pageLabel: String(mark.pageLabel ?? ''), text: String(mark.text ?? ''),
        rects, color: mark.color, note: String(mark.note ?? ''), ...(book ? { cfi: String(mark.cfi) } : {}),
        created: (Number.isNaN(created.getTime()) ? new Date() : created).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      });
    } else if (change.action === 'edit') {
      if (!READER_COLORS.includes(change.color)) throw new Error('Invalid highlight color.');
      const item = highlights.find(mark => mark?.id === change.id);
      if (!item) throw new Error('The highlight is no longer in this PDF.');
      item.note = String(change.note ?? '');
      item.color = change.color;
    } else if (change.action === 'remove') {
      entry.highlights = highlights.filter(mark => mark?.id !== change.id);
    } else throw new Error('Unknown Reader change.');
  }
  await writeNotes(fs, notes);
  return pdfs[id];
}

/** Up to 60 characters of whole words from the passage, as the card's title. */
export function excerptTitle(text: string): string {
  const flat = text.split(/\s+/).filter(Boolean).join(' ');
  let count = 0;
  const words = [];
  for (const word of flat.split(' ').filter(Boolean)) {
    count += [...word].length + (count > 0 ? 1 : 0);
    if (count > 60) break;
    words.push(word);
  }
  const title = words.length ? words.join(' ') : [...flat].slice(0, 60).join('');
  const trimmed = title.replace(/^[.,;:!?—–\-"'“”‘’()[\] ]+|[.,;:!?—–\-"'“”‘’()[\] ]+$/g, '');
  return cleanTitle(trimmed) || 'Highlight';
}

const LINK_ESCAPE = new Set(' "#%()<>?[\\]^`{|}');
/** Rust's utf8_percent_encode with reader.rs's LINK_ESCAPE set. */
export function encodeLink(text: string): string {
  let out = '';
  for (const byte of new TextEncoder().encode(text)) {
    const char = String.fromCharCode(byte);
    out += byte < 0x20 || byte >= 0x7f || LINK_ESCAPE.has(char) ? `%${byte.toString(16).toUpperCase().padStart(2, '0')}` : char;
  }
  return out;
}

/** The card text for a highlight: the quotation (or figure) with a footnote back to the page. */
export function cardBody(id: string, highlight: Entry, citation: Citation, kind: DraftKind, title: string, figure: string | null, footnoteText: string | null = null): string {
  let body;
  if (figure != null) body = `![${figure}](../${ATTACHMENTS}/${encodeLink(figure)})[^1]`;
  else {
    const text = typeof highlight.text === 'string' && highlight.text.trim() ? highlight.text : null;
    if (!text) throw new Error('The highlight needs text before it can become a card.');
    body = `> ${text.replace(/-\s*\n\s*/g, '').replace(/\s*\n\s*/g, ' ').trim()}[^1]`;
  }
  const author = (citation.author ?? '').trim();
  const book = (citation.title ?? '').trim();
  const year = (citation.year ?? '').trim();
  let webUrl: URL | null = null;
  try {
    const url = citation.url ? new URL(citation.url) : null;
    if (url && ['http:', 'https:'].includes(url.protocol) && url.host) webUrl = url;
  } catch { webUrl = null; }
  const bookTitle = book ? (webUrl ? `[*${book.replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]')}*](<${webUrl.href}>)` : `*${book}*`) : null;
  const cite = [author || null, bookTitle].filter(Boolean).join(', ');
  const pageLabel = String(highlight.pageLabel ?? '').replaceAll('[', '\\[').replaceAll(']', '\\]');
  if (!Number.isInteger(highlight.pageIndex) || highlight.pageIndex < 0) throw new Error("The highlight's page is invalid.");
  // Swift's ReaderLinks.vaultLink: books link back by chapter, PDFs by page.
  const key = isBook(id) ? 'chapter' : 'page';
  const footnote = footnoteText != null ? `[^1]: ${footnoteText}\n`
    : `[^1]: ${cite}${year ? ` (${year})` : ''}, [${pageLabel}](/${encodeLink(id)}#${key}=${highlight.pageIndex + 1}&highlight=${highlight.id ?? ''}).\n`;
  const note = String(highlight.note ?? '').trim();
  const response = note ? `${note}\n` : '\n';
  if (kind === 'research') return `# ${title}\n\n## Quotation\n\n${body}\n\n## Response\n\n${response}\n${footnote}`;
  if (kind === 'zettel') return `# ${title}\n\n${body}\n\n${response}\n## Related cards\n\n${footnote}`;
  return `# ${title}\n\n${body}\n\n${note ? `${note}\n\n` : ''}${footnote}`;
}

export interface ReaderDeps {
  vault: Vault;
  drafts: Drafts;
  /** The search index: candidate cards for a marker. */
  search(query: string): string[];
}

/** Rust's find_card_link: the card holding `marker`, from the index or (when it is stale) a scan. */
async function findCardLink({ vault, search }: ReaderDeps, marker: string): Promise<string | null> {
  let stale = false;
  for (const id of search(marker)) {
    try { if ((await vault.read(id)).includes(marker)) return id; } catch { /* gone */ }
    stale = true;
  }
  if (!stale) return null;
  const { texts } = await vault.listWithFolders();
  for (const [id, text] of [...texts].sort(([a], [b]) => a.localeCompare(b))) if (text.includes(marker)) return id;
  return null;
}

const rememberedCard = (entry: Entry, highlight: Entry, mark: string): string | null =>
  (typeof entry.cards?.[mark] === 'string' ? entry.cards[mark] : null) ?? (typeof highlight?.card === 'string' ? highlight.card : null);

async function resolveCard(deps: ReaderDeps, remembered: string | null, mark: string): Promise<string | null> {
  if (remembered) {
    const path = `${remembered}.md`;
    try { await deps.vault.read(path); return path; } catch { /* moved or gone */ }
  }
  return findCardLink(deps, `highlight=${mark}`);
}

/** Highlight id → the card made from it, for every highlight in the PDF that has one. */
export async function readerCardLinks(deps: ReaderDeps, id: string): Promise<Record<string, string>> {
  await checkPdf(deps.vault.fs, id);
  const { settings } = await readNotes(deps.vault.fs);
  const entry = settings.pdfs[id] ?? {};
  const links: Record<string, string> = {};
  for (const item of Array.isArray(entry.highlights) ? entry.highlights : []) {
    if (typeof item?.id !== 'string') continue;
    const remembered = rememberedCard(entry, item, item.id);
    const path = (await resolveCard(deps, remembered, item.id)) ?? (remembered ? `${remembered}.md` : null);
    if (path) links[item.id] = path;
  }
  return links;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Saves a captured figure as Attachments/<stem>.png (or "stem 2.png"…); returns its vault path. */
async function saveFigure(fs: FileSystem, stem: string, bytes: Uint8Array): Promise<string> {
  const info = await fs.stat(ATTACHMENTS);
  if (!info) await fs.mkdir(ATTACHMENTS);
  else if (info.kind !== 'directory') throw new Error('Attachments must be a folder inside the vault.');
  for (let number = 1; ; number++) {
    const path = `${ATTACHMENTS}/${number === 1 ? stem : `${stem} ${number}`}.png`;
    try {
      await fs.writeBytes(path, bytes, { createOnly: true });
      return path;
    } catch (error) {
      if (!(error instanceof ExistsError)) throw error;
    }
  }
}

function decodeBase64(text: string): Uint8Array | null {
  try {
    const binary = atob(text);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch { return null; }
}

/** A card for a highlight (Swift's makeCard): reuses the card already made from it, or creates
 * one of `kind`. Figures are saved to Attachments first and removed again if the card fails. */
export async function makeReaderCard(deps: ReaderDeps, id: string, mark: string, kind: DraftKind | null,
  parent: string | null, figurePng: string | null): Promise<{ card: Card; entry: Entry }> {
  const { vault, drafts } = deps;
  const fs = vault.fs;
  await checkPdf(fs, id);
  const notes = await readNotes(fs);
  const entry = notes.settings.pdfs[id] ?? {};
  if (entry.cards != null && (typeof entry.cards !== 'object' || Array.isArray(entry.cards))) throw new Error("This PDF's linked cards are invalid.");
  const highlight = Array.isArray(entry.highlights) ? entry.highlights.find(item => item?.id === mark) : null;
  if (!highlight) throw new Error('The highlight is no longer in this PDF.');
  const remembered = rememberedCard(entry, highlight, mark);
  const existing = await resolveCard(deps, remembered, mark);
  if (existing) {
    const text = await vault.read(existing);
    const card = await vault.describeFile(existing, text);
    const stem = existing.slice(0, existing.lastIndexOf('.'));
    if (remembered !== stem) {
      entry.cards = { ...(entry.cards ?? {}), [mark]: stem };
      notes.settings.pdfs[id] = entry;
      await writeNotes(fs, notes);
    }
    return { card, entry: notes.settings.pdfs[id] };
  }
  if (!kind) throw new Error('The card linked to this highlight is no longer available.');
  const area = highlight.kind === 'area';
  if (kind === 'manuscript' || (!area && highlight.kind !== 'text')) throw new Error('Choose a card type for this highlight.');
  const fileTitle = id.split('/').pop()!.replace(/\.[^.]*$/, '') || 'PDF';
  // Without a citation Swift cites the PDF by its title (Tauri refused).
  const citation: Citation = entry.citation && typeof entry.citation === 'object' ? entry.citation : { author: '', title: fileTitle, year: '' };
  const pageLabel = String(highlight.pageLabel ?? '');
  const sourceTitle = citation.title || fileTitle;
  let title: string;
  let figure: { path: string; bytes: Uint8Array } | null = null;
  if (area) {
    const bytes = figurePng ? decodeBase64(figurePng) : null;
    if (!bytes || !PNG.every((byte, index) => bytes[index] === byte)) throw new Error('The selected figure could not be captured.');
    const path = await saveFigure(fs, cleanTitle(`${sourceTitle} p${pageLabel} figure`), bytes);
    figure = { path, bytes };
    title = cleanTitle(`Figure from ${sourceTitle}, ${pageLabel}`);
  } else title = excerptTitle(String(highlight.text ?? ''));
  const zettelParent = kind === 'zettel' ? (typeof entry.zettelParent === 'string' ? entry.zettelParent : parent)?.trim() ?? null : null;
  try {
    const body = cardBody(id, highlight, citation, kind, title, figure ? figure.path.split('/').pop()! : null);
    let stem = title;
    let text = body;
    if (kind === 'zettel') {
      const number = nextRelatedNumber(await drafts.usedNumbers(), zettelParent ?? '', false);
      stem = `${number.replace(/[/,]/g, '-')}-${title}`;
      text = `---\ncard_id: "${number}"\n---\n\n${body}`;
    }
    const card = await drafts.publish(FOLDERS[kind], stem, text, true, false);
    entry.cards = { ...(entry.cards ?? {}), [mark]: card.id.replace(/\.md$/, '') };
    if (zettelParent != null) entry.zettelParent = zettelParent;
    notes.settings.pdfs[id] = entry;
    try {
      await writeNotes(fs, notes);
    } catch (error) {
      try { if ((await fs.readText(card.id)) === text) await fs.remove(card.id); } catch { /* leave it */ }
      throw error;
    }
    return { card, entry: notes.settings.pdfs[id] };
  } catch (error) {
    if (figure) {
      try {
        const current = await fs.readBytes(figure.path);
        if (current.length === figure.bytes.length && current.every((byte, index) => byte === figure.bytes[index])) await fs.remove(figure.path);
      } catch { /* leave it */ }
    }
    throw error;
  }
}

/** The entry key for a Zotero attachment: its highlights live in Zotero; the cards made from them are
 * remembered here (Swift's ReaderVaultFile.zoteroKey). */
export const zoteroEntryKey = (attachment: string) => `zotero:${attachment}`;

export interface ZoteroCardSource {
  key: string; library: string; attachment: string;
  /** Markdown citation ("Lim, *The Notecard System*") and the title used for figure cards. */
  cite: string; title: string;
}

/** Highlight id → card, for highlights of a Zotero attachment (remembered, else found by its link). */
export async function zoteroCardLinks(deps: ReaderDeps, attachment: string, ids: string[]): Promise<Record<string, string>> {
  const { settings } = await readNotes(deps.vault.fs);
  const entry = settings.pdfs[zoteroEntryKey(attachment)] ?? {};
  const links: Record<string, string> = {};
  for (const id of ids) {
    const remembered = typeof entry.cards?.[id] === 'string' ? entry.cards[id] : null;
    const path = (await resolveZoteroCard(deps, remembered, id)) ?? (remembered ? `${remembered}.md` : null);
    if (path) links[id] = path;
  }
  return links;
}

async function resolveZoteroCard(deps: ReaderDeps, remembered: string | null, id: string): Promise<string | null> {
  if (remembered) {
    try { await deps.vault.read(`${remembered}.md`); return `${remembered}.md`; } catch { /* moved or gone */ }
  }
  return findCardLink(deps, `annotation=${id}`);
}

/** A card for a Zotero highlight (Swift's makeCard with a Zotero source): reuses the card made before,
 * else makes one whose footnote opens the annotation in Zotero. `highlight` is the annotation as Zotero has it. */
export async function makeZoteroReaderCard(deps: ReaderDeps, source: ZoteroCardSource, highlight: Highlight, footnote: string,
  kind: DraftKind | null, parent: string | null, figurePng: string | null): Promise<{ card: Card; entry: Entry }> {
  const { vault, drafts } = deps;
  const fs = vault.fs;
  const notes = await readNotes(fs);
  const entryKey = zoteroEntryKey(source.attachment);
  const entry = notes.settings.pdfs[entryKey] ?? {};
  if (entry.cards != null && (typeof entry.cards !== 'object' || Array.isArray(entry.cards))) throw new Error("This PDF's linked cards are invalid.");
  const remembered = typeof entry.cards?.[highlight.id] === 'string' ? entry.cards[highlight.id] : null;
  const existing = await resolveZoteroCard(deps, remembered, highlight.id);
  const save = async (path: string) => {
    entry.cards = { ...(entry.cards ?? {}), [highlight.id]: path.replace(/\.md$/, '') };
    notes.settings.pdfs[entryKey] = entry;
    await writeNotes(fs, notes);
  };
  if (existing) {
    const card = await vault.describeFile(existing, await vault.read(existing));
    if (remembered !== existing.replace(/\.md$/, '')) await save(existing);
    return { card, entry: notes.settings.pdfs[entryKey] ?? entry };
  }
  if (!kind) throw new Error('The card linked to this highlight is no longer available.');
  if (kind === 'manuscript') throw new Error('Choose a card type for this highlight.');
  const area = highlight.kind === 'area';
  let title: string;
  let figure: { path: string; bytes: Uint8Array } | null = null;
  if (area) {
    const bytes = figurePng ? decodeBase64(figurePng) : null;
    if (!bytes || !PNG.every((byte, index) => bytes[index] === byte)) throw new Error('The selected figure could not be captured.');
    figure = { path: await saveFigure(fs, cleanTitle(`${source.title} p${highlight.pageLabel} figure`), bytes), bytes };
    title = cleanTitle(`Figure from ${source.title}, ${highlight.pageLabel}`);
  } else title = excerptTitle(highlight.text);
  const zettelParent = kind === 'zettel' ? (typeof entry.zettelParent === 'string' ? entry.zettelParent : parent)?.trim() ?? null : null;
  try {
    const body = cardBody(entryKey, highlight, { author: '', title: '', year: '' }, kind, title, figure ? figure.path.split('/').pop()! : null, footnote);
    let stem = title;
    let text = body;
    if (kind === 'zettel') {
      const number = nextRelatedNumber(await drafts.usedNumbers(), zettelParent ?? '', false);
      stem = `${number.replace(/[/,]/g, '-')}-${title}`;
      text = `---\ncard_id: "${number}"\n---\n\n${body}`;
    }
    const card = await drafts.publish(FOLDERS[kind], stem, text, true, false);
    if (zettelParent != null) entry.zettelParent = zettelParent;
    try { await save(card.id); } catch (error) {
      try { if ((await fs.readText(card.id)) === text) await fs.remove(card.id); } catch { /* leave it */ }
      throw error;
    }
    return { card, entry: notes.settings.pdfs[entryKey] };
  } catch (error) {
    if (figure) {
      try {
        const current = await fs.readBytes(figure.path);
        if (current.length === figure.bytes.length && current.every((byte, index) => byte === figure!.bytes[index])) await fs.remove(figure.path);
      } catch { /* leave it */ }
    }
    throw error;
  }
}
