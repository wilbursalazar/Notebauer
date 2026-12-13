// Ported from Swift's Tests/Zotero (footnote sources and the bibliography) and Tauri's
// bibliography.rs test, where the two agree; Swift wins where they differ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectBibliography, footnoteSources, looksLikeCitation, withoutPage, zoteroIn } from './bibliography.ts';
import { bibliographyCards } from './zotero.ts';

const lim = '[Lim, *How Was the Canon Formed?*](zotero://select/library/items/D9QP9N8Q)';
const limPage = (page: string) => `${lim}, [${page}](zotero://open-pdf/library/items/DWMEC776?page=${page}).`;
const paren = '([Lim, n.d.](zotero://select/groups/123/items/K), 7).';

test('typed citations are sources; card links and notes are not', () => {
  const mixed = `# Septuagint
A.[^1] B.[^2] C.[^3] D.[^4] E.[^5] F.[^6]

[^1]: Tov, Emanuel. “The Septuagint.” In _The Literature of the Jewish People_. 
[^2]: [[The Early Church believed in the Sacraments and Holy Tradition]]
[^3]: Most fundamentally, 
[^4]: G. Archer and G. C. Chirichigno, _Old Testament Quotations in the New Testament: A Complete Survey_, 25-32
[^5]:  Another reason has been the flood of mediocre AI-writing, devoid of spirit and verve (_it’s not just bad_).
[^6]: [Ali Abdaal, *How to Study for Exams*](zotero://select/library/items/BTJ2IRPZ).
[^1]: A duplicate label is ignored.
`;
  const sources = footnoteSources(mixed);
  assert.deepEqual(sources.map(source => source.label), ['1', '4', '6']);
  assert.equal(sources[0].zotero, null);
  assert.ok(sources[0].text.endsWith('People_.'));
  assert.equal(sources[2].zotero?.key, 'BTJ2IRPZ');
  assert.equal(sources[2].zotero?.cite, 'Ali Abdaal, *How to Study for Exams*');
  assert.ok(looksLikeCitation('[Notebauer docs](https://example.com/docs)'));
  assert.ok(!looksLikeCitation('See [[A card]] and *B*'));
  assert.deepEqual(footnoteSources('No footnotes here.'), []);
  assert.deepEqual(footnoteSources('Text[^1] without a definition'), []);
});

test('Zotero footnotes: the item, its PDF, groups and parenthetical citations', () => {
  assert.deepEqual(zoteroIn(limPage('42')), { key: 'D9QP9N8Q', library: 'personal', pdf: 'DWMEC776', cite: 'Lim, *How Was the Canon Formed?*' });
  assert.deepEqual(zoteroIn(paren), { key: 'K', library: '123', pdf: null, cite: '(Lim, n.d.)' });
  assert.deepEqual(zoteroIn('[Doe, \\[Brackets\\]](zotero://select/library/items/B), 9.')?.cite, 'Doe, [Brackets]');
  assert.equal(zoteroIn('[x](https://example.com)'), null);
  // Older cards: a "Source:" line with a Zotero link counts; one inside code doesn't.
  const legacy = footnoteSources(`Source: ${lim}, 42.\n\n\`\`\`\nSource: [Hidden](zotero://select/library/items/HIDE)\n\`\`\`\n`);
  assert.deepEqual(legacy.map(source => source.zotero?.key), ['D9QP9N8Q']);
});

test('the bibliography: one entry per Zotero item or typed citation, with its citing cards', () => {
  const research = `# On the canon\n\n> A quotation.[^1]\n\nMy response.[^2]\n\n[^1]: ${limPage('42')}\n[^2]: ${paren}\n`;
  const bibliography = collectBibliography([
    { id: 'Research/B card.md', title: 'B card', text: research },
    { id: 'Zettel/A card.md', title: 'A card', text: `X[^1] Y[^2]\n\n[^1]: ${limPage('50')}\n[^2]: G. Archer, _Quotations_, 25-32\n` },
    { id: 'Quick/C card.md', title: 'C card', text: 'Z[^7]\n\n[^7]: G. Archer, _Quotations_, p. 40.\n[^8]: [[Just a link]]\n' },
    { id: 'Quick/D.md', title: 'D', text: 'No sources.' },
  ]);
  assert.deepEqual(bibliography.map(entry => entry.text), ['G. Archer, _Quotations_.', 'Lim, *How Was the Canon Formed?*', '(Lim, n.d.)']);
  assert.deepEqual(bibliography[0].cards, ['Zettel/A card.md', 'Quick/C card.md']);
  assert.equal(bibliography[0].zotero, null);
  assert.deepEqual(bibliography[1].cards, ['Zettel/A card.md', 'Research/B card.md']);
  assert.equal(bibliography[1].zotero, 'zotero://select/library/items/D9QP9N8Q');
  assert.equal(bibliography[2].zotero, 'zotero://select/groups/123/items/K');
  assert.equal(withoutPage('Tov, *Septuagint*, xii–xiv.'), 'Tov, *Septuagint*.');
  assert.equal(withoutPage('Smith, *Method*'), 'Smith, *Method*.');
});

test('bibliography cards: five entries a card, headed with their letters', () => {
  const cards = bibliographyCards([1, 2, 3, 4, 5, 6, 7].map(n => `${n < 4 ? 'Adams' : 'Zahn'}, *Book*.`));
  assert.equal(cards.length, 2);
  assert.ok(cards[0].startsWith('# Bibliography A–Z\n\nAdams, *Book*.\n\n'));
  assert.ok(cards[1].startsWith('# Bibliography Z\n'));
  assert.deepEqual(bibliographyCards(['Doe, *A*.']), ['# Bibliography\n\nDoe, *A*.\n']);
  // The heading letter is the sort key's first character, as Swift takes it.
  assert.ok(bibliographyCards(['(Eco 1977)', 'b', 'c', 'd', 'e', 'f'])[0].startsWith('# Bibliography E–E') === false);
});

test('typed Source lines that read as citations are listed, merged with their source card; plain notes are not', () => {
  const entries = collectBibliography([
    { id: 'Bibliography/Augustine — Confessions.md', title: 'Augustine — Confessions', text: '# Augustine — Confessions\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991).\n' },
    { id: 'Research/Late.md', title: 'Late', text: '# Late\n\n> Late have I loved you.\n\nSource: Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991), p. 201.\nSource card: [[Augustine — Confessions]]\n' },
    { id: 'Quick/Note.md', title: 'Note', text: '# Note\n\nSource: a conversation with Fr. John\n' },
  ]);
  assert.deepEqual(entries, [{ text: 'Augustine, *Confessions*, trans. Henry Chadwick (Oxford, 1991).', zotero: null,
    cards: ['Bibliography/Augustine — Confessions.md', 'Research/Late.md'] }]);
});
