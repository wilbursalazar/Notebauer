import assert from 'node:assert/strict';
import test from 'node:test';
import { savedHeaderEdit } from './saved-header.js';

test('the editor takes a header the save added', () => {
  const sent = '# Title\n\nBody';
  const saved = '---\nkaster_filename: automatic\n---\n# Title\n\nBody';
  assert.deepEqual(savedHeaderEdit(sent, saved, sent + ' more'), { from: 0, to: 0, insert: '---\nkaster_filename: automatic\n---\n' });
  const header = '---\ncard_id: "4"\n---\n# T';
  const policy = '---\ncard_id: "4"\nkaster_filename: explicit\n---\n# T';
  assert.deepEqual(savedHeaderEdit(header, policy, header), { from: 0, to: 21, insert: '---\ncard_id: "4"\nkaster_filename: explicit\n---\n' });
});

test('an edited header or a changed body is left alone', () => {
  const saved = '---\nkaster_filename: automatic\n---\n# Title';
  assert.equal(savedHeaderEdit('# Title', '# Title', '# Title'), null);
  assert.equal(savedHeaderEdit('# Title', '# Other', '# Title'), null);
  assert.equal(savedHeaderEdit('# Title', saved, '---\ncolor: red\n---\n# Title'), null);
});
