import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardPath, excludeFolderPin, linkFolder, syncBoardFolders, unlinkFolder } from './board-folders.js';

function library(entries) {
  return {
    entries,
    paths: new Map(entries.map(card => [cardPath(card), card])),
    uids: new Map(entries.filter(card => card.uid).map(card => [card.uid, card])),
  };
}

test('folder boards preserve a renamed pin, keep an unreadable file, and append ordered descendants', () => {
  const held = { id: 'same', uid: 'uid', path: 'Notes/Old', position: [60, 100], pileID: 'manual' };
  const inaccessible = { id: 'unreadable', path: 'Notes/Unavailable', position: [60, 20] };
  const board = {
    sourceFolder: 'Notes',
    pins: [held, inaccessible, { id: 'missing', path: 'Notes/Deleted', position: [5, 800] }],
    piles: [{ id: 'manual', position: [50, 200] }],
  };
  const cards = library([
    { id: 'Notes/Renamed.md', uid: 'uid', title: 'Renamed' },
    { id: 'Notes/Sub/First.md', title: 'First', order: 4 },
    { id: 'Notes/Last.md', title: 'Last', number: '2' },
    { id: 'Notes elsewhere/Excluded.md', title: 'Outside' },
  ]);
  const existing = new Set([inaccessible.path]);
  assert.ok(syncBoardFolders(board, cards, existing));
  assert.deepEqual(board.pins.map(pin => pin.path), ['Notes/Renamed', inaccessible.path, 'Notes/Sub/First', 'Notes/Last']);
  assert.equal(board.pins[0], held);
  assert.deepEqual(board.pins.slice(2).map(pin => pin.position), [[20, 525], [420, 525]]);
  assert.equal(syncBoardFolders(board, cards, existing), false);
});

test('linked stacks preserve manual pins and exclusions across overlapping folders and unlink', () => {
  const pile = { id: 'stack', position: [20, 20] };
  const manual = { id: 'manual', path: 'Notes/Manual', pileID: pile.id };
  const board = { pins: [manual], piles: [pile] };
  const cards = library([
    { id: 'Notes/Manual.md', title: 'Manual' },
    { id: 'Notes/Sub/Linked.md', title: 'Linked' },
    { id: 'Notes/Sub/Excluded.md', title: 'Excluded' },
  ]);
  linkFolder(board, pile, 'Notes', cards.entries);
  linkFolder(board, pile, 'Notes/Sub', cards.entries);
  excludeFolderPin(pile, 'Notes/Sub/Excluded');
  assert.ok(syncBoardFolders(board, cards, new Set()));
  const added = board.pins[1];
  assert.ok(added.fromFolder);
  assert.equal(added.path, 'Notes/Sub/Linked');
  unlinkFolder(board, pile, 'Notes');
  assert.deepEqual(board.pins, [manual, added]);
  unlinkFolder(board, pile, 'Notes/Sub');
  assert.deepEqual(board.pins, [manual]);
});

test('cards with the same order and title follow the library’s natural path order', () => {
  const board = { sourceFolder: 'Notes', pins: [] };
  const cards = library([
    { id: 'Notes/Part 10.md', title: 'Part', order: 2 },
    { id: 'Notes/Part 2.md', title: 'Part', order: 2 },
  ]);
  syncBoardFolders(board, cards, new Set());
  assert.deepEqual(board.pins.map(pin => pin.path), ['Notes/Part 2', 'Notes/Part 10']);
});
