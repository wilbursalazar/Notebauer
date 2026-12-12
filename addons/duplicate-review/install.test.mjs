import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

test('install and review matching titles without reading or editing originals', async t => {
  const id = 'duplicate-review';
  const cards = [{ title: 'Café', path: 'A/Cafe.md' }];
  const services = { listCards: async () => cards };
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
  const notices = [], writes = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    createCard: async (path, text) => { await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = () => host.run(id + ':review');
    await run();
    assert.match(notices.pop(), /No duplicate/);
    assert.equal(writes.length, 0);
    cards.push({ title: '  CAFE\u0301 ', path: 'B/Cafe.md' }, { title: 'Cafe', path: 'Other.md' });
    await run();
    assert.equal(writes.length, 1, notices.join());
    assert.ok(writes[0].includes('[[/A/Cafe.md]]') && writes[0].includes('[[/B/Cafe.md]]'));
    assert.ok(!writes[0].includes('Other.md'));
  } finally {
    await host.stop();
  }
});
