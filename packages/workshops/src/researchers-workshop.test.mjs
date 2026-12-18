import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceInfo, sourceSearchTerms, sourceUses, findDuplicateSource, newSourceFrontmatter } from './researchers-workshop.js';

const confessions = '# Augustine — Confessions\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991).\n\n## Notes\n';
const article = '---\ndoi: 10.1017/s0009640700000123\n---\n# Jonathan Draper — The Didache: Its Reception\n\nSource: Jonathan Draper, “The Didache: Its Reception,” *Church History* (2015), https://doi.org/10.1017/S0009640700000123.\n';

test('a source card is read back with its identifiers', () => {
  assert.deepEqual(sourceInfo(confessions, 'Bibliography/Augustine — Confessions.md'), {
    id: 'Bibliography/Augustine — Confessions.md', title: 'Confessions', author: 'Augustine',
    citation: 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford: Oxford University Press, 1991).',
    ids: { doi: '', isbn: '', arxiv: '', url: '' } });
  assert.equal(sourceInfo(article, 'b.md').ids.doi, '10.1017/s0009640700000123');
  assert.deepEqual(sourceSearchTerms(article, 'b.md'), ['The Didache', '10.1017/s0009640700000123']);
});

test('citations are found in Source lines, footnotes and source card links, with their pages', () => {
  const files = [
    { id: 'Research/Rest.md', title: 'Restless heart', raw: '# Restless\n\nOur heart is restless.\n\nSource: Augustine, *Confessions*, p. 3.' },
    { id: 'Research/Rest2.md', title: 'Memory', raw: '# Memory\n\nSource: Augustine, *Confessions*, 201.\nSource card: [[Augustine — Confessions]]' },
    { id: 'Manuscripts/Essay.md', title: 'Essay', manuscript: true, raw: 'Text.[^cite-1] More.[^cite-2]\n\n[^cite-1]: Augustine, *Confessions*, pp. 25–32.\n[^cite-2]: Augustine, *Confessions*, xiv.' },
    { id: 'Research/Other.md', title: 'City', raw: 'Source: Augustine, *City of God*, 4.' },
    { id: 'Research/Wrong author.md', title: 'Wrong', raw: 'Source: Rousseau, *Confessions*, 9.' },
    { id: 'Research/Link only.md', title: 'Link only', links: true, raw: 'See [[Augustine — Confessions]].' },
  ];
  assert.deepEqual(sourceUses(confessions, 'Bibliography/Augustine — Confessions.md', files), {
    cards: [{ id: 'Research/Link only.md', title: 'Link only', pages: [] }, { id: 'Research/Rest2.md', title: 'Memory', pages: ['201'] },
      { id: 'Research/Rest.md', title: 'Restless heart', pages: ['3'] }],
    manuscripts: [{ id: 'Manuscripts/Essay.md', title: 'Essay', count: 2, pages: ['xiv', '25–32'] }],
  });
});

test('a DOI citation matches an article even with a shortened title', () => {
  const files = [{ id: 'r.md', title: 'r', raw: 'Source: Draper, “Reception,” https://doi.org/10.1017/S0009640700000123, 14.' }];
  assert.deepEqual(sourceUses(article, 'Bibliography/a.md', files).cards, [{ id: 'r.md', title: 'r', pages: ['14'] }]);
});

test('a new source that is already in the library is found by identifier or by title and author', () => {
  const sources = [{ id: 'Bibliography/a.md', raw: confessions }, { id: 'Bibliography/b.md', raw: article },
    { id: 'Bibliography/c.md', raw: '---\nisbn: 9780192833727\n---\n# Anything\n\nSource: X, *Y*.' }];
  assert.equal(findDuplicateSource({ title: 'Confessions', author: 'Saint Augustine' }, sources), 'Bibliography/a.md');
  assert.equal(findDuplicateSource({ title: 'Confessions: A New Translation', author: 'Augustine of Hippo' }, sources), 'Bibliography/a.md');
  assert.equal(findDuplicateSource({ title: 'Confessions', author: 'Jean-Jacques Rousseau' }, sources), null);
  assert.equal(findDuplicateSource({ title: 'Something else', doi: '10.1017/S0009640700000123' }, sources), 'Bibliography/b.md');
  assert.equal(findDuplicateSource({ title: 'Different', isbn: '978-0-19-283372-7' }, sources), 'Bibliography/c.md');
  assert.equal(findDuplicateSource({ title: 'The City of God', author: 'Augustine' }, sources), null);
});

test('a new source keeps its identifiers in frontmatter', () => {
  assert.equal(newSourceFrontmatter({ doi: '10.1000/AB', isbn: '0-19-283372-X', arxiv: '2301.01234' }), '---\ndoi: 10.1000/ab\nisbn: 019283372X\narxiv: 2301.01234\n---\n');
  assert.equal(newSourceFrontmatter({ title: 'x' }), '');
});
