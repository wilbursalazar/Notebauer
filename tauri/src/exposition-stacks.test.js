import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachCards, detachCard, moveSection, pileCards, syncManuscriptBoard } from './exposition-stacks.js';
import { manuscriptOutline } from './app-layout.js';

const ids = (() => { let n = 0; return () => `ID${++n}`; })();

test('a manuscript gets one board with a pile per section, following renames like Swift', () => {
  const sections = manuscriptOutline('# One\n## Two\n# Three');
  const first = syncManuscriptBoard([{ id: 'OTHER', name: 'x', pins: [], piles: [] }], 'Workspaces/Exposition/Ch.md', 'Ch', sections, ids);
  const board = first.boards.find(item => item.id === first.boardId);
  assert.equal(board.name, 'Exposition · Ch');
  assert.equal(board.manuscript, 'Workspaces/Exposition/Ch.md');
  assert.equal(board.freeform, true);
  assert.deepEqual(board.piles.map(pile => pile.title), ['One', 'Two', 'Three']);
  assert.equal(first.boards.length, 2);
  // Rename "Two" → "Second": the pile keeps its cards.
  const withCard = attachCards(first.boards, first.boardId, first.piles.Two, [{ id: 'Quick/Note.md', uid: 'U1' }]).boards;
  const renamed = syncManuscriptBoard(withCard, 'Workspaces/Exposition/Ch.md', 'Ch', manuscriptOutline('# One\n## Second\n# Three'), ids);
  assert.equal(renamed.piles.Second, first.piles.Two);
  // Delete "Three" (empty pile goes) and "Second" (pile with a card stays, after the outline).
  const pruned = syncManuscriptBoard(renamed.boards, 'Workspaces/Exposition/Ch.md', 'Ch', manuscriptOutline('# One'), ids);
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
  boards = detachCard(boards, sync.boardId, sync.piles.A, 'Quick/Other.md');
  assert.deepEqual(pileCards(boards, sync.boardId, sync.piles.A, cards).map(card => card.id), ['Quick/Note.md']);
});

test('moving a section carries its subsections, never into itself', () => {
  const text = '# One\na\n## One.1\nb\n# Two\nc\n';
  assert.equal(moveSection(text, 'Two', 'One'), '# Two\nc\n# One\na\n## One.1\nb\n');
  assert.equal(moveSection(text, 'One', null), '# Two\nc\n# One\na\n## One.1\nb\n');
  assert.equal(moveSection(text, 'One', 'One.1'), null);
  assert.equal(moveSection(text, 'Two', 'Missing'), null);
});

test('cards dropped in a stack go before the card they land on, as in Swift', async () => {
  const { placeCards } = await import('./exposition-stacks.js');
  const sync = syncManuscriptBoard([], 'M.md', 'M', manuscriptOutline('# A\n# B'), ids);
  const [a, b, c, d] = ['Q/a.md', 'Q/b.md', 'Q/c.md', 'Q/d.md'].map(id => ({ id }));
  let boards = attachCards(sync.boards, sync.boardId, sync.piles.A, [a, b, c]).boards;
  boards = attachCards(boards, sync.boardId, sync.piles.B, [d]).boards;
  const order = list => pileCards(list, sync.boardId, sync.piles.A, [a, b, c, d]).map(card => card.id.slice(2, 3)).join('');
  assert.equal(order(boards), 'abc');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [c], 'Q/a.md')), 'cab');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [a], null)), 'bca');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [d], 'Q/b.md')), 'adbc', 'a new card is added in place');
  assert.equal(order(placeCards(boards, sync.boardId, sync.piles.A, [b], 'Q/b.md')), 'abc', 'onto itself: unchanged');
  assert.equal(pileCards(placeCards(boards, sync.boardId, sync.piles.A, [c], 'Q/a.md'), sync.boardId, sync.piles.B, [d]).length, 1, 'other piles untouched');
});
