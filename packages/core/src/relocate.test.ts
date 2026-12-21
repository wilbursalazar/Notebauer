// Ported from tauri/vault-core relocate.rs, order.rs and src-tauri library.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Drafts } from './drafts.ts';
import { followMoves, Relocator, retitledFilename, setOrder, setTitle, type Moved } from './relocate.ts';
import { Vault } from './vault.ts';

async function fixture(files: Record<string, string>, run: (r: Relocator, root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-relocate-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    await mkdir(path.join(root, 'Empty'), { recursive: true });
    await run(new Relocator(new Vault(await nodeFileSystem(root))), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const read = (root: string, file: string) => readFileSync(path.join(root, file), 'utf8');
const fail = async () => { throw new Error('Boards changed on disk.'); };

test('titles follow swift', () => {
  assert.equal(setTitle('New', '# Old\n\nBody'), '# New\n\nBody');
  assert.equal(setTitle('New', '---\nx: 1\n---\nBody'), '---\nx: 1\n---\n# New\n\nBody');
  assert.equal(setTitle('New', 'Body only'), '# New\n\nBody only');
  assert.equal(setTitle('New', '---\nunterminated'), '---\nunterminated');
  assert.equal(setTitle('Two\nlines', '# A'), '# Two lines');
  assert.equal(retitledFilename('Quick/Old.md', '# Old', 'New: idea'), 'New idea.md');
  assert.equal(retitledFilename('Research/20240101-note.md', '# x', 'Fresh'), '20240101-Fresh.md');
  assert.equal(retitledFilename('Zettel/21-1 Linking.md', '---\ncard_id: "21/1"\n---\n# Linking', 'Joins'), '21-1-Joins.md');
  assert.equal(retitledFilename('Quick/21 Memory.md', '# Memory', 'Recall'), '21 Recall.md');
});

test('organizes expositions inside exposition without retitling the text', () => {
  const first = 'Manuscripts/Original.md';
  const text = '# A chapter heading\n\nWriting.\n';
  return fixture({ [first]: text, 'Quick/Card.md': '[[Manuscripts/Original]]' }, async (r, root) => {
    const drafts = new Drafts(r.vault);
    const folder = await drafts.createManuscriptFolder('Manuscripts', 'Book');
    assert.equal((await drafts.createCard('manuscript', '# Another chapter\n', folder)).card.id, 'Manuscripts/Book/Another chapter.md');
    const shelf = 'Manuscripts';
    assert.equal(await r.saveManuscriptOrder(shelf, ['Original.md', 'Book'], null), 'Original.md\nBook\n');
    await assert.rejects(r.saveManuscriptOrder(shelf, ['Book', 'Original.md'], null));
    const renamed = (await r.relocate({ kind: 'renameCard', id: first, title: 'Working draft 📘' })).moved[0].to;
    assert.equal(await r.manuscriptOrder(shelf), 'Working draft 📘.md\nBook\n');
    assert.equal(read(root, renamed), text);
    const moved = (await r.relocate({ kind: 'moveCard', id: renamed, folder })).moved[0].to;
    assert.equal(read(root, moved), text);
    assert.equal(read(root, 'Quick/Card.md'), '[[Manuscripts/Book/Working draft 📘]]');
  });
});

test('renaming a nested chapter preserves its position across equivalent accent spellings', () => {
  const folder = 'Manuscripts/Book/Part';
  const id = folder + '/Café.md';
  return fixture({ [id]: '# Original', [folder + '/.kaster-order']: 'Cafe\u0301.md\nAlpha.md\n' }, async r => {
    await r.relocate({ kind: 'renameCard', id, title: 'Zulu' });
    assert.equal(await r.manuscriptOrder(folder), 'Zulu.md\nAlpha.md\n');
  });
});

test('a chapter renamed to a departed sibling keeps its own place after reopening', () => {
  const folder = 'Manuscripts/Book';
  const files = Object.fromEntries(['First', 'Second', 'Third'].map(name => [folder + '/' + name + '.md', '# ' + name]));
  return fixture(files, async (r, root) => {
    await r.saveManuscriptOrder(folder, ['First.md', 'Second.md', 'Third.md'], null);
    await r.relocate({ kind: 'moveCard', id: folder + '/First.md', folder: 'Manuscripts' });
    await r.relocate({ kind: 'renameCard', id: folder + '/Third.md', title: 'First' });
    const reopened = new Relocator(new Vault(await nodeFileSystem(root)));
    assert.equal(await reopened.manuscriptOrder(folder), 'Second.md\nFirst.md\n');
    assert.equal(read(root, folder + '/First.md'), '# Third');
    assert.equal(read(root, 'Manuscripts/First.md'), '# First');
  });
});

test('exposition relocation rolls back when associated metadata cannot commit', () => {
  const original = 'Manuscripts/Original.md';
  const link = '[[Manuscripts/Original]]';
  return fixture({ [original]: '# Chapter', 'Quick/Link.md': link, 'Manuscripts/.kaster-order': 'Original.md\n' }, async (r, root) => {
    await assert.rejects(r.relocate({ kind: 'renameCard', id: original, title: 'Renamed' }, {}, false, null, async moves => {
      assert.equal(moves[0].to, 'Manuscripts/Renamed.md');
      throw new Error('Boards changed on disk.');
    }));
    assert.equal(await r.manuscriptOrder('Manuscripts'), 'Original.md\n');
    assert.equal(read(root, original), '# Chapter');
    assert.equal(read(root, 'Quick/Link.md'), link);
    assert.ok(!existsSync(path.join(root, 'Manuscripts/Renamed.md')));
  });
});

test('moves a chapter between folders at the requested position', () => {
  const source = 'Manuscripts/Source/New.md';
  const folder = 'Manuscripts/Book';
  const destination = 'Manuscripts/Book/New.md';
  const text = '# Chapter\n\nA citation.[^1]\n\n[^1]: Source.\n';
  return fixture({
    [source]: text, 'Manuscripts/Book/Opening.md': '# Opening', 'Manuscripts/Book/Final.md': '# Final',
    'Quick/Link.md': '[[Manuscripts/Source/New#Chapter]]',
  }, async (r, root) => {
    const request = { kind: 'moveManuscripts' as const, ids: [source], folder, entries: ['Opening.md', 'New.md', 'Final.md'], expectedOrder: null };
    const dry = await r.relocate(request, {}, true);
    assert.equal(await r.manuscriptOrder(folder), null);
    const result = await r.relocate(request, {}, false, dry.affected);
    assert.equal(result.moved[0].to, destination);
    assert.equal(await r.manuscriptOrder(folder), 'Opening.md\nNew.md\nFinal.md\n');
    assert.equal(read(root, destination), text);
    assert.equal(read(root, 'Quick/Link.md'), '[[Manuscripts/Book/New#Chapter]]');
    assert.ok(!existsSync(path.join(root, source)));
    const empty = await new Drafts(r.vault).createManuscriptFolder('Manuscripts', 'Empty');
    const placed = await r.relocate({ kind: 'moveManuscripts', ids: [destination], folder: empty, entries: ['New.md'] });
    assert.equal(read(root, placed.moved[0].to), text);
    assert.equal(await r.manuscriptOrder(empty), 'New.md\n');
  });
});

test('chapter placement preserves the destination order on conflict or rollback', () => {
  const source = 'Manuscripts/Source/Chapter.md';
  const folder = 'Manuscripts/Book';
  const destination = 'Manuscripts/Book/Chapter.md';
  return fixture({ [source]: '# Chapter', 'Manuscripts/Book/Final.md': '# Final', 'Quick/Link.md': '[[Manuscripts/Source/Chapter]]' }, async (r, root) => {
    const request = (expectedOrder: string | null) => ({ kind: 'moveManuscripts' as const, ids: [source], folder, entries: ['Chapter.md', 'Final.md'], expectedOrder });
    const failAfterOrder = async () => {
      assert.equal(await r.manuscriptOrder(folder), 'Chapter.md\nFinal.md\n');
      throw new Error('Boards changed on disk.');
    };
    await assert.rejects(r.relocate(request(null), {}, false, null, failAfterOrder));
    assert.equal(await r.manuscriptOrder(folder), null);
    writeFileSync(path.join(root, folder, '.kaster-order'), 'Final.md\n');
    await assert.rejects(r.relocate(request(null)), /exposition order changed/);
    await assert.rejects(r.relocate(request('Final.md\n'), {}, false, null, failAfterOrder));
    assert.equal(await r.manuscriptOrder(folder), 'Final.md\n');
    assert.equal(read(root, source), '# Chapter');
    assert.equal(read(root, 'Quick/Link.md'), '[[Manuscripts/Source/Chapter]]');
    assert.ok(!existsSync(path.join(root, destination)));
    writeFileSync(path.join(root, destination), '# Existing chapter');
    await assert.rejects(r.relocate(request('Final.md\n')));
    assert.equal(read(root, destination), '# Existing chapter');
    assert.equal(read(root, source), '# Chapter');
    assert.equal(await r.manuscriptOrder(folder), 'Final.md\n');
  });
});

test('converts a selection as one change and can move it back to cards', () => {
  const chapter = '---\r\nuid: chapter-1\r\ncolor: blue\r\n---\r\n# Opening chapter\r\n\r\nA paragraph.[^1]\r\n\r\n[^1]: A citation.\r\n';
  const note = '# Another chapter\n';
  const link = '[[Research/Draft#Opening chapter|Read the opening]]';
  const [first, second, reference] = ['Research/Draft.md', 'Quick/Notes.md', 'Quick/Reference.md'];
  return fixture({ [first]: chapter, [second]: note, [reference]: link, 'Quick/Draft.md': 'Untouched' }, async (r, root) => {
    const shelf = 'Manuscripts';
    await assert.rejects(r.relocate({ kind: 'moveCards', ids: [first, 'Quick/Draft.md'], folder: shelf }));
    assert.ok(!existsSync(path.join(root, 'Workspaces')));
    const request = { kind: 'moveCards' as const, ids: [first, second], folder: shelf };
    const plan = await r.relocate(request, {}, true);
    assert.deepEqual(plan.affected, [second, reference, first]);
    await assert.rejects(r.relocate(request, {}, false, plan.affected, fail));
    assert.ok(!existsSync(path.join(root, 'Workspaces')));
    assert.equal(read(root, reference), link);
    assert.equal(read(root, first), chapter);
    const converted = await r.relocate(request, {}, false, plan.affected);
    const manuscript = 'Manuscripts/Draft.md';
    assert.equal(converted.moved[0].to, manuscript);
    assert.ok(converted.cards.find(card => card.id === manuscript)!.manuscript);
    assert.equal(read(root, manuscript), chapter);
    assert.equal(read(root, 'Manuscripts/Notes.md'), note);
    assert.equal(read(root, reference), '[[Manuscripts/Draft#Opening chapter|Read the opening]]');
    const restored = await r.relocate({ kind: 'moveCard', id: manuscript, folder: 'Research' });
    assert.ok(!restored.cards.find(card => card.id === first)!.manuscript);
    assert.equal(read(root, first), chapter);
    assert.equal(read(root, reference), link);
  });
});

test('promotion plans and moves a branch with its links', () => {
  const original = '---\r\nuid: stable01\r\ncolor: red\r\n---\r\n# Naïve 🖋\r\n\r\nBody.\r\n';
  return fixture({
    'Quick/Notes.md': original, 'Zettel/21-Learning.md': '---\ncard_id: "21"\n---\n# Learning',
    'Zettel/21-1-Existing.md': '---\ncard_id: "21/1"\n---\n# Existing', 'Links.md': '# Links\n\n[[Quick/Notes#Naïve|See note]]',
  }, async (r, root) => {
    const request = { kind: 'changeCardType' as const, id: 'Quick/Notes.md', cardType: 'zettel', parent: '21', confirmedDestination: null as string | null };
    const preview = await r.relocate(request, {}, true);
    const to = 'Zettel/21-2-Naïve 🖋.md';
    assert.equal(preview.moved[0].to, to);
    assert.equal(read(root, 'Quick/Notes.md'), original);
    const result = await r.relocate({ ...request, confirmedDestination: to }, { 'Quick/Notes.md': original }, false, preview.affected);
    assert.deepEqual(result.moved, preview.moved);
    assert.ok(!existsSync(path.join(root, 'Quick/Notes.md')));
    const updated = read(root, to);
    assert.ok(updated.includes('uid: stable01\r\ncolor: red\r\ncard_id: "21/2"\r\n'));
    assert.ok(updated.endsWith('Body.\r\n\r\n## Related cards\r\n'));
    assert.ok(read(root, 'Links.md').includes('[[Zettel/21-2-Naïve 🖋#Naïve|See note]]'));
  });
});

test('type change preserves existing sections and rejects a changed destination', () => {
  const original = '---\ncolor: blue\n---\n# Notes\n\n## response\n\nA response.\n';
  return fixture({ 'Quick/Notes.md': original }, async (r, root) => {
    const request = { kind: 'changeCardType' as const, id: 'Quick/Notes.md', cardType: 'research', confirmedDestination: 'Research/Notes.md' };
    mkdirSync(path.join(root, 'Research'));
    writeFileSync(path.join(root, 'Research/Notes.md'), "# Someone else's card");
    await assert.rejects(r.relocate(request));
    assert.equal(read(root, 'Quick/Notes.md'), original);
    rmSync(path.join(root, 'Research'), { recursive: true });
    await r.relocate(request);
    const text = read(root, 'Research/Notes.md');
    assert.ok(text.includes('\nuid: '));
    assert.ok(text.includes('## response\n\nA response.\n\n## Quotation\n\n> \n'));
    assert.ok(!text.includes('## Response'));
  });
});

test('rename card updates heading, filename and links', () => fixture({
  'Quick/Old.md': '# Old\n\nSee [[Other]].',
  'Quick/Other.md': '# Other\n\n[[Old]], [[Old#Part|label]], `[[Old]]`, [[Quick/Old]]',
  'Quick/Taken.md': '# Taken',
}, async (r, root) => {
  const result = await r.relocate({ kind: 'renameCard', id: 'Quick/Old.md', title: 'Taken' });
  assert.deepEqual(result.moved, [{ from: 'Quick/Old.md', to: 'Quick/Taken 2.md' }]);
  assert.ok(read(root, 'Quick/Taken 2.md').startsWith('---\nkaster_filename: explicit\n---\n# Taken\n'));
  assert.equal(read(root, 'Quick/Other.md'), '# Other\n\n[[Taken 2]], [[Taken 2#Part|label]], `[[Old]]`, [[Quick/Taken 2]]');
  assert.ok(!existsSync(path.join(root, 'Quick/Old.md')));
  assert.deepEqual(result.updated.map(entry => entry.id), ['Quick/Other.md', 'Quick/Taken 2.md']);
}));

test('a case-only rename of the same card is allowed', () => fixture({ 'Quick/memo.md': '# memo' }, async (r, root) => {
  const result = await r.relocate({ kind: 'renameCard', id: 'Quick/memo.md', title: 'Memo' });
  assert.equal(result.moved[0].to, 'Quick/Memo.md');
  assert.ok(read(root, 'Quick/Memo.md').includes('# Memo'));
}));

test('move card keeps bare links and rewrites paths', () => fixture({ 'Quick/Solo.md': '# Solo', 'Topics/Ref.md': '[[Solo]] and [[Quick/Solo|s]]' }, async (r, root) => {
  const result = await r.relocate({ kind: 'moveCard', id: 'Quick/Solo.md', folder: 'Topics' });
  assert.equal(result.moved[0].to, 'Topics/Solo.md');
  assert.equal(read(root, 'Topics/Ref.md'), '[[Solo]] and [[Topics/Solo|s]]');
  assert.ok(result.cards.some(card => card.id === 'Topics/Solo.md'));
  await assert.rejects(r.relocate({ kind: 'moveCard', id: 'Topics/Solo.md', folder: 'Missing' }));
}));

test('collecting research in an untyped folder preserves type and tags', () => fixture({
  'Research/Source.md': '---\ncolor: blue\n---\n# Source\n\n#history', 'Exposition/Other.md': '# Other',
}, async r => {
  const result = await r.relocate({ kind: 'moveCard', id: 'Research/Source.md', folder: 'Exposition' });
  const card = result.cards.find(item => item.id === 'Exposition/Source.md')!;
  assert.equal(card.kind, 'research');
  assert.deepEqual(card.tags, ['history']);
  assert.equal(card.color, 'blue');
}));

test('ambiguous bare links are left alone', () => fixture({ 'Quick/Note.md': '# Note', 'Research/Note.md': '# Note', 'Ref.md': '[[Note]] [[Research/Note]]' }, async (r, root) => {
  await r.relocate({ kind: 'renameCard', id: 'Research/Note.md', title: 'Memo' });
  assert.equal(read(root, 'Ref.md'), '[[Note]] [[Research/Memo]]');
}));

test('folder rename moves cards and path links', () => fixture({
  'Topics/Logic/Modal.md': '# Modal\n[[Topics/Logic/Syllogism#Form]]', 'Topics/Logic/Syllogism.md': '# Syllogism',
  'Ref.md': '[[Topics/Logic/Modal|m]] [[Syllogism]]',
}, async (r, root) => {
  const result = await r.relocate({ kind: 'renameFolder', path: 'Topics/Logic', name: 'Reasoning' });
  assert.deepEqual(result.folder, { from: 'Topics/Logic', to: 'Topics/Reasoning' });
  assert.equal(result.moved.length, 2);
  assert.equal(read(root, 'Ref.md'), '[[Topics/Reasoning/Modal|m]] [[Syllogism]]');
  assert.equal(read(root, 'Topics/Reasoning/Modal.md'), '# Modal\n[[Topics/Reasoning/Syllogism#Form]]');
  assert.ok(!existsSync(path.join(root, 'Topics/Logic')));
  await assert.rejects(r.relocate({ kind: 'moveFolder', path: 'Topics', into: 'Topics/Reasoning' }));
  assert.equal((await r.relocate({ kind: 'moveFolder', path: 'Topics/Reasoning', into: 'Empty' })).folder!.to, 'Empty/Reasoning');
}));

test('stale files stop the change', () => fixture({ 'Quick/Old.md': '# Old', 'Ref.md': '[[Old]]' }, async (r, root) => {
  await assert.rejects(r.relocate({ kind: 'renameCard', id: 'Quick/Old.md', title: 'New' }, { 'Ref.md': 'an older text' }), /Ref.md changed on disk/);
  assert.ok(existsSync(path.join(root, 'Quick/Old.md')));
  assert.equal(read(root, 'Ref.md'), '[[Old]]');
  await assert.rejects(r.relocate({ kind: 'moveCard', id: 'Quick/Old.md', folder: '' }, { 'Quick/Old.md': '# Different' }));
}));

test('dry run lists affected files without writing', () => fixture({ 'Quick/Old.md': '# Old', 'Ref.md': '[[Old]]', 'Plain.md': 'nothing' }, async (r, root) => {
  const request = { kind: 'renameCard' as const, id: 'Quick/Old.md', title: 'New' };
  const result = await r.relocate(request, {}, true);
  assert.deepEqual(result.affected, ['Quick/Old.md', 'Ref.md']);
  assert.equal(result.moved[0].to, 'Quick/New.md');
  assert.ok(existsSync(path.join(root, 'Quick/Old.md')));
  writeFileSync(path.join(root, 'Plain.md'), '[[Old]]');
  await assert.rejects(r.relocate(request, {}, false, result.affected));
  assert.ok(existsSync(path.join(root, 'Quick/Old.md')));
  assert.equal(read(root, 'Ref.md'), '[[Old]]');
}));

test('trash checks the saved text', () => fixture({ 'Quick/Old.md': '# Old' }, async r => {
  await assert.rejects(r.trash('Quick/Old.md', '# Edited'), /changed on disk/);
  await assert.rejects(r.trash('../outside.md'));
  await assert.rejects(r.trash('Quick/Gone.md'));
}));

test('a failed move restores rewritten links', () => fixture({ 'Quick/Old.md': '# Old', 'Ref.md': '[[Quick/Old]]' }, async (r, root) => {
  // Something takes the destination after planning, while the links are being rewritten.
  const vaultFs = r.vault.fs as { writeText: typeof r.vault.fs.writeText };
  const original = vaultFs.writeText;
  vaultFs.writeText = async (...args) => { await original(...args); writeFileSync(path.join(root, 'Empty/Old.md'), '# Squatter'); };
  await assert.rejects(r.relocate({ kind: 'moveCard', id: 'Quick/Old.md', folder: 'Empty' }), /already exists/);
  vaultFs.writeText = original;
  assert.equal(read(root, 'Ref.md'), '[[Quick/Old]]');
  assert.equal(read(root, 'Quick/Old.md'), '# Old');
  assert.equal(read(root, 'Empty/Old.md'), '# Squatter');
}));

test('sets order like swift', () => {
  assert.equal(setOrder('# A', '10'), '---\norder: 10\n---\n# A');
  assert.equal(setOrder('---\ntitle: x\n---\n# A', '20'), '---\ntitle: x\norder: 20\n---\n# A');
  assert.equal(setOrder('---\norder: 5\n---\n', '30'), '---\norder: 30\n---\n');
  assert.equal(setOrder('---\norder: 30\n---\n', '30'), null);
  assert.equal(setOrder('---\r\nx: 1\r\n---\r\nA', '10'), '---\r\nx: 1\r\norder: 10\r\n---\r\nA');
  assert.throws(() => setOrder('---\nunterminated', '10'));
});

test('saves a dragged order all or nothing', () => fixture({ 'Quick/A.md': '# A', 'Quick/B.md': '---\norder: 10\n---\n# B', 'Quick/C.md': '# C' }, async (r, root) => {
  const ids = ['Quick/B.md', 'Quick/C.md', 'Quick/A.md'];
  const { updated, cards } = await r.saveManualOrder(ids);
  assert.deepEqual(updated.map(entry => entry.id), ['Quick/C.md', 'Quick/A.md']);
  assert.deepEqual(cards.map(card => card.order), [20, 30]);
  await assert.rejects(r.saveManualOrder([...ids].reverse(), { 'Quick/A.md': '# stale' }));
  assert.equal(read(root, 'Quick/A.md'), '---\norder: 30\n---\n# A');
}));

test('boards follow card and folder moves like swift', () => {
  const boards: Array<Record<string, any>> = [
    { id: 'A', name: 'Topics/Logic', sourceFolder: 'Topics/Logic', pins: [{ path: 'Topics/Logic/Modal', position: [0, 0] }, { path: 'Quick/Other', uid: 'U' }] },
    { id: 'B', name: 'Loose', pins: [{ path: 'Quick/Old' }], extra: { kept: true } },
    { id: 'C', name: 'Topics/Logic/Deep', sourceFolder: 'Topics/Logic/Deep', pins: [] },
    { id: 'D', manuscript: 'Manuscripts/Old.md', piles: [{ id: 'section' }] },
  ];
  const moved: Moved[] = [
    { from: 'Topics/Logic/Modal.md', to: 'Topics/Reasoning/Modal.md' },
    { from: 'Quick/Old.md', to: 'Quick/New.md' },
    { from: 'Manuscripts/Old.md', to: 'Manuscripts/New.md' },
  ];
  assert.ok(followMoves(boards, moved, { from: 'Topics/Logic', to: 'Topics/Reasoning' }));
  assert.equal(boards[0].sourceFolder, 'Topics/Reasoning');
  assert.equal(boards[0].name, 'Topics/Reasoning');
  assert.equal(boards[0].pins[0].path, 'Topics/Reasoning/Modal');
  assert.equal(boards[0].pins[1].path, 'Quick/Other');
  assert.equal(boards[1].pins[0].path, 'Quick/New');
  assert.equal(boards[1].extra.kept, true);
  assert.equal(boards[2].sourceFolder, 'Topics/Reasoning/Deep');
  assert.equal(boards[3].manuscript, 'Manuscripts/New.md');
  assert.ok(!followMoves(boards, [], null));
});

test('the board file follows a move', () => fixture({ 'Quick/Old.md': '# Old', '.kaster-boards.json': '[{"id":"B","name":"x","pins":[{"path":"Quick/Old"}]}]' }, async (r, root) => {
  const result = await r.relocate({ kind: 'renameCard', id: 'Quick/Old.md', title: 'New' });
  assert.ok(result.boardsUpdated);
  assert.ok(read(root, '.kaster-boards.json').includes('Quick/New'));
}));

test('expositions move from Workspaces/Exposition to Expositions with links and stacks following', async () => {
  const boards = JSON.stringify([{ id: 'B', name: 'Ch', manuscript: 'Workspaces/Exposition/Book/Ch.md', pins: [], piles: [] }]);
  return fixture({
    'Workspaces/Exposition/Book/Ch.md': '# Chapter', 'Workspaces/Exposition/Intro.md': '# Intro',
    'Workspaces/Exposition/.kaster-order': 'Intro.md\nBook\n', 'Quick/Link.md': '[[Workspaces/Exposition/Book/Ch]]',
    '.kaster-boards.json': boards,
  }, async (r, root) => {
    assert.equal(await r.migrateManuscripts(), null);
    assert.equal(read(root, 'Manuscripts/Book/Ch.md'), '# Chapter');
    assert.equal(read(root, 'Manuscripts/.kaster-order'), 'Intro.md\nBook\n');
    assert.equal(read(root, 'Quick/Link.md'), '[[Manuscripts/Book/Ch]]');
    assert.equal(JSON.parse(read(root, '.kaster-boards.json'))[0].manuscript, 'Manuscripts/Book/Ch.md');
    assert.ok(!existsSync(path.join(root, 'Workspaces')));
    assert.equal(await r.migrateManuscripts(), null);
    assert.ok((await r.vault.list()).find(card => card.id === 'Manuscripts/Intro.md')?.manuscript);
  });
});

test('expositions merge into an existing Manuscripts folder; clashes stay and are reported', async () => fixture({
  'Workspaces/Exposition/Intro.md': '# Old intro', 'Workspaces/Exposition/Two.md': '# Two',
  'Workspaces/Other.md': '# Other', 'Manuscripts/Intro.md': '# New intro',
}, async (r, root) => {
  assert.match(await r.migrateManuscripts() ?? '', /Intro\.md/);
  assert.equal(read(root, 'Manuscripts/Two.md'), '# Two');
  assert.equal(read(root, 'Manuscripts/Intro.md'), '# New intro');
  assert.equal(read(root, 'Workspaces/Exposition/Intro.md'), '# Old intro');
}));

test('stacks left naming Workspaces/Exposition after an interrupted move are pointed at Expositions', () => fixture({
  'Manuscripts/Book.md': '# Book', 'Zettel/Pin.md': '# Pin',
  '.kaster-boards.json': JSON.stringify([
    { id: 'A', name: 'Book', manuscript: 'Workspaces/Exposition/Book.md', pins: [{ path: 'Workspaces/Exposition/Book' }, { path: 'Zettel/Pin' }], piles: [] },
    { id: 'B', name: 'Gone', manuscript: 'Workspaces/Exposition/Gone.md', pins: [], piles: [] },
  ]),
}, async (r, root) => {
  assert.equal(await r.migrateManuscripts(), null);
  const boards = JSON.parse(read(root, '.kaster-boards.json'));
  assert.equal(boards[0].manuscript, 'Manuscripts/Book.md');
  assert.deepEqual(boards[0].pins.map((pin: any) => pin.path), ['Manuscripts/Book', 'Zettel/Pin']);
  assert.equal(boards[1].manuscript, 'Workspaces/Exposition/Gone.md');
  assert.equal(await r.repairLegacyBoardPaths(), false);
}));

test('a filing move preserves exposition identity and research type across folders', () =>
  fixture({ 'Manuscripts/Chapter.md': '# Chapter', 'Research/Source.md': '# Source', 'Quick/Project/Here.md': '# Here' }, async r => {
    const result = await r.relocate({ kind: 'moveCards', ids: ['Manuscripts/Chapter.md', 'Research/Source.md'], folder: 'Quick/Project', preserveKind: true });
    assert.equal(result.cards.find(c => c.id === 'Quick/Project/Chapter.md')?.manuscript, true);
    assert.equal(result.cards.find(c => c.id === 'Quick/Project/Source.md')?.kind, 'research');
    const back = await r.relocate({ kind: 'moveCards', ids: ['Quick/Project/Chapter.md'], folder: 'Research', asCard: true });
    assert.equal(back.cards.find(c => c.id === 'Research/Chapter.md')?.kind, 'research');
    const moved = await r.relocate({ kind: 'moveFolder', path: 'Quick/Project', into: 'Research', preserveKind: true });
    assert.equal(moved.cards.find(c => c.id === 'Research/Project/Here.md')?.kind, 'quick');
  }));
