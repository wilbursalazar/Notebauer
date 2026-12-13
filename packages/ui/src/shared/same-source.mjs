// Same Book for typed sources: the open card's own source (a "Source:" line, or else its first
// footnote that reads as a citation) with the page taken off, so the Same Book dialog can write
// new cards that keep the author, title and publisher and change only the page.

const FRONTMATTER = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const SOURCE_LINE = /^(?:\[[0-9]+\][ \t]*)?Source:[ \t]*([^\r\n]*)$/gm;
const FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*([^\r\n]*)$/gm;
// A quote card's link back to its source card in the Bibliography folder.
const SOURCE_CARD = /^Source card:[ \t]*(\[\[[^\]\r\n]+\]\]|\[[^\]\r\n]*\]\([^)\r\n]+\))[ \t]*$/m;
// ", 25", ", p. 25.", ", pp. 25–32", ", xiv" at the very end.
const PAGE = /,\s*((?:pp?\.\s*)?)(?:[0-9]+|[ivxlcdm]+)(?:\s*[–—-]\s*(?:[0-9]+|[ivxlcdm]+))?\s*\.?\s*$/i;

/** An author before an italic or quoted title, or a web link; not card links, notes or Zotero items (Same Book reads those itself). */
function citation(text) {
  if (text.includes('[[') || text.includes('zotero://') || !/\p{L}/u.test(text)) return false;
  if (/^\[[^\]]+\]\(https?:\/\//.test(text)) return true;
  const title = [...text].findIndex(character => '*_“"'.includes(character));
  return title >= 0 && title <= 60;
}

const plain = text => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();

/** The open card's typed source without its page, or null: { typed, form: 'line' | 'footnote', base, pagePrefix, label }. */
export function typedSource(text) {
  const body = text.replace(FRONTMATTER, '');
  const lines = [...body.matchAll(SOURCE_LINE)].map(match => match[1].trim()).filter(Boolean);
  let form = 'line';
  let found = lines.at(-1);
  if (!found) {
    form = 'footnote';
    found = [...body.matchAll(FOOTNOTE)].map(match => match[2].trim()).find(note => note && citation(note));
  }
  if (!found) return null;
  const page = PAGE.exec(found);
  const base = (page ? found.slice(0, page.index) : found).trim().replace(/\.$/, '');
  const link = form === 'line' ? SOURCE_CARD.exec(body)?.[1] ?? null : null;
  return { typed: true, form, base, pagePrefix: page && !page[1] ? '' : 'p. ', label: plain(base), link };
}

/** The source with this card's page: "Augustine, *Confessions*, p. 201." A page that already says "p." or "pp." is kept as typed. */
export function typedCitation(source, page = '') {
  const location = page.trim().replace(/[\r\n]+/g, ' ').replace(/\.$/, '');
  if (!location) return `${source.base}.`;
  const prefixed = /^[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?$/i.test(location) ? source.pagePrefix + location : location;
  return `${source.base}, ${prefixed}.`;
}

// ---- The source library: source cards in the Bibliography folder ----

export const SOURCE_FOLDER = 'Bibliography';
export const SOURCE_FIELDS = ['author', 'title', 'journal', 'translator', 'editor', 'place', 'publisher', 'year', 'url'];

const clean = value => String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const italic = text => `*${text.replace(/\*/g, '\\*')}*`;

/** Chicago-style note form (an article's comma sits inside its closing quote): "Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991)". */
export function formatSource(fields) {
  const f = Object.fromEntries(SOURCE_FIELDS.map(name => [name, clean(fields[name])]));
  if (!f.title) return '';
  // An article: “Title,” *Journal*; a book: *Title*.
  const parts = [f.author, f.journal ? `“${f.title},” ${italic(f.journal)}` : italic(f.title)].filter(Boolean);
  if (f.translator) parts.push(`trans. ${f.translator}`);
  if (f.editor) parts.push(`ed. ${f.editor}`);
  let text = parts.join(', ');
  const imprint = f.journal ? f.year : [[f.place, f.publisher].filter(Boolean).join(': '), f.year].filter(Boolean).join(', ');
  if (imprint) text += ` (${imprint})`;
  if (f.url) text += `, ${f.url}`;
  return text;
}

/** The title a source card is saved under: "Augustine — Confessions". */
export function sourceCardTitle(fields) {
  const author = clean(fields.author), title = clean(fields.title).replace(/[*_]/g, '');
  return author ? `${author} — ${title}` : title;
}

/** A new source card: the Source line Same Book and the Bibliography read, and room for notes on the work. */
export function sourceCardMarkdown(fields, citation = formatSource(fields)) {
  return `# ${sourceCardTitle(fields)}\n\nSource: ${citation.trim().replace(/\.$/, '')}.\n\n## Notes\n\n`;
}
