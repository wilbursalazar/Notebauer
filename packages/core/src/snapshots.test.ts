// Ported from Swift's Tests/QuickCapture (daily snapshots with restore), plus checks that the
// zips are standard: the system's unzip and ditto read them, and ditto's zips restore here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultSnapshots, zipFolder, unzipInto } from './node/snapshots.ts';

async function workspace() {
  const work = await realpath(await mkdtemp(path.join(tmpdir(), 'notebauer-snapshots-')));
  const vault = path.join(work, 'My Vault');
  await mkdir(path.join(vault, 'Quick'), { recursive: true });
  await mkdir(path.join(vault, 'Empty folder'));
  await writeFile(path.join(vault, 'Quick', 'Notes fall apart without links.md'), '# Notes fall apart without links\n\nSeen in the old vault.\n');
  await writeFile(path.join(vault, '.kaster-boards.json'), '[]');
  await writeFile(path.join(vault, 'Quick', 'Café ☕.md'), '# Café\n');
  return { work, vault };
}

test('one snapshot a day, the newest kept, vaults never mixed', async () => {
  const { work, vault } = await workspace();
  try {
    const base = path.join(work, 'Snapshots');
    const snapshots = new VaultSnapshots(vault, base, 3);
    const start = new Date(1_790_000_000_000);
    assert.equal(await snapshots.isDue(start), true);
    assert.ok('taken' in await snapshots.takeIfDue(start));
    assert.equal(await snapshots.isDue(start), false);
    assert.deepEqual(await snapshots.takeIfDue(start), { notDue: true });
    for (let offset = 1; offset <= 4; offset++) assert.ok('taken' in await snapshots.takeIfDue(new Date(start.getTime() + offset * 86_400_000)));
    const kept = await snapshots.list();
    assert.equal(kept.length, 3);
    assert.ok(kept[0].date > kept[2].date && kept.every(snapshot => snapshot.bytes > 0));
    assert.ok(!(await readdir(snapshots.folder)).some(name => name.startsWith('.partial-')));
    const other = path.join(work, 'elsewhere', 'My Vault');
    await mkdir(other, { recursive: true });
    assert.notEqual(new VaultSnapshots(other, base).folder, snapshots.folder);
    assert.match(path.basename(snapshots.folder), /^My Vault-[0-9a-f]{8}$/);
    assert.deepEqual(await new VaultSnapshots(path.join(work, 'gone'), base).takeIfDue(start), { failed: 'The vault folder is missing.' });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('restore brings the vault back and sets the current one aside', async () => {
  const { work, vault } = await workspace();
  try {
    const base = path.join(work, 'Snapshots');
    const snapshots = new VaultSnapshots(vault, base, 3);
    const start = new Date(2026, 11, 5, 9, 7);
    await snapshots.takeIfDue(start);
    const [latest] = await snapshots.list();
    const saved = await readFile(path.join(vault, 'Quick', 'Notes fall apart without links.md'), 'utf8');
    await writeFile(path.join(vault, 'Quick', 'Notes fall apart without links.md'), 'changed after the snapshot');
    await writeFile(path.join(vault, 'Quick', 'Later.md'), 'new since');
    const aside = await snapshots.restore(latest.file, start);
    assert.equal(await readFile(path.join(vault, 'Quick', 'Notes fall apart without links.md'), 'utf8'), saved);
    assert.equal(await readFile(path.join(vault, 'Quick', 'Café ☕.md'), 'utf8'), '# Café\n');
    assert.ok(existsSync(path.join(vault, 'Empty folder')) && existsSync(path.join(vault, '.kaster-boards.json')));
    assert.ok(!existsSync(path.join(vault, 'Quick', 'Later.md')));
    assert.equal(path.basename(aside), 'My Vault (before restore 2026-12-05 09.07)');
    assert.equal(await readFile(path.join(aside, 'Quick', 'Later.md'), 'utf8'), 'new since');
    // A broken snapshot changes nothing.
    const before = (await readdir(path.join(vault, 'Quick'))).sort();
    await assert.rejects(snapshots.restore(path.join(base, 'missing.zip')), /could not be unpacked/);
    assert.deepEqual((await readdir(path.join(vault, 'Quick'))).sort(), before);
    assert.ok(!(await readdir(base)).some(name => name.startsWith('.restore-')));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('the zips are standard: the system reads ours, and ditto zips restore here', { skip: process.platform !== 'darwin' }, async () => {
  const { work, vault } = await workspace();
  try {
    const ours = path.join(work, 'ours.zip');
    await zipFolder(vault, ours);
    execFileSync('unzip', ['-tq', ours]);
    const byDitto = path.join(work, 'unpacked-by-ditto');
    execFileSync('ditto', ['-x', '-k', ours, byDitto]);
    assert.equal(await readFile(path.join(byDitto, 'My Vault', 'Quick', 'Café ☕.md'), 'utf8'), '# Café\n');
    const theirs = path.join(work, 'theirs.zip');
    execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', vault, theirs]);
    const unpacked = path.join(work, 'unpacked-here');
    await mkdir(unpacked);
    await unzipInto(theirs, unpacked);
    assert.equal(await readFile(path.join(unpacked, 'My Vault', 'Quick', 'Notes fall apart without links.md'), 'utf8'), '# Notes fall apart without links\n\nSeen in the old vault.\n');
    assert.ok(!existsSync(path.join(unpacked, '__MACOSX')));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('a single Markdown version can be previewed without changing the vault', async () => {
  const { work, vault } = await workspace();
  try {
    const snapshots = new VaultSnapshots(vault, path.join(work, 'Snapshots'));
    await snapshots.takeIfDue();
    const [first] = await snapshots.list();
    const id = 'Quick/Café ☕.md';
    await writeFile(path.join(vault, id), 'New draft');
    assert.equal(await snapshots.readMarkdown(first.file, id), '# Café\n');
    assert.equal(await snapshots.readMarkdown(first.file, 'Quick/Missing.md'), null);
    assert.equal(await readFile(path.join(vault, id), 'utf8'), 'New draft');
    for (const invalid of ['../Other.md', '/Notes.md', '.kaster-boards.json', 'Quick/../Secret.md']) {
      await assert.rejects(snapshots.readMarkdown(first.file, invalid));
    }
  } finally { await rm(work, { recursive: true, force: true }); }
});
