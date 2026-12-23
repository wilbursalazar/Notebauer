import assert from 'node:assert/strict';
import { test } from 'node:test';
import { railHelp, railItems, wordCount, wordLabel, zettelTimestamp } from './app-layout.js';

test('the icon rail follows Swift: lists first, then Search and Boards, optional places last', () => {
  assert.deepEqual(railItems().map(item => item.key), ['all', 'recent', 'favorites', 'unprinted', 'media', 'search', 'boards']);
  assert.deepEqual(railItems({ media: false, index: true, bibliography: true }).map(item => item.key).slice(-3), ['boards', 'index', 'bibliography']);
  const [all, recent] = railItems({ counts: { all: 17, recent: 3 } });
  assert.equal(railHelp(all), 'Unfiled (17)');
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

test('date-based Zettel IDs use local day, month, and minute in filename-safe form', () => {
  const time = new Date(2026, 11, 2, 9, 5, 59);
  assert.equal(zettelTimestamp('luhmann', time), null);
  assert.equal(zettelTimestamp('date', time), '02-12-26');
  assert.equal(zettelTimestamp('minute', time), '02-12-26-0905');
});

test('the Library button describes the next action', async () => {
  const { sidebarButton } = await import('./app-layout.js');
  assert.equal(sidebarButton(true).help, 'Hide Library');
  assert.equal(sidebarButton(false).help, 'Show Library');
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
  // The destination does not override an explicit type or the Ask preference.
  assert.equal(newCardKind({ newCardType: 'zettel', lastCardType: 'zettel' }, 'Research/Sources'), 'zettel');
  assert.equal(newCardKind({ newCardType: 'ask', lastCardType: 'zettel' }, 'quick'), null);
  assert.equal(newCardKind({ newCardType: 'quick', lastCardType: 'zettel' }, 'Inbox'), 'quick');
  assert.equal(newCardKind({ newCardType: 'quick', lastCardType: 'zettel' }, 'Bibliography'), 'quick');
});

test('interface zoom and Exposition text zoom use the Swift stops independently', async () => {
  const { interfacePreferences, stepZoom } = await import('./app-layout.js');
  const storage = new Map([['interface-zoom', '1.3'], ['exposition-text-size', '1.5'], ['accent-color', '#bea8ff']]);
  const read = () => interfacePreferences({ getItem: key => storage.get(key) ?? null });
  const preferences = read();
  assert.equal(preferences.manuscriptOutlineBar, false);
  storage.set('manuscript-outline-bar', 'true');
  assert.equal(read().manuscriptOutlineBar, true);
  assert.equal(preferences.zoom, 1.3);
  assert.equal(preferences.expositionTextSize, 1.5);
  assert.equal(preferences.accent, '#BEA8FF');
  assert.equal(stepZoom(preferences.zoom, 1), 1.5);
  assert.equal(stepZoom(0.85, -1), 0.85);
  assert.equal(stepZoom(2.5, 1), 2.5);
  storage.set('interface-zoom', 'garbage');
  assert.equal(read().zoom, 1);
  assert.equal(read().expositionTextSize, 1.5);
});

test('the card-size setting defaults to Warn and accepts only Off, Warn or Stop', async () => {
  const { interfacePreferences } = await import('./app-layout.js');
  const read = value => interfacePreferences({ getItem: key => key === 'card-overflow' ? value : null }).cardOverflow;
  assert.equal(read(null), 'warn');
  assert.equal(read('stop'), 'stop');
  assert.equal(read('off'), 'off');
  assert.equal(read('note'), 'note');
  assert.equal(read('sometimes'), 'warn');
});

test('the Exposition outline keeps nesting levels, ignores code and metadata, and numbers repeats', async () => {
  const { manuscriptOutline } = await import('./app-layout.js');
  const text = ['---', 'title: x', '# not a heading', '---', '# Chapter One', 'Text', '## See [[Clement|him]] ##', '```', '# code', '```', '### Detail', '#### Evidence', '#NoSpace', '# Chapter One'].join('\n');
  const outline = manuscriptOutline(text);
  assert.deepEqual(outline.map(s => [s.title, s.level, s.line, s.key]), [
    ['Chapter One', 1, 5, 'Chapter One'], ['See him', 2, 7, 'See him'], ['Detail', 3, 11, 'Detail'],
    ['Evidence', 4, 12, 'Evidence'], ['Chapter One', 1, 14, 'Chapter One (2)'],
  ]);
  assert.deepEqual(manuscriptOutline('No headings here'), []);
  const similarTitles = manuscriptOutline('# Part\n# Part (2)\n# Part');
  assert.deepEqual(similarTitles.map(section => section.key), ['Part', 'Part (2)', 'Part (3)']);
  assert.equal(manuscriptOutline('  ## Learning C# ##')[0].title, 'Learning C#');
  assert.equal(manuscriptOutline('# Chapter[^1]')[0].key, 'Chapter');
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

test('tab and sidebar titles show styled headings as readable labels', async () => {
  const { displayCardTitle } = await import('./app-layout.js');
  assert.equal(displayCardTitle('**Science Based Learning Techniques**'), 'Science Based Learning Techniques');
  assert.equal(displayCardTitle('[[Quick/Recall|Active recall]] in C#'), 'Active recall in C#');
  assert.equal(displayCardTitle('```typst'), 'Typst', 'a card that opens with a block is named for it');
  assert.equal(displayCardTitle('Euler: $e^{i\\pi}$ costs $5 and $10'), 'Euler: e^(iπ) costs $5 and $10');
  assert.equal(displayCardTitle('Use `grep` daily'), 'Use grep daily');
  assert.equal(displayCardTitle('A * B'), 'A * B');
  assert.equal(displayCardTitle('Chalcedon ({{c1::451}}) defined Christ'), 'Chalcedon (451) defined Christ', 'a cloze shows its answer');
  assert.equal(displayCardTitle('{{c2::Nicaea::a council}} in {{c1::325}}'), 'Nicaea in 325');
});

test('keyboard navigation follows existing Zettel ancestors and skips dated IDs', async () => {
  const { zettelTreeTarget } = await import('./app-layout.js');
  const root = { id: 'root', number: '12' };
  const one = { id: 'one', number: '12/1' };
  const gap = { id: 'gap', number: '12/3a' };
  const deeper = { id: 'deeper', number: '12/3a1' };
  const dated = { id: 'date', number: '02-12-26' };
  const cards = [gap, dated, root, one, deeper];
  assert.equal(zettelTreeTarget(cards, gap, 'arrowup'), root);
  assert.equal(zettelTreeTarget(cards, gap, 'arrowdown'), deeper);
  assert.equal(zettelTreeTarget(cards, one, 'arrowright'), gap);
  assert.equal(zettelTreeTarget(cards, dated, 'arrowup'), undefined);
});
