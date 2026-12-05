import assert from 'node:assert/strict';
import test from 'node:test';
import { insertResearch, researchLink, savedCitationSources } from './src/mobile/manuscript-insertion.ts';

function apply(text, edit) {
  return [...edit.changes].reverse().reduce((result, { from, insert }) => result.slice(0, from) + insert + result.slice(from), text);
}

test('adds a research passage with fresh footnote numbers and keeps its Markdown code examples', () => {
  const manuscript = '# Chapter\n\nOriginal claim[^2].\n\n[^2]: Earlier source.\n';
  const card = '\uFEFF---\r\nuid: example\r\n...\r\n# Card\r\n\r\nPassage[^original] with `[^original]`.\r\n' +
    '\r\n~~~md\r\n# Example heading\r\n\r\n\r\n[^original]: Example definition.\r\n~~~\r\n' +
    '\r\n## Another heading\r\n\r\nMore[^original].\r\n\r\n[^original]: Research source.\r\n    Continued.\r\n';
  const at = manuscript.indexOf('Original claim');
  const edit = insertResearch(card, 'Research/Card.md', manuscript, at, 'passage');
  const result = apply(manuscript, edit);
  assert.equal(result, '# Chapter\n\nPassage[^3] with `[^original]`.\n\n~~~md\n# Example heading\n\n\n[^original]: Example definition.\n~~~\n\nMore[^3].\n\nOriginal claim[^2].\n\n[^2]: Earlier source.\n[^3]: Research source.\n    Continued.\n');
  assert.ok(result.slice(0, edit.caret).endsWith('More[^3].'));
  assert.equal(insertResearch('# Heading only\n', 'Card.md', manuscript, at, 'passage'), null);
});

test('keeps a selected heading intact and maintains paragraph breaks around a passage', () => {
  const manuscript = '## Evidence\nExisting paragraph.\n';
  const edit = insertResearch('# Card\n\nNew paragraph.', 'Card.md', manuscript, 3, 'passage');
  assert.equal(apply(manuscript, edit), '## Evidence\n\nNew paragraph.\n\nExisting paragraph.\n');
});

test('uses saved Zotero citation text with its original annotation and distinguishes multiple sources', () => {
  const annotation = '[Lee, *Study*](zotero://select/groups/42/items/BOOK), [41–43](zotero://open-pdf/groups/42/items/FILE?page=41&annotation=MARK).';
  const second = '[Second](zotero://select/library/items/SECOND), 19.';
  const card = `# Note\n\nClaim[^first].\n\n~~~md\n[^example]: [Ignore](zotero://select/library/items/EXAMPLE).\n~~~\n\n[^remark]: Commentary.\n[^first]: ${annotation}\n    Further details.\n[^second]: ${second}\n`;
  assert.deepEqual(savedCitationSources(card), [`${annotation}\n    Further details.`, second]);
  const manuscript = '# Chapter\n\nForty-one[^7].\n\n[^7]: An earlier footnote.\n';
  const edit = insertResearch(card, 'Note.md', manuscript, manuscript.indexOf('.'), { citation: savedCitationSources(card)[0] });
  assert.equal(apply(manuscript, edit), `# Chapter\n\nForty-one[^7][^8].\n\n[^7]: An earlier footnote.\n[^8]: ${annotation}\n    Further details.\n`);
});

test('retains a saved web snapshot and restores a legacy Zotero locator', () => {
  const source = '[Article](<https://example.com/article>). [Read web snapshot](/Attachments/Web%20Clips/Article%20%282%29%2Epdf)';
  assert.deepEqual(savedCitationSources(`# Card\n\nClaim[^1].\n\n[^1]: ${source}\n`), [source]);
  const legacy = '---\nzotero: BOOK\nzotero-library: 42\nzotero-pdf: PDF\nzotero-cite: "Lee, *Title*"\n---\n# Card\n\nA claim.\n\nSource: Lee, *Title*, 64–66.\n';
  assert.deepEqual(savedCitationSources(legacy), ['[Lee, *Title*](zotero://select/groups/42/items/BOOK), [64–66](zotero://open-pdf/groups/42/items/PDF?page=64).']);
});

test('inserts a card link or a citation at the end of the manuscript', () => {
  const link = researchLink('Research/Source Card.md');
  assert.equal(link, '[[Research/Source Card]]');
  const manuscript = 'A claim';
  assert.equal(apply(manuscript, insertResearch('', 'Research/Source Card.md', manuscript, manuscript.length, 'link')), `A claim ${link}`);
  const edit = insertResearch('', 'Research/Source Card.md', manuscript, manuscript.length, { citation: link });
  assert.equal(edit.changes.length, 1);
  assert.equal(apply(manuscript, edit), `A claim[^1]\n\n[^1]: ${link}\n`);
  assert.equal(edit.caret, 'A claim[^1]'.length);
});

test('keeps the exact vault filename when a card path needs Markdown escaping', () => {
  assert.equal(researchLink('Research/A #2.md'), '[A #2](/Research/A%20%232.md)');
  assert.equal(researchLink('Research/Cafe\u0301.md'), '[Café](/Research/Cafe%CC%81.md)');
});
