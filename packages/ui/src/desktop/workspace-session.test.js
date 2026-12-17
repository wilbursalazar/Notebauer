import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreWorkspace } from './workspace-session.js';

test('restore saved order with current metadata and skip missing tabs and folders', () => {
  const cards = [{ id: 'a', title: 'Updated' }, { id: 'b' }];
  const state = restoreWorkspace('{"tabs":["b","gone","a","b"],"folder":"Old"}', cards, ['New']);
  assert.deepEqual(state.tabs, [cards[1], cards[0]]);
  assert.equal(state.folder, null);
  assert.equal(restoreWorkspace('{"folder":"New"}', cards, ['New']).folder, 'New');
});

test('damaged session data cannot prevent opening a vault', () => {
  for (const raw of [null, '{', 'null', '{"tabs":"a"}']) assert.deepEqual(restoreWorkspace(raw, [], []).tabs, []);
});
