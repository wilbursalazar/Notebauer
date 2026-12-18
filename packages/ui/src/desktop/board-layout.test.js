import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupMembers } from './board-layout.js';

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
