const assert = require('node:assert/strict');
const test = require('node:test');
const { lookupRequest, fromOpenLibrary, fromCrossref } = require('./source-lookup.cjs');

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
    { author: 'Saint Augustine', title: 'Confessions', place: 'Oxford', publisher: 'Oxford University Press', year: '1991' });
  assert.equal(fromOpenLibrary({}, '9780192833727'), null);
});

test('a Crossref record becomes source fields, articles with their journal', () => {
  const json = { message: { title: ['The Didache and Its Reception'], author: [{ given: 'Jonathan', family: 'Draper' }, { given: 'Clayton', family: 'Jefford' }],
    'container-title': ['Church History'], publisher: 'Cambridge University Press', issued: { 'date-parts': [[2015, 3]] } } };
  assert.deepEqual(fromCrossref(json, '10.1017/x'), { author: 'Jonathan Draper and Clayton Jefford', title: 'The Didache and Its Reception',
    journal: 'Church History', editor: '', place: '', publisher: 'Cambridge University Press', year: '2015', url: 'https://doi.org/10.1017/x' });
  assert.equal(fromCrossref({ message: { title: [] } }, '10.1/x'), null);
});
