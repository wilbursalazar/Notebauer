import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPassages, resolveChapter, pageText } from './pdf-navigation.js';

test('PDF find handles punctuation, words split between runs, line breaks and repeated hits', () => {
  const text = pageText([{ str: 'Augus' }, { str: 'tine', hasEOL: true }, { str: 'A+B a+b' }]);
  assert.equal(text, 'Augustine\nA+B a+b');
  assert.deepEqual(findPassages(text, 'augustine a+b'), [[0, 13]]);
  assert.deepEqual(findPassages(text, 'A+B'), [[10, 13], [14, 17]]);
  assert.deepEqual(findPassages(text, '  '), []);
});

test('PDF outline resolves named, indirect and numeric destinations and rejects missing pages', async () => {
  const pdf = { numPages: 5, getDestination: async name => name === 'intro' ? [{ num: 8 }] : null,
    getPageIndex: async ref => ref.num - 5 };
  assert.equal(await resolveChapter(pdf, 'intro'), 4);
  assert.equal(await resolveChapter(pdf, [0]), 1);
  assert.equal(await resolveChapter(pdf, 'missing'), null);
  assert.equal(await resolveChapter(pdf, [5]), null);
});
