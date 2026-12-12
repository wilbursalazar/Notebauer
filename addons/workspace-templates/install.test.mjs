import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { Drafts, FOLDERS } from '../../packages/core/src/drafts.ts';
import { SearchIndex } from '../../packages/core/src/search.ts';
import { Vault } from '../../packages/core/src/vault.ts';
import { parseFlashcard } from '../../packages/core/src/flashcards.ts';
import { replaceDraftBody } from '../../packages/ui/src/desktop/card-addons.js';

async function install(t, fs, id, services = {}) {
  const files = await Promise.all(['manifest.json', 'main.js'].map(async name => {
    const data = await readFile(new URL('../' + id + '/' + name, import.meta.url));
    return { webkitRelativePath: id + '/' + name, size: data.length, arrayBuffer: async () => data };
  }));
  const { release, code } = await readAddonFolder(files);
  await installAddon(fs, release, code, null);
  const installed = await readAddonCode(fs, id, release.manifest);
  assert.equal(installed, code);
  const { port1, port2 } = new MessageChannel();
  port1.terminate = () => { port1.close(); port2.close(); };
  t.after(port1.terminate);
  const context = vm.createContext({ setTimeout, crypto, TextEncoder, postMessage: data => port2.postMessage(data) });
  context.self = context;
  port2.onmessage = event => context.onmessage(event);
  vm.runInContext(addonScript(installed, release.manifest.apiVersion), context);
  return new AddonHost(release.manifest, port1, { fs, ...services });
}

test('install, register, save and unload four native templates', async t => {
  const id = 'workspace-templates';
  const root = await mkdtemp(tmpdir() + '/nb-addon-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const host = await install(t, fs, id);
  const vault = new Vault(fs);
  const drafts = new Drafts(vault);
  try {
    assert.ok(await host.start());
    assert.equal(host.templates.size, 4);
    assert.equal(host.commands.size, 0);
    assert.deepEqual(await vault.list(), []);
    const ids = new Set();
    for (const [key, kind] of Object.entries({ compare: 'research', recall: 'research', decision: 'quick', weekly: 'quick' })) {
      const template = host.templates.get('addon:' + id + ':' + key);
      assert.equal(template.kind, kind);
      assert.doesNotMatch(template.markdown, /^- \[ \][ \t]+\S/m);
      for (const portrait of [true, false]) {
        const raw = await drafts.beginDraft(kind, portrait);
        const text = replaceDraftBody(raw, template.markdown);
        const card = await drafts.publish(FOLDERS[kind], template.name, text, true, false);
        assert.equal(await vault.read(card.id), text);
        assert.equal(card.kind, kind);
        assert.equal(card.portrait, portrait);
        assert.ok(card.uid);
        ids.add(card.uid);
        assert.equal(parseFlashcard(card.id, text), null);
        await assert.rejects(drafts.publish(FOLDERS[kind], template.name, 'overwrite', true, true));
        assert.equal(await vault.read(card.id), text);
      }
    }
    assert.equal(ids.size, 8);
    assert.equal((await vault.list()).length, 8);
  } finally {
    await host.stop();
  }
  assert.equal(host.templates.size, 0);
  assert.equal((await vault.list()).length, 8);
});

test('completed prompts work with Anki Bridge and Task Roundup', async t => {
  const root = await mkdtemp(tmpdir() + '/nb-templates-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const vault = new Vault(fs);
  const drafts = new Drafts(vault);
  const index = new SearchIndex();
  const answers = ['Recall', 0, 0, 'Study', 0, 0];
  const created = [];
  const services = {
    prompt: async () => answers.shift() ?? null,
    queryCards: query => index.queryCards(query),
    readCard: path => vault.read(path),
    createCard: async (path, text) => {
      await fs.writeText(path, text, { createOnly: true });
      created.push(text);
      return path;
    },
    notice() {},
  };
  const templates = await install(t, fs, 'workspace-templates');
  const anki = await install(t, fs, 'anki-bridge', services);
  const tasks = await install(t, fs, 'task-roundup', services);
  for (const host of [templates, anki, tasks]) {
    t.after(() => host.stop());
    assert.ok(await host.start());
  }
  for (const template of templates.templates.values()) {
    let body = template.markdown;
    if (template.name === 'Recall practice') body = body.replace('Q:\nA:', 'Q: Largest planet?\nA: Jupiter');
    if (template.name === 'Decision record') body = body.replace('- [ ]', '- [ ] Send minutes');
    const text = replaceDraftBody(await drafts.beginDraft(template.kind, false), body);
    const card = await drafts.publish(FOLDERS[template.kind], template.name, text, true, false);
    index.update(card, text);
  }
  await anki.run('anki-bridge:from-note');
  await tasks.run('task-roundup:collect');
  assert.equal(created.length, 2);
  const flashcard = parseFlashcard('Result.md', created[0]);
  assert.equal(flashcard.front, 'Largest planet?');
  assert.equal(flashcard.back, 'Jupiter');
  assert.match(created[1], /Send minutes/);
  assert.doesNotMatch(created[1], /Weekly review/);
});
