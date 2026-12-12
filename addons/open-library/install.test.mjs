import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';


test('search, cancel and import only valid Open Library works', async t => {
  const id = 'open-library';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  let status = 503;
  const services = { prompt, networkGet: async (_, url) => {
    assert.equal(new URL(url).searchParams.get('q'), 'A & B');
    return { status, text: JSON.stringify({ docs: [
      { key: '../bad', title: 'Ignore' },
      { key: '/works/OL12W', title: '[Book]', author_name: ['Writer'], first_publish_year: 1984 },
    ] }) };
  } };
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
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error('Already exists'); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = () => host.run(id + ':search');
    answers.push('A & B', 'A & B', null, 'A & B', 0, 'A & B', 0);
    await run();
    assert.match(notices.pop(), /503/);
    status = 200;
    await run();
    assert.equal(writes.length, 0);
    await run();
    await run();
    assert.match(notices.pop(), /Already exists/);
    assert.equal(writes.length, 1);
    const card = await fs.readText('Open Library OL12W.md');
    assert.ok(card.includes('\\[Book\\]'));
    assert.match(card, /Writer[\s\S]*1984[\s\S]*openlibrary.org\/works\/OL12W/);
  } finally {
    await host.stop();
  }
});
