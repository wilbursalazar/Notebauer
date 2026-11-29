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

test('the macOS drag region is the bar right of the window buttons, minus its controls', async () => {
  const { titleDragRegion, inTitleDragRegion } = await import('./app-layout.js');
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  const bar = rect(0, 0, 1200, 40);
  const back = rect(200, 8, 224, 32), print = rect(1100, 6, 1184, 34), menuBelow = rect(900, 44, 1100, 200), hidden = rect(0, 0, 0, 0);
  const region = titleDragRegion(bar, 84, [back, print, menuBelow, hidden]);
  assert.deepEqual(region.bar, { x: 84, y: 0, width: 1116, height: 40 });
  assert.equal(region.controls.length, 2, 'only visible controls inside the bar');
  assert.equal(inTitleDragRegion(region, 150, 20), true, 'title area');
  assert.equal(inTitleDragRegion(region, 600, 20), true, 'spacer');
  assert.equal(inTitleDragRegion(region, 40, 20), false, 'traffic lights stay native');
  assert.equal(inTitleDragRegion(region, 210, 20), false, 'Back button');
  assert.equal(inTitleDragRegion(region, 1150, 20), false, 'Print button');
  assert.equal(inTitleDragRegion(region, 600, 60), false, 'below the bar');
});

test('settings default like Swift and decide what New Card makes', async () => {
  const { readPreferences, newCardKind } = await import('./app-layout.js');
  const store = values => ({ getItem: key => values[key] ?? null });
  assert.deepEqual(readPreferences(store({})), { appearance: 'system', editorSize: 'medium', newCardType: 'last', lastCardType: 'zettel' });
  // Regression (Wilbur, Nov 29): ⌘N asked for a type on a fresh profile; Swift's Last used starts at Zettel.
  assert.equal(newCardKind(readPreferences(store({}))), 'zettel');
  assert.equal(newCardKind(readPreferences(store({ 'new-card-type': 'ask' }))), null, 'Ask each time keeps the prompt');
  assert.equal(readPreferences(store({ appearance: 'bogus', editorSize: 'large' })).appearance, 'system');
  assert.equal(readPreferences(store({ editorSize: 'large' })).editorSize, 'large');
  assert.equal(newCardKind({ newCardType: 'last', lastCardType: 'zettel' }), 'zettel');
  assert.equal(newCardKind({ newCardType: 'last', lastCardType: null }), null, 'nothing used yet: ask');
  assert.equal(newCardKind({ newCardType: 'ask', lastCardType: 'quick' }), null);
  assert.equal(newCardKind({ newCardType: 'research', lastCardType: 'quick' }), 'research');
});

test('the Exposition outline follows Swift: #–### outside code and metadata, repeats numbered', async () => {
  const { manuscriptOutline } = await import('./app-layout.js');
  const text = ['---', 'title: x', '# not a heading', '---', '# Chapter One', 'Text', '## See [[Clement|him]] ##', '```', '# code', '```', '#### Too deep', '### Detail', '#NoSpace', '# Chapter One'].join('\n');
  const outline = manuscriptOutline(text);
  assert.deepEqual(outline.map(s => [s.title, s.level, s.line, s.key]), [
    ['Chapter One', 1, 5, 'Chapter One'], ['See him', 2, 7, 'See him'], ['Detail', 3, 12, 'Detail'], ['Chapter One', 1, 14, 'Chapter One (2)'],
  ]);
  assert.deepEqual(manuscriptOutline('No headings here'), []);
});

test('the current section is the last heading at or before the cursor line', async () => {
  const { sectionAtLine, manuscriptOutline } = await import('./app-layout.js');
  const sections = manuscriptOutline('Intro\n# One\na\n## Two\nb\n# Three');
  assert.equal(sectionAtLine(sections, 1), null);
  assert.equal(sectionAtLine(sections, 2).key, 'One');
  assert.equal(sectionAtLine(sections, 3).key, 'One');
  assert.equal(sectionAtLine(sections, 5).key, 'Two');
  assert.equal(sectionAtLine(sections, 99).key, 'Three');
});
