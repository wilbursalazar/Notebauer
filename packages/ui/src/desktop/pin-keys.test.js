import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PinPaths, pinKey } from './pin-keys.js';
import { stackCards } from './card-library.js';
import { syncBoardFolders } from './board-folders.js';

const nfc = 'Quick/Éclair', nfd = 'Quick/Éclair';

test('an NFD board pin finds the NFC card path, and the card keeps its on-disk id', () => {
  const card = { id: `${nfc}.md`, title: 'Éclair' };
  const paths = new PinPaths([[nfc, card]]);
  assert.equal(paths.get(nfd), card);
  assert.equal(paths.has(nfd), true);
  assert.equal(pinKey(nfd), nfc);
  const boards = [{ id: 'B', piles: [{ id: 'P', title: 'S' }], pins: [{ path: nfd, pileID: 'P' }] }];
  assert.deepEqual(stackCards(boards, 'stack:B:P', [card]).map(c => c.id), [`${nfc}.md`]);
});

test('two cards with the same NFC key are ambiguous and match neither', () => {
  const a = { id: `${nfc}.md` }, b = { id: `${nfd}.md` };
  const paths = new PinPaths([[nfc, a], [nfd, b]]);
  assert.equal(paths.get(nfc), undefined);
  assert.equal(paths.get(nfd), undefined);
  const boards = [{ id: 'B', piles: [{ id: 'P', title: 'S' }], pins: [{ path: nfd, pileID: 'P' }] }];
  assert.deepEqual(stackCards(boards, 'stack:B:P', [a, b]), []);
});

test('a linked folder keeps an NFD pin for its NFC card', () => {
  const card = { id: `${nfc}.md`, title: 'Éclair' };
  const library = { entries: [card], paths: new PinPaths([[nfc, card]]), uids: new Map() };
  const board = { id: 'B', piles: [{ id: 'P', title: 'S', folders: ['Quick'] }], pins: [{ id: 'X', path: nfd, pileID: 'P', fromFolder: true, position: [0, 0] }] };
  syncBoardFolders(board, library, new Set());
  assert.equal(board.pins.filter(pin => pin.pileID === 'P').length, 1);
});

test('a card excluded from a linked folder stays out when the exclusion was written in NFD', () => {
  const card = { id: `${nfc}.md`, title: 'Éclair' };
  const library = { entries: [card], paths: new PinPaths([[nfc, card]]), uids: new Map() };
  const board = { id: 'B', piles: [{ id: 'P', title: 'S', folders: ['Quick'], excluded: [nfd] }], pins: [] };
  syncBoardFolders(board, library, new Set());
  assert.equal(board.pins.length, 0);
});
