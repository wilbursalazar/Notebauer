import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { MapNotes, normalizeMaps } from './maps.ts';
import { Boards } from './boards.ts';

test('map extras live in their own file and refuse stale writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-maps-'));
  try {
    const fs = await nodeFileSystem(root);
    const store = new MapNotes(fs);
    assert.deepEqual(await store.read(), { data: { version: 1, maps: {} }, revision: null });
    const data = { version: 1 as const, maps: { 'B1': {
      ideas: [{ id: 'I1', text: 'A thought', position: [40, 60] as [number, number] }],
      links: [{ id: 'L1', from: 'I1', to: 'P1', label: 'supports' }] } } };
    const first = await store.write(null, data);
    await assert.rejects(store.write(null, data), /changed on disk/);
    const read = await store.read();
    assert.deepEqual(read.data, data);
    assert.equal(read.revision, first.revision);
    // The boards file is untouched, so Swift sees its boards exactly as it wrote them.
    const boards = new Boards(fs);
    const board = [{ id: 'B1', name: 'Map', pins: [], piles: [], freeform: true, snap: false, groups: [], links: [] }];
    await boards.write(null, board);
    await store.write(read.revision, { version: 1, maps: {} });
    assert.deepEqual(JSON.parse(await readFile(path.join(root, '.kaster-boards.json'), 'utf8')), board);
    await writeFile(path.join(root, '.notebauer-maps.json'), '{"maps":{"B1":{"ideas":[{"id":"x"}],"links":[{"id":"L","from":"a","to":"b"}]}}}');
    assert.deepEqual((await store.read()).data.maps.B1, { ideas: [], links: [{ id: 'L', from: 'a', to: 'b' }] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('malformed map data is dropped, not fatal', () => {
  assert.deepEqual(normalizeMaps(null), { version: 1, maps: {} });
  assert.deepEqual(normalizeMaps({ maps: { A: { ideas: [{ id: 'i', text: 't', position: [1, 'x'] }] } } }), { version: 1, maps: {} });
  // Blank ideas (still being typed) aren't written, nor their connections.
  assert.deepEqual(normalizeMaps({ maps: { A: { ideas: [{ id: 'b', text: ' ', position: [0, 0] }, { id: 'k', text: 'Kept', position: [0, 0] }],
    links: [{ id: 'l1', from: 'b', to: 'k' }, { id: 'l2', from: 'k', to: 'P' }] } } }),
    { version: 1, maps: { A: { ideas: [{ id: 'k', text: 'Kept', position: [0, 0] }], links: [{ id: 'l2', from: 'k', to: 'P' }] } } });
});
