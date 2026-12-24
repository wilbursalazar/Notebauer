import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ancestors, cardKind, inboxCards, folderGroups, manuscriptFolderDetails, nextIndex, relativeDate, rowMeta, sortCards, validSort, visibleFolders } from './card-library.js';

const cards = [
  { id: 'Zettel/21-10 Ten.md', title: 'Ten', number: '21/10', modified_at: 300 },
  { id: 'Zettel/21-2 Two.md', title: 'two', number: '21/2', modified_at: 100 },
  { id: 'Quick/Apple.md', title: 'Apple', number: null, modified_at: 200 },
  { id: 'Quick/banana.md', title: 'banana', modified_at: null },
  { id: 'Zettel/21-1a.md', title: 'Älter', number: '21/1a', modified_at: 300 },
];
const ids = list => list.map(card => card.id);

test('exposition folders show Swift-style counts for direct children only', () => {
  const root = 'Manuscripts';
  const [book, spare, empty] = ['Book', 'Spare', 'Empty'].map(name => `${root}/${name}`);
  const chapters = ['Book/Chapter.md', 'Book/Part/Deeper.md', 'Spare/Part/Another.md'].map(path => ({ id: `${root}/${path}` }));
  assert.deepEqual([...manuscriptFolderDetails([book, spare, empty], [
    book, spare, empty, `${book}/Part`, `${book}/Part/More`, `${spare}/Part`, `${spare}/Second`,
  ], chapters)], [
    [book, '1 exposition · 1 folder'],
    [spare, '2 folders'],
    [empty, '0 expositions'],
  ]);
});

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

test('sorts first tags as themes, treating case variants as one theme and putting untagged cards last', () => {
  const entries = [
    { id: 'A.md', title: 'Alpha' }, { id: 'B.md', title: 'Beta', tags: ['Memory'] },
    { id: 'C.md', title: 'Coda', tags: ['history', 'memory'] },
    { id: 'D.md', title: 'Dawn', tags: ['memory'] },
  ];
  assert.deepEqual(ids(sortCards(entries, 'theme')), ['C.md', 'B.md', 'D.md', 'A.md']);
});

test('does not change the input and falls back to Date Modified', () => {
  const copy = [...cards];
  sortCards(cards, 'title');
  assert.deepEqual(cards, copy);
  assert.equal(validSort('manual'), 'manual');
  assert.equal(validSort('bogus'), 'modified');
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
  assert.equal(cardKind({ id: 'Manuscripts/a.md', manuscript: true }), 'manuscript');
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
  const folders = ['Zettel', 'Zettel/Sub 10', 'Zettel/Sub 2', 'Quick', 'Workspaces', 'Manuscripts', 'Manuscripts/Ch'];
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

test('chooses several cards like Swift: the open card, then ⌘- and Shift-clicks', async () => {
  const { pickCards, pickedInOrder, clampWidth } = await import('./card-library.js');
  const list = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
  const ids = set => [...set].sort();
  let picked = pickCards(new Set(), list, 2, { toggle: true, current: 'a' });
  assert.deepEqual(ids(picked), ['a', 'c']);
  picked = pickCards(picked, list, 0, { toggle: true, current: 'a' });
  assert.deepEqual(ids(picked), ['c']);
  assert.deepEqual(ids(pickCards(new Set(), list, 3, { range: true, current: 'b' })), ['b', 'c', 'd']);
  assert.deepEqual(ids(pickCards(new Set(), list, 1, { range: true, anchor: 4 })), ['b', 'c', 'd', 'e']);
  assert.deepEqual(ids(pickCards(new Set(['a', 'c']), list, 4, { range: true, anchor: 2 })), ['a', 'c', 'd', 'e']);
  assert.deepEqual(ids(pickCards(new Set(['a']), list, 3, { range: true, toggle: true, anchor: 2 })), ['a', 'c', 'd']);
  assert.deepEqual(ids(pickCards(new Set(['gone', 'b']), list, 4, { toggle: true })), ['b', 'e']);
  assert.deepEqual(pickedInOrder(new Set(['d', 'a']), list).map(e => e.id), ['a', 'd']);
  assert.equal(clampWidth(100), 180);
  assert.equal(clampWidth(999), 460);
  assert.equal(clampWidth(NaN), 238);
});

test('smart lists follow Swift: Recent in opening order, Favorites and Unprinted sorted later', async () => {
  const { pushRecent, toggleListed, smartListCards } = await import('./card-library.js');
  let recents = [];
  for (const id of ['a', 'b', 'a', 'c']) recents = pushRecent(recents, id);
  assert.deepEqual(recents, ['c', 'a', 'b']);
  assert.equal(pushRecent(Array.from({ length: 30 }, (_, i) => `x${i}`), 'new').length, 30);
  assert.deepEqual(toggleListed(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleListed(['a', 'b'], 'a'), ['b']);
  const cards = [
    { id: 'a', modified_at: 50 }, { id: 'b', modified_at: 200 }, { id: 'c', modified_at: 300 },
    { id: 'm', modified_at: 900, manuscript: true },
  ];
  const recent = smartListCards('recent', cards, { recents: ['c', 'gone', 'm', 'a'] });
  assert.deepEqual(recent.entries.map(c => c.id), ['c', 'a']);
  assert.equal(recent.sorted, false);
  assert.deepEqual(smartListCards('favorites', cards, { favorites: ['b', 'm'] }).entries.map(c => c.id), ['b']);
  assert.deepEqual(smartListCards('unprinted', cards, { lastPrint: 100 }).entries.map(c => c.id), ['b', 'c']);
});

test('an expanded folder becomes a leaf when its last child moves away', () => {
  const expanded = new Set(['Quick']);
  const rows = visibleFolders(folderGroups(['Quick', 'Research', 'Research/Child']), expanded);
  assert.deepEqual(rows.map(row => [row.path, row.children, row.open]), [
    ['Quick', false, false], ['Research', true, false],
  ]);
});

test('board stacks sit in their folders like Swift, and list cards in stack order', async () => {
  const { stacksByFolder, stackCards, smartListCards, smartListInfo, visibleFolders, folderGroups } = await import('./card-library.js');
  const boards = [
    { id: 'B1', sourceFolder: 'Zettel', piles: [{ id: 'P1', title: 'Memory thread' }, { id: 'P2', title: 'Empty' }],
      pins: [{ path: 'Zettel/21-1 Linking', pileID: 'P1' }, { path: 'old name', uid: 'U21', pileID: 'P1' },
        { path: 'Zettel/21-1 Linking', pileID: 'P1' }, { path: 'Gone', pileID: 'P1' }, { path: 'Zettel/3 Three' }] },
    { id: 'B2', manuscript: 'Manuscripts/Chapter.md', piles: [{ id: 'P3', title: 'Act I' }], pins: [] },
    { id: 'B3', name: 'Loose', piles: [{ id: 'P4', title: 'Ignored' }], pins: [] },
  ];
  const stacks = stacksByFolder(boards);
  assert.deepEqual([...stacks.keys()], ['Zettel', 'Manuscripts']);
  assert.deepEqual(stacks.get('Zettel').map(s => [s.title, s.count]), [['Memory thread', 4], ['Empty', 0]]);
  assert.equal(stacks.get('Manuscripts')[0].title, 'Chapter · Act I');
  const cards = [{ id: 'Zettel/21 Memory.md', uid: 'U21' }, { id: 'Zettel/21-1 Linking.md' }, { id: 'Zettel/3 Three.md' }];
  assert.deepEqual(stacksByFolder(boards, cards).get('Zettel').map(s => s.count), [2, 0]);
  assert.deepEqual(stackCards(boards, 'stack:B1:P1', cards).map(c => c.id), ['Zettel/21-1 Linking.md', 'Zettel/21 Memory.md']);
  assert.equal(smartListCards('stack:B1:P1', cards, { boards }).sorted, false);
  assert.equal(smartListInfo('stack:B1:P2', boards).title, 'Empty');
  assert.equal(smartListInfo('stack:B9:P9', boards), null);
  const rows = visibleFolders(folderGroups(['Quick', 'Zettel'], []), new Set(['Zettel']), '', 0, [], stacks);
  assert.deepEqual(rows.map(r => r.path), ['Quick', 'Zettel', ':stack:B1:P1', ':stack:B1:P2']);
  assert.equal(rows[1].children, true);
});

test('Manual sort follows Swift: order values first, then Card ID; Unfiled counts root cards', async () => {
  const { sortCards, smartCounts, SORTS } = await import('./card-library.js');
  assert.equal(SORTS[0][0], 'manual');
  const cards = [
    { id: 'a.md', title: 'Alpha', number: '2' }, { id: 'b.md', title: 'Beta', order: 5 },
    { id: 'c.md', title: 'Gamma', order: 1.5 }, { id: 'd.md', title: 'Delta', number: '10' },
    { id: 'e.md', title: 'Eps', order: 5, number: '1' }, { id: 'm.md', title: 'Ms', manuscript: true },
  ];
  assert.deepEqual(sortCards(cards.slice(0, 5), 'manual').map(c => c.id), ['c.md', 'b.md', 'e.md', 'a.md', 'd.md']);
  const counts = smartCounts(cards, { lastPrint: Infinity });
  assert.equal(counts.all, 6, 'root expositions remain reachable');
  assert.equal(counts.unprinted, 0);
});

test('the Inbox: untagged, unlinked cards on no board; sources and expositions left out', () => {
  const card = (id, extra = {}) => ({ id, title: id, kind: 'research', tags: [], manuscript: false, external: false, uid: null, ...extra });
  const cards = [card('Research/New.md'), card('Research/Tagged.md', { tags: ['rome'] }), card('Research/Linked.md'),
    card('Research/Pinned.md'), card('Zettel/Pinned by uid.md', { uid: 'u1' }), card('Bibliography/Source.md', { kind: 'bibliography' }),
    card('Manuscripts/Book.md', { manuscript: true })];
  const boards = [{ id: 'b', pins: [{ path: 'research/pinned' }, { uid: 'u1', path: 'gone' }] }];
  assert.deepEqual(inboxCards(cards, { connected: new Set(['Research/Linked.md']), boards }).map(item => item.id), ['Research/New.md']);
});

test('filing a card removes it from Unfiled but preserves favorites and recents', async () => {
  const { smartListCards, smartCounts } = await import('./card-library.js');
  const entries = ['Loose.md', 'Research/Note.md', 'Books/A.md', 'Quick/Ideas/B.md'].map(id => ({ id }));
  const saved = ['Books/A.md'];
  const lists = { favorites: saved, recents: saved };
  assert.deepEqual(ids(smartListCards('all', entries, lists).entries), ['Loose.md', 'Research/Note.md']);
  assert.equal(smartCounts(entries, lists).all, 2);
  for (const key of ['favorites', 'recent']) assert.deepEqual(ids(smartListCards(key, entries, lists).entries), saved);
});

test('folders that only hold flashcards are decks, not folders of notes', async () => {
  const { noteFolders } = await import('./card-library.js');
  const folders = ['Quick', 'Zettel', 'History', 'History/Kings', 'Mixed', 'Papers', 'Empty', 'Spare'];
  const cards = [{ id: 'Zettel/A.md' }, { id: 'Quick/Q.md', flashcard: true }, { id: 'History/Kings/K.md', flashcard: true },
    { id: 'Mixed/F.md', flashcard: true }, { id: 'Mixed/N.md' }, { id: 'Papers/F.md', flashcard: true }];
  assert.deepEqual(noteFolders(folders, cards, { decks: ['Empty'], media: ['Papers/Essay.pdf'] }), ['Quick', 'Zettel', 'Mixed', 'Papers', 'Spare']);
  assert.equal(noteFolders(folders, [{ id: 'Zettel/A.md' }]), folders);
});

test('the Attachments folder is left to the paperclip, unless a note is kept in it', async () => {
  const { withoutAttachments } = await import('./card-library.js');
  const folders = ['Attachments', 'Attachments/Web Clips', 'Quick', 'Quick/Attachments'];
  assert.deepEqual(withoutAttachments(folders, [{ id: 'Quick/A.md' }]), ['Quick', 'Quick/Attachments']);
  assert.equal(withoutAttachments(folders, [{ id: 'Attachments/A.md' }]), folders);
});
