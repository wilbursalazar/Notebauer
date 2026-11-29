import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ancestors, cardKind, folderGroups, nextIndex, relativeDate, rowMeta, sortCards, validSort, visibleFolders } from './card-library.js';

const cards = [
  { id: 'Zettel/21-10 Ten.md', title: 'Ten', number: '21/10', modified_at: 300 },
  { id: 'Zettel/21-2 Two.md', title: 'two', number: '21/2', modified_at: 100 },
  { id: 'Quick/Apple.md', title: 'Apple', number: null, modified_at: 200 },
  { id: 'Quick/banana.md', title: 'banana', modified_at: null },
  { id: 'Zettel/21-1a.md', title: 'Älter', number: '21/1a', modified_at: 300 },
];
const ids = list => list.map(card => card.id);

test('sorts by date modified, newest first, with undated cards last', () => {
  assert.deepEqual(ids(sortCards(cards, 'modified')),
    ['Zettel/21-1a.md', 'Zettel/21-10 Ten.md', 'Quick/Apple.md', 'Zettel/21-2 Two.md', 'Quick/banana.md']);
});

test('sorts by card ID numerically, with unnumbered cards first by title, as Swift does', () => {
  assert.deepEqual(ids(sortCards(cards, 'id')),
    ['Quick/Apple.md', 'Quick/banana.md', 'Zettel/21-1a.md', 'Zettel/21-2 Two.md', 'Zettel/21-10 Ten.md']);
});

test('sorts by title ignoring case', () => {
  assert.deepEqual(sortCards(cards, 'title').map(card => card.title), ['Älter', 'Apple', 'banana', 'Ten', 'two']);
});

test('does not change the input and falls back to Date Modified', () => {
  const copy = [...cards];
  sortCards(cards, 'title');
  assert.deepEqual(cards, copy);
  assert.equal(validSort('manual'), 'modified');
  assert.deepEqual(ids(sortCards(cards, 'bogus')), ids(sortCards(cards, 'modified')));
});

test('formats dates like Swift', () => {
  const now = new Date(2026, 10, 28, 15);
  assert.equal(relativeDate(new Date(2026, 10, 28, 1).getTime(), now, 'en-US'), 'Today');
  assert.equal(relativeDate(new Date(2026, 10, 27, 23).getTime(), now, 'en-US'), 'Yesterday');
  assert.equal(relativeDate(new Date(2026, 2, 4).getTime(), now, 'en-US'), 'Mar 4');
  assert.equal(relativeDate(new Date(2024, 2, 4).getTime(), now, 'en-US'), 'Mar 4, 2024');
  assert.equal(relativeDate(null, now), '');
  assert.equal(rowMeta({ number: '21/3a', modified_at: now.getTime() }, now, 'en-US'), '21/3a · Today');
  assert.equal(rowMeta({ number: null, modified_at: null }, now), '');
});

test('names the card type from its folder', () => {
  assert.equal(cardKind({ id: 'zettel/1.md' }), 'zettel');
  assert.equal(cardKind({ id: 'Research/x.md' }), 'research');
  assert.equal(cardKind({ id: 'Loose.md' }), null);
  assert.equal(cardKind({ id: 'Workspaces/Exposition/a.md', manuscript: true }), 'manuscript');
});

test('moves through the list with the keyboard', () => {
  assert.equal(nextIndex('ArrowDown', -1, 5), 0);
  assert.equal(nextIndex('ArrowUp', -1, 5), 4);
  assert.equal(nextIndex('ArrowDown', 4, 5), 4);
  assert.equal(nextIndex('ArrowUp', 0, 5), 0);
  assert.equal(nextIndex('End', 1, 5), 4);
  assert.equal(nextIndex('PageDown', 1, 30, 10), 11);
  assert.equal(nextIndex('PageUp', 3, 30, 10), 0);
  assert.equal(nextIndex('a', 1, 5), null);
  assert.equal(nextIndex('ArrowDown', 0, 0), null);
});

test('builds the folder tree and its visible rows', () => {
  const folders = ['Zettel', 'Zettel/Sub 10', 'Zettel/Sub 2', 'Quick', 'Workspaces', 'Workspaces/Exposition', 'Workspaces/Exposition/Ch'];
  const groups = folderGroups(folders, []);
  assert.deepEqual(groups.get('').map(entry => entry.path), ['Quick', 'Zettel']);
  assert.deepEqual(groups.get('Zettel').map(entry => entry.name), ['Sub 2', 'Sub 10']);
  assert.equal(groups.has('Workspaces'), false);
  assert.deepEqual(visibleFolders(groups, new Set()).map(row => row.path), ['Quick', 'Zettel']);
  const open = visibleFolders(groups, new Set(['Zettel']));
  assert.deepEqual(open.map(row => [row.path, row.depth]), [['Quick', 0], ['Zettel', 0], ['Zettel/Sub 2', 1], ['Zettel/Sub 10', 1]]);
  assert.equal(open[1].open, true);
  assert.deepEqual(folderGroups(['Workspaces', 'Workspaces/Old'], []).get('').map(entry => entry.path), ['Workspaces']);
  assert.deepEqual(ancestors('A/B/C'), ['A', 'A/B']);
});
