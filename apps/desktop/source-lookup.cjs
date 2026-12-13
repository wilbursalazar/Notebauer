// New Source… lookup: an ISBN from Open Library, a DOI from Crossref, as the source form's fields.
// Only these two hosts, only this shape of request; the answers are parsed here, never run.

const ISBN = /^(?:ISBN(?:-1[03])?:?\s*)?((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])$/i;
const DOI = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;

/** { kind: 'isbn' | 'doi', id, url } for a typed ISBN or DOI, else null. */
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
  };
}

module.exports = { lookupRequest, fromOpenLibrary, fromCrossref };
