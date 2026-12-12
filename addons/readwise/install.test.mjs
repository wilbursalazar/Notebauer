import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';


test('authenticate, page and select live Readwise highlights', async t => {
  const id = 'readwise';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  let status = 401;
  const services = { prompt, accountGet: async (manifest, url) => {
    assert.equal(manifest.permissions.credential, 'readwise');
    const page = new URL(url).searchParams.get('pageCursor');
    const data = page === 'a+b' ? { results: [
      { user_book_id: 8, title: 'Book', highlights: [
        { text: 'Deleted', is_deleted: true }, { text: 'Passage', note: 'Note' },
      ] },
    ] } : { results: [], nextPageCursor: 'a+b' };
    return { status, text: JSON.stringify(data) };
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
    const run = () => host.run(id + ':import');
    await run();
    assert.match(notices.pop(), /token/);
    status = 200;
    answers.push(null, 0, 0);
    await run();
    assert.equal(writes.length, 0);
    await run();
    assert.equal(writes.length, 1, notices.join());
    const card = await fs.readText('Readwise 8.md');
    assert.match(card, /> Passage\n\nNote — Note/);
    assert.doesNotMatch(card, /Deleted/);
  } finally {
    await host.stop();
  }
});
