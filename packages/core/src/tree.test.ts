// The vault read in a few calls, with cards iCloud hasn't brought yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FileSystem, TreeEntry } from './fs.ts';
import { nodeFileSystem } from './node/node-fs.ts';
import { Drafts } from './drafts.ts';
import { Relocator } from './relocate.ts';
import { Session } from './session.ts';
import { Vault } from './vault.ts';
import { Boards } from './boards.ts';
import { listMedia } from './reader.ts';

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-tree-'));
  await mkdir(path.join(root, 'Research'), { recursive: true });
  await mkdir(path.join(root, 'Notebauer/Themes'), { recursive: true });
  await writeFile(path.join(root, 'One.md'), '# One\n\n[[Two]]\n');
  await writeFile(path.join(root, 'Research/Two.md'), '# Two\n');
  await writeFile(path.join(root, 'Research/Three.md'), '# Three\n\n[[Two]]\n');
  await writeFile(path.join(root, 'Notebauer/Themes/Readme.md'), '# Not a card\n');
  await writeFile(path.join(root, '.Hidden.md'), '# Hidden\n');
  const { tree, readTexts, ...base } = await nodeFileSystem(root); // file by file, as where there is no `tree`
  const waiting = new Set<string>(), read: string[][] = [];
  const fs: FileSystem = { ...base, name: base.name, location: base.location,
    list: (p: string) => base.list(p), stat: (p: string) => base.stat(p),
    async readText(p: string) { if (waiting.has(p)) throw new Error('would wait for iCloud'); return base.readText(p); },
    readBytes: (p: string) => base.readBytes(p), writeText: (...a) => base.writeText(...a), writeBytes: (...a) => base.writeBytes(...a),
    mkdir: (p: string) => base.mkdir(p), rename: (a, b) => base.rename(a, b), remove: (p: string) => base.remove(p), trash: (p: string) => base.trash(p),
    async tree() {
      const out: TreeEntry[] = [];
      for (const name of await readdir(root, { recursive: true })) {
        const info = await stat(path.join(root, name));
        out.push({ path: name, kind: info.isDirectory() ? 'directory' : 'file', size: info.size, modifiedAt: info.mtimeMs, ...(waiting.has(name) && { waiting: true }) });
      }
      return out;
    },
    async readTexts(paths) { read.push(paths); return Promise.all(paths.map(p => waiting.has(p) ? null : base.readText(p).then(text => ({ text }), () => null))); },
  };
  return { root, base, fs, waiting, read, done: () => rm(root, { recursive: true, force: true }) };
}

test('one tree and one read give the same library as reading file by file', async () => {
  const { base, fs, read, done } = await setup();
  try {
    const slow = await new Vault(base).listWithFolders(), quick = await new Vault(fs).listWithFolders();
    assert.deepEqual(quick.cards.map(card => ({ ...card, modified_at: 0 })), slow.cards.map(card => ({ ...card, modified_at: 0 })));
    assert.deepEqual(quick.folders, slow.folders);
    assert.deepEqual([...quick.texts].sort(), [...slow.texts].sort());
    assert.equal(read.length, 1);
  } finally { await done(); }
});

test('only changed cards are read again', async () => {
  const { root, fs, read, done } = await setup();
  try {
    const vault = new Vault(fs);
    await vault.listWithFolders();
    read.length = 0;
    await vault.listWithFolders();
    assert.deepEqual(read, []);
    await writeFile(path.join(root, 'One.md'), '# Uno\n\n[[Two]]\n'); // the same length
    await utimes(path.join(root, 'One.md'), new Date(), new Date(Date.now() + 5000));
    await rm(path.join(root, 'Research/Three.md'));
    const { cards } = await vault.listWithFolders();
    assert.deepEqual(read, [['One.md']]);
    assert.deepEqual(cards.map(card => card.title).sort(), ['Two', 'Uno']);
  } finally { await done(); }
});

test('cards iCloud has not brought are counted, not waited for, and appear when they come', async () => {
  const { fs, waiting, done } = await setup();
  try {
    waiting.add('Research/Three.md'); waiting.add('.kaster-boards.json');
    const session = new Session(fs);
    const library = await session.library();
    assert.equal(library.waiting, 1);
    assert.deepEqual(library.cards.map(card => card.title).sort(), ['One', 'Two']);
    waiting.clear();
    const change = await session.changes([], true);
    assert.equal(change?.waiting, 0);
    assert.equal(change?.full?.length, 3);
    // Sent back to iCloud to save space, unchanged: what was read before still serves.
    waiting.add('Research/Three.md');
    assert.equal((await session.library()).cards.length, 3);
  } finally { await done(); }
});

test('nothing moves, and no number is given out, while a card is missing', async () => {
  const { root, fs, waiting, done } = await setup();
  try {
    waiting.add('Research/Three.md');
    const vault = new Vault(fs);
    const move = () => new Relocator(vault, { forget() {}, remember() {} }).relocate({ kind: 'moveCard', id: 'Research/Two.md', folder: '' });
    await assert.rejects(move(), /still downloading from iCloud/);
    assert.ok((await stat(path.join(root, 'Research/Two.md'))).isFile());
    waiting.clear();
    await move();
    assert.ok((await stat(path.join(root, 'Two.md'))).isFile());
    assert.ok(new Drafts(vault));
  } finally { await done(); }
});

test('folders and PDFs found through the tree are the ones a walk finds', async () => {
  const { root, base, fs, done } = await setup();
  try {
    await mkdir(path.join(root, 'Research/Papers'));
    await writeFile(path.join(root, 'Research/Papers/A.pdf'), '%PDF-1.4');
    await mkdir(path.join(root, '.secret'));
    await writeFile(path.join(root, '.secret/B.pdf'), '%PDF-1.4');
    assert.deepEqual(await new Boards(fs).folders(), await new Boards(base).folders());
    assert.deepEqual(await listMedia(fs), await listMedia(base));
    assert.deepEqual(await listMedia(fs), [{ path: 'Research/Papers/A.pdf', highlights: 0 }]);
  } finally { await done(); }
});

test('the desktop reads the vault in a few calls too, and never trusts a file that only just changed', async () => {
  const { root, base, done } = await setup();
  try {
    const fs = await nodeFileSystem(root), vault = new Vault(fs);
    const old = new Date(Date.now() - 60_000);
    for (const name of ['One.md', 'Research/Two.md', 'Research/Three.md']) await utimes(path.join(root, name), old, old);
    const quick = await vault.listWithFolders(), slow = await new Vault(base).listWithFolders();
    assert.deepEqual(quick.cards, slow.cards);
    assert.deepEqual(quick.folders, slow.folders);
    assert.deepEqual([...quick.texts].sort(), [...slow.texts].sort());
    assert.ok(!(await fs.tree!()).some(entry => entry.path.includes('Hidden')));
    assert.deepEqual(await fs.readTexts!(['One.md', 'Gone.md', '../outside.md']), [{ text: '# One\n\n[[Two]]\n' }, null, null]);
    // Two edits of the same length within one tick of a coarse clock.
    const now = new Date();
    for (const word of ['Uno', 'Ein']) {
      await writeFile(path.join(root, 'One.md'), `# ${word}\n\n[[Two]]\n`);
      await utimes(path.join(root, 'One.md'), now, now);
      assert.ok((await vault.listWithFolders()).cards.some(card => card.title === word), word);
    }
  } finally { await done(); }
});
