import test from 'node:test';
import assert from 'node:assert/strict';
import { blankEdit, flowing } from './flashcard-text.js';

const apply = (text, from, to) => { const edit = blankEdit(text, from, to); return edit && text.slice(0, edit.from) + edit.insert + text.slice(edit.to); };

test('⇧⌘C hides the chosen words, or the word at the cursor, numbered in turn', () => {
  assert.equal(apply('It met in 325 there.', 10, 13), 'It met in {{c1::325}} there.');
  assert.equal(apply('It met in 325 there.', 11, 11), 'It met in {{c1::325}} there.');
  assert.equal(apply('A {{c1::b}} c', 12, 13), 'A {{c1::b}} {{c2::c}}');
  assert.equal(apply('a  b', 2, 2), null);
});

test('pressing it on a blank shows the word again', () => {
  assert.equal(apply('It met in {{c1::325}} there.', 17, 17), 'It met in 325 there.');
});

test('lines and broken words from a PDF run on', () => {
  assert.equal(flowing('the coun-\ncil met\nin 325'), 'the council met in 325');
  assert.equal(flowing('Anglo-\nSaxon'), 'Anglo- Saxon');
});
