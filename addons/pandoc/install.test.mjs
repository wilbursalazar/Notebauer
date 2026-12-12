import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { chooseFile } from '../../apps/desktop/addon-files.cjs';

test('convert Word and OpenDocument through the desktop file service', async t => {
  const id = 'pandoc';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  let file;
  const dialog = {
    showOpenDialog: async () => file ? { filePaths: [file] } : { canceled: true },
    showSaveDialog: async () => ({ filePath: file }),
  };
  const services = {
    prompt, readCard: path => fs.readText(path),
    queryCards: () => ({ cards: [{ path: 'Essay.md' }], hasMore: false }),
    file: (_, action, payload, signal) => chooseFile(dialog, null, id, action, payload, () => {}, signal),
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
  const notices = [], writes = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error('Already exists'); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const open = () => host.run(id + ':import');
    await open();
    assert.equal(writes.length, 0);
    await fs.writeText('Essay.md', '# Essay\n\nCafé **sample**\n');
    for (const [choice, format] of ['docx', 'odt'].entries()) {
      file = root + '/export.' + format;
      answers.push('Essay', 0, choice, 'Returned ' + format);
      await host.run(id + ':export');
      assert.match(notices.pop(), /Saved/);
      await open();
      assert.match(await fs.readText('Returned ' + format + '.md'), /Café \*\*sample\*\*/);
    }
    file = root + '/missing.docx';
    await open();
    assert.equal(writes.length, 2);
    assert.match(notices.pop(), /Could not read/);
  } finally {
    await host.stop();
  }
});
