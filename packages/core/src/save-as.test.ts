// Ported from vault-core save_as.rs tests (claude/card-library), in the vault and outside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { saveAs, saveAsOutside } from './save-as.ts';
import { cardId } from './text.ts';
import { Vault } from './vault.ts';

test('save as protects a conflicted original and checks IDs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-save-as-'));
  try {
    await mkdir(path.join(root, 'Copies'));
    const vault = new Vault(await nodeFileSystem(root));
    const original = '---\ncard_id: "22/3a"\nkaster_filename: automatic\n---\n# Original\n';
    await writeFile(path.join(root, 'Original.md'), original);
    let text = original.replace('# Original', '# Local version');
    await assert.rejects(saveAs(vault, 'Copies/Copy.md', null, text), /already used/);

    text = text.replace('22/3a', '23');
    await writeFile(path.join(root, 'Copies', '23-Existing.md'), '# Existing');
    await assert.rejects(saveAs(vault, 'Copies/Copy.md', null, text), /already used/);
    await writeFile(path.join(root, 'Original.md'), '# External change');
    await assert.rejects(saveAs(vault, 'Original.md', original, text), /changed on disk/);

    const local = text.replace('23', '24');
    const output = await saveAs(vault, 'Copies/Copy.md', null, local);
    assert.ok(output.includes('card_id: "24"\nkaster_filename: explicit\n'));
    assert.equal(await readFile(path.join(root, 'Copies', 'Copy.md'), 'utf8'), output);
    assert.equal(await readFile(path.join(root, 'Original.md'), 'utf8'), '# External change');
    await assert.rejects(saveAs(vault, 'Copies/Copy.txt', null, local), /Markdown filename/);
    // Saving the card over itself keeps its own ID.
    const again = await saveAs(vault, 'Copies/Copy.md', output, output.replace('# Local', '# Saved'));
    assert.ok(again.includes('# Saved version'));
    assert.equal(cardId('---\ncard_id: "id # two" # comment\n---\n'), 'id # two');
    assert.throws(() => cardId('---\ncard_id: "id1"\ncard_id: "id2"\n---\n'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('save as outside the vault checks both roots for IDs', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-save-as-outside-'));
  try {
    const library = path.join(fixture, 'Vault'), outside = path.join(fixture, 'Outside');
    await mkdir(library);
    await mkdir(outside);
    const vault = new Vault(await nodeFileSystem(library));
    const parent = new Vault(await nodeFileSystem(outside));
    const original = '---\ncard_id: "22/3a"\nkaster_filename: automatic\n---\n# Original\n';
    await writeFile(path.join(library, 'Original.md'), original);
    let text = original.replace('# Original', '# Local version');
    await assert.rejects(saveAsOutside(vault, parent, 'Copy.md', null, text), /already used/);
    await assert.rejects(readFile(path.join(outside, 'Copy.md')));
    text = text.replace('22/3a', '23');
    await writeFile(path.join(outside, '23-Existing.md'), '# Existing');
    await assert.rejects(saveAsOutside(vault, parent, 'Copy.md', null, text), /already used/);
    const local = text.replace('23', '24');
    const output = await saveAsOutside(vault, parent, 'Copy.md', null, local);
    assert.ok(output.includes('card_id: "24"\nkaster_filename: explicit\n'));
    assert.equal(await readFile(path.join(outside, 'Copy.md'), 'utf8'), output);
    assert.equal(await readFile(path.join(library, 'Original.md'), 'utf8'), original);
    await assert.rejects(saveAsOutside(vault, parent, 'a/b.md', null, local), /Markdown filename/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
