import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupFrame, groupMembers, offsetPosition } from './board-layout.js';

test('group positions match the native board coordinates', () => {
  const cards = [
    { id: 'landscape', position: [20, 20], size: [360, 250] },
    { id: 'portrait', position: [405, 20], size: [216, 395] },
  ];
  assert.deepEqual(groupFrame(cards, ['landscape', 'portrait']), [[-8, -24], [657, 451]]);
  assert.deepEqual(groupFrame(cards, ['portrait']), [[40, 475], [700, 480]]);
  assert.deepEqual(offsetPosition([-8, -24], [44, 60]), [36, 36]);
  assert.deepEqual(offsetPosition([20, 20], [-40, -60]), [0, 0]);
});

test('groups move loose cards and stacks using half-open frame bounds', () => {
  const board = {
    pins: [
      { id: 'inside', position: [20, 20] },
      { id: 'member', pileID: 'stack', position: [25, 25] },
      { id: 'edge', position: [120, 20] },
    ],
    piles: [{ id: 'stack', position: [65, 80] }],
  };
  assert.deepEqual(groupMembers(board, { frame: [[20, 20], [100, 100]] }).map(item => item.id), ['inside', 'stack']);
});
