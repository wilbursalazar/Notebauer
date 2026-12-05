// Ported from vault-core import.rs moves_notes_attachments_and_folders_in_like_swift (claude/card-library).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { moveIntoVault, nodeFileSystem } from './node/node-fs.ts';
import { importMessage, planImport, type Dropped } from './import.ts';

test('moves notes, attachments and folders in like Swift', async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'notebauer-ts-import-')));
  try {
    const root = path.join(base, 'vault'), outside = path.join(base, 'outside');
    await mkdir(path.join(root, 'Quick'), { recursive: true });
    await writeFile(path.join(root, 'Quick', 'Idea.md'), '# Taken');
    await mkdir(path.join(outside, 'Folder'), { recursive: true });
    await writeFile(path.join(outside, 'Idea.txt'), 'plain');
    await writeFile(path.join(outside, 'paper.pdf'), '%PDF');
    await writeFile(path.join(outside, 'app.exe'), 'x');
    await writeFile(path.join(outside, 'Folder', 'inside.md'), '# In');
    await mkdir(path.join(outside, 'Tool.app'));
    const dropped: Dropped[] = [
      ...['Idea.txt', 'paper.pdf', 'app.exe'].map(name => ({ path: path.join(outside, name), directory: false, inside: null })),
      ...['Folder', 'Tool.app'].map(name => ({ path: path.join(outside, name), directory: true, inside: null })),
      { path: path.join(root, 'Quick', 'Idea.md'), directory: false, inside: 'Quick/Idea.md' },
    ];
    const fs = await nodeFileSystem(root);
    const plan = await planImport(fs, dropped, 'Quick');
    assert.deepEqual(plan.inside, ['Quick/Idea.md']);
    assert.deepEqual(plan.imported.map(item => [item.to, item.kind]),
      [['Quick/Idea 2.md', 'note'], ['Attachments/paper.pdf', 'attachment'], ['Quick/Folder', 'folder']]);
    assert.deepEqual(plan.skipped, ['app.exe', 'Tool.app']);
    await moveIntoVault(root, plan.imported);
    await assert.rejects(stat(path.join(outside, 'Idea.txt')));
    assert.equal(await readFile(path.join(root, 'Quick', 'Idea 2.md'), 'utf8'), 'plain');
    assert.ok((await stat(path.join(root, 'Quick', 'Folder', 'inside.md'))).isFile());
    assert.equal(await readFile(path.join(root, 'Quick', 'Idea.md'), 'utf8'), '# Taken', 'files inside the vault are not moved');
    assert.equal(importMessage(plan.imported, plan.skipped),
      'Moved 1 note, 1 attachment, 1 folder into Notebauer. Left in place (only notes, folders, PDFs and images can be dropped in): app.exe, Tool.app.');
    await assert.rejects(planImport(fs, [{ path: path.join(outside, 'x.md'), directory: false, inside: null }], '../escape'));
    await assert.rejects(moveIntoVault(root, [{ from: path.join(outside, 'app.exe'), to: '../escape.exe' }]));
    await assert.rejects(moveIntoVault(root, [{ from: path.join(outside, 'app.exe'), to: 'Quick/Idea.md' }]), /already exists/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
