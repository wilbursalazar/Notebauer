// CSS snippets (new: Swift has none). Obsidian's layout: Notebauer/Snippets/*.css, enabledCssSnippets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { ensureSnippetsFolder, listSnippets, setSnippetEnabled, snippetStyles } from './snippets.ts';
import { Vault } from './vault.ts';

test('snippets are listed, switched on in appearance.json, and stay out of the cards', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-snippets-'));
  try {
    await writeFile(path.join(root, 'Card.md'), '# Card\n');
    const fs = await nodeFileSystem(root);
    assert.deepEqual(await listSnippets(fs), []);
    assert.equal(await ensureSnippetsFolder(fs), 'Notebauer/Snippets');
    await writeFile(path.join(root, 'Notebauer/Snippets/wide cards.css'), '.preview { padding: 0; }');
    await writeFile(path.join(root, 'Notebauer/Snippets/Ink 10.css'), ':root { --ink: #111; }');
    await writeFile(path.join(root, 'Notebauer/Snippets/Ink 2.css'), ':root { --ink: #222; }');
    await writeFile(path.join(root, 'Notebauer/Snippets/notes.txt'), 'not css');
    await writeFile(path.join(root, 'Notebauer/Snippets/huge.css'), 'a'.repeat(256 * 1024 + 1));
    await mkdir(path.join(root, '.notebauer'), { recursive: true });
    await writeFile(path.join(root, '.notebauer/appearance.json'), '{ "accentColor": "#123456" }');
    let snippets = await listSnippets(fs);
    assert.deepEqual(snippets.map(item => [item.name, item.enabled, Boolean(item.problem)]), [['huge', false, true], ['Ink 2', false, false], ['Ink 10', false, false], ['wide cards', false, false]]);
    assert.deepEqual(await setSnippetEnabled(fs, 'wide cards', true), ['wide cards']);
    await setSnippetEnabled(fs, 'Ink 2', true);
    await setSnippetEnabled(fs, 'huge', true);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, '.notebauer/appearance.json'), 'utf8')), { accentColor: '#123456', enabledCssSnippets: ['wide cards', 'Ink 2', 'huge'] });
    snippets = await listSnippets(fs);
    assert.deepEqual(snippetStyles(snippets), [{ name: 'Ink 2', css: ':root { --ink: #222; }' }, { name: 'wide cards', css: '.preview { padding: 0; }' }]);
    assert.deepEqual(await setSnippetEnabled(fs, 'Ink 2', false), ['wide cards', 'huge']);
    // The settings folder never shows up as cards or folders.
    const { cards, folders } = await new Vault(fs).listWithFolders();
    assert.deepEqual(cards.map(card => card.id), ['Card.md']);
    assert.ok(!folders.some(folder => folder.startsWith('.')));
    await assert.rejects(fs.readText('.other/x.css'));
    await assert.rejects(fs.readText('Folder/.notebauer/x.css'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('switching a theme snippet off is remembered in appearance.json beside the other snippet settings', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { nodeFileSystem } = await import('./node/node-fs.ts');
  const { setSnippetEnabled, setThemeSnippetEnabled, disabledThemeSnippets } = await import('./snippets.ts');
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-theme-snippets-'));
  try {
    const fs = await nodeFileSystem(root, async () => {});
    assert.deepEqual(await disabledThemeSnippets(fs), []);
    await setSnippetEnabled(fs, 'mine', true);
    await setThemeSnippetEnabled(fs, 'vespers/Illumination', false);
    assert.deepEqual(await disabledThemeSnippets(fs), ['vespers/Illumination']);
    const saved = JSON.parse(await readFile(path.join(root, '.notebauer', 'appearance.json'), 'utf8'));
    assert.deepEqual(saved, { enabledCssSnippets: ['mine'], disabledThemeSnippets: ['vespers/Illumination'] });
    await setThemeSnippetEnabled(fs, 'vespers/Illumination', true);
    assert.deepEqual(await disabledThemeSnippets(fs), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});
