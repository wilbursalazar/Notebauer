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
import { parseTable } from '../../packages/core/src/blocks.ts';
import { parseFlashcard } from '../../packages/core/src/flashcards.ts';
import csv from '../../apps/desktop/addon-csv.cjs';

test('compare sources, preserve locators and reject partial results', async t => {
  const id = 'evidence-matrix';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  const index = new SearchIndex();
  const sources = new Map(), reads = [], reports = [];
  function put(path, text) {
    index.update(describe(path, text, null), text);
    sources.set(path, text);
  }
  const services = {
    prompt, queryCards: query => index.queryCards(query),
    readCard: async path => {
      reads.push(path);
      if (!sources.has(path)) throw Error('Source moved');
      return sources.get(path);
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
    const run = async (...choices) => {
      answers.push(...choices);
      await host.run(id + ':compare');
      assert.deepEqual(answers, [], notices.join());
    };
    await run(0, 'price, Price');
    assert.match(notices.pop(), /distinct/);
    await run(0, 'price, access');
    assert.match(notices.pop(), /No matching/);
    const original = [
      '---', 'label: price', '---', '# Price', '> Access rose | {{c1::test}}',
      '~~~', 'Price in code', '~~~', 'Café prices rose', 'Second price', 'Third price',
    ].join('\r\n');
    put('Research/One.md', original);
    put('Research/Two.md', 'x'.repeat(300) + ' ACCESS ' + 'y'.repeat(300) + '\n#reading');
    put('Research/Three.md', 'Not in scope');
    put('Quick/Other.md', 'Access restricted #reading');
    await run(0, 'Price, Access', null);
    assert.equal(reads.length, 0);
    await run(0, 'Price, Access', 0);
    assert.equal(writes.length, 1, notices.join());
    const table = parseTable(writes[0].split('\n').slice(4).join('\n').trim());
    assert.deepEqual(table.header, ['Source', 'price', 'access']);
    assert.equal(table.rows.length, 2);
    assert.ok(table.rows[0][0].includes('[[/Research/One.md]]'));
    assert.match(table.rows[0][1], /L9 · Café prices rose.*L10 · Second price/);
    assert.match(table.rows[0][2], /L5 · Access rose/);
    assert.match(table.rows[1][2], /…x+ ACCESS y+…/);
    assert.doesNotMatch(writes[0], /Third price|Price in code|Quick\/Other/);
    assert.equal(parseFlashcard('Matrix.md', writes[0]), null);
    assert.equal(sources.get('Research/One.md'), original);
    await run(1, '#reading', 'price, access', 1);
    assert.deepEqual(reports[0].slice(1).map(row => row[0]), ['Quick/Other.md', 'Research/Two.md']);
    for (let i = 0; i < 101; i++) put('Archive/' + i + '.md', 'price and access');
    await run(2, 'Archive', 'price, access', 1);
    assert.equal(reports[1].length, 102);
    await run(0, 'price, access', 2);
    assert.deepEqual(reports[2][0], ['Source', 'Line', 'Themes', 'Passage']);
    assert.equal(reports[2].length, 6);
    assert.deepEqual(reports[2][4], ['Research/One.md', '11', 'price', 'Third price']);
    assert.equal(reports[2][5][3].length, 608);
    sources.delete('Research/Two.md');
    await run(0, 'price, access', 0);
    assert.match(notices.pop(), /Source moved/);
    assert.equal(writes.length, 1);
  } finally {
    await host.stop();
  }
});
