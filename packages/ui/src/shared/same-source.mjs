// Same Book for typed sources: the open card's own source (a "Source:" line, or else its first
// footnote that reads as a citation) with the page taken off, so the Same Book dialog can write
// new cards that keep the author, title and publisher and change only the page.

const FRONTMATTER = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const SOURCE_LINE = /^(?:\[[0-9]+\][ \t]*)?Source:[ \t]*([^\r\n]*)$/gm;
const FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*([^\r\n]*)$/gm;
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
  return { typed: true, form, base, pagePrefix: page && !page[1] ? '' : 'p. ', label: plain(base) };
}

/** The source with this card's page: "Augustine, *Confessions*, p. 201." A page that already says "p." or "pp." is kept as typed. */
export function typedCitation(source, page = '') {
  const location = page.trim().replace(/[\r\n]+/g, ' ').replace(/\.$/, '');
  if (!location) return `${source.base}.`;
  const prefixed = /^[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?$/i.test(location) ? source.pagePrefix + location : location;
  return `${source.base}, ${prefixed}.`;
}
