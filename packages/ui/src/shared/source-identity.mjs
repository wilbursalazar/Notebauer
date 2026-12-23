// Sources: what a source card is (its fields and identifiers), which cards and
// manuscripts cite it and at which pages, and whether a new source is already in the library.
// Pure functions over Markdown text; the app gathers the files. New Source uses these, and so does Researcher's Workshop.

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const SOURCE_LINE = /^(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
const SOURCE_CARD_LINE = /^Source card:[ \t]*(.+)$/i;
const FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*(.+)$/;
const WIKI = /\[\[([^\]|#\r\n]+)(?:#[^\]|\r\n]*)?(?:\|[^\]\r\n]*)?\]\]/g;
// ", 25", ", p. 25.", ", pp. 25–32", ", xiv" at the end of a citation.
const PAGE = /,\s*(?:pp?\.\s*)?((?:[0-9]+|[ivxlcdm]+)(?:\s*[–—-]\s*(?:[0-9]+|[ivxlcdm]+))?)\s*\.?\s*$/i;
export const IDENTIFIERS = ['doi', 'isbn', 'arxiv', 'url'];

/** Lower case, no accents, no Markdown or punctuation: how two citations are compared. */
export function normalize(text) {
  return String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const fileName = id => String(id ?? '').split('/').at(-1).replace(/\.md$/i, '');
const doiOf = text => /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)])/.exec(text ?? '')?.[1]?.toLowerCase() ?? '';
const isbnOf = text => String(text ?? '').replace(/[\s-]/g, '').toUpperCase();

/** Frontmatter as key → value (plain "key: value" lines). */
export function frontmatter(raw) {
  const match = FRONTMATTER.exec(String(raw ?? ''));
  const fields = {};
  if (!match) return fields;
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if (pair) fields[pair[1].toLowerCase()] = pair[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return fields;
}

/**
 * A source card read back: { id, title, author, citation, ids: { doi, isbn, arxiv, url } }.
 * The title and author come from the card's heading ("Author — Title"), else its Source line.
 */
export function readSource(raw, id = '') {
  const text = String(raw ?? '');
  const meta = frontmatter(text);
  const body = text.replace(FRONTMATTER, '');
  const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? fileName(id);
  const citation = body.split(/\r?\n/).map(line => SOURCE_LINE.exec(line.trim())?.[1]).find(Boolean)?.trim() ?? '';
  const [author, title] = heading.includes(' — ') ? heading.split(' — ', 2) : ['', heading];
  const fromCitation = /[*_]([^*_]+)[*_]|“([^”]+)”|"([^"]+)"/.exec(citation);
  const ids = {
    doi: (meta.doi || doiOf(citation)).toLowerCase(),
    isbn: isbnOf(meta.isbn),
    arxiv: clean(meta.arxiv).toLowerCase().replace(/v\d+$/, ''),
    url: clean(meta.url) || /(https?:\/\/[^\s)>\]]+)/.exec(citation)?.[1]?.replace(/[.,;]$/, '') || '',
  };
  return { id, title: clean(meta.title) || clean(title) || clean(fromCitation?.slice(1).find(Boolean)), author: clean(meta.author) || clean(author), citation, ids };
}

// The part of a title that has to appear in a citation of it: before any subtitle, at least three letters.
function titleKey(title) {
  const main = normalize(String(title).split(/[:?!]\s/)[0]);
  return main.length >= 3 ? main : normalize(title);
}
// The words that name the first author ("Saint Augustine of Hippo" → augustine, hippo).
const NAME_FILLER = new Set(['saint', 'st', 'of', 'the', 'de', 'da', 'del', 'di', 'van', 'von', 'der', 'la', 'le', 'and', 'ed', 'eds', 'trans', 'jr', 'sr']);
const nameWords = author => normalize(String(author).split(/;| and |&/)[0]).split(' ').filter(word => word.length > 1 && !NAME_FILLER.has(word));
const sameAuthor = (a, b) => { const theirs = new Set(nameWords(b)); return nameWords(a).some(word => theirs.has(word)); };

/** Whether one citation (a Source line, footnote or Source card link) names this source. */
export function citesSource(line, source) {
  const links = [...String(line).matchAll(WIKI)].map(match => normalize(fileName(match[1])));
  const own = normalize(fileName(source.id));
  if (own && links.includes(own)) return true;
  const said = ` ${normalize(line)} `;
  for (const [kind, value] of Object.entries(source.ids ?? {})) {
    if (!value || kind === 'url') continue;
    if (kind === 'doi' ? doiOf(line) === value : said.includes(` ${normalize(value)} `)) return true;
  }
  const title = titleKey(source.title);
  if (!title || !said.includes(` ${title} `)) return false;
  const names = nameWords(source.author);
  return !names.length || names.some(name => said.includes(` ${name} `));
}

/** The page a citation gives: "201", "25–32", "xiv", or ''. */
export const citationPage = line => PAGE.exec(String(line).replace(/\[\^[^\]]+\]$/, '').trim())?.[1]?.replace(/\s+/g, '') ?? '';

/** Every citation line in a text: Source lines, Source card links and footnote definitions (outside frontmatter). */
export function citations(raw) {
  const found = [];
  for (const line of String(raw ?? '').replace(FRONTMATTER, '').split(/\r?\n/)) {
    const trimmed = line.trim();
    const value = SOURCE_LINE.exec(trimmed)?.[1] ?? SOURCE_CARD_LINE.exec(trimmed)?.[1] ?? FOOTNOTE.exec(trimmed)?.[2];
    if (value) found.push(value.trim());
  }
  return found;
}

const pageOrder = (a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);

/**
 * Where a source is used. files: [{ id, title, raw, manuscript }] (the app's candidates: cards that
 * mention the source, and cards linking to it). Returns { cards: [{ id, title, pages }],
 * manuscripts: [{ id, title, count, pages }] }; a card that only links to the source has no pages.
 */
export function sourceUses(source, files) {
  const cards = [], manuscripts = [];
  for (const file of files ?? []) {
    if (!file?.id || file.id === source.id) continue;
    let count = 0;
    const pages = new Set();
    for (const line of citations(file.raw)) {
      if (!citesSource(line, source)) continue;
      count++;
      const page = citationPage(line);
      if (page) pages.add(page);
    }
    if (!count && !file.links) continue;
    const entry = { id: file.id, title: file.title || fileName(file.id), pages: [...pages].sort(pageOrder) };
    if (file.manuscript) manuscripts.push({ ...entry, count: Math.max(count, 1) });
    else cards.push(entry);
  }
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
  return { cards: cards.sort(byTitle), manuscripts: manuscripts.sort(byTitle) };
}

/** What to search the vault for to find a source's citations (its main title). */
export const sourceSearchTerm = source => String(source.title ?? '').split(/[:?!]\s/)[0].replace(/[*_“”"]/g, '').trim();

/**
 * The source card that is already this work, or null. fields: the new source's fields (title, author,
 * doi, isbn, arxiv, url); sources: [{ id, raw }]. The same DOI, ISBN or arXiv ID is the same work;
 * so is the same title and author's surname; a web address only when it matches exactly.
 */
export function duplicateSource(fields, sources) {
  const wanted = {
    doi: doiOf(fields.doi) || doiOf(fields.url), isbn: isbnOf(fields.isbn),
    arxiv: clean(fields.arxiv).toLowerCase().replace(/v\d+$/, ''), url: clean(fields.url).replace(/\/$/, ''),
  };
  const title = titleKey(fields.title ?? '');
  for (const { id, raw } of sources ?? []) {
    const known = readSource(raw, id);
    if (wanted.doi && known.ids.doi === wanted.doi) return id;
    if (wanted.isbn && known.ids.isbn === wanted.isbn) return id;
    if (wanted.arxiv && known.ids.arxiv === wanted.arxiv) return id;
    if (wanted.url && !wanted.doi && known.ids.url.replace(/\/$/, '') === wanted.url) return id;
    if (title && titleKey(known.title) === title && (!nameWords(fields.author ?? '').length || !nameWords(known.author).length || sameAuthor(fields.author, known.author))) return id;
  }
  return null;
}

/** Frontmatter for a new source card: its identifiers, so it can be matched exactly. */
export function sourceFrontmatter(fields) {
  const lines = [];
  if (doiOf(fields.doi)) lines.push(`doi: ${doiOf(fields.doi)}`);
  if (isbnOf(fields.isbn)) lines.push(`isbn: ${isbnOf(fields.isbn)}`);
  if (clean(fields.arxiv)) lines.push(`arxiv: ${clean(fields.arxiv)}`);
  return lines.length ? `---\n${lines.join('\n')}\n---\n` : '';
}
