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

test('search on demand: a leftover query never makes Media or Exposition a card search', async () => {
  const { searchView, LEAVE_SEARCH } = await import('./app-layout.js');
  assert.deepEqual(searchView({ searching: true }), { cardSearch: true, field: true, waiting: true, typed: false });
  assert.equal(searchView({ query: 'luhmann' }).cardSearch, true);
  assert.equal(searchView({ query: '   ' }).cardSearch, false);
  assert.deepEqual(searchView({}), { cardSearch: false, field: false, waiting: false, typed: false });
  // Regression (Codex, Nov 29): Media and Exposition kept a typed query and still read as search.
  const leftover = { searching: false, query: 'luhmann' };
  assert.equal(searchView({ ...leftover, media: true }).cardSearch, false);
  assert.equal(searchView({ ...leftover, media: true }).field, true, 'Media keeps its Find a PDF field');
  assert.equal(searchView({ ...leftover, writing: true }).cardSearch, false);
  // And leaving card search clears the query, so nothing carries into Media's PDF filter.
  const left = { ...{ searching: true, query: 'luhmann' }, ...LEAVE_SEARCH, media: true };
  assert.equal(left.query, '');
  assert.equal(searchView(left).typed, false);
});

test('title-bar dragging starts only from the bar, never from its controls', async () => {
  const { isTitleDragTarget } = await import('./app-layout.js');
  const node = (tagName, attrs = {}) => ({ tagName, getAttribute: name => attrs[name] ?? null, hasAttribute: name => name in attrs });
  const bar = node('HEADER', { 'data-tauri-drag-region': 'deep' });
  const title = node('H1'), gap = node('SPAN'), button = node('BUTTON'), svg = { ...node('svg'), namespaceURI: 'http://www.w3.org/2000/svg' };
  const menu = node('DIV', { role: 'menu' }), item = node('BUTTON', { role: 'menuitem' });
  assert.equal(isTitleDragTarget([bar]), true);
  assert.equal(isTitleDragTarget([title, bar]), true);
  assert.equal(isTitleDragTarget([gap, bar]), true);
  assert.equal(isTitleDragTarget([svg, button, bar]), false);
  assert.equal(isTitleDragTarget([item, menu, bar]), false);
  assert.equal(isTitleDragTarget([node('INPUT'), bar]), false);
  assert.equal(isTitleDragTarget([node('DIV')]), false, 'outside the bar');
});
