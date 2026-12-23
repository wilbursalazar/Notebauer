import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedCard, takeShared } from './shared-clips.js';

const page = { title: 'Zettelkasten', source: 'https://example.com/z', author: 'N. Luhmann', text: 'A partner in thought.', selection: true };
test('a passage from a page is a Research card that quotes it and names its source', () => {
  const { kind, text } = sharedCard(JSON.stringify(page));
  assert.equal(kind, 'research');
  assert.match(text, /^# Zettelkasten\n\n> A partner in thought\.\[\^1\]\n\n\[\^1\]: N\. Luhmann, \[Zettelkasten\]\(<https:\/\/example\.com\/z>\)/);
});
test('an address alone keeps its title and link; words alone are a Quick card; nothing makes nothing', () => {
  assert.match(sharedCard(JSON.stringify({ title: '', source: 'https://example.com/z', text: '' }) ).text, /example\.com/);
  assert.deepEqual(sharedCard(JSON.stringify({ title: '', source: '', text: 'Milk and bread' })), { kind: 'quick', text: '# Milk and bread\n\n' });
  assert.equal(sharedCard(JSON.stringify({ title: '', source: '', text: ' ' })), null);
});
test('a clip stays until its card is saved', async () => {
  const removed = [], bridge = { sharedClips: async () => ['1', '2'].map(id => ({ id, clip: JSON.stringify(page) })), removeShared: async id => { removed.push(id); } };
  let count = 0;
  await assert.rejects(takeShared({ bridge, create: async () => { if (++count === 2) throw new Error('No room'); return { card: { title: 'Zettelkasten' } }; } }));
  assert.deepEqual(removed, ['1']);
});
