import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { Vault } from '../../packages/core/src/vault.ts';

test('capture notes and tasks, preserve unrelated cards and concurrent edits', async t => {
  const id = 'quick-capture';
  let input = null, conflict = false, path;
  const services = {
    prompt: async () => input,
    readCard: name => fs.readText(name),
    createCard: async (name, text) => {
      assert.equal(await fs.stat(name), null);
      path = name;
      await fs.writeText(name, text);
      return name;
    },
    modifyCard: async (name, text, expected) => {
      if (conflict) await fs.writeText(name, expected + 'Local edit');
      return new Vault(fs).save(name, expected, text);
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
  const context = vm.createContext({ setTimeout, crypto, TextEncoder, postMessage: data => port2.postMessage(data) });
  context.self = context;
  port2.onmessage = event => context.onmessage(event);
  vm.runInContext(addonScript(installed, release.manifest.apiVersion), context);
  const notices = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    ...services,
  });
  try {
    assert.ok(await host.start());
    const note = () => host.run(id + ':note');
    await note();
    input = '  ';
    await note();
    assert.equal(path, undefined);
    input = 'Review [[Sources]]';
    await note();
    assert.match(path, /^Capture inbox \d{4}-\d\d-\d\d\.md$/, notices.join());
    const first = await fs.readText(path);
    assert.match(first, /- \d\d:\d\d Review \[\[Sources\]\]\n$/);
    input = 'Call\nSam';
    await host.run(id + ':task');
    const both = await fs.readText(path);
    assert.ok(both.startsWith(first));
    assert.match(both, /- \[ \] \d\d:\d\d Call Sam\n$/);
    conflict = true;
    await note();
    assert.equal(await fs.readText(path), both + 'Local edit');
    assert.match(notices.pop(), /changed on disk/);
    await fs.writeText(path, '# Another card');
    await note();
    assert.equal(await fs.readText(path), '# Another card');
    assert.match(notices.pop(), /skipped/);
  } finally {
    await host.stop();
  }
});
