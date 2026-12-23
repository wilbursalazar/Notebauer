import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { moveInstalledFolders, vaultThemeStore } from './installed.ts';
import { encodeThemeFile, installedThemes, installTheme, themeFileFor } from './themes.ts';
import { listSnippets } from './snippets.ts';
import { Vault } from './vault.ts';

async function vault(files: Record<string, string>, run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-installed-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    await run(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('add-ons and snippets move from the hidden .notebauer folder to Notebauer/, settings stay', () => vault({
  '.notebauer/addons/word-count/manifest.json': '{}', '.notebauer/addons/word-count/README.md': '# Read me',
  '.notebauer/snippets/wide.css': 'body{}', '.notebauer/appearance.json': '{"enabledCssSnippets":["wide"]}',
  'Quick/Card.md': '# Card',
}, async root => {
  const fs = await nodeFileSystem(root);
  assert.deepEqual(await moveInstalledFolders(fs), []);
  assert.ok(existsSync(path.join(root, 'Notebauer/Add-ons/word-count/manifest.json')));
  assert.ok(existsSync(path.join(root, 'Notebauer/Snippets/wide.css')));
  assert.ok(!existsSync(path.join(root, '.notebauer/addons')));
  assert.ok(existsSync(path.join(root, '.notebauer/appearance.json')));
  assert.deepEqual((await listSnippets(fs)).map(s => [s.name, s.enabled]), [['wide', true]]);
  // The Notebauer folder is not part of the card library, so an add-on's README is not a card.
  const { cards, folders } = await new Vault(fs).listWithFolders();
  assert.deepEqual(cards.map(card => card.id), ['Quick/Card.md']);
  assert.ok(!folders.some(folder => folder.startsWith('Notebauer')));
  assert.deepEqual(await moveInstalledFolders(fs), []);
}));

test('when Notebauer/Add-ons exists, clashing names stay behind and are reported', () => vault({
  '.notebauer/addons/a/manifest.json': 'old', '.notebauer/addons/b/manifest.json': 'b',
  'Notebauer/Add-ons/a/manifest.json': 'new',
}, async root => {
  assert.deepEqual(await moveInstalledFolders(await nodeFileSystem(root)), ['.notebauer/addons/a']);
  assert.equal(readFileSync(path.join(root, 'Notebauer/Add-ons/a/manifest.json'), 'utf8'), 'new');
  assert.ok(existsSync(path.join(root, 'Notebauer/Add-ons/b/manifest.json')));
}));

test('themes are .notebauer-theme files in Notebauer/Themes, one per id', () => vault({}, async root => {
  const store = vaultThemeStore(await nodeFileSystem(root));
  const pencil = themeFileFor('pencil')!;
  const mine = { ...pencil, id: 'my-pencil', name: 'My Pencil' };
  await installTheme(store, encodeThemeFile(mine));
  assert.deepEqual(readdirSync(path.join(root, 'Notebauer/Themes')), ['My Pencil.notebauer-theme']);
  await installTheme(store, encodeThemeFile({ ...mine, name: 'Pencil Two' }));
  assert.deepEqual(readdirSync(path.join(root, 'Notebauer/Themes')), ['Pencil Two.notebauer-theme']);
  await installTheme(store, encodeThemeFile({ ...mine, id: 'other-pencil' }));
  assert.deepEqual((await installedThemes(store)).map(t => t.id).sort(), ['my-pencil', 'other-pencil']);
  await store.remove('my-pencil');
  assert.deepEqual((await installedThemes(store)).map(t => t.id), ['other-pencil']);
}));

test('removing an add-on switches it off and moves its folder to the Trash', () => vault({
  'Notebauer/Add-ons/word-count/manifest.json': '{}', '.notebauer/community-addons.json': '["word-count","other"]',
}, async root => {
  const { removeAddon, ENABLED_ADDONS_FILE } = await import('./addons.ts');
  const trashed: string[] = [];
  const fs = await nodeFileSystem(root, async absolute => { trashed.push(absolute); await rm(absolute, { recursive: true }); });
  // Where there is no Trash (a folder in the app itself on iPhone), a failed removal leaves the add-on on.
  const noTrash = Object.assign(Object.create(fs), { trash: async () => { throw new Error('Trash is not available for this folder.'); } });
  const before = await fs.readText(ENABLED_ADDONS_FILE);
  await assert.rejects(removeAddon(noTrash, 'word-count'), /Trash is not available/);
  assert.equal(await fs.readText(ENABLED_ADDONS_FILE), before);
  await removeAddon(fs, 'word-count');
  assert.equal(trashed.length, 1); assert.ok(trashed[0].endsWith('/Notebauer/Add-ons/word-count'));
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, '.notebauer/community-addons.json'), 'utf8')), ['other']);
  await assert.rejects(removeAddon(fs, '../Quick'));
  await assert.rejects(removeAddon(fs, 'word-count'));
}));
