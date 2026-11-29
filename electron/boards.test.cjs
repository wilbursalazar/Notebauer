const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readBoards, writeBoards } = require('./boards.cjs');

test('preserves Swift board geometry, group metadata, and another writer’s updates', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notebauer-boards-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, '.kaster-boards.json');
  const original = [{ id: 'board', name: 'Reading', freeform: true, snap: true,
    pins: [{ id: 'pin', path: 'Research/A', uid: 'abcdefgh', position: [15, 35] }],
    piles: [], links: [], groups: [{ id: 'group', title: 'Sources', frame: [[0, 0], [200, 150]] }] }];
  await fs.writeFile(file, JSON.stringify(original));
  const previous = await readBoards(root);
  const changed = structuredClone(previous.boards);
  changed[0].pins[0].position = [40, 80];
  await writeBoards(root, changed, previous.revision);
  await assert.rejects(writeBoards(root, original, previous.revision), /changed on disk/);
  assert.deepEqual((await readBoards(root)).boards, changed);
  assert.deepEqual(changed[0].groups, original[0].groups);
});
