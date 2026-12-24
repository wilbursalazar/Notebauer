import test from 'node:test';
import assert from 'node:assert/strict';
import { citedWorks } from './cited-works.js';

test('a passage from a PDF is cited by its book, once, without the page or its link', () => {
  const link = page => `[${page}](/Attachments/Bacon%20Essays.pdf#page=${page}&highlight=629F05DC-18F4-4340-B3D8-9573F2979F76)`;
  const text = `One.[^1] Two.[^2]\n\n[^1]: Francis Bacon, *Bacon Essays*, ${link(2)}.\n[^2]: Francis Bacon, *Bacon Essays*, ${link(3)}.\n`;
  assert.deepEqual(citedWorks(text), { manual: ['Francis Bacon, *Bacon Essays*.'], sources: [] });
});
