import assert from 'node:assert/strict';
import { test } from 'node:test';
import { railHelp, railItems, wordCount, wordLabel } from './app-layout.js';

test('the icon rail follows Swift: lists first, then Search and Boards, optional places last', () => {
  assert.deepEqual(railItems().map(item => item.key), ['all', 'recent', 'favorites', 'unprinted', 'media', 'search', 'boards']);
  assert.deepEqual(railItems({ media: false, index: true, bibliography: true }).map(item => item.key).slice(-3), ['boards', 'index', 'bibliography']);
  const [all, recent] = railItems({ counts: { all: 17, recent: 3 } });
  assert.equal(railHelp(all), 'All Cards (17)');
  assert.equal(railHelp(recent), 'Recent (3)');
  assert.equal(railHelp(railItems().find(item => item.key === 'search')), 'Search  ⌥⌘F');
});

test('word count matches Swift', () => {
  assert.equal(wordCount('# Why Do Churches Have Bells?\nShould cover the history of prayer, from Judaism to today.'), 15);
  assert.equal(wordCount('---\ncard_id: "21"\n---\n# Memory\nOne two'), 3);
  assert.equal(wordCount('---\ntitle: x\n---\nOne'), 3);
  assert.equal(wordCount('— -- * 3 éclair'), 2);
  assert.equal(wordLabel(1), '1 word');
  assert.equal(wordLabel(23), '23 words');
  assert.equal(wordLabel(null), '— words');
});

test('the sidebar button cycles like Swift and says what it will do', async () => {
  const { nextSidebars, sidebarButton } = await import('./app-layout.js');
  let state = { library: true, list: true };
  assert.equal(sidebarButton(state).help, 'Hide the Library (keep the card list)');
  state = nextSidebars(state);
  assert.deepEqual(state, { library: false, list: true });
  assert.equal(sidebarButton(state).icon, 'sidebarSquares');
  state = nextSidebars(state);
  assert.deepEqual(state, { library: false, list: false });
  assert.equal(sidebarButton(state).help, 'Show the Library and the card list');
  assert.deepEqual(nextSidebars(state), { library: true, list: true });
});
