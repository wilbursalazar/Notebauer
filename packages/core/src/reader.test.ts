// Ported from reader.rs tests (Tauri), plus Swift's file format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { cardBody, isAttachment, listMedia, makeReaderCard, readNotes, readerCardLinks, updateReader, type ReaderDeps } from './reader.ts';
import { Drafts } from './drafts.ts';
import { Vault } from './vault.ts';

async function fixture(name: string) {
  const root = await mkdtemp(path.join(tmpdir(), `notebauer-ts-${name}-`));
  const vault = new Vault(await nodeFileSystem(root));
  const deps: ReaderDeps = { vault, drafts: new Drafts(vault), search: () => [] };
  return { root, vault, deps };
}

test('a saved web highlight cites the original and the local page', () => {
  const card = cardBody('Attachments/Web Clips/Article.pdf', { id: 'mark', text: 'Evidence.', pageIndex: 2, pageLabel: '3' },
    { author: 'Researcher', title: 'An article', year: '2026', url: 'https://example.com/article' }, 'research', 'Evidence', null);
  assert.ok(card.includes('[*An article*](<https://example.com/article>) (2026)'));
  assert.ok(card.includes('[3](/Attachments/Web%20Clips/Article.pdf#page=3&highlight=mark)'));
});

test('rolls back a new figure when card creation fails', async () => {
  const { root, deps } = await fixture('figure-rollback');
  try {
    await mkdir(path.join(root, 'Attachments'));
    await writeFile(path.join(root, 'Book.pdf'), 'fixture');
    await writeFile(path.join(root, 'Attachments', 'Book p12 figure.png'), 'original');
    const state = { pdfs: { 'Book.pdf': { citation: { author: '', title: 'Book', year: '' },
      highlights: [{ id: 'area', kind: 'area', text: '', pageIndex: 0, pageLabel: '12' }] } } };
    await writeFile(path.join(root, '.kaster-reader.json'), JSON.stringify(state));
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    await assert.rejects(makeReaderCard(deps, 'Book.pdf', 'area', 'zettel', 'invalid parent', png));
    assert.equal(await readFile(path.join(root, 'Attachments', 'Book p12 figure.png'), 'utf8'), 'original');
    assert.deepEqual((await readdir(path.join(root, 'Attachments'))).sort(), ['Book p12 figure.png']);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, '.kaster-reader.json'), 'utf8')), state);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('reuses a renamed highlight card before the index refreshes', async () => {
  const { root, vault, deps } = await fixture('highlight-card');
  try {
    const id = 'Notes.pdf', mark = '5204A1E1-6DBA-4EA4-AD96-49D6A51985DD';
    await writeFile(path.join(root, id), 'fixture');
    await writeFile(path.join(root, '.kaster-reader.json'), JSON.stringify({ pdfs: { [id]: {
      citation: { author: 'Jane Doe', title: 'Notes', year: '2026' },
      highlights: [{ id: mark, kind: 'text', text: 'A para-\ngraph.', pageIndex: 2, pageLabel: 'vii' }] } } }));
    const created = await makeReaderCard(deps, id, mark, 'quick', null, null);
    const moved = 'Quick/Moved passage.md';
    await rename(path.join(root, created.card.id), path.join(root, moved));
    // The index hasn't seen the move: it still offers the old path, so the vault is scanned.
    const linked = await makeReaderCard({ ...deps, search: () => [created.card.id] }, id, mark, null, null, null);
    assert.equal(linked.card.id, moved);
    assert.equal(linked.entry.cards[mark], 'Quick/Moved passage');
    const body = await vault.read(moved);
    assert.ok(body.includes('> A paragraph.[^1]'));
    assert.ok(body.includes(`[vii](/Notes.pdf#page=3&highlight=${mark})`));
    assert.equal((await readdir(path.join(root, 'Quick'))).length, 1);
    assert.deepEqual(await readerCardLinks({ ...deps, search: () => [created.card.id] }, id), { [mark]: moved });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('saves a PDF entry without rewriting other readers and lists highlight counts', async () => {
  const { root, vault } = await fixture('reader');
  try {
    await mkdir(path.join(root, '.hidden'));
    await writeFile(path.join(root, '.hidden', 'Skip.pdf'), 'fixture');
    await writeFile(path.join(root, 'Example.PDF'), 'fixture');
    const other = { highlights: [], cards: { note: 'Quick/Note' }, zettelParent: '21' };
    await writeFile(path.join(root, '.kaster-reader.json'), JSON.stringify({ pdfs: { 'zotero:BOOK': other } }));
    await updateReader(vault.fs, 'Example.PDF', { action: 'citation', citation: { author: 'Author', title: 'Example', year: '2026' } });
    await updateReader(vault.fs, 'Example.PDF', { action: 'add', highlight: {
      id: '5204A1E1-6DBA-4EA4-AD96-49D6A51985DD', kind: 'text', pageIndex: 0, pageLabel: 'i', text: 'Passage',
      rects: [[[12, 20], [60, 8]]], color: '#ffd400', created: '2026-11-28T00:00:00.123Z', note: '' } });
    const media = await listMedia(vault.fs);
    assert.deepEqual(media, [{ path: 'Example.PDF', highlights: 1 }]);
    const { settings, before } = await readNotes(vault.fs);
    assert.deepEqual(settings.pdfs['zotero:BOOK'], other);
    assert.equal(settings.pdfs['Example.PDF'].highlights[0].created, '2026-11-28T00:00:00Z', 'Swift reads dates without fractions');
    assert.ok(before!.startsWith('{\n  "pdfs" : {\n    "Example.PDF" : {\n      "citation" : {'), 'written as Swift writes it');
    await assert.rejects(updateReader(vault.fs, 'Example.PDF', { action: 'edit', id: 'missing', note: '', color: '#ffd400' }), /no longer in this PDF/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('attachments: pictures and recordings anywhere, other files only in Attachments, never notes', () => {
  for (const id of ['Attachments/a.png', 'Deck/map.JPG', 'Deck/word.wav', 'Attachments/data.csv', 'Books/x.epub']) assert.equal(isAttachment(id), true, id);
  for (const id of ['Attachments/note.md', 'Quick/data.csv', 'Quick/a.md']) assert.equal(isAttachment(id), false, id);
});

test('a card from a PDF without a citation cites its title, as Swift does', async () => {
  const { root, vault, deps } = await fixture('reader-uncited');
  try {
    const mark = '6204A1E1-6DBA-4EA4-AD96-49D6A51985DD';
    await mkdir(path.join(root, 'Attachments'));
    await writeFile(path.join(root, 'Attachments', 'Field Notes.pdf'), 'fixture');
    await writeFile(path.join(root, '.kaster-reader.json'), JSON.stringify({ pdfs: { 'Attachments/Field Notes.pdf': {
      highlights: [{ id: mark, kind: 'text', text: 'Observed.', pageIndex: 0, pageLabel: '1', note: 'Mine.' }] } } }));
    const { card } = await makeReaderCard(deps, 'Attachments/Field Notes.pdf', mark, 'research', null, null);
    const text = await vault.read(card.id);
    assert.equal(card.id, 'Research/Observed.md');
    assert.equal(text, `# Observed\n\n## Quotation\n\n> Observed.[^1]\n\n## Response\n\nMine.\n\n[^1]: *Field Notes*, [1](/Attachments/Field%20Notes.pdf#page=1&highlight=${mark}).\n`);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('Add PDFs copies into Attachments and links PDFs already inside', async () => {
  const { copyPdfsIntoVault } = await import('./node/node-fs.ts');
  const base = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-add-pdfs-'));
  try {
    const root = path.join(base, 'vault'), outside = path.join(base, 'outside');
    await mkdir(path.join(root, 'Attachments'), { recursive: true });
    await mkdir(outside);
    await writeFile(path.join(root, 'Attachments', 'Paper.pdf'), 'taken');
    await writeFile(path.join(root, 'Inside.pdf'), 'inside');
    await writeFile(path.join(outside, 'Paper.pdf'), 'new');
    await writeFile(path.join(outside, 'notes.txt'), 'skip');
    const added = await copyPdfsIntoVault(root, [path.join(outside, 'Paper.pdf'), path.join(outside, 'notes.txt'), path.join(root, 'Inside.pdf')]);
    assert.deepEqual(added, ['Attachments/Paper 2.pdf', 'Inside.pdf']);
    await mkdir(path.join(root, 'Project', 'Sources'), { recursive: true });
    assert.deepEqual(await copyPdfsIntoVault(root, [path.join(outside, 'Paper.pdf')], 'Project/Sources'), ['Project/Sources/Paper.pdf']);
    await assert.rejects(copyPdfsIntoVault(root, [path.join(outside, 'Paper.pdf')], '../outside'));
    assert.equal(await readFile(path.join(root, 'Attachments', 'Paper 2.pdf'), 'utf8'), 'new');
    assert.equal(await readFile(path.join(outside, 'Paper.pdf'), 'utf8'), 'new', 'the original stays');
  } finally { await rm(base, { recursive: true, force: true }); }
});

test('a book highlight is placed by CFI and its card links back by chapter (Swift Tests/Book)', async () => {
  const highlight = { id: 'H1', kind: 'text', pageIndex: 1, pageLabel: '“Commentary on Matthew”', text: 'book of the genealogy',
    rects: [], note: 'Matthew opens like Genesis.', cfi: 'epubcfi(/6/4!/4/6,/1:4,/1:25)' };
  const citation = { author: 'Hahn and Mitch', title: 'Ignatius Catholic Study Bible', year: '2018' };
  assert.equal(cardBody('Attachments/Bible.epub', highlight, citation, 'quick', 'book of the genealogy', null),
    '# book of the genealogy\n\n> book of the genealogy[^1]\n\nMatthew opens like Genesis.\n\n[^1]: Hahn and Mitch, *Ignatius Catholic Study Bible* (2018), [“Commentary on Matthew”](/Attachments/Bible.epub#chapter=2&highlight=H1).\n');
  assert.ok(cardBody('Attachments/Bible.epub', highlight, citation, 'research', 'x', null).includes('## Response\n\nMatthew opens like Genesis.\n\n[^1]:'));
  assert.ok(!cardBody('Attachments/Bible.epub', { ...highlight, note: '  ' }, citation, 'quick', 'x', null).includes('  \n'), 'a blank note adds nothing');

  const { root, deps } = await fixture('book-highlight');
  try {
    await mkdir(path.join(root, 'Attachments'));
    await writeFile(path.join(root, 'Attachments', 'Bible.epub'), 'PK');
    await writeFile(path.join(root, 'Attachments', 'Lim.pdf'), '%PDF');
    const id = '9B1DEB4D-3B7D-4BAD-9BDD-2B0D7B3DCB6D';
    const mark = { ...highlight, id, color: '#ffd400', created: '2026-12-06T10:00:00Z' };
    await assert.rejects(updateReader(deps.vault.fs, 'Attachments/Bible.epub', { action: 'add', highlight: { ...mark, cfi: undefined } as any }), /Select text in the book/);
    await assert.rejects(updateReader(deps.vault.fs, 'Attachments/Bible.epub', { action: 'add', highlight: { ...mark, rects: [[[0, 0], [10, 10]]] } as any }));
    const entry = await updateReader(deps.vault.fs, 'Attachments/Bible.epub', { action: 'add', highlight: mark as any });
    assert.equal(entry.highlights[0].cfi, 'epubcfi(/6/4!/4/6,/1:4,/1:25)');
    assert.match(await readFile(path.join(root, '.kaster-reader.json'), 'utf8'), /"cfi" : "epubcfi\(\\\/6\\\/4!\\\/4\\\/6,\\\/1:4,\\\/1:25\)"/);
    assert.deepEqual((await listMedia(deps.vault.fs)).map(item => item.path).sort(), ['Attachments/Bible.epub', 'Attachments/Lim.pdf']);
    const { card } = await makeReaderCard(deps, 'Attachments/Bible.epub', id, 'quick', null, null);
    assert.match(await readFile(path.join(root, card.id), 'utf8'), /\(\/Attachments\/Bible\.epub#chapter=2&highlight=9B1DEB4D/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a card from a Zotero highlight cites Zotero and is remembered under zotero:<attachment> (Swift)', async () => {
  const { makeZoteroReaderCard, zoteroCardLinks } = await import('./reader.ts');
  const { zoteroHighlightFootnote } = await import('./zotero-annotations.ts');
  const { root, deps } = await fixture('zotero-card');
  try {
    const source = { key: 'ITEM1234', library: 'personal', attachment: 'ATT56789', cite: 'Lim, *The Notecard System*', title: 'The Notecard System' };
    const mark = { id: 'ANNO0001', kind: 'text' as const, pageIndex: 47, pageLabel: '42', text: 'Cards are kept in boxes by project.',
      rects: [[[72, 500], [400, 12]]] as [[number, number], [number, number]][], color: '#ffd400', created: '', note: 'Mine.' };
    const { card } = await makeZoteroReaderCard(deps, source, mark, zoteroHighlightFootnote(source, mark), 'quick', null, null);
    const text = await readFile(path.join(root, card.id), 'utf8');
    assert.equal(text, '# Cards are kept in boxes by project\n\n> Cards are kept in boxes by project.[^1]\n\nMine.\n\n[^1]: [Lim, *The Notecard System*](zotero://select/library/items/ITEM1234), [42](zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=42).\n');
    const notes = JSON.parse(await readFile(path.join(root, '.kaster-reader.json'), 'utf8'));
    assert.deepEqual(notes.pdfs['zotero:ATT56789'].cards, { ANNO0001: card.id.replace(/\.md$/, '') });
    // The same highlight again opens the card made before; a renamed card is still found by its link.
    assert.equal((await makeZoteroReaderCard(deps, source, mark, '', null, null, null)).card.id, card.id);
    await rename(path.join(root, card.id), path.join(root, 'Quick', 'Renamed.md'));
    assert.deepEqual(await zoteroCardLinks({ ...deps, search: () => ['Quick/Renamed.md'] }, 'ATT56789', ['ANNO0001']), { ANNO0001: 'Quick/Renamed.md' });
  } finally { await rm(root, { recursive: true, force: true }); }
});
