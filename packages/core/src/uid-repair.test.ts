// Ported from vault-core uid_repair.rs tests (claude/card-library).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { nodeFileSystem } from './node/node-fs.ts';
import { duplicateUidFixes, looksLikeCopy, repairDuplicateUids, uidRepairMessage } from './uid-repair.ts';
import { Vault } from './vault.ts';

test('copy names', () => {
  for (const name of ['Quick/Canon copy.md', 'Quick/Canon copy 2.md', 'Quick/Copy of Canon.md', 'Quick/Canon 2.md', 'Canon_copy.md']) assert.ok(looksLikeCopy(name), name);
  for (const name of ['Quick/Canon.md', 'Zettel/21-3a Canon 2.md', 'Quick/Copyright.md']) assert.ok(!looksLikeCopy(name), name);
});

test('the copy gets a new uid and the original keeps it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-uid-'));
  try {
    await mkdir(path.join(root, 'Quick'));
    const text = '---\nuid: abc123\n---\n# Canon\n\nBody\n';
    await writeFile(path.join(root, 'Quick', 'Canon copy.md'), text);
    await wait(20);
    await writeFile(path.join(root, 'Quick', 'Canon.md'), text);
    await writeFile(path.join(root, 'Quick', 'Other.md'), '---\nuid: zzz999\n---\n# Other\n');
    const vault = new Vault(await nodeFileSystem(root));
    const fixes = await duplicateUidFixes(vault);
    assert.equal(fixes.length, 1);
    assert.equal(fixes[0].id, 'Quick/Canon copy.md');
    assert.notEqual(fixes[0].uid, 'abc123');
    assert.equal(fixes[0].text, `---\nuid: ${fixes[0].uid}\n---\n# Canon\n\nBody\n`);
    assert.equal(uidRepairMessage(fixes), `“${fixes[0].title}” had the same permanent ID as “${fixes[0].keeper}”; it now has its own.`);
    assert.deepEqual((await repairDuplicateUids(vault, ['Quick/Canon copy.md'])).fixed, []);
    const { fixed } = await repairDuplicateUids(vault, []);
    assert.equal(fixed.length, 1);
    assert.match(await readFile(path.join(root, 'Quick', 'Canon copy.md'), 'utf8'), new RegExp(`uid: ${fixed[0].uid}`));
    assert.equal(await readFile(path.join(root, 'Quick', 'Canon.md'), 'utf8'), text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
