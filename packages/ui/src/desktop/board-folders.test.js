import assert from 'node:assert/strict';
import { test } from 'node:test';
import { excludeFolderPin, linkFolder, syncLinkedFolders, unlinkFolder } from './board-folders.js';

test('linked stacks preserve manual pins and exclusions across overlapping folders and unlink', () => {
  const pile = { id: 'stack', position: [20, 20] };
  const manual = { id: 'manual', path: 'Notes/Manual', pileID: pile.id };
  const board = { pins: [manual], piles: [pile] };
  const cards = [
    { id: 'Notes/Manual.md', title: 'Manual' },
    { id: 'Notes/Sub/Linked.md', title: 'Linked' },
    { id: 'Notes/Sub/Excluded.md', title: 'Excluded' },
  ];
  linkFolder(board, pile, 'Notes', cards);
  linkFolder(board, pile, 'Notes/Sub', cards);
  excludeFolderPin(pile, 'Notes/Sub/Excluded');
  assert.ok(syncLinkedFolders(board, cards));
  const added = board.pins[1];
  assert.ok(added.fromFolder);
  assert.equal(added.path, 'Notes/Sub/Linked');
  unlinkFolder(board, pile, 'Notes');
  assert.deepEqual(board.pins, [manual, added]);
  unlinkFolder(board, pile, 'Notes/Sub');
  assert.deepEqual(board.pins, [manual]);
});

test('cards with the same order and title follow the library’s natural path order', () => {
  const board = { piles: [{ id: 'stack', position: [20, 20], folders: ['Notes'] }], pins: [] };
  const cards = [
    { id: 'Notes/Part 10.md', title: 'Part', order: 2 },
    { id: 'Notes/Part 2.md', title: 'Part', order: 2 },
  ];
  syncLinkedFolders(board, cards);
  assert.deepEqual(board.pins.map(pin => pin.path), ['Notes/Part 2', 'Notes/Part 10']);
});
