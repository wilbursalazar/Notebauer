import assert from 'node:assert/strict';
import test from 'node:test';
import { previewTarget } from '../../../electron/preview-links.mjs';

const action = (kind, value) => `cardify-preview://${kind}/${Buffer.from(value).toString('base64url')}`;

test('preview links decode Unicode wiki, heading, and relative PDF destinations', () => {
  for (const [kind, value] of [
    ['wiki', 'Quick/Café#Heading'], ['url', '#The heading'], ['url', '../Book Notes.pdf#page=2'],
  ]) {
    assert.deepEqual(previewTarget(action(kind, value)), { value, wiki: kind === 'wiki' });
  }
});

test('preview link decoding ignores unsupported URL schemes and invalid data', () => {
  assert.equal(previewTarget('file:///private/book.pdf'), null);
  assert.equal(previewTarget(action('url', 'javascript:alert(1)')), null);
  assert.equal(previewTarget('cardify-preview://wiki/_w'), null);
  assert.deepEqual(previewTarget('https://example.com/'), { value: 'https://example.com/', wiki: false });
});
