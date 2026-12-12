import { parseFlashcard } from '../../packages/core/src/flashcards.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { Vault } from '../../packages/core/src/vault.ts';

test('sync Instapaper safely across interruptions, edits and deletions', async t => {
  const id = 'instapaper';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  const requests = [];
  let status = 403;
  let page = { bookmarks: [{ id: 7, title: 'Original', description: '%% back %%', url: 'https://example.org/{{c1::example}}' }], total: 1 };
  const services = {
    prompt, readCard: path => fs.readText(path),
    modifyCard: (path, text, expected) => new Vault(fs).save(path, expected, text),
    accountGet: async (manifest, url) => {
      assert.equal(manifest.permissions.credential, 'instapaper');
      requests.push(new URL(url).searchParams.get('since'));
      return { status, text: JSON.stringify(page) };
    },
  };
  const root = await mkdtemp(tmpdir() + '/nb-addon-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const files = await Promise.all(['manifest.json', 'main.js'].map(async name => {
    const data = await readFile(new URL(name, import.meta.url));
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
  const notices = [], writes = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error('Already exists'); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const sync = () => host.run(id + ':sync');
    answers.push(null, 0, 0, 0, 0, 0);
    await sync();
    assert.equal(requests.length, 0);
    await sync();
    assert.match(notices.pop(), /token/);
    status = 200;
    await sync();
    assert.deepEqual(requests, ['1', '1']);
    assert.equal(writes.length, 1, notices.join());
    assert.ok(writes[0].includes('%%') && writes[0].includes('example'));
    assert.ok(!parseFlashcard('Imported.md', writes[0]), 'Imported plain text became a flashcard');
    assert.doesNotMatch(writes[0], /^\s*[-*+]\s+\[ \]/m);
    assert.ok(writes[0].includes('https://example.org/%7B%7Bc1::example%7D%7D'));
    page.bookmarks[0].title = 'Updated';
    await sync();
    assert.ok(Number(requests.at(-1)) > 1);
    const path = 'Instapaper 7.md';
    assert.match(await fs.readText(path), /Updated/);
    await fs.writeText(path, 'Personal edit');
    await sync();
    assert.match(notices.pop(), /1 edited/);
    page = { bookmarks: [], deleted_ids: [7], total: 1 };
    await sync();
    assert.equal(await fs.readText(path), 'Personal edit');
  } finally {
    await host.stop();
  }
});
