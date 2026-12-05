import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Drafts } from './drafts.ts';
import { SearchIndex } from './search.ts';
import { addingLink, saveIndexSubject } from './subjects.ts';
import { Vault } from './vault.ts';

test('links go after the last list item', () => {
  assert.equal(addingLink('# Memory\n\n- [[A]]\n- [[B]]\n\nNotes\n', 'C'), '# Memory\n\n- [[A]]\n- [[B]]\n- [[C]]\n\nNotes\n');
  assert.equal(addingLink('# Memory\n', 'C'), '# Memory\n\n- [[C]]\n');
  assert.equal(addingLink('# Memory\r\n\r\n- [[A]]', 'C'), '# Memory\r\n\r\n- [[A]]\r\n- [[C]]\r\n');
});

test('a subject is created, then extended once per card', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-subjects-'));
  try {
    await mkdir(path.join(root, 'Zettel'));
    await writeFile(path.join(root, 'Zettel', '21 Memory palaces.md'), '# Memory palaces\n');
    await writeFile(path.join(root, 'Zettel', '22 Loci.md'), '# Loci\n');
    const vault = new Vault(await nodeFileSystem(root));
    const index = new SearchIndex();
    const refresh = async () => { index.clear(); for (const card of await vault.list()) index.update(card, await vault.read(card.id)); };
    await refresh();
    const drafts = new Drafts(vault);
    const created = await saveIndexSubject(vault, drafts, index, { title: ' Memory ', entry: 'Zettel/21 Memory palaces.md', subject: null, expected: null });
    assert.equal(created.card.id, 'Index/Memory.md');
    assert.match(created.text, /^---\ncardify_index: true\nuid: \w+\n---\n# Memory\n\n- \[\[21 Memory palaces\]\]\n$/);
    await refresh();
    await assert.rejects(saveIndexSubject(vault, drafts, index, { title: 'Memory', entry: null, subject: null, expected: null }), /Index changed/);
    const added = await saveIndexSubject(vault, drafts, index, { title: 'Memory', entry: 'Zettel/22 Loci.md', subject: 'Index/Memory.md', expected: created.text });
    assert.ok(added.text.endsWith('- [[21 Memory palaces]]\n- [[22 Loci]]\n'));
    await refresh();
    const again = await saveIndexSubject(vault, drafts, index, { title: 'Memory', entry: 'Zettel/22 Loci.md', subject: 'Index/Memory.md', expected: null });
    assert.equal(again.text, added.text);
    await assert.rejects(saveIndexSubject(vault, drafts, index, { title: 'Memory', entry: null, subject: 'Index/Memory.md', expected: 'stale' }), /changed on disk/);
    assert.equal(await readFile(path.join(root, 'Index', 'Memory.md'), 'utf8'), added.text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
