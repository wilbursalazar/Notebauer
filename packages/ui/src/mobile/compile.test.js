import test from 'node:test';
import assert from 'node:assert/strict';
import { compileParts, looseEnds } from './compile.js';

test('a manuscript is made of its chapters in order, without the ones left out, between its opening and closing pages', async () => {
  const files = { 'M/T/One.md': '# One\n\nFirst[^1].\n\n[^1]: A.\n', 'M/T/Two.md': '# Two\n', 'M/T/Three.md': '# Three\n\nThird[^1].\n\n[^1]: B.\n' };
  const pages = await compileParts({ ids: Object.keys(files), left: new Set(['M/T/Two.md']), front: 'For M.', back: '', read: async id => files[id] });
  assert.deepEqual(pages.map(page => page.id), ['Front matter.md', 'M/T/One.md', 'M/T/Three.md']);
  // Both chapters number their notes from 1: they must stay apart once together.
  assert.notEqual(/\[\^([^\]]+)\]/.exec(pages[1].text)[1], /\[\^([^\]]+)\]/.exec(pages[2].text)[1]);
});

test('a note that leads nowhere is said, not printed', async () => {
  await assert.rejects(compileParts({ ids: ['M/T/One.md'], left: new Set(), front: '', back: '', read: async () => '# One\n\nLost[^9].\n' }), /undefined footnote 9/);
});


test('loose ends say where they are, and links between cards are not among them', () => {
  assert.deepEqual(looseEnds([{ id: 'Manuscripts/T/My One.md', text: '# One\n\nTODO finish [[A card]]\n\nLost[^9].\n' }]),
    ['My One, line 5: undefined footnote 9', 'My One, line 3: TODO']);
});
