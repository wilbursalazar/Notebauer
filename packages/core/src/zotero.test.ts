// zotero.rs's test (Zotero's library object in bibliography entries), plus the request shapes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoteroPassages, bibliographyCards, zoteroBibliography, zoteroLibraries, zoteroSearch, zoteroSource, type ZoteroTransport } from './zotero.ts';

function fake(routes: Record<string, unknown>, calls: string[] = []): ZoteroTransport {
  return async (path, params) => {
    calls.push(`${path}?${new URLSearchParams(params)}`);
    return path in routes ? { status: 200, text: JSON.stringify(routes[path]) } : { status: 404, text: '' };
  };
}

test('bibliography accepts Zotero\'s library object and batches by library', async () => {
  const calls: string[] = [];
  const entries = await zoteroBibliography(fake({ 'users/0/items': [{ key: 'SOURCE12', library: { type: 'user', id: 0 }, bib: '<div>A source.</div>' }] }, calls),
    [{ library: 'personal', key: 'SOURCE12' }, { library: 'personal', key: 'SOURCE12' }], 'apa');
  assert.deepEqual(entries, [{ key: 'SOURCE12', bib: '<div>A source.</div>', library: 'personal' }]);
  assert.deepEqual(calls, ['users/0/items?itemKey=SOURCE12&include=bib&style=apa&limit=50']);
  await assert.rejects(zoteroBibliography(fake({ 'users/0/items': [] }), [{ library: 'personal', key: 'GONE' }], 'apa'), /could not format source GONE/);
  await assert.rejects(zoteroBibliography(fake({}), [{ library: '../x', key: 'A' }], 'apa'), /Choose a Zotero library/);
});

test('libraries, search and a source with one PDF', async () => {
  assert.deepEqual(await zoteroLibraries(fake({ 'users/0/groups': [{ id: 7, data: { name: 'zeta' } }, { id: 3, data: { name: '' } }] })),
    [{ id: 'personal', name: 'My Library' }, { id: '3', name: 'Group 3' }, { id: '7', name: 'zeta' }]);
  const calls: string[] = [];
  const found = await zoteroSearch(fake({ 'groups/3/collections/COLL/items/top': [
    { key: 'BOOK1', data: { title: 'Book', date: '2001', itemType: 'book', creators: [{ lastName: 'Eco' }] } },
    { key: 'NOTE1', data: { itemType: 'note' } }] }, calls), '3', 'COLL', ' eco ', false, 0);
  assert.deepEqual(found.map(source => [source.key, source.author, source.library]), [['BOOK1', 'Eco', '3']]);
  assert.ok(calls[0].startsWith('groups/3/collections/COLL/items/top?q=eco&qmode=titleCreatorYear&sort=dateModified'));
  const source = await zoteroSource(fake({
    'users/0/items/BOOK1': { key: 'BOOK1', data: { title: 'Book', creators: [{ name: 'Org' }] }, citation: '<span>Org</span>' },
    'users/0/items/BOOK1/children': [
      { key: 'PDF1', data: { itemType: 'attachment', contentType: 'application/pdf', filename: 'book.pdf', linkMode: 'imported_file' } },
      { key: 'LINK1', data: { itemType: 'attachment', contentType: 'application/pdf', linkMode: 'linked_url' } }],
  }), 'personal', 'BOOK1', 'apa', false);
  assert.equal(source.attachment, 'PDF1');
  assert.equal(source.author, 'Org');
  assert.equal(source.citation, '<span>Org</span>');
  await assert.rejects(zoteroSource(fake({}), 'personal', 'BOOK1', 'harvard', false), /supported Zotero citation style/);
  await assert.rejects(zoteroSource(async () => ({ status: 403, text: '' }), 'personal', 'BOOK1', 'apa', false), /Allow other applications/);
  await assert.rejects(zoteroSource(async () => { throw new Error('ECONNREFUSED'); }, 'personal', 'BOOK1', 'apa', false), /Open the Zotero desktop app/);
});

test('bibliography cards hold five entries titled by letter', () => {
  assert.deepEqual(bibliographyCards(['Eco.', 'Luhmann.']), ['# Bibliography\n\nEco.\n\nLuhmann.\n']);
  const many = ['Adler.', 'Barthes.', 'Calvino.', 'Derrida.', 'Eco.', '“Foucault.”'];
  assert.deepEqual(bibliographyCards(many).map(card => card.split('\n')[0]), ['# Bibliography A–E', '# Bibliography F']);
});

test('highlight pages stay in the selected group and cannot loop', async () => {
  const page = Array.from({length: 100}, (_, i) => ({key: 'A'+i, data: {itemType:'annotation'}}));
  const path = 'groups/42/items/PDF1/children';
  const read: ZoteroTransport = (route, params) => fake({[path]: new URLSearchParams(params).get('start') === '0'
    ? page : [page[0], {...page[0], key:'LAST'}]})(route, params);
  assert.equal((await zoteroPassages(read, '42', 'PDF1')).length, 101);
  await assert.rejects(zoteroPassages(fake({[path]:page}), '42', 'PDF1'), /repeated/);
  await assert.rejects(zoteroPassages(read, '42', '../'));
});
