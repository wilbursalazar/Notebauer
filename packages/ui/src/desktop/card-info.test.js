import assert from 'node:assert/strict';
import test from 'node:test';
import { cardInfo } from './card-info.js';

test('card info counts body words with an ID and excludes code tags', () => {
  const info = cardInfo('---\ncard_id: "42/a"\n---\n# Title\n#Study #study `#code`\n~~~\n#fenced\n~~~~\n#Next');
  assert.equal(info.number, '42/a');
  assert.equal(info.words, 6);
  assert.deepEqual(info.tags, ['Study', 'Next']);
});

test('character count includes combined accents and emoji as single characters', () => {
  const info = cardInfo('e\u0301🙂');
  assert.equal(info.characters, 2);
  assert.equal(info.words, 1);
});
