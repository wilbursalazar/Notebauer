import test from 'node:test';
import assert from 'node:assert/strict';
import { citationEdit, citedWorks } from '../../../workshops/src/researchers-workshop.js';
import { compileBook, targets, refreshReferences } from '../../../workshops/src/writers-workshop.js';
import { recordSession } from './writing-history.js';
import { autoBibliography, bibliographyEdit } from './zotero-citations.js';

test('citation removes only the query, adds a locator and preserves old notes', () => {
  const raw = 'See @Aug here.[^1]\n\n[^1]: note';
  const edit = citationEdit(raw, 4, 8, 'Augustine, *Confessions*, pp. 2–4.');
  const result = edit.changes.reduceRight((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to ?? c.from), raw);
  assert.match(result, /^See \[\^cite-1\] here/);
  assert.equal(edit.caret, result.indexOf(' here'));
  assert.deepEqual(citedWorks(result).manual, ['Augustine, *Confessions*.']);
});

test('bibliography excludes orphan notes, code, prior generated entries and duplicate pages', () => {
  const raw = 'Text[^a][^b]\n\n[^a]: A, *Book*, p. 2.\n[^b]: A, *Book*, p. 9.\n[^c]: Unused, *Book*.\n\n~~~\nSource: Example\n~~~';
  const edit = bibliographyEdit(raw, [], ['Old.']);
  assert.deepEqual(citedWorks(raw.slice(0, edit.from) + edit.insert + raw.slice(edit.to)).manual, ['A, *Book*.']);
});
test('compilation keeps chapter order, strips metadata and scopes footnotes', () => {
  const part = '---\nword_goal: 20\n---\nFirst[^1]\n\n[^1]: One';
  const pages = compileBook([{ id: 'One.md', text: part }, { id: 'Two.md', text: 'Second[^1]\n\n[^1]: Two' }], 'Preface', 'Afterword');
  assert.deepEqual(pages.map(p => p.id), ['Front matter.md','One.md','Two.md','Back matter.md']);
  const book = pages.map(p => p.text).join('\n');
  assert.match(book, /^Preface[\s\S]*First\[\^ch1-1\][\s\S]*Second\[\^ch2-1\][\s\S]*Afterword/);
  assert.ok(!book.includes('word_goal'));
  assert.ok(book.includes('[^ch2-1]: Two'));
});
test('cross references survive renaming, reorder and missing targets', () => {
  const s = '# New\n# Renamed<!--nb-target:abc-->\n## A\n![View](a.png)\n| A |\n| --- |\nSee Chapter 1<!--nb-ref:abc-->';
  assert.deepEqual(targets(s).map(t => t.label), ['Chapter 1','Chapter 2','Section 1','Figure 1','Table 1']);
  assert.equal(refreshReferences(s)[0].insert, 'Chapter 2');
  assert.match(refreshReferences(s.split('\n').pop())[0].insert, /Missing/);
});
test('sessions split after idle time and midnight, with cuts recorded', () => {
  const rows = [];
  for (const [time, delta] of [[0,3],[60000,-1],[1200000,5],[86400000,4]]) recordSession(rows, new Date(2026, 4, 1, 8).getTime()+time, delta);
  assert.deepEqual(rows.map(r => r.words), [2,5,4]);
});

test('background refresh ignores older and hand-edited bibliography sections', () => {
  const block = bibliographyEdit('Draft', [], ['Author.']).insert;
  assert.equal(autoBibliography(block), true);
  assert.equal(autoBibliography(block.replace('Author.', 'My revision')), false);
  assert.equal(autoBibliography(block.replace(/<!-- nb-auto:.* -->\n/, '')), false);
});
test('typed and Zotero sources coexist, ignoring notes without citations', () => {
  const result = citedWorks('See[^1][^2][^3]\n\n[^1]: Source: Lee, Plain Book, p. 2.\n[^2]: [Smith](zotero://select/library/items/ABCD), 9.\n[^3]: See also the next chapter.');
  assert.deepEqual(result.manual, ['Lee, Plain Book.']);
  assert.deepEqual(result.sources, [{ library: 'personal', key: 'ABCD' }]);
});
