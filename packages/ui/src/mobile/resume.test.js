import assert from 'node:assert/strict';
import test from 'node:test';
import { placeIn } from './resume.js';

const cards = [{ id: 'Zettel/A.md' }, { id: 'Exposition/One.md', manuscript: true }];
const kept = { key: 'k', selection: { kind: 'folder', path: 'Zettel' }, screen: 'card', open: 'Zettel/A.md', writing: null, line: { id: 'Zettel/A.md', top: 40 } };

test('the app comes back to the same card and line', () => {
  assert.deepEqual(placeIn(kept, 'k', cards, ['Zettel']), { selection: { kind: 'folder', path: 'Zettel' }, open: 'Zettel/A.md', writing: null, screen: 'card', line: { id: 'Zettel/A.md', top: 40 } });
});
test('a chapter comes back in Exposition', () => {
  const place = placeIn({ ...kept, selection: { kind: 'exposition' }, writing: 'Exposition/One.md', line: { id: 'Exposition/One.md', top: 9 } }, 'k', cards, []);
  assert.equal(place.screen, 'card'); assert.equal(place.writing, 'Exposition/One.md'); assert.equal(place.line.top, 9);
});
test('what is gone from the vault, or another vault, is not reopened', () => {
  const gone = placeIn({ ...kept, open: 'Zettel/Gone.md' }, 'k', cards, []);
  assert.deepEqual(gone, { selection: { kind: 'all' }, open: null, writing: null, screen: 'cards', line: null });
  assert.equal(placeIn(kept, 'other', cards, ['Zettel']), null);
  assert.equal(placeIn(null, 'k', cards, []), null);
});
