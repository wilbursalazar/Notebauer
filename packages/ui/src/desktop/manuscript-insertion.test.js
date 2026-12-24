import assert from 'node:assert/strict';
import test from 'node:test';
import { insertCitation, manuscriptInsertion, researchCardText, researchSectionInsertion } from './manuscript-insertion.js';
import { bibliographyEdit, formatZoteroCitation, researchCitations } from './zotero-citations.js';

function apply(text, changes) {
  return changes.toReversed().reduce((result, change) =>
    result.slice(0, change.from) + change.insert + result.slice(change.to ?? change.from), text);
}

test('Research shows the complete plain passage and keeps its paragraph breaks', () => {
  const raw = '\uFEFF---\r\nuid: note\r\n...\r\n# Card title\r\n\r\n' +
    '> **First line**[^a].\r\n\r\n\r\n## Detail\r\nMiddle with [[Link]].\r\n\r\n' +
    ('A long paragraph. '.repeat(20)) + '\r\n\r\nFinal line.\r\n\r\n[^a]: A reference.\r\n    Continued.\r\n';
  assert.equal(researchCardText(raw),
    'First line.\n\nMiddle with Link.\n\n' + 'A long paragraph. '.repeat(20).trim() + '\n\nFinal line.');
  assert.equal(researchCardText('# Only a heading\n'), '');
});

test('inserting a research passage preserves its notes without adding outline headings', () => {
  const text = '# Chapter\n\nExisting claim[^2].\n\n[^2]: A source\n';
  const card = '---\nuid: example\n...\n# Research Card\n\nFirst[^note].\n\n## Detail\n\nSecond[^note].\n\n[^note]: Research source\n';
  const at = text.indexOf('Existing claim');
  const { changes, caret } = manuscriptInsertion(card, text, at);
  const result = apply(text, changes);
  assert.equal(result, '# Chapter\n\nFirst[^3].\n\nSecond[^3].\n\nExisting claim[^2].\n\n[^2]: A source\n[^3]: Research source\n');
  assert.ok(result.slice(0, caret).endsWith('Second[^3].'));
});

test('a research card becomes a sibling section with its source and renumbered footnotes', () => {
  const text = '# Part One\n\n## Earlier\n\nClaim[^2].\n\n### Detail\n\nDetail.\n\n# Part Two\n\nOther writing.\n\n[^2]: Old source\n';
  const card = '# Source card\n\nNew claim[^original].\n\n[^original]: New source\n';
  const edit = researchSectionInsertion({ card, text, at: text.indexOf('Detail.'), title: 'Source card', level: 2, source: '[[Research/Source card]]' });
  assert.equal(edit.section.key, 'Source card');
  const result = apply(text, edit.changes);
  assert.match(result, /### Detail\n\nDetail\.\n\n## Source card\n\nNew claim\[\^3\]\.\n\nFrom \[\[Research\/Source card\]\]\n\n# Part Two/);
  assert.ok(result.endsWith('[^2]: Old source\n[^3]: New source\n'));
  assert.ok(result.slice(0, edit.caret).endsWith('## Source card'));
});

test('citing an unfootnoted card adds a single edit at the end with its exact card link', () => {
  const text = '# Chapter\n\nA claim';
  const { changes, caret } = manuscriptInsertion('# Research Card\n\nA fact.', text, text.length, '[[Research/Card]]');
  assert.equal(changes.length, 1);
  const result = apply(text, changes);
  assert.equal(result, '# Chapter\n\nA claim[^1]\n\n[^1]: [[Research/Card]]\n');
  assert.equal(result.slice(0, caret), '# Chapter\n\nA claim[^1]');
});

test('a Zotero citation takes precedence over commentary and retains its exact annotation link', () => {
  const item = 'zotero://select/groups/42/items/BOOK';
  const pdf = 'zotero://open-pdf/groups/42/items/FILE?page=41&annotation=MARK';
  const zotero = `[Lee, *Study*](${item}), [41–43](${pdf}).`;
  const card = `# Research\n\nClaim[^source].\n\n[^note]: Commentary only.\n[^source]: ${zotero}\n    Additional details.\n`;
  const [source] = researchCitations(card);
  assert.equal(source.text, `${zotero}\n    Additional details.`);
  assert.equal(source.key, 'BOOK');
  assert.equal(source.page, '41–43');
  const book = '# Draft\n\nAn earlier claim[^7].\n\n[^7]: Earlier note\n';
  const result = apply(book, insertCitation(book, book.indexOf('.'), source.text).changes);
  assert.ok(result.endsWith(`[^8]: ${zotero}\n    Additional details.\n`));
  assert.match(result, /\[\^7\]\[\^8\]\./);
});

test('a web citation passes its original source and offline snapshot into the exposition', () => {
  const sources = '[Article](<https://example.com/article>). [Read web snapshot](/Attachments/Web%20Clips/Article%20%282%29%2Epdf)';
  const card = `# Article\n\n> Excerpt.[^1]\n\n[^1]: ${sources}\n`;
  const [source] = researchCitations(card);
  const manuscript = '# Chapter\n\nAn argument';
  const result = apply(manuscript, insertCitation(manuscript, manuscript.length, source.text).changes);
  assert.match(result, /An argument\[\^1\]/);
  assert.ok(result.endsWith(`[^1]: ${sources}\n`));
});

test('distinct Zotero sources and locators are available while Markdown code examples are ignored', () => {
  const select = key => `zotero://select/library/items/${key}`;
  const sources = researchCitations(`# Note\n\n~~~md\n[^example]: [Ignore](${select('DEMO')})\n~~~\n\n[^a]: [A](${select('A')}), 4.\n[^b]: [B](${select('B')}), 9.\nSource: [A](${select('A')}), 4.\n[^c]: [A](${select('A')}), 12.\n`);
  assert.deepEqual(sources.map(item => [item.key, item.page]), [['A', '4'], ['B', '9'], ['A', '12']]);
});

test('legacy Zotero metadata and new citations keep item and attachment keys distinct', () => {
  const legacy = '---\nzotero: BOOK\nzotero-library: 42\nzotero-pdf: PDF\nzotero-cite: "Lee, *Title*"\n---\n# Card\n\nA claim.\n\nSource: Lee, *Title*, 64–66.\n';
  const [source] = researchCitations(legacy);
  assert.equal(source.text, '[Lee, *Title*](zotero://select/groups/42/items/BOOK), [64–66](zotero://open-pdf/groups/42/items/PDF?page=64).');
  assert.equal(formatZoteroCitation({ library: 'personal', key: 'BOOK', citation: '<span>(Lee &amp; Doe, 2024)</span>' }, 'ch. 3'),
    '([Lee & Doe, 2024](zotero://select/library/items/BOOK), ch. 3).');
  assert.equal(formatZoteroCitation({ library: 'personal', key: 'BOOK', title: 'Study', attachment: 'PDF' }, 'xii', '18'),
    '[Study](zotero://select/library/items/BOOK), [xii](zotero://open-pdf/library/items/PDF?page=18).');
});

test('refreshing a Zotero bibliography replaces only its generated block', () => {
  const book = '# Draft\n\nA claim[^1].\n\n[^1]: A footnote.\n';
  const first = apply(book, [bibliographyEdit(book, [
    { key: 'Z', library: '17', bib: '<div>Zimmer, <i>Study</i>.</div>' },
    { key: 'A', library: 'personal', bib: '<div>Adams, <i>Notes</i>.</div>' },
  ])]);
  assert.match(first, /# Bibliography\n\n\[Adams, \*Notes\*\.\].*\n\n\[Zimmer, \*Study\*\.\]/);
  const updated = apply(first, [bibliographyEdit(first, [{ key: 'A', library: 'personal', bib: 'Adams, Revised.' }])]);
  assert.equal(updated.match(/# Bibliography/g).length, 1);
  assert.ok(updated.startsWith('# Draft\n\nA claim[^1].\n\n'));
  assert.ok(updated.endsWith('\n\n[^1]: A footnote.\n'));
  assert.match(updated, /\[Adams, Revised\.\]\(zotero:\/\/select\/library\/items\/A\)/);
  assert.doesNotMatch(updated, /Zimmer/);
});

test('inserting a card leaves its filing behind: related cards, tags and headings', () => {
  const zettel = '---\ncard_id: "2/1"\n---\n# Read to weigh\n\nWeighing is slower.\n\n#reading #bacon\n\n## Related cards\n\n' +
    '- [[Zettel/3-Other]] — on the same question\n[[A]], [[B]]\nA last thought typed at the end.\n\nRelated: [[2-Judgment]] — branches from this card.\n';
  assert.equal(apply('', manuscriptInsertion(zettel, '', 0).changes), 'Weighing is slower.\n\nA last thought typed at the end.');
  const idea = '# Attention\n\nI decide first. See [[Quick/Other]].\n\n## Related cards\n\n- [Some books](/Research/Some%20books.md) — develops this card.\n';
  assert.equal(apply('', manuscriptInsertion(idea, '', 0).changes), 'I decide first. See [[Quick/Other]].');
  assert.equal(researchCardText(zettel), 'Weighing is slower.\n\nA last thought typed at the end.');
  assert.equal(manuscriptInsertion('# Only links\n\n## Related cards\n\n- [[A]]\n', '', 0), null);
  assert.equal(apply('', manuscriptInsertion('# Code\n\n```\n#tag\n```\n', '', 0).changes), '```\n#tag\n```');
});

test('a Source line becomes a footnote instead of a line of the exposition', () => {
  const result = apply('', manuscriptInsertion('# Note\n\nA claim.\n\nSource: Lee, *Title*, 4.\n', '', 0).changes);
  assert.equal(result, 'A claim.[^1]\n\n[^1]: Lee, *Title*, 4.\n');
  assert.equal(apply('', manuscriptInsertion('# Note\n\nA claim.\n\nSource: \n', '', 0).changes), 'A claim.');
});
