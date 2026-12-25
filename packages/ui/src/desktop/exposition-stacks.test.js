import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachCards, changeStackMembership, manuscriptUses, detachCard, manuscriptSections, moveCardsBetweenPiles, moveSection, pileCards, pileCardsById, planSectionMove,
  researchBoardFromGroups, researchSources, resolveManuscriptSection, syncManuscriptBoard, syncResearchGroups } from './exposition-stacks.js';
import { manuscriptOutline } from './app-layout.js';

const ids = (() => { let n = 0; return () => `ID${++n}`; })();

test('indexing every pile preserves card resolution and pin order within each stack', () => {
  const first = { id: 'Research/Café.md', uid: 'FIRST' };
  const second = { id: 'Research/Other.md', uid: 'SECOND' };
  const cards = [first, second, { id: 'Notes/Résumé.md' }, { id: 'Notes/Résumé.md' }];
  const board = { id: 'book', pins: [
    { pileID: 'one', path: 'Research/Other' },
    { pileID: 'two', path: 'Research/Café' },
    { pileID: 'one', path: 'Research/Other', uid: 'FIRST' },
    { pileID: 'one', path: 'Research/Café' },
    { pileID: 'one', path: 'Notes/Résumé' },
    { pileID: 'two', path: 'Research/Missing' },
    { path: 'Research/Other' },
  ] };
  assert.deepEqual(pileCardsById(board, cards), new Map([['one', [second, first]], ['two', [first]]]));
  assert.deepEqual(pileCardsById(null, cards), new Map());
});

test('moving a linked research card retains the existing destination pin and excludes it at the source', () => {
  const card = { id: 'Research/Linked/Passage.md', uid: 'PASSAGE' };
  const other = { id: 'Research/Other.md' };
  const boards = [{ id: 'book', piles: [
    { id: 'first', folders: ['Research/Linked'] }, { id: 'second' },
  ], pins: [
    { id: 'linked', path: 'Research/Linked/Passage', uid: 'PASSAGE', pileID: 'first', fromFolder: true },
    { id: 'manual', path: 'Research/Linked/Passage', uid: 'PASSAGE', pileID: 'second' },
    { id: 'other', path: 'Research/Other', pileID: 'second' },
  ] }];
  assert.equal(moveCardsBetweenPiles(boards, 'book', 'first', 'deleted', [card]), boards);
  const moved = moveCardsBetweenPiles(boards, 'book', 'first', 'second', [card]);
  assert.deepEqual(moved[0].piles[0].excluded, ['Research/Linked/Passage']);
  assert.deepEqual(moved[0].pins.map(pin => pin.id), ['other', 'manual']);
  assert.deepEqual(pileCards(moved, 'book', 'second', [card, other]), [other, card]);
  assert.equal(boards[0].pins.length, 3);
});

test('a new research board preserves group membership and order without tying its piles to the exposition', () => {
  const passage = { id: 'Research/Source.md', uid: 'SOURCE' };
  const claim = { id: 'Quick/Claim.md' };
  const board = researchBoardFromGroups('A manuscript', [
    { title: 'Evidence', cards: [passage, claim, passage] }, { title: 'Empty', cards: [] },
    { title: 'Findings', cards: [passage] }, { title: 'Caveats', cards: [claim] }, { title: 'Appendix', cards: [passage] },
  ]);
  assert.equal(board.name, 'A manuscript · Research');
  assert.equal(board.manuscript, undefined);
  assert.deepEqual(board.groups.map(g => g.title), ['Evidence','Findings','Caveats','Appendix']);
  assert.deepEqual(board.groups.map(g => g.members.length), [2,1,1,1]);
  assert.ok(board.pins.every(pin => !pin.pileID));
  assert.equal(new Set(board.pins.map(pin => pin.position.join())).size, 5);
});

test('the research picker preserves nested folder order and deduplicates boards by card identity', () => {
  const first = { id: 'Research/Book/Passage.md', title: 'Passage', uid: 'A', order: 1 };
  const second = { id: 'Research/Claim.md', title: 'Claim', order: 2 };
  const boards = [{ id: 'board', name: 'Ideas', freeform: true, pins: [
    { path: 'Research/Claim', pileID: 'stack' }, { path: 'Old/Passage', uid: 'A', pileID: 'stack' },
    { path: 'Research/Book/Passage', uid: 'A', pileID: 'other' },
  ], piles: [{ id: 'stack', title: 'Sources' }, { id: 'other', title: 'Excluded target' }] }];
  boards.push({ ...boards[0], id: 'folder', sourceFolder: 'Research' }, { ...boards[0], id: 'legacy', freeform: false });
  const sources = researchSources([second, first], boards, { boardId: 'board', pileId: 'other' });
  assert.deepEqual(sources.folders.map(item => [item.id, item.cards]), [
    ['Research', [first, second]], ['Research/Book', [first]],
  ]);
  assert.deepEqual(sources.stacks.map(item => [item.label, item.cards]), [['Ideas › Sources', [second, first]]]);
  assert.deepEqual(sources.boards.map(item => item.id), ['board']);
  assert.deepEqual(sources.boards[0].cards, [second, first]);
});

test('committing a stack selection preserves sibling stacks and linked-source exclusions', () => {
  const sync = syncManuscriptBoard([], 'Book.md', 'Book', manuscriptOutline('# First\n# Second'), ids);
  const removed = { id: 'Research/Linked/Old.md', uid: 'OLD' };
  const added = { id: 'Research/Added.md' };
  let { boards } = attachCards(sync.boards, sync.boardId, sync.piles.First, [removed]);
  ({ boards } = attachCards(boards, sync.boardId, sync.piles.Second, [removed]));
  boards[0].piles[0].folders = ['Research/Linked'];
  boards[0].piles[0].boardGroups = [{ board: 'Reference board', id: 'Group' }];
  const next = changeStackMembership(boards, sync.boardId, sync.piles.First, [added, added], [removed]);
  assert.deepEqual(pileCards(next, sync.boardId, sync.piles.First, [added, removed]), [added]);
  assert.deepEqual(pileCards(next, sync.boardId, sync.piles.Second, [added, removed]), [removed]);
  assert.deepEqual(next[0].piles[0].excluded, ['Research/Linked/Old']);
  assert.deepEqual(next[0].piles[0].excludedGroupCards, ['uid:OLD']);
  assert.equal(boards[0].pins.length, 2);
});

test('a picked duplicate section follows its passage after an exposition reorder', () => {
  const before = manuscriptSections('# Evidence\nOriginal claim.\n\n# Evidence\nOther claim.');
  const after = manuscriptSections('# Evidence\nOther claim.\n\n# Evidence\nOriginal claim.');
  const picked = { ...before[0], repeated: true };
  assert.equal(resolveManuscriptSection(after, picked), after[1]);
  assert.equal(resolveManuscriptSection(manuscriptSections('# Evidence\nOther claim.'), picked), undefined);
});

test('an exposition gets one board with a pile per section, following renames like Swift', () => {
  const sections = manuscriptOutline('# One\n## Two\n# Three');
  const first = syncManuscriptBoard([{ id: 'OTHER', name: 'x', pins: [], piles: [] }], 'Manuscripts/Ch.md', 'Ch', sections, ids);
  const board = first.boards.find(item => item.id === first.boardId);
  assert.equal(board.name, 'Manuscript · Ch');
  assert.equal(board.manuscript, 'Manuscripts/Ch.md');
  assert.equal(board.freeform, true);
  assert.deepEqual(board.piles.map(pile => pile.title), ['One', 'Two', 'Three']);
  assert.equal(first.boards.length, 2);
  // Rename "Two" → "Second": the pile keeps its cards.
  const withCard = attachCards(first.boards, first.boardId, first.piles.Two, [{ id: 'Quick/Note.md', uid: 'U1' }]).boards;
  const renamed = syncManuscriptBoard(withCard, 'Manuscripts/Ch.md', 'Ch', manuscriptOutline('# One\n## Second\n# Three'), ids);
  assert.equal(renamed.piles.Second, first.piles.Two);
  // Delete "Three" (empty pile goes) and "Second" (pile with a card stays, after the outline).
  const pruned = syncManuscriptBoard(renamed.boards, 'Manuscripts/Ch.md', 'Ch', manuscriptOutline('# One'), ids);
  assert.deepEqual(pruned.boards.find(item => item.id === pruned.boardId).piles.map(pile => pile.title), ['One', 'Second']);
});

test('cards join a section stack once, leave it, and are found by uid or path', () => {
  const sync = syncManuscriptBoard([], 'M.md', 'M', manuscriptOutline('# A'), ids);
  const cards = [{ id: 'Quick/Note.md', uid: 'U1' }, { id: 'Quick/Other.md' }];
  let { boards, added } = attachCards(sync.boards, sync.boardId, sync.piles.A, cards);
  assert.equal(added, 2);
  assert.equal(attachCards(boards, sync.boardId, sync.piles.A, cards).added, 0, 'once each');
  const pin = boards[0].pins[0];
  assert.deepEqual([pin.path, pin.uid, pin.pileID], ['Quick/Note', 'U1', sync.piles.A]);
  assert.deepEqual(pileCards(boards, sync.boardId, sync.piles.A, [{ id: 'Renamed/Note.md', uid: 'U1' }, cards[1]]).map(card => card.id), ['Renamed/Note.md', 'Quick/Other.md']);
  const renamed = { id: 'Renamed/Note.md', uid: 'U1' };
  assert.equal(attachCards(boards, sync.boardId, sync.piles.A, [renamed]).added, 0);
  boards = detachCard(boards, sync.boardId, sync.piles.A, renamed);
  assert.deepEqual(pileCards(boards, sync.boardId, sync.piles.A, cards).map(card => card.id), ['Quick/Other.md']);
});

test('moving a section carries its subsections, never into itself', () => {
  const text = '# One\na\n## One.1\nb\n# Two\nc\n';
  assert.equal(moveSection(text, 'Two', 'One'), '# Two\nc\n# One\na\n## One.1\nb\n');
  assert.equal(moveSection(text, 'One', null), '# Two\nc\n# One\na\n## One.1\nb\n');
  assert.equal(moveSection(text, 'One', 'One.1'), null);
  const noted = '# T\n\n## A\n\na[^1]\n\n## B\n\nb[^2]\n\n[^1]: One\n[^2]: Two\n';
  const swapped = '# T\n\n## B\n\nb[^2]\n\n## A\n\na[^1]\n\n[^2]: Two\n[^1]: One\n';
  assert.equal(moveSection(noted, 'B', 'A'), swapped, 'the last section leaves the notes at the end');
  assert.equal(moveSection(noted, 'A', null), swapped, 'the end is above the notes');
  assert.equal(moveSection(text, 'Two', 'Missing'), null);
});

test('moving, removing and undoing duplicate headings keeps the research with its passage', () => {
  const original = '# Part One\n## Evidence\nFirst passage\n\n# Part Two\n## Evidence\nSecond passage\n';
  const path = 'Exposition/Book.md';
  const sync = (boards, raw) => syncManuscriptBoard(boards, path, 'Book', manuscriptSections(raw), ids);
  const before = sync([], original);
  const first = { id: 'Research/First.md' };
  const second = { id: 'Research/Second.md' };
  let { boards } = attachCards(before.boards, before.boardId, before.piles.Evidence, [first]);
  ({ boards } = attachCards(boards, before.boardId, before.piles['Evidence (2)'], [second]));

  const move = planSectionMove(original, 'Evidence (2)', 'Evidence');
  assert.equal(manuscriptOutline(move.text).find(heading => heading.line === move.line).key, 'Evidence');
  const after = sync(boards, move.text);
  assert.equal(after.piles.Evidence, before.piles['Evidence (2)']);
  assert.deepEqual(pileCards(after.boards, after.boardId, after.piles.Evidence, [first, second]), [second]);
  assert.deepEqual(pileCards(after.boards, after.boardId, after.piles['Evidence (2)'], [first, second]), [first]);
  assert.deepEqual(sync(after.boards, original).piles, before.piles);

  const removed = sync(after.boards, original.replace('## Evidence\nFirst passage\n\n', ''));
  assert.equal(removed.piles.Evidence, before.piles['Evidence (2)']);
  assert.deepEqual(sync(removed.boards, original).piles, before.piles);
});

test('linked board groups follow loose cards and stacks while preserving manual additions and exclusions', () => {
  const source = { id: 'Board', pins: [
    { id: 'a', path: 'Quick/A', position: [10, 10] },
    { id: 'b', path: 'Quick/B', pileID: 'stack', position: [400, 400] },
  ], piles: [{ id: 'stack', position: [20, 20] }],
  groups: [{ id: 'group', title: 'Evidence', frame: [[0, 0], [100, 100]] }] };
  const [a, b, c] = ['A', 'B', 'C'].map(name => ({ id: `Quick/${name}.md` }));
  const synced = syncManuscriptBoard([source], 'M.md', 'M', manuscriptOutline('# One'), ids);
  const pileId = synced.piles.One;
  let { boards } = attachCards(synced.boards, synced.boardId, pileId, [c]);
  let target = boards[1];
  target.piles[0].boardGroups = [{ board: 'Board', id: 'group', title: 'Old title' }];
  syncResearchGroups(boards, target, [a, b, c]);
  assert.equal(target.piles[0].boardGroups[0].title, 'Evidence');
  assert.deepEqual(pileCards(boards, target.id, pileId, [a, b, c]), [c, a, b]);
  boards = detachCard(boards, target.id, pileId, a);
  target = boards[1];
  boards[0].piles[0].position = [100, 20];
  syncResearchGroups(boards, target, [a, b, c]);
  assert.deepEqual(pileCards(boards, target.id, pileId, [a, b, c]), [c]);
});

test('cards dropped in a stack go before the card they land on, as in Swift', async () => {
  const { placeCards } = await import('./exposition-stacks.js');
  const sync = syncManuscriptBoard([], 'M.md', 'M', manuscriptOutline('# A\n# B'), ids);
  const [a, b, c, d] = ['Q/a.md', 'Q/b.md', 'Q/c.md', 'Q/d.md'].map(id => ({ id }));
  let boards = attachCards(sync.boards, sync.boardId, sync.piles.A, [a, b, c]).boards;
  boards = attachCards(boards, sync.boardId, sync.piles.B, [d]).boards;
  const order = list => pileCards(list, sync.boardId, sync.piles.A, [a, b, c, d]).map(card => card.id.slice(2, 3)).join('');
  assert.equal(order(boards), 'abc');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [c], a)), 'cab');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [a], null)), 'bca');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [d], b)), 'adbc', 'a new card is added in place');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [b], b)), 'abc', 'onto itself: unchanged');
  assert.equal(pileCards(placeCards(boards, sync.boardId, sync.piles.A, [c], a), sync.boardId, sync.piles.B, [d]).length, 1, 'other piles untouched');
});

test('a card lists the exposition chapters that use it, by uid or path, and nothing else', () => {
  const card = { id: 'Zettel/21 Memory palaces.md', title: 'Memory palaces', uid: 'u1' };
  const boards = [
    { id: 'B1', manuscript: 'Manuscripts/The Drawer.md', piles: [{ id: 'P1', sectionTitle: 'Beginnings' }, { id: 'P2', sectionTitle: 'Links' }],
      pins: [{ path: 'Zettel/21 Memory palaces', pileID: 'P2' }] },
    { id: 'B2', manuscript: 'Manuscripts/Other.md', piles: [{ id: 'P3', sectionTitle: 'One' }], pins: [{ path: 'Old/name', uid: 'u1', pileID: 'P3' }] },
    { id: 'B3', name: 'A plain board', piles: [{ id: 'P4' }], pins: [{ path: 'Zettel/21 Memory palaces', pileID: 'P4' }] },
  ];
  assert.deepEqual(manuscriptUses(boards, card), [
    { manuscript: 'Manuscripts/The Drawer.md', title: 'The Drawer', section: 'Links' },
    { manuscript: 'Manuscripts/Other.md', title: 'Other', section: 'One' },
  ]);
  assert.deepEqual(manuscriptUses(boards, { id: 'Quick/Elsewhere.md' }), []);
});

test('unlinking a group keeps a shared folder card in place on the first refresh', () => {
  const cards = [{ id: 'Notes/Shared.md' }, { id: 'Other/Only.md' }];
  const pile = { id: 'pile', position: [0, 0], folders: ['Notes'], boardGroups: [] };
  const shared = { id: 'a', pileID: pile.id, path: 'Notes/Shared', fromGroup: true };
  const manual = { id: 'b', pileID: pile.id, path: 'Notes/Manual' };
  const only = { id: 'c', pileID: pile.id, path: 'Other/Only', fromGroup: true };
  const target = { piles: [pile], pins: [shared, manual, only] };
  syncResearchGroups([], target, cards);
  assert.deepEqual(target.pins.map(pin => pin.id), ['a', 'b']);
  assert.equal(target.pins[0].fromFolder, true);
  assert.ok(!target.pins[0].fromGroup);
});
