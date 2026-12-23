import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Drafts } from './drafts.ts';
import { deckContents, trashDeck } from './flashcard-cards.ts';
import { nodeFileSystem } from './node/node-fs.ts';
import { Vault } from './vault.ts';

async function vaultWith(files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), 'deck-')), trashed: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  const bin = await mkdtemp(path.join(tmpdir(), 'bin-'));
  const fs = await nodeFileSystem(root, async absolute => { trashed.push(path.relative(fs.location, absolute)); await rename(absolute, path.join(bin, String(trashed.length))); });
  const there = (name: string) => stat(path.join(root, name)).then(() => true, () => false);
  return { drafts: new Drafts(new Vault(fs)), trashed, there, done: () => Promise.all([rm(root, { recursive: true }), rm(bin, { recursive: true })]) };
}
const made = 'Q\n\n%% back %%\n\nA\n', flash = `---\nnotebauer_kind: flashcard\n---\n${made}`;

test('a deck of flashcards goes to the Trash as one folder, subdecks and all', async () => {
  const v = await vaultWith({ 'Latin/a.md': flash, 'Latin/Verbs/b.md': made, 'Other/c.md': flash, 'Other/filed.md': `---\ndeck: Latin\nnotebauer_kind: flashcard\n---\n${made}`, 'Latin II/d.md': flash });
  const { going, staying } = await deckContents(v.drafts, 'Latin');
  assert.deepEqual([going.sort(), staying], [['Latin/Verbs/b.md', 'Latin/a.md', 'Other/filed.md'], 0]);
  const result = await trashDeck(v.drafts, 'Latin', going);
  assert.equal(result.left, false);
  assert.deepEqual(v.trashed, ['Latin', 'Other/filed.md']);
  assert.ok(await v.there('Other/c.md') && await v.there('Latin II/d.md'));
  await v.done();
});

test('your own notes, other files and cards added since stay where they are', async () => {
  const v = await vaultWith({ 'D/a.md': flash, 'D/note.md': '# A note\n\nIn {{c1::325}} they met.\n', 'D/zettel.md': `---\ncard_id: "21/3"\n---\n# Z\n${made}`,
    'D/plain.md': '# Only words\n', 'D/Sub/b.md': flash, 'D/Pictures/p.png': 'x' });
  const { going, staying } = await deckContents(v.drafts, 'D');
  assert.deepEqual([going.sort(), staying], [['D/Sub/b.md', 'D/a.md'], 2]);
  await writeFile(path.join(v.drafts.vault.fs.location, 'D/Sub/late.md'), flash);
  const result = await trashDeck(v.drafts, 'D', going);
  assert.deepEqual([result.trashed.sort(), result.left], [['D/Sub/b.md', 'D/a.md'], true]);
  for (const name of ['D/note.md', 'D/zettel.md', 'D/plain.md', 'D/Pictures/p.png', 'D/Sub/late.md']) assert.ok(await v.there(name), name);
  await v.done();
});

test('Default can’t be deleted', async () => {
  const v = await vaultWith({ 'a.md': flash });
  assert.deepEqual(await deckContents(v.drafts, 'Default'), { going: [], staying: 0 });
  await v.done();
});
