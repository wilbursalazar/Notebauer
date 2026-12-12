import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { SearchIndex } from '../../packages/core/src/search.ts';
import { describe } from '../../packages/core/src/vault.ts';
import csv from '../../apps/desktop/addon-csv.cjs';

test('install and compare Link Review to the native resolver without changing cards', async t => {
  const id = 'link-review';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  const index = new SearchIndex();
  const notes = new Map(), reads = [], reports = [], dialogs = [];
  const put = (path, text) => {
    notes.set(path, text);
    index.update(describe(path, text, null), text);
  };
  const services = {
    queryCards: query => index.queryCards(query),
    prompt: async (_, label, choices) => {
      dialogs.push({ label, choices });
      return prompt();
    },
    readCard: async path => {
      reads.push(path);
      if (!notes.has(path)) throw Error('Card moved');
      return notes.get(path);
    },
    file: async (manifest, action, rows) => {
      assert.deepEqual(manifest.permissions, { files: ['saveCsv'] });
      assert.equal(action, 'saveCsv');
      reports.push(csv.parseCsv(csv.encodeCsv(rows).slice(1)));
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
    const run = () => host.run(id + ':review');
    await run();
    assert.match(notices.pop(), /No indexed/);
    put('Folder/A.md', '[[../B#top|name]]');
    put('B.md', '[[/Folder/A.md]]');
    await run();
    assert.match(notices.pop(), /All wiki links/);
    const source = [
      '---', 'title: [[Metadata]]', '---',
      '[[../B#heading|B]] [[./Café]] [[/Other/Twin]] [[A]]',
      '[[Twin|choose]] [[Missing#section]] [[../../Oops]]',
      '~~~', '[[Fenced]]', '~~~',
      '\x60[[Code]]\x60 ![[Image]] \\[[Escaped]]', '    [[Indented]]',
    ].join('\r\n');
    put('Folder/A.md', source);
    put('Folder/Cafe\u0301.md', 'plain');
    put('Folder/Twin.md', '[[/Folder/Twin]]');
    put('Other/Twin.md', 'plain');
    for (let i = 0; i < 101; i++) put('Plain' + i + '.md', 'No links');
    assert.deepEqual(index.linkTargets('Folder/A.md', source),
      ['B.md', 'Folder/Cafe\u0301.md', 'Other/Twin.md', 'Folder/A.md', null, null, null]);
    reads.length = 0;
    answers.push(1, 0, 1, 2, 48, 48, 47, 3);
    await run();
    assert.equal(answers.length, 0, notices.join());
    assert.deepEqual(reads.sort(), ['B.md', 'Folder/A.md', 'Folder/Twin.md']);
    assert.match(dialogs[0].label, /2 missing · 1 ambiguous · 102 without/);
    assert.ok(dialogs.some(dialog => dialog.label.endsWith('48–94')));
    assert.match(notices[0], /Folder\/Twin.md.*Other\/Twin.md/);
    const report = reports[0];
    assert.equal(report.length, 106);
    assert.deepEqual(report[1], ['Missing', 'Folder/A.md', '5', 'Missing', '']);
    assert.equal(report[2][3], '../../Oops');
    assert.equal(report[3][0], 'Ambiguous');
    assert.ok(report.some(row => row[0] === 'No incoming links' && row[1] === 'Folder/Twin.md'));
    await run();
    assert.equal(reports.length, 1);
    notes.delete('B.md');
    await run();
    assert.match(notices.pop(), /Card moved/);
    assert.equal(reports.length, 1);
    assert.deepEqual(writes, []);
  } finally {
    await host.stop();
  }
});
