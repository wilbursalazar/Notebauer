// Swift's filename policy (NotebauerVault, CardStore, followSavedTitle); no Rust tests cover it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Drafts } from './drafts.ts';
import { filenamePolicy, frontmatterValue, generatedFilename, matchesGeneratedName, settingField, titleFollowingName } from './filename-policy.ts';
import { Relocator } from './relocate.ts';
import { Vault } from './vault.ts';

test('setting a field matches NotebauerFrontmatter.setting', () => {
  assert.equal(settingField('kaster_filename', 'automatic', '# T'), '---\nkaster_filename: automatic\n---\n# T');
  assert.equal(settingField('kaster_filename', 'explicit', '---\ncard_id: "4"\n---\n# T'), '---\ncard_id: "4"\nkaster_filename: explicit\n---\n# T');
  assert.equal(settingField('kaster_filename', 'explicit', '---\nkaster_filename: automatic\nx: 1\n---\n'), '---\nkaster_filename: explicit\nx: 1\n---\n');
  assert.equal(settingField('k', 'v', '---\r\na: 1\r\n---\r\nBody'), '---\r\na: 1\r\nk: v\r\n---\r\nBody');
  assert.equal(settingField('k', 'v', '---\nunterminated'), '---\nunterminated');
  assert.equal(settingField('k', 'v', '﻿# T'), '﻿---\nk: v\n---\n# T');
  assert.equal(frontmatterValue('kaster_filename', "---\nkaster_filename: 'automatic'\n---\n"), 'automatic');
  assert.equal(frontmatterValue('kaster_filename', '---\nkaster_filename: automatic\n'), null);
  assert.equal(frontmatterValue('kaster_filename', '# kaster_filename: automatic'), null);
});

test('generated names keep an ID prefix and allow numbered copies', () => {
  assert.equal(generatedFilename('Quick/Old.md', '# New: idea'), 'New idea.md');
  assert.equal(generatedFilename('Zettel/21-3a-Old.md', '---\ncard_id: "21/3a"\n---\n# Fresh'), '21-3a-Fresh.md');
  assert.equal(generatedFilename('Zettel/21 Old.md', '---\ncard_id: "21"\n---\n# Fresh'), 'Fresh.md');
  assert.equal(generatedFilename('Quick/Empty.md', '---\nx: 1\n---\n'), null);
  assert.ok(matchesGeneratedName('Quick/Idea.md', 'Idea.md'));
  assert.ok(matchesGeneratedName('Quick/Idea 2.md', 'Idea.md'));
  assert.ok(!matchesGeneratedName('Quick/Idea 1.md', 'Idea.md'));
  assert.ok(!matchesGeneratedName('Quick/Idea 02.md', 'Idea.md'));
  assert.ok(!matchesGeneratedName('Quick/Idea copy.md', 'Idea.md'));
});

test('older files adopt a policy from whether their title matches their name', () => {
  assert.equal(filenamePolicy('Quick/Idea.md', '# Idea'), 'automatic');
  assert.equal(filenamePolicy('Quick/Idea 3.md', '# Idea'), 'automatic');
  assert.equal(filenamePolicy('Zettel/21 Memory palaces.md', "---\ncard_id: '21'\n---\n# Memory palaces"), 'explicit');
  assert.equal(filenamePolicy('Zettel/21-Memory palaces.md', "---\ncard_id: '21'\n---\n# Memory palaces"), 'automatic');
  assert.equal(filenamePolicy('Quick/Other.md', '---\nkaster_filename: automatic\n---\n# Idea'), 'automatic');
  assert.equal(titleFollowingName('Quick/Idea.md', '---\nkaster_filename: automatic\n---\n# Better'), 'Better.md');
  assert.equal(titleFollowingName('Quick/Idea.md', '---\nkaster_filename: explicit\n---\n# Better'), null);
  assert.equal(titleFollowingName('Quick/Better 2.md', '---\nkaster_filename: automatic\n---\n# Better'), null);
});

async function vault(files: Record<string, string>, run: (v: Vault, root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-policy-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    await run(new Vault(await nodeFileSystem(root)), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const track = { trackFilename: true };
const exists = (file: string) => access(file).then(() => true, () => false);

test('saves record the policy, new cards are automatic, and automatic cards follow their title', () =>
  vault({
    'Quick/Idea.md': '# Idea\n\nBody',
    'Quick/Chosen name.md': '# Something else',
    'Quick/Better.md': '# Taken',
    'Quick/Links.md': 'See [[Idea]].',
    'Workspaces/Exposition/Draft.md': '# Chapter',
  }, async (v, root) => {
    const r = new Relocator(v);
    const saved = await v.save('Quick/Idea.md', '# Idea\n\nBody', '# Better\n\nBody', track);
    assert.equal(saved, '---\nkaster_filename: automatic\n---\n# Better\n\nBody');
    assert.equal(await v.save('Quick/Chosen name.md', '# Something else', '# Still else', track), '---\nkaster_filename: explicit\n---\n# Still else');
    assert.equal(await v.save('Workspaces/Exposition/Draft.md', '# Chapter', '# Chapter two', track), '# Chapter two');
    assert.equal(await v.save('Quick/Idea.md', saved, saved, track), saved, 'unchanged text writes nothing');
    const followed = await r.relocate({ kind: 'followTitle', id: 'Quick/Idea.md' }, { 'Quick/Idea.md': saved });
    assert.deepEqual(followed.moved, [{ from: 'Quick/Idea.md', to: 'Quick/Better 2.md' }]);
    assert.equal(await readFile(path.join(root, 'Quick/Better 2.md'), 'utf8'), saved, 'stays automatic, text untouched');
    assert.equal(await readFile(path.join(root, 'Quick/Links.md'), 'utf8'), 'See [[Better 2]].');
    assert.equal((await r.relocate({ kind: 'followTitle', id: 'Quick/Better 2.md' })).moved.length, 0);
    assert.equal((await r.relocate({ kind: 'followTitle', id: 'Quick/Chosen name.md' })).moved.length, 0);
    assert.ok(await exists(path.join(root, 'Quick/Chosen name.md')));
    const created = await new Drafts(v).createCard('quick', '# Fresh thought\n', 'Quick');
    assert.equal(created.card.id, 'Quick/Fresh thought.md');
    assert.equal(created.text, '---\nkaster_filename: automatic\n---\n# Fresh thought\n');
    assert.equal(await v.save('Quick/Links.md', 'See [[Better 2]].', 'See [[Idea]] again.'), 'See [[Idea]] again.', 'rewrites record nothing');
    const chapter = await new Drafts(v).createCard('manuscript', '# Chapter three\n', 'Workspaces/Exposition');
    assert.equal(chapter.text, '# Chapter three\n');
  }));
