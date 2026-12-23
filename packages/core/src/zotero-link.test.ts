import test from 'node:test';
import assert from 'node:assert/strict';
import { readZoteroEvents, zoteroCardIndex } from './zotero-link.ts';

test('cards are indexed by the Zotero sources, files and highlights they link to', () => {
  const cards = [{ id: 'Research/A.md', title: 'A', uid: 'aaaa1111' }, { id: 'B.md', title: 'B', uid: null }, { id: 'C.md', title: 'C', uid: null }];
  const texts = new Map([
    ['Research/A.md', '[^1]: [Lim](zotero://select/library/items/ITEM1), [4](zotero://open-pdf/library/items/PDF1?annotation=MARK1&page=4).\nAgain zotero://select/library/items/ITEM1'],
    ['B.md', '[x](zotero://open/groups/12/items/PDF2?page=2&annotation=MARK2) and [y](zotero://open-pdf/library/items/PDF1?annotation=MARK1)'],
    ['C.md', 'nothing here'],
  ]);
  const { items, annotations } = zoteroCardIndex(cards, texts, 'My Vault');
  assert.deepEqual(Object.keys(items).sort(), ['12/PDF2', 'personal/ITEM1', 'personal/PDF1']);
  assert.deepEqual(items['personal/ITEM1'], [{ title: 'A', link: 'notebauer://card/aaaa1111?path=Research%2FA.md&vault=My%20Vault' }]);
  assert.deepEqual(items['personal/PDF1'].map(card => card.title), ['A', 'B']);
  assert.equal(annotations.MARK1.title, 'A'); // the first card made from it
  assert.equal(annotations.MARK2.title, 'B');
});

test('only well-formed events from the plugin are taken', () => {
  const answer = (events: unknown[]) => readZoteroEvents(JSON.stringify({ version: 1, session: 's', cards: true, events }));
  assert.equal(readZoteroEvents('No endpoint found'), null);
  assert.equal(readZoteroEvents('{"version":2,"session":"s","events":[]}'), null);
  assert.deepEqual(answer([
    { id: 1, type: 'card', library: 'personal', attachment: 'PDF1', annotations: ['M1', 'M1', 'M2'], images: { M2: 'iVBO', '../x': 'no' } },
    { id: 2, type: 'cite', library: '12', item: 'ITEM1' },
    { id: 3, type: 'cite', library: 'personal', item: '../ITEM1' },
    { id: 4, type: 'card', library: 'personal', attachment: 'PDF1', annotations: [] },
    { id: 5, type: 'later', library: 'personal' },
  ]), { session: 's', hasCards: true, events: [
    { id: 1, type: 'card', library: 'personal', attachment: 'PDF1', annotations: ['M1', 'M2'], images: { M2: 'iVBO' } },
    { id: 2, type: 'cite', library: '12', item: 'ITEM1' },
  ] });
});
