import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { spellingItems, wordIn } from './spelling.mjs';

test('the word under the pointer, apostrophes and accents included', () => {
  assert.equal(wordIn('I don’t know', 4).word, 'don’t');
  assert.equal(wordIn("the 'naïve' one", 6).word, 'naïve');
  assert.equal(wordIn('*teh*, x', 1).word, 'teh');
  assert.equal(wordIn('a  b', 2), null);
});
test('a misspelled word offers its fixes, and one of them replaces it', async () => {
  const view = { state: EditorState.create({ doc: 'I recieve it' }), focus() {}, posAtCoords: () => 5, contentDOM: {}, dispatch(spec) { this.state = this.state.update(spec).state; } };
  const learned = [], speller = { spelling: word => (word === 'recieve' ? ['receive', 'relieve'] : null), learnWord: async word => learned.push(word) };
  globalThis.requestAnimationFrame ??= run => run();
  const items = spellingItems({}, view, speller);
  assert.deepEqual(items.map(item => item.label), ['receive', 'relieve', 'Add to Dictionary']);
  await items[2].run(); assert.deepEqual(learned, ['recieve']);
  view.dispatch({ changes: { from: 0, insert: 'saved: now\n' } }); // a save rewrote the header since the menu opened
  items[0].run();
  assert.equal(view.state.doc.toString(), 'saved: now\nI receive it');
  assert.deepEqual(spellingItems({}, { ...view, posAtCoords: () => 14 }, speller), []);
  assert.deepEqual(spellingItems({}, view, undefined), []);
});
