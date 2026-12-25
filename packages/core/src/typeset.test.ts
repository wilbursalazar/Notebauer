// Ported from the Rust typesetter tests (tauri/src-tauri/src/typeset.rs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildJob, DEFAULT_LAYOUT, drawings, portraitFrom, prepare, previewUrl, takeTheme } from './typeset.ts';

test('converts only complete typst drawing fences', () => {
  const [prepared, graphics] = drawings('# Card\n\n```typst\n#rect(fill: red)\n```\n\n~~~typst\n#circle(fill: blue)\n~~~');
  assert.ok(graphics);
  assert.ok(prepared.includes('<!--raw-typst\n#rect(fill: red)\n-->'));
  assert.ok(prepared.includes('<!--raw-typst\n#circle(fill: blue)\n-->'));
  const literal = '````md\n```typst\nsample\n```\n````\n\n```typst\nunclosed';
  assert.deepEqual(drawings(literal), [literal, false]);
});

test('orientation uses the card override before the preference', () => {
  assert.ok(portraitFrom("---\norientation: 'Portrait'\n---\n# Card", false));
  assert.ok(!portraitFrom('---\norientation: landscape\n---\n# Card', true));
  assert.ok(portraitFrom('# Card\nOrientation is not set.', true));
  assert.ok(!portraitFrom('# Card\norientation: portrait', false));
});

test('prepares note ids and leaves literal wiki links in code', () => {
  const [source, id] = prepare("---\ncard_id: '2/4'\n...\n# Heading\n[[Zettel/Note|Label]] and ==ink==\n`[[literal]]`", 'Research/Note.md', false);
  assert.equal(source, '# Heading\nLabel and <mark>ink</mark>\n`[[literal]]`');
  assert.equal(id, '2/4');
});

test('numbered links keep the heading and render the number outside the link', () => {
  const destination = 'Zettel/02-12-26-0935-Source#Evidence';
  const [source, id] = prepare(`[[${destination}|Evidence]]`, 'Zettel/02-12-26-0945-Notebook.md', true,
    [{ destination, label: 'Evidence', title: 'Source', number: '02-12-26-0935' }]);
  assert.equal(id, '02-12-26-0945');
  assert.equal(source, `[Evidence](${previewUrl('wiki', destination)}) <kn>(02-12-26-0935)</kn>`);
});

test('stages images and preserves literal examples', () => {
  const [source] = prepare('![Local](<path space.png>) ![Missing](bad.png) `![Literal](code.png)`', 'Card.md', false, [],
    location => (location === '<path space.png>' ? 'image-0-0.png' : null));
  assert.equal(source, '![Local](image-0-0.png) *[Missing]* `![Literal](code.png)`');
});

test('encodes preview actions without adding them to printed cards', () => {
  const text = '[[Quick/Café#Heading|Open card]] [PDF](<../Book Notes.pdf#page=2>) `[[example]]`';
  const [preview] = prepare(text, 'Quick/Index.md', true);
  assert.equal(preview, `[Open card](${previewUrl('wiki', 'Quick/Café#Heading')}) [PDF](${previewUrl('url', '../Book Notes.pdf#page=2')}) \`[[example]]\``);
  assert.equal(previewUrl('wiki', 'Quick/Café#Heading'), `cardify-preview://wiki/${Buffer.from('Quick/Café#Heading').toString('base64url')}`);
  const [paper] = prepare(text, 'Quick/Index.md', false);
  assert.equal(paper, 'Open card [PDF](<../Book Notes.pdf#page=2>) `[[example]]`');
});

test('typeset theme only removes the first body tag', () => {
  assert.deepEqual(takeTheme('# Title\n\n`#code`\n\n#memory\n\nEvidence #memory #study'), ['memory', '# Title\n\n`#code`\n\nEvidence #memory #study']);
  assert.deepEqual(takeTheme('Memory #study works'), ['study', 'Memory works']);
  assert.equal(takeTheme('[[Paper#link]]\n`#code`'), null);
});

test('builds a card job with options, ids and the theme header', () => {
  const job = buildJob([{ id: 'Zettel/21 Memory.md', text: "---\ncard_id: '21'\n---\n# Memory\n\n#memory Loci." }],
    { kind: 'card', portrait: false, fontSize: 12 }, true, DEFAULT_LAYOUT, 'LAYOUT', 'PLOT');
  assert.equal(job.files['main.typ'], 'LAYOUT');
  assert.deepEqual(JSON.parse(job.files['ids.json']), [{ id: '21', theme: 'memory', themeRight: false }]);
  assert.match(job.files['layout-options.typ'], /width: 5in, height: 3in, margin: 27pt/);
  assert.match(job.files['layout-options.typ'], /#let graphics = \(:\)/);
  assert.equal(job.files['card-0.md'], '# Memory\n\n Loci.');
  assert.equal(job.gray, false);
});

test('cards print on 3 × 5 or 4 × 6 stock, either way up', () => {
  const page = (cardSize: any, portrait: boolean) => /width: \d+in, height: \d+in/.exec(buildJob([{ id: 'a.md', text: '# A' }],
    { kind: 'card', portrait, fontSize: 9 }, false, { ...DEFAULT_LAYOUT, cardSize }, 'LAYOUT', 'PLOT').files['layout-options.typ'])![0];
  assert.equal(page('4x6', false), 'width: 6in, height: 4in');
  assert.equal(page('4x6', true), 'width: 4in, height: 6in');
  assert.equal(page(undefined, true), 'width: 3in, height: 5in');
  assert.equal(page('a4', false), 'width: 5in, height: 3in');
});

test('a math snippet measures its ink, so a fraction below the line is not cut off; cards keep normal line edges', async () => {
  const snippet = buildJob([{ id: '', text: '$x = (-b) / (2 a)$' }], { kind: 'snippet', fontSize: 16 }, false, DEFAULT_LAYOUT, 'LAYOUT', 'PLOT');
  assert.match(snippet.files['layout-options.typ'], /#let card-snippet = true/);
  const card = buildJob([{ id: 'a.md', text: 'x' }], { kind: 'card', portrait: false, fontSize: 12 }, true, DEFAULT_LAYOUT, 'LAYOUT', 'PLOT');
  assert.match(card.files['layout-options.typ'], /#let card-snippet = false/);
  const layout = (await import('node:fs')).readFileSync(new URL('./typst-layout.typ', import.meta.url), 'utf8');
  assert.match(layout, /#set text\(top-edge: "bounds", bottom-edge: "bounds"\) if card-snippet/);
});

test('table lists retain line breaks, link aliases and compact separators in print', () => {
  const table = '| A | B |\n| - | - |\n| - Study<br>- [[Book\\|Source]] | - [ ] Read<br>- [x] Cite |';
  const [printed] = prepare(table, 'Notes.md', false);
  assert.equal(printed, '| A | B |\n| - | - |\n| • Study<br>• Source | ☐ Read<br>☑ Cite |');
  const [preview] = prepare(table, 'Notes.md', true);
  assert.ok(preview.includes(previewUrl('wiki', 'Book')));
});

test('a dash standing alone in a table cell stays a dash in print', () => {
  const [printed] = prepare('| Book | Pages |\n| --- | --- |\n| Confessions | - |\n| City of God | - 1,000 |', 'Notes.md', false);
  assert.ok(printed.includes('| Confessions | - |'), printed);
  assert.ok(printed.includes('| City of God | • 1,000 |'), 'a dash before text is still a list item');
});

test('table cells are set ragged-right even when the card is justified', async () => {
  const layout = (await import('node:fs')).readFileSync(new URL('./typst-layout.typ', import.meta.url), 'utf8');
  assert.match(layout, /#show table\.cell: set par\(justify: false\)/);
});

test('a flashcard back marker prints as a divider and %% comments are left off', () => {
  const [source] = prepare('Question?\n%% back %%\nAnswer %%hidden note%% here `%%kept%%`.', 'Quick/Card.md', false);
  assert.equal(source, 'Question?\n\n***\n\nAnswer  here `%%kept%%`.');
});

test('passage identifiers stay out of print and preview except in literal examples', () => {
  for (const preview of [false, true]) {
    const [text] = prepare('Quote. ^nb-1234\n\n~~~\nExample ^nb-1234\n~~~', 'Quick/Test.md', preview);
    assert.equal(text, 'Quote.\n\n~~~\nExample ^nb-1234\n~~~');
  }
});

test('preview and print omit a trailing unfinished checkbox but preserve code and completed tasks', () => {
  for (const preview of [true, false]) {
    const render = (text: string) => prepare(text, 'Card.md', preview)[0];
    assert.equal(render('- [ ] Review\n- [ ] \n').trimEnd(), '- [ ] Review');
    assert.equal(render('- [ ] Review\n- [ ] \n- [ ]\n').trimEnd(), '- [ ] Review');
    assert.equal(render('~~~\n- [ ]\n- [ ]'), '~~~\n- [ ]\n- [ ]');
    assert.equal(render('- [x] '), '- [x] ');
    assert.equal(render('~~~\n- [ ] '), '~~~\n- [ ] ');
    assert.equal(render('- [ ] \n- [ ] Next'), '- [ ] \n- [ ] Next');
  }
});
