const assert = require('node:assert/strict');
const { test } = require('node:test');
const { findRuntime, prepareCard, renderTypst, renderVectorPages } = require('./typst-print.cjs');
const { printLinkLookup, printLinkMetadata, orientation, orientationChange } = require('./card-format');

test('writes only the orientation field and keeps the native frontmatter delimiter', () => {
  const text = '---\r\nuid: example\r\n...\r\n# Card\r\n';
  const change = orientationChange(text, 'portrait');
  const next = text.slice(0, change.from) + change.insert + text.slice(change.to);
  assert.equal(next, '---\r\nuid: example\r\norientation: portrait\r\n...\r\n# Card\r\n');
  assert.equal(orientation(next, 'landscape'), 'portrait');
  assert.equal(orientationChange('---\nuid: example\n# Unterminated', 'portrait'), null);
});

test('typesets native titles and numbers after resolved wiki links, outside their actions', () => {
  const lookup = printLinkLookup([
    { id: 'Zettel/One.md', title: 'The first card', cardID: '3/1' },
    { id: 'Zettel/Duplicate.md', title: 'Numbered duplicate', cardID: '9a' },
    { id: 'Quick/Duplicate.md', title: 'Other duplicate', cardID: null },
    { id: 'Research/Debate.md', title: 'Debate', cardID: 'AFF-1' },
  ]);
  const source = '[[One#Notes]] [[Zettel/One|3/1]] [[Duplicate]] [[Zettel/Duplicate.md|Go]] [[Debate]]';
  const links = printLinkMetadata(source, lookup);
  assert.equal(prepareCard(source, '', false, links).markdown, 'The first card#Notes <kn>(3/1)</kn> 3/1 Duplicate Go <kn>(9a)</kn> Debate');
  assert.equal(prepareCard(source, '', false, links, false).markdown, 'The first card#Notes 3/1 Duplicate Go Debate');
  assert.match(prepareCard(source, '', true, links).markdown, /\[Go\]\(cardify-preview:\/\/wiki\/[\w-]+\) <kn>\(9a\)<\/kn>/);
});

test('prepares card IDs, wiki aliases, highlighted text, and fenced Typst without changing source code', () => {
  const source = '---\ncard_id: "1/2"\n---\n# A card\n[[Zettel/Idea|Read it]] and ==important==.\n\n`[[literal]]`\n\n```typst\n#circle(radius: 4pt)\n```';
  const card = prepareCard(source, 'Zettel/1-2-A card.md');
  assert.equal(card.id, '1/2');
  assert.equal(card.graphics, true);
  assert.match(card.markdown, /Read it and <mark>important<\/mark>/);
  assert.match(card.markdown, /`\[\[literal\]\]`/);
  assert.match(card.markdown, /<!--raw-typst\n#circle/);
});

test('puts native preview actions only in the in-app print preview', () => {
  const source = '[[Research/A#Section|source]] and [p. 11](zotero://open-pdf/library/items/X?page=11)';
  const encode = value => Buffer.from(value).toString('base64url');
  assert.equal(prepareCard(source).markdown, 'source and p. 11');
  const expected = `[source](cardify-preview://wiki/${encode('Research/A#Section')}) and [p. 11](cardify-preview://url/${encode('zotero://open-pdf/library/items/X?page=11')})`;
  assert.equal(prepareCard(source, '', true).markdown, expected);
});

test('renders 3×5 cards with the native Typst package set when installed', async t => {
  const runtime = await findRuntime();
  if (!runtime) return t.skip('Native Typst resources are unavailable');
  const id = 'Zettel/21-An idea.md';
  const cards = [{ id, text: '# An idea\n\nUse $x^2$ and a footnote.[^1]\n\n[^1]: A source.' }];
  for (const layout of ['portrait', 'landscape']) {
    const pdf = await renderTypst(cards, layout, runtime, { dotGrid: true });
    assert.match(pdf.toString('ascii', 0, 5), /^%PDF/);
    const dimensions = layout === 'portrait' ? '216 360' : '360 216';
    assert.match(pdf.toString('latin1'), new RegExp(`/MediaBox\\s*\\[0 0 ${dimensions}\\]`));
  }
  const pages = await renderVectorPages([...cards, ...cards], 'landscape', runtime, { fontSize: 8 });
  assert.equal(pages.length, 2);
  for (const page of pages) assert.match(page.toString(), /<svg[^>]+viewBox="0 0 360 216"/);
});
