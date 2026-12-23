// Highlights in Zotero PDFs and EPUBs (port of Swift's ZoteroAnnotations, ZoteroAnnotationService and the
// Zotero half of HighlightCards.citation). They are saved as real Zotero annotations through Zotero's local
// API (Zotero 7+), so they show in Zotero and sync with the library. Writing needs a local API key, which
// Zotero grants after asking once (Allow / Always Allow / Deny); it is kept only for "Always Allow".
import type { Highlight } from './reader.ts';

export const CFI_SELECTOR = 'http://www.idpf.org/epub/linking/cfi/epub-cfi.html';
const YELLOW = '#ffd400';
const pad = (value: number, width: number) => String(Math.max(0, Math.trunc(value))).padStart(width, '0');

/** Zotero's sort key: page index | character offset | distance from the top. */
export const sortIndex = (pageIndex: number, offset: number, top: number) => `${pad(pageIndex, 5)}|${pad(offset, 6)}|${pad(top, 5)}`;
/** Zotero's sort key for EPUBs: chapter (spine) index | character offset. */
export const bookSortIndex = (chapter: number, offset: number) => `${pad(chapter, 5)}|${pad(offset, 8)}`;

/** The annotation item to create, in Zotero's JSON. `pageHeight` gives the distance from the top;
 * for EPUB highlights `offset` is the passage's character offset in its chapter. */
export function annotationItem(highlight: Highlight, attachment: string, pageHeight: number, offset = 0): Record<string, string> {
  if (highlight.cfi) {
    return {
      itemType: 'annotation', parentItem: attachment, annotationType: 'highlight',
      annotationText: highlight.text, annotationComment: highlight.note ?? '', annotationColor: highlight.color,
      // Zotero shows a printed page here; a heading isn't a page, so it stays empty then.
      annotationPageLabel: highlight.pageLabel.startsWith('“') || highlight.pageLabel.startsWith('ch. ') ? '' : highlight.pageLabel,
      annotationSortIndex: bookSortIndex(highlight.pageIndex, offset),
      annotationPosition: JSON.stringify({ type: 'FragmentSelector', conformsTo: CFI_SELECTOR, value: highlight.cfi }),
    };
  }
  // Rectangles are kept as Swift's CGRect, [[x, y], [width, height]], in page points from the bottom left.
  const rects = highlight.rects.map(([[x, y], [width, height]]) => [x, y, x + width, y + height]);
  const maxY = rects.length ? Math.max(...rects.map(rect => rect[3])) : pageHeight;
  const item: Record<string, string> = {
    itemType: 'annotation', parentItem: attachment, annotationType: highlight.kind === 'area' ? 'image' : 'highlight',
    annotationComment: highlight.note ?? '', annotationColor: highlight.color, annotationPageLabel: highlight.pageLabel,
    annotationSortIndex: sortIndex(highlight.pageIndex, offset, pageHeight - maxY),
    annotationPosition: JSON.stringify({ pageIndex: highlight.pageIndex, rects }),
  };
  if (highlight.kind === 'text') item.annotationText = highlight.text;
  return item;
}

/** Highlights from Zotero's annotation items (as /items/<attachment>/children returns them). */
export function highlightsFromItems(items: unknown[]): Highlight[] {
  const found: Highlight[] = [];
  for (const entry of Array.isArray(items) ? items : []) {
    const data = (entry as { data?: Record<string, unknown> })?.data;
    if (!data || data.itemType !== 'annotation' || typeof data.key !== 'string') continue;
    const type = data.annotationType;
    if (type !== 'highlight' && type !== 'image' && type !== 'underline') continue;
    let position: Record<string, unknown>;
    try { position = JSON.parse(String(data.annotationPosition)); } catch { continue; }
    if (!position || typeof position !== 'object') continue;
    const note = typeof data.annotationComment === 'string' ? data.annotationComment : '';
    const color = typeof data.annotationColor === 'string' ? data.annotationColor : YELLOW;
    const text = typeof data.annotationText === 'string' ? data.annotationText : '';
    const label = typeof data.annotationPageLabel === 'string' ? data.annotationPageLabel : null;
    const created = typeof data.dateAdded === 'string' ? data.dateAdded : '';
    if (position.type === 'FragmentSelector' && typeof position.value === 'string') {
      // An EPUB highlight: the chapter is the first part of the sort index.
      const chapter = Number.parseInt(String(data.annotationSortIndex ?? '').split('|')[0], 10);
      found.push({ id: data.key, kind: 'text', pageIndex: Number.isInteger(chapter) ? chapter : 0, pageLabel: label ?? '', text, rects: [],
        color, note, created, cfi: position.value });
      continue;
    }
    if (position.type === 'CssSelector' || position.type === 'TextPositionSelector') {
      if (type !== 'image') found.push({ id: data.key, kind: 'text', pageIndex: 0, pageLabel: '', text, rects: [], color, note, created, web: true });
      continue;
    }
    if (!Number.isInteger(position.pageIndex)) continue;
    const pageIndex = position.pageIndex as number;
    const rects = (Array.isArray(position.rects) ? position.rects : [])
      .filter((rect: unknown): rect is number[] => Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite))
      .map(([x1, y1, x2, y2]): [[number, number], [number, number]] => [[x1, y1], [x2 - x1, y2 - y1]]);
    found.push({ id: data.key, kind: type === 'image' ? 'area' : 'text', pageIndex, pageLabel: label ?? String(pageIndex + 1), text, rects, color, note, created });
  }
  const top = (mark: Highlight) => (mark.rects[0] ? mark.rects[0][0][1] + mark.rects[0][1][1] : 0);
  return found.sort((a, b) => a.pageIndex - b.pageIndex || top(b) - top(a));
}

// ---------- Footnotes for cards made from Zotero highlights ----------

export interface ZoteroReaderSource {
  key: string;
  library: string;
  /** The attachment (PDF or EPUB) key. */
  attachment: string | null;
  /** The formatted citation, as Markdown ("Lim, *The Notecard System*"). */
  cite: string;
}

const itemPath = (library: string, key: string) => (library === 'personal' ? `library/items/${key}` : `groups/${library}/items/${key}`);
export const escapeLabel = (text: string) => text.replaceAll('[', '\\[').replaceAll(']', '\\]');

/** Swift's ZoteroPageOpener.firstPage: "pp. 42–45" → "42"; roman numerals too. */
export function firstPage(location: string): string | null {
  let text = location.trim();
  for (const prefix of ['pp.', 'p.']) if (text.toLowerCase().startsWith(prefix)) text = text.slice(prefix.length).trim();
  const first = text.split(/[–—\-, ]/)[0] ?? '';
  return first && (/^\d+$/.test(first) || /^[ivxlcdm]+$/i.test(first)) ? first : null;
}

/** Foundation's addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed). */
const queryEncoded = (text: string) => encodeURIComponent(text).replace(/%(21|24|26|27|28|29|2A|2B|2C|2F|3A|3B|3D|3F|40)/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/** The footnote text for a source and page (Swift's ZoteroFootnote.citation). */
export function zoteroFootnote(source: ZoteroReaderSource, rawPage: string | null): string {
  const page = (rawPage ?? '').trim().replace(/^\.+|\.+$/g, '');
  const cite = source.cite.replace(/^[. ]+|[. ]+$/g, '');
  const select = `zotero://select/${itemPath(source.library, source.key)}`;
  const pdfUrl = source.attachment && page && firstPage(page) != null
    ? `zotero://open-pdf/${itemPath(source.library, source.attachment)}?page=${queryEncoded(page)}` : null;
  const pageText = pdfUrl ? `[${escapeLabel(page)}](${pdfUrl})` : escapeLabel(page);
  const quoted = ['”', '"'].find(quote => cite.endsWith(`.${quote}`) || cite.endsWith(`,${quote}`));
  if (!page) {
    // A citation ending in a quoted title closes with the period inside: “Title.”
    if (quoted) return `[${escapeLabel(`${cite.slice(0, -2)}.${quoted}`)}](${select})`;
    return `[${escapeLabel(cite)}](${select}).`;
  }
  // Author-date styles: "(Lim, n.d., 42)": the page goes inside the parentheses.
  if (cite.startsWith('(') && cite.endsWith(')')) return `([${escapeLabel(cite.slice(1, -1))}](${select}), ${pageText}).`;
  // Chicago puts the comma inside a closing quotation mark: “Title,” 42.
  if (quoted) return `[${escapeLabel(`${cite.slice(0, -2)},${quoted}`)}](${select}) ${pageText}.`;
  return `[${escapeLabel(cite)}](${select}), ${pageText}.`;
}

/** The footnote for a card from a Zotero highlight: the page link opens the highlight itself
 * (Swift's HighlightCards.citation). */
export function zoteroHighlightFootnote(source: ZoteroReaderSource, highlight: Pick<Highlight, 'id' | 'pageLabel' | 'web'>): string {
  if (!source.attachment) return zoteroFootnote(source, highlight.pageLabel);
  // Without a page (most ebooks, web pages) the link still needs words: “passage”, as in imported highlights.
  const pageLabel = highlight.pageLabel || 'passage';
  let footnote = zoteroFootnote(source, pageLabel);
  // Notebauer's reader takes open-pdf links; a web page opens in Zotero.
  const base = `zotero://${highlight.web ? 'open' : 'open-pdf'}/${itemPath(source.library, source.attachment)}`;
  if (footnote.includes(`(${base}?page=`)) return footnote.replace(`(${base}?page=`, `(${base}?annotation=${highlight.id}&page=`);
  // A book location that isn't a page number ("“Chapter One”") links to the highlight too.
  const label = escapeLabel(pageLabel);
  const at = footnote.lastIndexOf(label);
  if (at >= 0) footnote = `${footnote.slice(0, at)}[${label}](${base}?annotation=${highlight.id})${footnote.slice(at + label.length)}`;
  return footnote;
}

// ---------- Zotero's local API, for annotations ----------

export interface ZoteroRequest { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; headers?: Record<string, string>; body?: string; timeout?: number }
export interface ZoteroResponse { status: number; text: string; headers: Record<string, string> }
/** Sends one request to http://127.0.0.1:23119/api/<path>; rejects when Zotero can't be reached. */
export type ZoteroRequester = (request: ZoteroRequest) => Promise<ZoteroResponse>;
/** Where the local API key is kept (Swift: UserDefaults kasterZoteroLocalKey). */
export interface ZoteroKeyStore { get(): Promise<string | null>; set(key: string | null): Promise<void> }

export class ZoteroAnnotationError extends Error {
  readonly code: 'notRunning' | 'denied' | 'needsPermission' | 'rejected';
  constructor(code: 'notRunning' | 'denied' | 'needsPermission' | 'rejected', message: string) { super(message); this.code = code; }
}
const MESSAGES = {
  notRunning: "Zotero isn't running. Open Zotero to save highlights there.",
  denied: "Zotero didn't allow Notebauer to save highlights.",
  needsPermission: 'Zotero needs to allow Notebauer first.',
};

const libraryPrefix = (library: string) => {
  if (library !== 'personal' && !/^\d+$/.test(library)) throw new Error('Invalid Zotero library.');
  return library === 'personal' ? 'users/0' : `groups/${library}`;
};
const checkKey = (key: string) => { if (!/^[A-Za-z0-9]{1,32}$/.test(key)) throw new Error('Invalid Zotero item.'); return key; };
const header = (response: ZoteroResponse, name: string) => response.headers[name.toLowerCase()] ?? null;

export class ZoteroAnnotations {
  private send: ZoteroRequester;
  private keys: ZoteroKeyStore;
  constructor(send: ZoteroRequester, keys: ZoteroKeyStore) { this.send = send; this.keys = keys; }

  private async request(request: ZoteroRequest): Promise<ZoteroResponse> {
    try { return await this.send(request); } catch { throw new ZoteroAnnotationError('notRunning', MESSAGES.notRunning); }
  }

  /** The attachment's annotations (Zotero 10 lists them only when asked for that type), plus Zotero's server ID (needed for writes). */
  async list(attachment: string, library: string): Promise<{ highlights: Highlight[]; serverId: string | null }> {
    const response = await this.request({ method: 'GET', path: `${libraryPrefix(library)}/items/${checkKey(attachment)}/children?itemType=annotation`, timeout: 10000 });
    let items: unknown[] = [];
    try { const parsed = JSON.parse(response.text); if (Array.isArray(parsed)) items = parsed; } catch { /* none */ }
    return { highlights: highlightsFromItems(items), serverId: header(response, 'Zotero-Server-ID') };
  }

  /** Asks Zotero for a key (Zotero shows Allow / Always Allow / Deny); kept only for "Always". */
  async authorize(): Promise<string> {
    const response = await this.request({ method: 'POST', path: 'local/authorize', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appName: 'Notebauer' }), timeout: 120000 });
    let json: { key?: unknown; remember?: unknown } = {};
    try { json = JSON.parse(response.text); } catch { /* denied */ }
    if (response.status !== 200 || typeof json.key !== 'string') throw new ZoteroAnnotationError('denied', MESSAGES.denied);
    await this.keys.set(json.remember === true ? json.key : null);
    return json.key;
  }

  private async currentKey(): Promise<string> {
    const saved = await this.keys.get();
    return saved || this.authorize();
  }

  private async write(request: ZoteroRequest, serverId: string): Promise<ZoteroResponse> {
    const key = await this.currentKey();
    const response = await this.request({ ...request, headers: { ...request.headers, 'Zotero-API-Key': key, 'Zotero-Server-ID': serverId } });
    if (response.status === 401) {
      await this.keys.set(null);
      throw new ZoteroAnnotationError('needsPermission', MESSAGES.needsPermission);
    }
    if (response.status < 200 || response.status >= 300) throw new ZoteroAnnotationError('rejected', `Zotero refused the highlight (${response.status}): ${response.text}`);
    return response;
  }

  /** Creates the annotation and returns its new key; asks for permission again once if the key was refused. */
  async create(item: Record<string, string>, library: string, serverId: string): Promise<string> {
    const send = () => this.write({ method: 'POST', path: `${libraryPrefix(library)}/items`, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([item]), timeout: 15000 }, serverId);
    let response;
    try { response = await send(); } catch (error) {
      if (!(error instanceof ZoteroAnnotationError) || error.code !== 'needsPermission') throw error;
      response = await send();
    }
    let json: Record<string, any> = {};
    try { json = JSON.parse(response.text); } catch { /* below */ }
    const successful = json.successful && Object.values(json.successful)[0] as { key?: unknown } | undefined;
    if (typeof successful?.key === 'string') return successful.key;
    const success = json.success && Object.values(json.success)[0];
    if (typeof success === 'string') return success;
    throw new ZoteroAnnotationError('rejected', `Zotero refused the highlight (${response.status}): ${json.failed ? JSON.stringify(json.failed) : 'no key returned'}`);
  }

  /** Changes an annotation's note or colour, against its current version (a change made meanwhile in
   * Zotero is never overwritten blindly). */
  async update(annotation: string, fields: Record<string, string>, library: string, serverId: string): Promise<void> {
    const path = `${libraryPrefix(library)}/items/${checkKey(annotation)}`;
    const current = await this.request({ method: 'GET', path });
    let version: number | null = null;
    try { const parsed = JSON.parse(current.text); if (Number.isInteger(parsed?.version)) version = parsed.version; } catch { /* none */ }
    await this.write({ method: 'PATCH', path, timeout: 15000, body: JSON.stringify(fields),
      headers: { 'Content-Type': 'application/json', ...(version != null ? { 'If-Unmodified-Since-Version': String(version) } : {}) } }, serverId);
  }

  /** Deletes an annotation (removing a highlight). */
  async remove(annotation: string, version: number | null, library: string, serverId: string): Promise<void> {
    await this.write({ method: 'DELETE', path: `${libraryPrefix(library)}/items/${checkKey(annotation)}`,
      headers: version != null ? { 'If-Unmodified-Since-Version': String(version) } : {} }, serverId);
  }
}

/** Zotero's local API paths this module may use (the main process allows only these). */
export const ZOTERO_ANNOTATION_PATH = /^(?:local\/authorize|(?:users\/0|groups\/\d+)\/items(?:\/[A-Za-z0-9]{1,32}(?:\/children\?itemType=annotation)?)?)$/;
