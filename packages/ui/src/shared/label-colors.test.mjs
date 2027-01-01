import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorItems, movedFolderLabels } from './label-colors.js';

test('a renamed manuscript keeps its colour, and so do folders inside it', () => {
  const labels = { 'Manuscripts/Book': 'red', 'Manuscripts/Book/Part': 'blue', 'Manuscripts/Bookends': 'green' };
  assert.deepEqual(movedFolderLabels(labels, 'Manuscripts/Book', 'Manuscripts/Thesis'),
    { 'Manuscripts/Thesis': 'red', 'Manuscripts/Thesis/Part': 'blue', 'Manuscripts/Bookends': 'green' });
});

test('the colour menu checks the colour in use and offers No Colour only when there is one', () => {
  const chosen = [];
  const items = colorItems('green', value => chosen.push(value));
  assert.deepEqual(items.filter(item => item.checked).map(item => item.label), ['Green']);
  items.at(-1).run(); items[0].run();
  assert.deepEqual(chosen, [null, 'red']);
  assert.equal(items.at(-1).disabled, false);
  assert.equal(colorItems(null, () => {}).at(-1).disabled, true);
});
