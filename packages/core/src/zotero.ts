// Zotero through its local API (Zotero 7+ desktop, http://127.0.0.1:23119/api/), ported from
// Tauri's zotero.rs. The platform only makes the GET request; everything else is here.
import { sortKey } from './bibliography.ts';

/** A GET to the local API: `path` after /api/, query pairs in order. */
export type ZoteroTransport = (path: string, params: [string, string][]) => Promise<{ status: number; text: string }>;

export interface Library { id: string; name: string }
export interface Collection { key: string; name: string; parent: string | null }
export interface Attachment { key: string; title: string }
export interface Source {
  key: string; title: string; author: string; date: string; citation: string | null;
  attachment: string | null; attachments: Attachment[]; library: string;
}
export interface BibliographyEntry { key: string; bib: string; library: string }

const STYLES = ['chicago-notes-bibliography', 'apa', 'modern-language-association'];
const LIMIT = 8 * 1024 * 1024;

export function libraryPath(library: string): string {
  if (library === 'personal') return 'users/0';
  if (/^\d+$/.test(library)) return `groups/${library}`;
  throw new Error('Choose a Zotero library.');
}

export function itemKey(key: string): string {
  if (typeof key === 'string' && /^[A-Za-z0-9]{1,32}$/.test(key)) return key;
  throw new Error('The Zotero item key is invalid.');
}

function citationStyle(style: string): string {
  if (STYLES.includes(style)) return style;
  throw new Error('Choose a supported Zotero citation style.');
}

/** Only paths under a library reach the platform. */
export const ZOTERO_PATH = /^(users\/0|groups\/\d+)(\/[A-Za-z0-9]+)*$/;

async function get(transport: ZoteroTransport, path: string, params: [string, string][]): Promise<any> {
  if (!ZOTERO_PATH.test(path)) throw new Error('Invalid Zotero request.');
  let response;
  try {
    response = await transport(path, params);
  } catch {
    throw new Error('Could not reach Zotero. Open the Zotero desktop app.');
  }
  if (response.status === 403) throw new Error('In Zotero, enable Settings → Advanced → Allow other applications on this computer to communicate with Zotero.');
  if (response.status === 404) throw new Error('Zotero could not find this source.');
  if (response.status !== 200) throw new Error(`Zotero returned HTTP ${response.status}.`);
  if (response.text.length > LIMIT) throw new Error("Zotero's response was too large. Try a narrower search.");
  try {
    return JSON.parse(response.text);
  } catch (error) {
    throw new Error(`Zotero returned an unreadable response: ${error instanceof Error ? error.message : error}`);
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export async function zoteroLibraries(transport: ZoteroTransport): Promise<Library[]> {
  const groups = await get(transport, 'users/0/groups', [['limit', '100']]);
  const libraries = (Array.isArray(groups) ? groups : []).map(group => ({
    id: String(group.id), name: text(group.data?.name) || `Group ${group.id}`,
  })).sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0));
  return [{ id: 'personal', name: 'My Library' }, ...libraries];
}

export async function zoteroCollections(transport: ZoteroTransport, library: string): Promise<Collection[]> {
  const records = await get(transport, `${libraryPath(library)}/collections`, [['sort', 'title']]);
  return (Array.isArray(records) ? records : []).map(record => ({
    key: record.key, name: text(record.data?.name),
    parent: typeof record.data?.parentCollection === 'string' ? record.data.parentCollection : null,
  }));
}

function toSource(item: any, library: string, attachment: string | null, attachments: Attachment[]): Source {
  itemKey(item.key);
  const creator = Array.isArray(item.data?.creators) ? item.data.creators[0] : null;
  return {
    key: item.key, title: text(item.data?.title), author: creator ? text(creator.lastName) || text(creator.name) : '',
    date: text(item.data?.date), citation: typeof item.citation === 'string' ? item.citation : null, attachment, attachments, library,
  };
}

const HIDDEN_TYPES = ['attachment', 'note', 'annotation'];

export async function zoteroSearch(transport: ZoteroTransport, library: string, collection: string | null,
  query: string, fullText: boolean, start: number): Promise<Source[]> {
  const base = libraryPath(library);
  const path = collection ? `${base}/collections/${itemKey(collection)}/items/top` : `${base}/items/top`;
  const items = await get(transport, path, [
    ['q', query.trim()], ['qmode', fullText ? 'everything' : 'titleCreatorYear'], ['sort', 'dateModified'], ['direction', 'desc'],
    ['include', 'data'], ['limit', '41'], ['start', String(Math.max(0, Math.floor(start)) || 0)],
    ['itemType', '-attachment'], ['itemType', '-note'], ['itemType', '-annotation'],
  ]);
  return (Array.isArray(items) ? items : []).filter(item => !HIDDEN_TYPES.includes(text(item.data?.itemType)))
    .map(item => toSource(item, library, null, []));
}

/** A source with its formatted citation; `attachmentOnly` takes an attachment key and finds its parent. */
export async function zoteroSource(transport: ZoteroTransport, library: string, key: string, style: string, attachmentOnly: boolean): Promise<Source> {
  citationStyle(style);
  const path = libraryPath(library);
  itemKey(key);
  let attachment: string | null = attachmentOnly ? key : null;
  if (attachmentOnly) {
    const file = await get(transport, `${path}/items/${key}`, [['include', 'data']]);
    const parent = file?.data?.parentItem;
    if (typeof parent !== 'string') throw new Error('This Zotero attachment has no parent item.');
    key = itemKey(parent);
  }
  const item = await get(transport, `${path}/items/${key}`, [['include', 'data,citation'], ['style', style]]);
  let attachments: Attachment[] = [];
  if (attachment == null) {
    const children = await get(transport, `${path}/items/${key}/children`, [['include', 'data'], ['limit', '100']]).catch(() => []);
    attachments = (Array.isArray(children) ? children : []).filter(child => text(child.data?.itemType) === 'attachment'
      && text(child.data?.linkMode) !== 'linked_url' && ['application/pdf', 'application/epub+zip'].includes(text(child.data?.contentType))
      && /^[A-Za-z0-9]{1,32}$/.test(child.key ?? ''))
      .map(child => ({ key: child.key, title: text(child.data?.filename) || text(child.data?.title) }));
    if (attachments.length === 1) attachment = attachments[0].key;
  }
  return toSource(item, library, attachment, attachments);
}

/** A file's annotations. Zotero 10 leaves them out of a file's children unless asked for that type. */
export async function zoteroPassages(transport: ZoteroTransport, library: string, attachment: string) {
  const path = `${libraryPath(library)}/items/${itemKey(attachment)}/children`;
  const rows: unknown[] = [];
  const seen = new Set<string>();
  for (let start = 0; ; start += 100) {
    const page = await get(transport, path, [['itemType', 'annotation'], ['include', 'data'], ['limit', '100'], ['start', String(start)]]);
    if (!Array.isArray(page)) throw Error('Zotero returned an invalid list of annotations.');
    const before = seen.size;
    for (const item of page) {
      const key = item?.key ?? item?.data?.key;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (item.data?.itemType === 'annotation') rows.push(item);
    }
    if (page.length < 100) return rows;
    if (before === seen.size) throw Error('Zotero repeated a page of results. Refresh and try again.');
  }
}

/** Formatted bibliography entries, fetched 50 at a time per library. */
export async function zoteroBibliography(transport: ZoteroTransport, sources: { library: string; key: string }[], style: string): Promise<BibliographyEntry[]> {
  citationStyle(style);
  const libraries = new Map<string, string[]>();
  for (const { library, key } of sources) {
    libraryPath(library);
    itemKey(key);
    libraries.set(library, [...(libraries.get(library) ?? []), key]);
  }
  const entries: BibliographyEntry[] = [];
  for (const library of [...libraries.keys()].sort()) {
    const path = libraryPath(library);
    const keys = [...new Set(libraries.get(library))].sort();
    for (let index = 0; index < keys.length; index += 50) {
      const batch = keys.slice(index, index + 50);
      const found = await get(transport, `${path}/items`, [['itemKey', batch.join(',')], ['include', 'bib'], ['style', style], ['limit', '50']]);
      const list = (Array.isArray(found) ? found : []).filter(entry => typeof entry?.key === 'string');
      const missing = batch.find(key => !list.some(entry => entry.key === key && text(entry.bib)));
      if (missing) throw new Error(`Zotero could not format source ${missing}.`);
      entries.push(...list.filter(entry => batch.includes(entry.key)).map(entry => ({ key: entry.key, bib: text(entry.bib), library })));
    }
  }
  return entries;
}

/** The bibliography as cards of five entries, titled by their first letters (print_bibliography). */
export function bibliographyCards(entries: string[]): string[] {
  const firstLetter = (citation: string) => ([...sortKey(citation)][0] ?? '').toUpperCase();
  const cards = [];
  for (let index = 0; index < entries.length; index += 5) {
    const chunk = entries.slice(index, index + 5);
    let title = 'Bibliography';
    if (entries.length > 5) {
      const first = firstLetter(chunk[0]), last = firstLetter(chunk.at(-1)!);
      title = first === last ? `Bibliography ${first}` : `Bibliography ${first}–${last}`;
    }
    cards.push(`# ${title}\n\n${chunk.join('\n\n')}\n`);
  }
  return cards;
}
