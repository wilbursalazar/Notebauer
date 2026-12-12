import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import csv from '../../apps/desktop/addon-csv.cjs';

test('reject incomplete Notion pages and round-trip both table commands', async t => {
  const id = 'notion-excel';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  const key = '01234567-89ab-cdef-0123-456789abcdef';
  const rows = [['Name', 'Code'], ['A|B', '001']];
  const saved = [];
  let truncated = true;
  const services = {
    prompt, readCard: path => fs.readText(path),
    queryCards: ({ match }) => ({ cards: [{ path: match + '.md' }], hasMore: false }),
    accountGet: async (manifest, url) => {
      assert.equal(manifest.permissions.credential, 'notion');
      assert.equal(url, 'https://api.notion.com/v1/pages/' + key + '/markdown');
      return { status: 200, text: JSON.stringify({ object: 'page_markdown', id: key, markdown: 'Body', truncated }) };
    },
    file: async (_, action, payload) => {
      if (action === 'openCsv') return csv.parseCsv('Name,Code\nA|B,001');
      if (action === 'openXlsx') return [{ name: 'Empty', rows: [] }, { name: 'Selected', rows }];
      saved.push([action, payload]);
      return true;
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
  const notices = [], writes = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error('Already exists'); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const notion = () => host.run(id + ':import-notion');
    answers.push(key.replaceAll('-', ''), key, 'Page');
    await notion();
    assert.match(notices.pop(), /incomplete/);
    assert.equal(writes.length, 0);
    truncated = false;
    await notion();
    assert.match(writes[0], /Body/);
    for (const suffix of ['', '-excel']) {
      const title = suffix ? 'Workbook' : 'Sheet';
      if (suffix) answers.push(1);
      answers.push(title, title, 0, 0);
      await host.run(id + ':import' + suffix);
      await host.run(id + ':export' + suffix);
      assert.deepEqual(saved.pop(), [suffix ? 'saveXlsx' : 'saveCsv', rows], notices.join());
    }
  } finally {
    await host.stop();
  }
});
