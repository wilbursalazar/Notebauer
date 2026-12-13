// The vault's bibliography: every source cited in a card's footnotes, A–Z, with the cards citing
// it. Follows Swift's FootnoteSources and FootnoteBibliography (Tauri's bibliography.rs differs:
// it keys Zotero items by link, skips fenced code and manuscripts, and sorts by raw text).
import type { Vault } from './vault.ts';

export interface ZoteroItem { key: string; library: string; pdf: string | null; cite: string }
export interface FootnoteSource { label: string; text: string; zotero: ZoteroItem | null }
export interface BibliographyEntry { text: string; zotero: string | null; cards: string[] }

const DEFINITION = /^\[\^([^\]\s]+)\]:[ \t]*([^\r\n]*)/gm;
const ZOTERO_LINK = /\[((?:\\.|[^\]\\])*)\]\((zotero:\/\/[^)\s]+)\)/g;
const ITEM = /^zotero:\/\/(select|open-pdf)\/(?:library|groups\/([0-9]+))\/items\/([A-Za-z0-9]+)/;
const LEGACY_LINE = /^(?:\[[0-9]+\][ \t]*)?Source:[ \t]*([^\r\n]*)/gm;
const TRAILING_PAGE = /,\s*(?:pp?\.\s*)?(?:[0-9]+|[ivxlcdm]+)(?:\s*[–—-]\s*(?:[0-9]+|[ivxlcdm]+))?\s*\.?\s*$/i;

const unescape = (text: string) => text.replaceAll('\\[', '[').replaceAll('\\]', ']');
const trimSpaces = (text: string) => text.replace(/^[ \t]+|[ \t]+$/g, '');

/** Every footnote definition, the first for each label. */
export function definitions(text: string): { label: string; text: string; at: number }[] {
  if (!text.includes('[^')) return [];
  const seen = new Set<string>();
  const result = [];
  for (const match of text.matchAll(DEFINITION)) {
    if (seen.has(match[1])) continue;
    seen.add(match[1]);
    result.push({ label: match[1], text: trimSpaces(match[2]), at: match.index! + match[0].length - match[2].length });
  }
  return result;
}

/** A Zotero footnote's item: the first select link, with the PDF from a later open-pdf link. */
export function zoteroIn(body: string): ZoteroItem | null {
  let select: { label: string; library: string; key: string } | null = null;
  let pdf: string | null = null;
  for (const match of body.matchAll(ZOTERO_LINK)) {
    const item = ITEM.exec(match[2]);
    if (!item) continue;
    const library = item[2] ?? 'personal';
    if (item[1] === 'select') select ??= { label: unescape(match[1]), library, key: item[3] };
    else if (select && pdf == null) pdf = item[3];
  }
  if (!select) return null;
  return { key: select.key, library: select.library, pdf, cite: body.startsWith('([') ? `(${select.label})` : select.label };
}

/** A typed footnote is a citation when an author comes before a title in italics or quotation
 * marks, within 60 characters, or it links a web page; card links and notes are not. */
export function looksLikeCitation(text: string): boolean {
  const body = trimSpaces(text);
  if (body.includes('[[') || !/\p{L}/u.test(body)) return false;
  if (/^\[[^\]]+\]\(https?:\/\//.test(body)) return true;
  const title = [...body].findIndex(character => '*_“"'.includes(character));
  return title >= 0 && title <= 60;
}

/** Blanks fenced and inline code, keeping line breaks and offsets (CardSyntax.blankingCode). */
export function blankingCode(text: string): string {
  if (!text.includes('`') && !text.includes('~~~')) return text;
  const blank = (match: string) => match.replace(/[^\n]/g, ' ');
  return text.replace(/^[ ]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ ]{0,3}\1[ \t]*$|(?![\s\S]))/gm, blank)
    .replace(/(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, blank);
}

/** The card's sources, in the order they appear: footnotes, then older "Source:" lines. */
export function footnoteSources(text: string): FootnoteSource[] {
  const sources: (FootnoteSource & { at: number })[] = [];
  for (const definition of definitions(text)) {
    const zotero = zoteroIn(definition.text);
    if (zotero || looksLikeCitation(definition.text)) sources.push({ label: definition.label, text: definition.text, zotero, at: definition.at });
  }
  // "Source:" lines: Zotero ones (as Swift), and typed citations too (universal 1.0.19: the Source Library
  // lists the Bibliography folder's source cards and the quotes made from them; Swift listed only Zotero lines).
  if (text.includes('Source:')) {
    for (const match of blankingCode(text).matchAll(LEGACY_LINE)) {
      const at = match.index! + match[0].length - match[1].length;
      const body = text.slice(at, at + match[1].length);
      const zotero = zoteroIn(body);
      if (zotero || looksLikeCitation(body)) sources.push({ label: `Source line @${at}`, text: body, zotero, at });
    }
  }
  return sources.sort((a, b) => a.at - b.at).map(({ at: _, ...source }) => source);
}

/** Markdown citation as plain text: no emphasis marks, escapes or link targets. */
export function plain(text: string): string {
  return text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\(.)/g, '$1')
    .replace(/(?<![\p{L}\p{N}_])[*_]+|[*_]+(?![\p{L}\p{N}_])/gu, '').replace(/\s+/g, ' ').trim();
}

/** "Archer, *Quotations*, 25-32" → "Archer, *Quotations*." */
export function withoutPage(text: string): string {
  const result = trimSpaces(text.replace(TRAILING_PAGE, ''));
  return result && !'.!?”"'.includes(result.at(-1)!) ? `${result}.` : result;
}

const normalized = (text: string) => plain(text).toLowerCase().replace(/[“”"'.,]/g, '').replace(/\s+/g, ' ').trim();

/** Alphabetical by author: ignores emphasis, quotation marks and parentheses. */
export function sortKey(text: string): string {
  return plain(text).replace(/^[(“"' ]+|[(“"' ]+$/g, '').toLowerCase();
}

// Finder-like order, as Foundation's localizedStandardCompare.
const standard = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });

export function zoteroSelectURL(item: ZoteroItem): string {
  return `zotero://select/${item.library === 'personal' ? 'library' : `groups/${item.library}`}/items/${item.key}`;
}

/** Every source cited across the cards, A–Z, each with its citing cards ordered by title. */
export function collectBibliography(cards: { id: string; title: string; text: string }[]): BibliographyEntry[] {
  const entries = new Map<string, { text: string; zotero: ZoteroItem | null; cards: { id: string; title: string }[] }>();
  for (const card of cards) {
    if (!card.text.includes('[^') && !card.text.includes('Source:')) continue;
    for (const source of footnoteSources(card.text)) {
      const text = source.zotero ? source.zotero.cite : withoutPage(source.text);
      const id = source.zotero ? `zotero:${source.zotero.library}/${source.zotero.key}` : `typed:${normalized(text)}`;
      const entry = entries.get(id) ?? { text, zotero: source.zotero, cards: [] };
      if (entry.zotero && entry.zotero.pdf == null && source.zotero?.pdf) entry.zotero = { ...entry.zotero, pdf: source.zotero.pdf };
      if (!entry.cards.some(item => item.id === card.id)) entry.cards.push({ id: card.id, title: card.title });
      entries.set(id, entry);
    }
  }
  return [...entries.values()]
    .sort((a, b) => standard.compare(sortKey(a.text), sortKey(b.text)))
    .map(entry => ({
      text: entry.text, zotero: entry.zotero ? zoteroSelectURL(entry.zotero) : null,
      cards: entry.cards.sort((a, b) => standard.compare(a.title, b.title)).map(card => card.id),
    }));
}

/** The open vault's bibliography (read_bibliography). */
export async function readBibliography(vault: Vault): Promise<BibliographyEntry[]> {
  const { cards, texts } = await vault.listWithFolders();
  return collectBibliography(cards.map(card => ({ id: card.id, title: card.title, text: texts.get(card.id) ?? '' })));
}
