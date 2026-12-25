import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChanges, backFrom, displayTitle, fileable, indexRows, isEdgeSwipe, layoutFor, listTitle, previewPlacement, sidebarFolders, swipeOutcome, visibleCards, manuscriptList, pdfChoices, readerPlacement } from './mobile-model.js';

const card = (id, number = null, extra = {}) => ({ id, title: id.split('/').pop().replace(/\.md$/, ''), number, manuscript: false, ...extra });

test('iPhone gets a stack, iPad columns; the preview goes beside a wide card (Swift CardDetailView)', () => {
  assert.equal(layoutFor(390), 'compact');
  assert.equal(layoutFor(1024), 'regular');
  assert.equal(layoutFor(874, 402), 'compact'); // a phone held sideways
  assert.equal(layoutFor(834, 834), 'regular');
  assert.equal(previewPlacement(560), 'below');
  assert.equal(previewPlacement(900), 'beside');
});

test('lists show a folder’s own cards, by card ID then title, unnumbered first as Swift’s sort puts them (Swift PadColumns)', () => {
  const cards = [card('Zettel/b.md', '21/3'), card('Zettel/a.md', '21/10'), card('Zettel/Deep/c.md', '1'), card('Quick/Zed.md'), card('Quick/alpha.md'),
    card('Manuscripts/Book.md', null, { manuscript: true })];
  assert.deepEqual(visibleCards(cards, { folder: 'Zettel' }).map(item => item.id), ['Zettel/b.md', 'Zettel/a.md']);
  assert.deepEqual(visibleCards(cards).map(item => item.id), ['Quick/alpha.md', 'Quick/Zed.md', 'Zettel/Deep/c.md', 'Zettel/b.md', 'Zettel/a.md']);
  assert.deepEqual(visibleCards(cards, { matches: new Set(['Quick/Zed.md']) }).map(item => item.id), ['Quick/Zed.md']);
});

test('the sidebar indents folders and leaves Workspaces and Expositions to the Manuscripts row', () => {
  assert.deepEqual(sidebarFolders(['Zettel/Deep', 'Quick', 'Zettel', 'Workspaces', 'Manuscripts']),
    [{ path: 'Quick', name: 'Quick', depth: 0 }, { path: 'Zettel', name: 'Zettel', depth: 0 }, { path: 'Zettel/Deep', name: 'Deep', depth: 1 }]);
  assert.equal(listTitle('Zettel/Deep'), 'Deep');
  assert.equal(listTitle(null), 'All Cards');
});

test('Back, the edge swipe and row swipes', () => {
  assert.equal(backFrom('card'), 'cards');
  assert.equal(backFrom('cards'), 'library');
  assert.equal(backFrom('library'), null);
  assert.ok(isEdgeSwipe({ x: 8, y: 300 }, { x: 160, y: 320 }, 390));
  assert.ok(!isEdgeSwipe({ x: 60, y: 300 }, { x: 260, y: 300 }, 390), 'not from the edge');
  assert.ok(!isEdgeSwipe({ x: 8, y: 300 }, { x: 140, y: 420 }, 390), 'mostly vertical');
  assert.equal(swipeOutcome(-10, 390), 'close');
  assert.equal(swipeOutcome(-60, 390), 'reveal');
  assert.equal(swipeOutcome(-300, 390), 'trash');
});

test('vault changes update the list in place; another session’s are ignored', () => {
  const state = { session: 2, cards: [card('Quick/A.md'), card('Quick/B.md')], folders: ['Quick'] };
  const next = applyChanges(state, { session: 2, full: null, folders: null, updated: [card('Quick/C.md')], removed: ['Quick/A.md'] });
  assert.deepEqual(next.cards.map(item => item.id), ['Quick/B.md', 'Quick/C.md']);
  assert.equal(applyChanges(state, { session: 1, full: [], folders: [], updated: [], removed: [] }), state);
});

test('a card’s title: its heading after any frontmatter, else its name', () => {
  assert.equal(displayTitle('Quick/x.md', '---\ncard_id: "1"\n---\n\n# Slip boxes #\n\nText'), 'Slip boxes');
  assert.equal(displayTitle('Quick/Plain note.md', 'No heading'), 'Plain note');
  assert.equal(displayTitle(null, ''), 'New Card');
});

test('Books and PDFs lists what the Reader opens, sorted and filtered by path', () => {
  const files = [{ path: 'Attachments/b.pdf' }, { path: 'Books/Eco.epub' }, { path: 'Attachments/A 2.pdf' }, { path: 'Attachments/A 10.pdf' }, { path: 'top.PDF' }, { path: 'Attachments/plan.png' }];
  assert.deepEqual(pdfChoices(files).map(file => file.path), ['Attachments/A 2.pdf', 'Attachments/A 10.pdf', 'Attachments/b.pdf', 'Books/Eco.epub', 'top.PDF']);
  assert.deepEqual(pdfChoices(files, ' a 1').map(file => file.name), ['A 10.pdf']);
  assert.deepEqual(pdfChoices(files, 'top')[0], { path: 'top.PDF', name: 'top.PDF', folder: '' });
});

test('the Reader sits beside the card on iPad, alone when expanded, as a screen on iPhone', () => {
  assert.equal(readerPlacement('regular', { cardOpen: true, expanded: false }), 'beside');
  assert.equal(readerPlacement('regular', { cardOpen: true, expanded: true }), 'alone');
  assert.equal(readerPlacement('regular', { cardOpen: false, expanded: false }), 'alone');
  assert.equal(readerPlacement('compact', { cardOpen: true, expanded: false }), 'screen');
});

test('Exposition lists the expositions by path', () => {
  const cards = [card('Manuscripts/Chapter 10.md', null, { manuscript: true }), card('Manuscripts/Chapter 2.md', null, { manuscript: true }),
    card('Manuscripts/Book/Intro.md', null, { manuscript: true }), card('Quick/Note.md')];
  assert.deepEqual(manuscriptList(cards).map(item => [item.name, item.folder]), [['Intro', 'Book'], ['Chapter 2', ''], ['Chapter 10', '']]);
});

test('a picture gets a line of its own, wherever the caret is', async () => {
  const { pictureEdit } = await import('./mobile-model.js');
  const put = (text, at, markdown = ['![a](a.png)']) => {
    const { changes, caret } = pictureEdit(text, at, markdown);
    const next = text.slice(0, changes.from) + changes.insert + text.slice(changes.to);
    return [next, next.slice(0, caret)];
  };
  assert.equal(put('# T\n\nWords here', 8)[0], '# T\n\nWords here\n\n![a](a.png)\n');
  assert.equal(put('# T\n\n', 5)[0], '# T\n\n![a](a.png)\n');
  assert.equal(put('One\nTwo', 1)[0], 'One\n\n![a](a.png)\n\nTwo');
  assert.equal(put('One\n\nTwo', 1)[0], 'One\n\n![a](a.png)\n\nTwo');
  assert.equal(put('', 0, ['![a](a.png)', '![b](b.png)'])[0], '![a](a.png)\n\n![b](b.png)\n');
  assert.match(put('# T\n\nWords', 8)[1], /a\.png\)\n$/);
});

test('the Index is A–Z with each card’s own title, and a link to nowhere keeps its words', () => {
  const cards = [{ id: 'Index/b.md', title: 'beta' }, { id: 'Index/A.md', title: 'Alpha' }, { id: 'Zettel/1.md', title: 'One' }];
  const rows = indexRows([{ id: 'Index/b.md', links: [{ target: 'Zettel/1.md', label: '1', number: '1' }, { target: null, label: 'Gone', number: null }] }, { id: 'Index/A.md', links: [] }], cards);
  assert.deepEqual(rows.map(row => row.title), ['Alpha', 'beta']);
  assert.deepEqual(rows[1].links, [{ target: 'Zettel/1.md', number: '1', title: 'One' }, { target: null, number: null, title: 'Gone' }]);
  const typed = fileable(rows, 'be', 'Zettel/1.md');
  assert.deepEqual([typed.found.map(row => [row.title, row.has]), typed.fresh], [[['beta', true]], 'be']);
  assert.equal(fileable(rows, ' BETA ', 'x').fresh, null);
});
