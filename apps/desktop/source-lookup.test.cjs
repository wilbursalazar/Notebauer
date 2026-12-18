const assert = require('node:assert/strict');
const test = require('node:test');
const { lookupRequest, fromOpenLibrary, fromCrossref, fromArxiv, fromPage } = require('./source-lookup.cjs');

test('ISBNs and DOIs are recognised in the forms people paste; anything else is not looked up', () => {
  assert.deepEqual(lookupRequest('978-0-19-283372-7'), { kind: 'isbn', id: '9780192833723'.slice(0, 0) + '9780192833727',
    url: 'https://openlibrary.org/api/books?bibkeys=ISBN:9780192833727&format=json&jscmd=data' });
  assert.equal(lookupRequest('ISBN 0-19-283372-X').id, '019283372X');
  assert.equal(lookupRequest('https://doi.org/10.1017/S0009640700000123').kind, 'doi');
  assert.equal(lookupRequest('doi:10.1017/S0009640700000123').url, 'https://api.crossref.org/works/10.1017%2FS0009640700000123');
  assert.equal(lookupRequest('Augustine Confessions'), null);
  assert.equal(lookupRequest('12345'), null);
});

test('an Open Library record becomes source fields', () => {
  const json = { 'ISBN:9780192833727': { title: 'Confessions', authors: [{ name: 'Saint Augustine' }], publishers: [{ name: 'Oxford University Press' }],
    publish_places: [{ name: 'Oxford' }], publish_date: 'March 4, 1991' } };
  assert.deepEqual(fromOpenLibrary(json, '9780192833727'),
    { author: 'Saint Augustine', title: 'Confessions', place: 'Oxford', publisher: 'Oxford University Press', year: '1991', isbn: '9780192833727' });
  assert.equal(fromOpenLibrary({}, '9780192833727'), null);
});

test('a Crossref record becomes source fields, articles with their journal', () => {
  const json = { message: { title: ['The Didache and Its Reception'], author: [{ given: 'Jonathan', family: 'Draper' }, { given: 'Clayton', family: 'Jefford' }],
    'container-title': ['Church History'], publisher: 'Cambridge University Press', issued: { 'date-parts': [[2015, 3]] } } };
  assert.deepEqual(fromCrossref(json, '10.1017/x'), { author: 'Jonathan Draper and Clayton Jefford', title: 'The Didache and Its Reception',
    journal: 'Church History', editor: '', place: '', publisher: 'Cambridge University Press', year: '2015', url: 'https://doi.org/10.1017/x', doi: '10.1017/x' });
  assert.equal(fromCrossref({ message: { title: [] } }, '10.1/x'), null);
});

test('arXiv IDs and web addresses are recognised too', () => {
  assert.deepEqual(lookupRequest('arXiv:2301.01234v2'), { kind: 'arxiv', id: '2301.01234', url: 'https://export.arxiv.org/api/query?id_list=2301.01234' });
  assert.equal(lookupRequest('https://arxiv.org/pdf/2301.01234v1.pdf').id, '2301.01234');
  assert.equal(lookupRequest('hep-th/9901001').kind, 'arxiv');
  assert.deepEqual(lookupRequest('https://example.com/essay?id=4'), { kind: 'page', id: 'https://example.com/essay?id=4', url: 'https://example.com/essay?id=4' });
  assert.equal(lookupRequest('file:///etc/passwd'), null);
  assert.equal(lookupRequest('http://localhost:8080'), null);
});

test('an arXiv entry becomes a preprint, with its DOI once published', () => {
  const xml = `<feed><entry><id>http://arxiv.org/abs/2301.01234v2</id><published>2023-01-03T18:00:00Z</published>
    <title>Attention &amp; Memory
      in Readers</title><author><name>Ada Lovelace</name></author><author><name>Alan Turing</name></author>
    <arxiv:doi xmlns:arxiv="http://arxiv.org/schemas/atom">10.1000/XYZ</arxiv:doi></entry></feed>`;
  assert.deepEqual(fromArxiv(xml, '2301.01234'), { author: 'Ada Lovelace and Alan Turing', title: 'Attention & Memory in Readers',
    publisher: 'arXiv', year: '2023', url: 'https://doi.org/10.1000/XYZ', arxiv: '2301.01234', doi: '10.1000/xyz' });
  assert.equal(fromArxiv('<feed><entry><title>Error</title></entry></feed>', 'x'), null);
  assert.equal(fromArxiv('<feed></feed>', 'x'), null);
});

test("a web page's citation tags become source fields; a page that names a DOI hands over to Crossref", () => {
  const page = `<html><head><title>Ignored | The Review</title>
    <meta name="citation_title" content="On Slow Reading">
    <meta name="citation_author" content="Woolf, Virginia"><meta name="citation_author" content="Eliot, T. S.">
    <meta name="citation_publication_date" content="1925/04/01"><meta property="og:site_name" content="The Review"></head></html>`;
  assert.deepEqual(fromPage(page, 'https://review.example/slow'), { author: 'Virginia Woolf and T. S. Eliot', title: 'On Slow Reading',
    journal: '', publisher: 'The Review', year: '1925', url: 'https://review.example/slow' });
  const og = `<title>Why Notes Matter – Field Notes</title><meta property="og:site_name" content='Field Notes'>
    <meta name="author" content="Sam Reed"><meta property="article:published_time" content="2024-05-02T10:00:00Z">`;
  assert.deepEqual(fromPage(og, 'https://f.example/a'), { author: 'Sam Reed', title: 'Why Notes Matter', journal: '', publisher: 'Field Notes', year: '2024', url: 'https://f.example/a' });
  assert.deepEqual(fromPage('<meta name="citation_doi" content="doi:10.1017/S1">', 'https://j.example'), { doi: '10.1017/S1' });
  assert.equal(fromPage('<p>no head</p>', 'https://x.example'), null);
});
