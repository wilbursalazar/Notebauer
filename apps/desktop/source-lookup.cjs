// New Source… lookup: an ISBN from Open Library, a DOI from Crossref, an arXiv ID from arXiv, or a web
// page's own citation tags, as the source form's fields. The answers are parsed here, never run.

const ISBN = /^(?:ISBN(?:-1[03])?:?\s*)?((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])$/i;
const DOI = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;
// 2301.01234, 2301.01234v2, arXiv:2301.01234, an arxiv.org/abs/ or /pdf/ link, or an old-style hep-th/9901001.
const ARXIV = /^(?:arxiv:\s*|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?(?:\.pdf)?$/i;

/** { kind: 'isbn' | 'doi' | 'arxiv' | 'page', id, url } for a typed ISBN, DOI, arXiv ID or web address, else null. */
function lookupRequest(value) {
  const text = String(value ?? '').trim();
  const doi = DOI.exec(text);
  if (doi) return { kind: 'doi', id: doi[1], url: `https://api.crossref.org/works/${encodeURIComponent(doi[1])}` };
  const isbn = ISBN.exec(text);
  if (isbn) {
    const id = isbn[1].replace(/[\s-]/g, '').toUpperCase();
    if (id.length === 10 || id.length === 13) {
      return { kind: 'isbn', id, url: `https://openlibrary.org/api/books?bibkeys=ISBN:${id}&format=json&jscmd=data` };
    }
  }
  const arxiv = ARXIV.exec(text);
  if (arxiv) return { kind: 'arxiv', id: arxiv[1], url: `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxiv[1])}` };
  try {
    const page = new URL(text);
    if ((page.protocol === 'https:' || page.protocol === 'http:') && page.hostname.includes('.')) return { kind: 'page', id: page.href, url: page.href };
  } catch { /* not a web address */ }
  return null;
}

const text = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const year = value => /\b(\d{4})\b/.exec(text(value))?.[1] ?? '';
const names = list => Array.isArray(list) ? list.map(text).filter(Boolean) : [];
const joinNames = list => list.length <= 2 ? list.join(' and ') : `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}`;

/** Open Library's jscmd=data answer → source fields. */
function fromOpenLibrary(json, isbn) {
  const book = json?.[`ISBN:${isbn}`];
  if (!book || typeof book !== 'object') return null;
  const title = [text(book.title), text(book.subtitle)].filter(Boolean).join(': ');
  if (!title) return null;
  return {
    author: joinNames(names((book.authors ?? []).map(author => author?.name))),
    title,
    place: names((book.publish_places ?? []).map(place => place?.name))[0] ?? '',
    publisher: names((book.publishers ?? []).map(publisher => publisher?.name))[0] ?? '',
    year: year(book.publish_date),
    isbn,
  };
}

/** Crossref's /works answer → source fields (books and articles). */
function fromCrossref(json, doi) {
  const work = json?.message;
  if (!work || typeof work !== 'object') return null;
  const title = names(work.title)[0];
  if (!title) return null;
  const people = role => names((work[role] ?? []).map(person => [person?.given, person?.family].map(text).filter(Boolean).join(' ') || person?.name));
  const container = names(work['container-title'])[0];
  const issued = work.issued?.['date-parts']?.[0]?.[0] ?? work.published?.['date-parts']?.[0]?.[0];
  return {
    author: joinNames(people('author')),
    title,
    journal: container ?? '',
    editor: joinNames(people('editor')),
    place: text(work['publisher-location']),
    publisher: text(work.publisher),
    year: Number.isInteger(issued) ? String(issued) : '',
    url: `https://doi.org/${doi}`,
    doi: doi.toLowerCase(),
  };
}

const entities = value => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, code) => {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[code.toLowerCase()];
  if (named) return named;
  const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : '';
});

/** arXiv's Atom answer → source fields: a preprint, with its DOI when the paper has been published. */
function fromArxiv(xml, id) {
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(String(xml ?? ''))?.[1];
  if (!entry) return null;
  const tag = name => text(entities(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`).exec(entry)?.[1] ?? ''));
  const title = tag('title');
  if (!title || /^error$/i.test(title)) return null;
  const authors = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map(match => text(entities(match[1]))).filter(Boolean);
  const doi = tag('arxiv:doi');
  return {
    author: joinNames(authors), title,
    publisher: 'arXiv', year: year(tag('published')),
    url: doi ? `https://doi.org/${doi}` : `https://arxiv.org/abs/${id}`,
    arxiv: id, ...(doi ? { doi: doi.toLowerCase() } : {}),
  };
}

/**
 * A web page's own citation tags (Highwire citation_*, Dublin Core, Open Graph, then <title>) → source
 * fields. Returns { doi } alone when the page names a DOI, so Crossref can be asked instead.
 */
function fromPage(html, address) {
  const head = String(html ?? '').slice(0, 600_000);
  const metas = [];
  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attribute = name => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(match[0]);
    const key = attribute('name') ?? attribute('property');
    const value = attribute('content');
    if (key && value) metas.push([(key[1] ?? key[2] ?? key[3]).toLowerCase(), text(entities(value[1] ?? value[2] ?? value[3]))]);
  }
  const all = name => metas.filter(([key, value]) => key === name && value).map(([, value]) => value);
  const first = (...keys) => keys.map(key => all(key)[0]).find(Boolean) ?? '';
  const doi = first('citation_doi', 'dc.identifier', 'prism.doi').replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '');
  if (/^10\.\d{4,9}\/\S+$/.test(doi)) return { doi };
  const heading = text(entities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? ''));
  const site = first('og:site_name', 'citation_publisher', 'dc.publisher');
  let title = first('citation_title', 'dc.title', 'og:title', 'twitter:title') || heading;
  // "Article title | Site" or "Article title - Site": the site's half is not the title.
  if (site && title !== site) title = title.replace(new RegExp(`\\s*[|–—-]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  if (!title) return null;
  const authors = all('citation_author').length ? all('citation_author') : all('dc.creator').length ? all('dc.creator') : all('author').concat(all('article:author').filter(value => !/^https?:/.test(value)));
  const isbn = first('citation_isbn').replace(/[\s-]/g, '');
  return {
    author: joinNames([...new Set(authors.map(name => name.includes(',') && name.split(',').length === 2 ? name.split(',').reverse().map(text).join(' ') : name))]),
    title,
    journal: first('citation_journal_title'),
    publisher: first('citation_publisher', 'dc.publisher') || (site && site !== title ? site : ''),
    year: year(first('citation_publication_date', 'citation_date', 'citation_online_date', 'dc.date', 'article:published_time', 'date')),
    url: address,
    ...(isbn ? { isbn } : {}),
  };
}

const HOST = { isbn: 'Open Library', doi: 'Crossref', arxiv: 'arXiv', page: 'That page' };
const ACCEPT = { page: 'text/html,application/xhtml+xml', arxiv: 'application/atom+xml' };

/** The whole lookup, for the Mac and the phone alike: `get(url, accept)` fetches, answering { status, text }. */
async function lookupSource(value, get) {
  async function fetchText(lookup) {
    let answer;
    try { answer = await get(lookup.url, ACCEPT[lookup.kind] ?? 'application/json'); }
    catch { throw new Error(`${HOST[lookup.kind]} couldn't be reached. Check the connection, or fill in the fields.`); }
    if (answer.status === 404) return null;
    if (answer.status < 200 || answer.status > 299) throw new Error(`The lookup failed (error ${answer.status}).`);
    if (answer.text.length > 4 * 1024 * 1024) throw new Error("The lookup's answer was too large.");
    return answer.text;
  }
  const lookup = lookupRequest(value);
  if (!lookup) throw new Error('Enter an ISBN, a DOI, an arXiv ID or a web address.');
  const answer = await fetchText(lookup);
  if (answer === null) return null;
  if (lookup.kind === 'isbn') return fromOpenLibrary(JSON.parse(answer), lookup.id);
  if (lookup.kind === 'doi') return fromCrossref(JSON.parse(answer), lookup.id);
  if (lookup.kind === 'arxiv') return fromArxiv(answer, lookup.id);
  const found = fromPage(answer, lookup.id);
  if (!found?.doi || found.title) return found;
  // The page names its DOI: Crossref's record is the better one; keep the page's own address.
  const doi = lookupRequest(found.doi);
  const record = doi && await fetchText(doi).catch(() => null);
  return record ? fromCrossref(JSON.parse(record), doi.id) : null;
}

module.exports = { lookupSource, lookupRequest, fromOpenLibrary, fromCrossref, fromArxiv, fromPage };
