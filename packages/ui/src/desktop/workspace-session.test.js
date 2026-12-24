import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryAt, restoreWorkspace } from './workspace-session.js';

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

test('the app opens in the place it was left', () => {
  const card = { id: 'a' }, book = { id: 'b', manuscript: true }, cards = [card, book];
  assert.equal(restoreWorkspace('{"place":"flashcards"}', cards, []).place, 'flashcards');
  assert.equal(restoreWorkspace('{"place":"moon"}', cards, []).place, null);
  assert.equal(entryAt('exposition', cards, 'a', 'b'), book);
  assert.equal(entryAt('exposition', cards, 'a', 'gone'), card);
  assert.equal(entryAt('cards', cards, 'b', 'b'), null);
  assert.equal(entryAt('cards', cards, 'a', 'b'), card);
  assert.equal(entryAt('flashcards', cards, 'b', 'b'), book);
  assert.equal(entryAt(null, cards, 'b', null), book, 'a vault from before places were kept');
  assert.equal(entryAt(null, cards, null, null), null);
});
