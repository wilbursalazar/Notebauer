import test from 'node:test';
import assert from 'node:assert/strict';
import { researchProject } from './desk-project.js';

const project = (files, extra) => researchProject({ title: 'T', inBook: false, members: ['Manuscripts/A.md'], sources: ['Bibliography/S.md'], cards: [], boards: [],
  titleOf: id => id.split('/').pop().replace('.md', ''), texts: async ids => Object.fromEntries(ids.filter(id => id in files).map(id => [id, files[id]])), ...extra });

test('one document is divided by its headings, each with the footnotes its own text uses', async () => {
  const { project: made } = await project({ 'Manuscripts/A.md': '# Book\n\nOpening.\n\n## One\n\nA[^1]\n\n## Two\n\nB[^2]\n\n[^1]: First.\n[^2]: Second.\n', 'Bibliography/S.md': '# S' });
  assert.deepEqual(made.chapters.map(chapter => chapter.title), ['One', 'Two']);
  assert.match(made.chapters[0].text, /Opening[\s\S]*\[\^1\]: First\./);
  assert.doesNotMatch(made.chapters[0].text, /Second/);
  assert.match(made.chapters[1].text, /\[\^2\]: Second\./);
  assert.deepEqual(made.sources, [{ id: 'Bibliography/S.md', raw: '# S' }]);
});

test('a manuscript has a chapter for each file, and what is being written comes before what is saved', async () => {
  const { project: made } = await project({ 'Manuscripts/T/A.md': '# A\n\nsaved', 'Manuscripts/T/B.md': '# B\n\nsaved' },
    { inBook: true, members: ['Manuscripts/T/B.md', 'Manuscripts/T/A.md'], live: id => (id.endsWith('A.md') ? 'live' : null) });
  assert.deepEqual(made.chapters.map(({ title, text }) => [title, text]), [['B', '# B\n\nsaved'], ['A', 'live']]);
});
