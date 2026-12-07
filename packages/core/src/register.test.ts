import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Drafts } from './drafts.ts';
import { SearchIndex } from './search.ts';
import { addingIndexLink, convertRegister, planRegister, registerEntries, registerEntry } from './register.ts';
import { Vault } from './vault.ts';

test('register lines parse as Swift reads them, A–Z', () => {
  assert.deepEqual(registerEntry('- Atomicity: [[A card must stand on its own]], [[One idea per card|one idea]]'),
    { keyword: 'Atomicity', links: ['A card must stand on its own', 'One idea per card|one idea'] });
  assert.equal(registerEntry('Atomicity: [[A]]'), null);
  assert.equal(registerEntry('- [[A]]: B'), null);
  assert.equal(registerEntry('- : [[A]]'), null);
  assert.deepEqual(registerEntry('  - Empty:  '), { keyword: 'Empty', links: [] });
  const text = '---\nkaster_register: true\n---\n# Register\n\n- memory: [[21 Loci]]\r\n- Item 10: [[B]]\n- Item 9: [[C]]\nNot a line\n';
  assert.deepEqual(registerEntries(text).map(entry => entry.keyword), ['Item 9', 'Item 10', 'memory']);
});

test('a link is added once, matched by its card', () => {
  assert.equal(addingIndexLink('# Memory\n\n- [[21 Loci]]\n', '21 loci|places'), '# Memory\n\n- [[21 Loci]]\n');
  assert.equal(addingIndexLink('# Memory\n\n- [[21 Loci]]\n', '22 Palaces'), '# Memory\n\n- [[21 Loci]]\n- [[22 Palaces]]\n');
});

test('converting the register makes and extends index cards, then trashes it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-register-'));
  const trashed: string[] = [];
  try {
    await mkdir(path.join(root, 'Zettel'));
    await mkdir(path.join(root, 'Index'));
    await writeFile(path.join(root, 'Zettel', '21 Loci.md'), '# Loci\n');
    await writeFile(path.join(root, 'Zettel', '22 Palaces.md'), '# Palaces\n');
    const memory = '---\ncardify_index: true\nuid: abcd1234\n---\n# Memory\n\n- [[21 Loci]]\n';
    await writeFile(path.join(root, 'Index', 'Memory.md'), memory);
    const register = '---\nkaster_register: true\n---\n# Register\n\n- Memory: [[21 Loci]], [[22 Palaces]]\n- Atomicity: [[21 Loci]]\n- Nothing new: \n';
    await writeFile(path.join(root, 'Register.md'), register);
    const vault = new Vault(await nodeFileSystem(root, async absolute => { trashed.push(absolute); await rm(absolute); }));
    const index = new SearchIndex();
    for (const card of await vault.list()) index.update(card, await vault.read(card.id));
    const drafts = new Drafts(vault);

    const plan = await planRegister(vault, index);
    assert.ok(plan);
    assert.deepEqual(plan.creates, [{ subject: 'Atomicity', links: ['21 Loci'] }, { subject: 'Nothing new', links: [] }]);
    assert.deepEqual(plan.merges.map(merge => [merge.id, merge.text]), [['Index/Memory.md', memory + '- [[22 Palaces]]\n']]);
    assert.equal(index.findIndexSubject('Register'), null, 'the register itself is not a subject');

    await assert.rejects(convertRegister(vault, drafts, index, 'stale'), /Register.md changed/);
    const done = await convertRegister(vault, drafts, index, register);
    assert.deepEqual(done.created.map(item => item.card.id), ['Index/Atomicity.md', 'Index/Nothing new.md']);
    assert.match(await readFile(path.join(root, 'Index', 'Atomicity.md'), 'utf8'), /^---\ncardify_index: true\nuid: \w+\n---\n# Atomicity\n\n- \[\[21 Loci\]\]\n$/);
    assert.equal(await readFile(path.join(root, 'Index', 'Memory.md'), 'utf8'), memory + '- [[22 Palaces]]\n');
    assert.ok(!existsSync(path.join(root, 'Register.md')));
    assert.equal(trashed.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('no register, or one with no entries, has nothing to convert', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-register-'));
  try {
    const vault = new Vault(await nodeFileSystem(root));
    const index = new SearchIndex();
    assert.equal(await planRegister(vault, index), null);
    await writeFile(path.join(root, 'Register.md'), '# Register\n\nJust notes.\n');
    assert.equal(await planRegister(vault, index), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
