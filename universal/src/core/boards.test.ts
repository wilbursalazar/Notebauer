// Ported from src-tauri boards.rs tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from '../platform/node-fs.ts';
import { Boards } from './boards.ts';

test('preserves native board data and rejects stale edits', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-boards-'));
  try {
    await mkdir(path.join(root, 'Notes', 'Empty'), { recursive: true });
    await mkdir(path.join(root, '.hidden'));
    await writeFile(path.join(root, 'Notes', 'Unreadable.md'), Buffer.from([0xff]));
    const store = new Boards(await nodeFileSystem(root));
    const boards = [{
      id: '980E3071-AF1F-43B4-80F9-4CB063FD2DB6', name: 'Existing',
      pins: [{ path: 'Notes/Unreadable' }, { path: 'Notes/Missing' }],
      freeform: true, snap: false, sourceFolder: 'Notes',
      groups: [{ title: 'Area', frame: [[20, 30], [360, 216]] }],
      piles: [{ position: [41, 32], folders: ['Notes'], excluded: ['Notes/Example'] }],
    }];
    const initial = await store.write(null, boards);
    await assert.rejects(store.write(null, []), /changed on disk/);
    const library = await store.library();
    assert.deepEqual(library.boards, boards);
    assert.deepEqual(library.revision, initial.revision);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, '.kaster-boards.json'), 'utf8')), boards);
    assert.deepEqual(library.folders, ['Notes', 'Notes/Empty']);
    assert.deepEqual(library.existing_pins, ['Notes/Unreadable']);
    const next = await store.write(initial.revision, []);
    assert.notDeepEqual(next.revision, initial.revision);
    await assert.rejects(store.write(initial.revision, boards), /changed on disk/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
