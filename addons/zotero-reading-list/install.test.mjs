import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import csv from '../../apps/desktop/addon-csv.cjs';

test('install and import Zotero collections through the CSV permission', async t => {
  const id = 'zotero-reading-list';
  let source = null;
  const answers = [];
  const services = {
    file: async (manifest, action) => {
      assert.deepEqual(manifest.permissions.files, ['openCsv']);
      assert.equal(action, 'openCsv');
      return source === null ? null : csv.parseCsv(source);
    },
    prompt: async () => answers.shift() ?? null,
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
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error("Already exists"); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = () => host.run(id + ':import');
    await run();
    source = 'A,B\n1,2';
    await run();
    assert.match(notices.pop(), /Zotero CSV/);
    source = '"unfinished';
    await run();
    assert.match(notices.pop(), /Unclosed CSV/);
    source = 'Key,Item Type,Title,Author,Publication Year,DOI,Abstract Note,File Attachments\n' +
      'A,book,"Book, One","Doe, Jane",2021,10.1234/a(b),First abstract,/private/path\n' +
      'A,book,Duplicate,,,,,\nB,book,![bad](url),,,javascript:bad,,\nC,book,,,,,,';
    await run();
    answers.push(0, '../bad');
    await run();
    assert.equal(writes.length, 0);
    answers.push(0, 'Seminar', 1, 'Annotated', 1, 'Seminar');
    await run();
    await run();
    await run();
    assert.match(notices.pop(), /Already exists/);
    assert.equal(writes.length, 2);
    assert.equal(await fs.readText('Reading list - Seminar.md'), writes[0]);
    assert.equal(writes[0].match(/- \[ \]/g).length, 2);
    assert.ok(writes[0].includes('Book, One — Doe, Jane · 2021'));
    assert.ok(writes[0].includes('https://doi.org/10.1234/a%28b%29'));
    assert.ok(writes[0].includes('\\!\\[bad\\]'));
    assert.doesNotMatch(writes[0], /Duplicate|abstract|private|javascript/);
    assert.match(writes[1], /First abstract/);
  } finally {
    await host.stop();
  }
});
