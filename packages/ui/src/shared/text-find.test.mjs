import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAt, textMatches } from './text-find.mjs';

test('find: matches ignore case, take every character literally and can skip the header', () => {
  assert.deepEqual(textMatches('Eco, eco. ECO', 'eco'), [[0, 3], [5, 8], [10, 13]]);
  assert.deepEqual(textMatches('Eco, eco. ECO', 'eco', 4), [[5, 8], [10, 13]]);
  assert.deepEqual(textMatches('a (b) [c] a.b', '(b)'), [[2, 5]]);
  assert.deepEqual(textMatches('aXb a.b', 'a.b'), [[4, 7]]);
  assert.deepEqual(textMatches('anything', ''), []);
  assert.deepEqual(textMatches('naïve Ünder', 'ünder'), [[6, 11]]);
});

test('find: next, previous and going round', () => {
  const matches = [[0, 3], [5, 8], [10, 13]];
  assert.equal(matchAt(matches, 0, 0), 0);      // typing: the match at the caret counts
  assert.equal(matchAt(matches, 0, 1), 1);
  assert.equal(matchAt(matches, 1, 0, 3), 1);   // from the first, on to the second
  assert.equal(matchAt(matches, 1, 10, 13), 0); // round
  assert.equal(matchAt(matches, -1, 0, 3), 2);
  assert.equal(matchAt(matches, -1, 10, 13), 1);
  assert.equal(matchAt([[0, 1], [1, 2]], 1, 0, 1), 1); // touching matches: none skipped
  assert.equal(matchAt([], 1, 0), -1);
});
