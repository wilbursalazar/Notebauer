// Community add-ons (new: Swift has none). Obsidian's layout (Notebauer/Add-ons/<id>/manifest.json
// and main.js, community-addons.json), run in a worker that can only call the add-on API. Here the
// worker is a node:vm context wired to the host the way a browser Worker is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { nodeFileSystem } from './node/node-fs.ts';
import { existsSync } from 'node:fs';

// The add-ons themselves live apart from the app; their tests run only beside a checkout of them in ./addons.
const ADDONS_SKIP = existsSync(new URL('../../../addons', import.meta.url)) ? false : 'the add-ons live apart from the app';
import {
  AddonHost, addonScript, ensureAddonsFolder, listAddons, parseManifest, readAddonCode, setAddonEnabled,
  type AddonPort, type AddonServices,
} from './addons.ts';
import { SearchIndex } from './search.ts';
import { describe, Vault } from './vault.ts';

const manifest = (fields: Record<string, unknown> = {}) => JSON.stringify({ id: 'word-count', name: 'Word Count', version: '1.0.0', ...fields });

/** A worker made of a vm context: no require, no process, no fetch, only what a Worker gives. */
function vmWorker(code: string, version = 1): AddonPort {
  const port: AddonPort = { postMessage: () => {}, onmessage: null, terminate: () => { dead = true; } };
  let dead = false;
  const context: Record<string, any> = vm.createContext({ setTimeout, crypto, TextEncoder, console: { log() {} } });
  context.self = context;
  context.postMessage = (message: unknown) => { const data = structuredClone(message); setImmediate(() => { if (!dead) port.onmessage?.({ data }); }); };
  port.postMessage = message => { const data = structuredClone(message); setImmediate(() => { if (!dead) context.onmessage?.({ data }); }); };
  vm.runInContext(addonScript(code, version), context);
  return port;
}

async function services(root: string, notices: string[]): Promise<AddonServices> {
  const fs = await nodeFileSystem(root);
  const vault = new Vault(fs);
  const index = new SearchIndex();
  return {
    queryCards: filters => index.queryCards(filters),
    fs,
    async listCards() { return (await vault.list()).map((card: any) => ({ path: card.id, title: card.title })); },
    readCard: id => vault.read(id),
    async createCard(id, text) { if (await fs.stat(id)) throw new Error('That card already exists.'); await fs.writeText(id, text); index.update(describe(id, text, null), text); return id; },
    async modifyCard(id, text, expected) { await vault.save(id, expected ?? await vault.read(id), text); return id; },
    notice: (addon, message) => notices.push(`${addon.name}: ${message}`),
  };
}

test('manifests are checked like Obsidian’s: the folder is the ID', () => {
  assert.deepEqual(parseManifest(manifest({ description: 'Counts words.', author: 'W' }), 'word-count'),
    { id: 'word-count', name: 'Word Count', version: '1.0.0', apiVersion: 1, description: 'Counts words.', author: 'W' });
  assert.throws(() => parseManifest(manifest(), 'other'), /folder must be named “word-count”/);
  assert.throws(() => parseManifest(manifest({ id: 'Word Count' }), 'Word Count'), /lower-case/);
  assert.throws(() => parseManifest(manifest({ version: 'soon' }), 'word-count'), /version/);
  assert.throws(() => parseManifest(manifest({ apiVersion: 3 }), 'word-count'), /API 3/);
  assert.throws(() => parseManifest('{', 'word-count'), /not valid JSON/);
});

test('add-ons are listed, switched on in community-addons.json, and stay out of the cards', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addons-'));
  try {
    await writeFile(path.join(root, 'Card.md'), '# Card\n');
    const fs = await nodeFileSystem(root);
    assert.deepEqual(await listAddons(fs), []);
    assert.equal(await ensureAddonsFolder(fs), 'Notebauer/Add-ons');
    await mkdir(path.join(root, 'Notebauer/Add-ons/word-count'));
    await writeFile(path.join(root, 'Notebauer/Add-ons/word-count/manifest.json'), manifest());
    await writeFile(path.join(root, 'Notebauer/Add-ons/word-count/main.js'), '');
    await mkdir(path.join(root, 'Notebauer/Add-ons/broken'));
    await writeFile(path.join(root, 'Notebauer/Add-ons/broken/manifest.json'), manifest({ id: 'broken' }));
    const listed = await listAddons(fs);
    assert.deepEqual(listed.map(item => [item.manifest.id, item.enabled, item.problem ?? null]), [['broken', false, 'There is no main.js.'], ['word-count', false, null]]);
    assert.deepEqual(await setAddonEnabled(fs, 'word-count', true), ['word-count']);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, '.notebauer/community-addons.json'), 'utf8')), ['word-count']);
    assert.equal((await listAddons(fs)).find(item => item.manifest.id === 'word-count')?.enabled, true);
    assert.deepEqual(await setAddonEnabled(fs, 'word-count', false), []);
    await assert.rejects(setAddonEnabled(fs, '../x', true), /not an add-on ID/);
    await writeFile(path.join(root, 'Notebauer/Add-ons/word-count/main.js'), 'x'.repeat(2 * 1024 * 1024 + 1));
    await assert.rejects(readAddonCode(fs, 'word-count'), /larger than 2 MB/);
    assert.deepEqual((await new Vault(fs).list()).map(card => card.id), ['Card.md']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an add-on adds commands and templates, reads and writes cards, keeps data, and unloads', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addon-run-'));
  try {
    await writeFile(path.join(root, 'Alpha.md'), '# Alpha\n\none two three\n');
    await mkdir(path.join(root, 'Notebauer/Add-ons/word-count'), { recursive: true });
    const notices: string[] = [];
    const code = `
      module.exports = {
        async onload(nb) {
          const saved = (await nb.data.load()) ?? { runs: 0 };
          await nb.commands.add({ id: 'count', name: 'Count Words', callback: async () => {
            const cards = await nb.vault.list();
            let words = 0;
            for (const card of cards) words += (await nb.vault.read(card.path)).split(/\\s+/).filter(Boolean).length;
            saved.runs++;
            await nb.data.save(saved);
            await nb.vault.create('Word count.md', '# Word count\\n\\n' + words + ' words\\n');
            await nb.ui.notice(words + ' words');
          } });
          await nb.templates.add({ id: 'meeting', name: 'Meeting', kind: 'quick', markdown: '# Meeting\\n\\n- ' });
          nb.events.on('card-saved', async card => { await nb.ui.notice('saved ' + card.path); });
        },
        async onunload() { await this.nb?.ui.notice('bye'); },
      };`;
    const host = await (async () => { const provided = await services(root, notices); return new AddonHost(parseManifest(manifest(), 'word-count'), vmWorker(code), provided); })();
    assert.equal(await host.start(), true);
    assert.deepEqual([...host.commands.values()], [{ id: 'word-count:count', addon: 'word-count', name: 'Count Words' }]);
    assert.equal(host.templates.get('addon:word-count:meeting')?.kind, 'quick');
    await host.run('word-count:count');
    assert.equal(await readFile(path.join(root, 'Word count.md'), 'utf8'), '# Word count\n\n5 words\n');
    assert.deepEqual(JSON.parse(await readFile(path.join(root, 'Notebauer/Add-ons/word-count/data.json'), 'utf8')), { runs: 1 });
    assert.deepEqual(notices, ['Word Count: 5 words']);
    host.emit('card-saved', { path: 'Alpha.md' });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(notices.at(-1), 'Word Count: saved Alpha.md');
    await host.stop();
    assert.equal(host.commands.size, 0);
    assert.equal(host.templates.size, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an add-on can only reach the API: no Node, no hidden files, no non-Markdown writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addon-sandbox-'));
  try {
    await writeFile(path.join(root, 'Alpha.md'), '# Alpha\n');
    await mkdir(path.join(root, 'Notebauer/Add-ons/word-count'), { recursive: true });
    const code = `
      const results = [];
      const attempt = async (label, run) => { try { await run(); results.push(label + ': allowed'); } catch (error) { results.push(label + ': ' + error.message); } };
      module.exports.onload = async nb => {
        results.push('require: ' + typeof require, 'process: ' + typeof process, 'fetch: ' + typeof fetch);
        await attempt('read config', () => nb.vault.read('.notebauer/community-addons.json'));
        await attempt('write script', () => nb.vault.create('evil.js', 'x'));
        await attempt('write outside', () => nb.vault.create('../outside.md', 'x'));
        await attempt('write config', () => nb.vault.modify('Notebauer/Add-ons/word-count/notes.md', 'x'));
        await attempt('unknown call', () => nb.vault.delete('Alpha.md'));
        await attempt('bad template', () => nb.templates.add({ id: 'x', name: 'X', kind: 'board', markdown: '# X' }));
        await nb.data.save(results);
      };`;
    const host = await (async () => { const provided = await services(root, []); return new AddonHost(parseManifest(manifest(), 'word-count'), vmWorker(code), provided); })();
    assert.equal(await host.start(), true);
    const results = JSON.parse(await readFile(path.join(root, 'Notebauer/Add-ons/word-count/data.json'), 'utf8'));
    assert.deepEqual(results, [
      'require: undefined', 'process: undefined', 'fetch: undefined',
      'read config: That path is not a card in the vault.',
      'write script: Add-ons may only write Markdown cards (.md).',
      'write outside: That path is not a card in the vault.',
      'write config: That path is not a card in the vault.',
      'unknown call: nb.vault.delete is not a function',
      'bad template: A template needs an ID, a name and a card type (quick, research or zettel).',
    ]);
    await host.stop();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a failing add-on reports its error and does not load', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addon-fail-'));
  try {
    const host = await (async () => { const provided = await services(root, []); return new AddonHost(parseManifest(manifest(), 'word-count'), vmWorker('throw new Error("broken on purpose")'), provided); })();
    assert.equal(await host.start(), false);
    assert.deepEqual(host.problems, ['broken on purpose']);
    await host.stop(10);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the host refuses any call outside the API', async () => {
  const sent: any[] = [];
  const port: AddonPort = { postMessage: message => sent.push(message), onmessage: null, terminate() {} };
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addon-raw-'));
  try {
    new AddonHost(parseManifest(manifest(), 'word-count'), port, await services(root, []));
    port.onmessage?.({ data: { type: 'call', id: 7, method: 'fs.remove', args: ['Alpha.md'] } });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(sent, [{ type: 'result', id: 7, error: '“fs.remove” is not part of the add-on API.' }]);
    port.onmessage?.({ data: { type: 'call', id: 8, method: 'network.get', args: ['https://example.com/'] } });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(sent.at(-1), { type: 'result', id: 8, error: 'Network access requires API 2.' });
    port.onmessage?.({ data: { type: 'call', id: 9, method: 'vault.query', args: [{}] } });
    await new Promise(resolve => setImmediate(resolve));
    assert.match(sent.at(-1).error, /Card queries require API 2/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the published API types (packages/addon-api/notebauer.d.ts) match what the worker really offers', async () => {
  const { ADDON_PRELUDE, ADDON_EVENTS } = await import('./addons.ts');
  // Run the prelude with a stand-in worker global and capture the `notebauer` object add-ons get.
  const self: Record<string, any> = { postMessage() {} };
  vm.runInNewContext(ADDON_PRELUDE, { self, Promise, Map, Set, Object, String, TypeError, Error });
  let api: any = null;
  await self.__notebauerStart((given: unknown) => { api = given; });
  const surface = (value: any) => Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'object')
    .map(([name, group]) => [name, Object.keys(group as object).sort()]));
  const actual = surface(api);

  const dts = await readFile(new URL('../../addon-api/notebauer.d.ts', import.meta.url), 'utf8');
  const body = dts.slice(dts.indexOf('export interface Notebauer {'), dts.indexOf('export interface AddonModule'));
  const declared: Record<string, string[]> = {};
  for (const match of body.matchAll(/readonly (\w+): \{([\s\S]*?)\n  \};/g)) {
    declared[match[1]] = [...new Set([...match[2].matchAll(/^\s{4}(\w+)\(/gm)].map(m => m[1]))].sort();
  }
  assert.deepEqual(declared, actual);
  assert.equal(api.apiVersion, 1);
  assert.match(body, /readonly apiVersion: 1;/);
  // Every event the host can send is declared, and nothing else.
  const events = [...body.matchAll(/on\(name: '([a-z-]+)'/g)].map(m => m[1]).sort();
  assert.deepEqual(events, [...ADDON_EVENTS].sort());
});

test('add-ons hear card-created, card-moved and card-deleted; unknown event names are not sent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-addon-events-'));
  try {
    await mkdir(path.join(root, 'Notebauer/Add-ons/word-count'), { recursive: true });
    const notices: string[] = [];
    const code = `module.exports = {
      async onload(nb) {
        for (const name of ['card-created', 'card-moved', 'card-deleted', 'made-up'])
          nb.events.on(name, async value => { await nb.ui.notice(name + ' ' + JSON.stringify(value)); });
      },
    };`;
    const provided = await services(root, notices); // before the worker starts, so 'loaded' isn't missed
    const host = new AddonHost(parseManifest(manifest(), 'word-count'), vmWorker(code), provided);
    assert.equal(await host.start(), true);
    host.emit('card-created', { path: 'New.md' });
    host.emit('card-moved', { from: 'New.md', to: 'Inbox/New.md' });
    host.emit('card-deleted', { path: 'Inbox/New.md' });
    host.emit('made-up', { path: 'x' });
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual(notices, [
      'Word Count: card-created {"path":"New.md"}',
      'Word Count: card-moved {"from":"New.md","to":"Inbox/New.md"}',
      'Word Count: card-deleted {"path":"Inbox/New.md"}',
    ]);
    await host.stop();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('v2 parses editor tables while legacy workers retain v1', async () => {
  for (const version of [1, 2]) {
    const root = await mkdtemp(path.join(tmpdir(), 'nb-table-'));
    const notices: string[] = [];
    const info = parseManifest(manifest({ apiVersion: version }), 'word-count');
    const backend = await services(root, notices);
    const worker = vmWorker(`
      module.exports.onload = async nb => {
        if (nb.apiVersion === 1) {
          if ('replace' in nb.vault || 'query' in nb.vault || 'files' in nb || 'tables' in nb || 'network' in nb || 'prompt' in nb.ui) throw Error('Unexpected v2 API');
          return nb.ui.notice('legacy');
        }
        const table = await nb.tables.parse('| A | B |\\n| --- | ---: |\\n| x | 42 |');
        if (await nb.tables.parse('ordinary text') !== null) throw Error('Unexpected table');
        await nb.ui.notice(table.align[1] + ' ' + table.rows[0][1]);
      };
    `, info.apiVersion);
    const host = new AddonHost(info, worker, backend);
    try {
      assert.equal(await host.start(), true, host.problems.join(', '));
      assert.deepEqual(notices, ['Word Count: ' + (version === 1 ? 'legacy' : 'right 42')]);
    } finally {
      await host.stop();
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('v2 manifests declare exact HTTPS hosts and v1 ignores the declarations', () => {
  const network = ['EN.Wikipedia.org', 'en.wikipedia.org', 'openlibrary.org'];
  assert.deepEqual(parseManifest(manifest({ apiVersion: 2, permissions: { network } }), 'word-count').permissions,
    { network: ['en.wikipedia.org', 'openlibrary.org'] });
  assert.equal(parseManifest(manifest({ permissions: { network } }), 'word-count').permissions, undefined);
  for (const host of ['*.wikipedia.org', 'localhost', 'vault.local', '192.0.2.5', 'https://example.com', 'example.com:443', 'example.com.']) {
    assert.throws(() => parseManifest(manifest({ apiVersion: 2, permissions: { network: [host] } }), 'word-count'), /exact public hostnames/);
  }
  assert.throws(() => parseManifest(manifest({ apiVersion: 2, permissions: { network: 'example.com' } }), 'word-count'), /list of at most 16/);
});

test('v2 workers send only declared public HTTPS requests to the host transport', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-addon-network-'));
  const notices: string[] = [];
  const seen: string[] = [];
  const backend = await services(root, notices);
  backend.networkGet = async (addon, url) => {
    assert.equal(addon.id, 'word-count');
    seen.push(url);
    return { status: 200, contentType: 'application/json', text: '{"count":42}' };
  };
  const info = parseManifest(manifest({ apiVersion: 2, permissions: { network: ['openlibrary.org'] } }), 'word-count');
  const worker = vmWorker(`
    module.exports.onload = async nb => {
      for (const input of ['https://other.openlibrary.org/', 'http://openlibrary.org/',
        'https://openlibrary.org:8443/', 'https://me:password@openlibrary.org/',
        'https://openlibrary.org@127.0.0.1/', 'https://[::1]/', 'https://openlibrary.org./']) {
        let refused = false;
        try { await nb.network.get(input); } catch { refused = true; }
        if (!refused) throw Error('Expected policy refusal');
      }
      const pending = nb.network.get('https://OPENLIBRARY.org/search.json?q=a#section');
      let refused = false;
      try { await nb.network.get('https://openlibrary.org/'); } catch { refused = true; }
      if (!refused) throw Error('Expected concurrent request refusal');
      const response = await pending;
      await nb.ui.notice(response.status + ' ' + JSON.parse(response.text).count);
    };
  `, 2);
  const transport = backend.networkGet;
  backend.networkGet = async (...args) => {
    await new Promise(resolve => setTimeout(resolve, 20));
    return transport(...args);
  };
  const host = new AddonHost(info, worker, backend);
  try {
    assert.equal(await host.start(), true, host.problems.join(', '));
    assert.deepEqual(seen, ['https://openlibrary.org/search.json?q=a']);
    assert.deepEqual(notices, ['Word Count: 200 42']);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Open Library imports only the chosen work, respects cancellation and preserves existing cards', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-books-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/open-library/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'open-library');
  const answers = [null, 'A & B', null, 'A & B', 1, 'A & B', 1];
  backend.prompt = async () => answers.shift() ?? null;
  const requests: string[] = [];
  backend.networkGet = async (_, url) => {
    requests.push(url);
    return { status: 200, contentType: 'application/json', text: JSON.stringify({ docs: [
      { key: '/works/OL1W', title: 'First' },
      { key: '/works/OL2W', title: 'Second\n# [link](url)', author_name: ['A'], first_publish_year: 1984 },
    ] }) };
  };
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  const search = () => host.run('open-library:search');
  try {
    assert.ok(await host.start());
    await search();
    assert.equal(requests.length, 0);
    await search();
    assert.deepEqual(await backend.listCards(), []);
    await search();
    assert.match(requests[0], /q=A%20%26%20B$/);
    const card = 'Open Library OL2W.md';
    assert.equal(await backend.readCard(card), '# Second # \\[link\\](url)\n\nBy A\n\nFirst published in 1984\n\n[Open Library](https://openlibrary.org/works/OL2W)\n');
    await backend.fs.writeText(card, '# Edited');
    await search();
    assert.equal(await backend.readCard(card), '# Edited');
    assert.match(notices.at(-1)!, /already exists/);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Wikipedia preserves search rank, quotes remote text and imports only after selection', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-wiki-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/wikipedia/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'wikipedia');
  const answers = ['C++ & C', null, 'C++ & C', 0, 'C++ & C', 1];
  const choices: string[][] = [];
  backend.prompt = async (_, label, options) => {
    if (options) choices.push(options);
    return answers.shift() ?? null;
  };
  const requests: string[] = [];
  backend.networkGet = async (_, url) => {
    requests.push(url);
    return { status: 200, contentType: 'application/json', text: JSON.stringify({ query: { pages: [
      { index: 2, pageid: 15, title: 'C' },
      { index: 1, pageid: 62, title: 'C++', extract: 'Language\n![remote](https://example.org)' },
      { index: 0, pageid: '../other', title: 'Invalid' },
    ] } }) };
  };
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  const search = () => host.run('wikipedia:search');
  try {
    assert.ok(await host.start());
    await search();
    assert.deepEqual(await backend.listCards(), []);
    assert.deepEqual(choices[0], ['C++', 'C']);
    assert.equal(new URL(requests[0]).searchParams.get('gsrsearch'), 'C++ & C');
    await search();
    const article = await backend.readCard('Wikipedia 62.md');
    assert.ok(article.startsWith('# C++\n\n> Language \\!\\[remote\\]'));
    assert.ok(article.includes('https://en.wikipedia.org/?curid=62'));
    assert.ok(article.includes('CC BY-SA 4.0'));
    await search();
    assert.equal(await backend.readCard('Wikipedia 15.md'), '# C\n\n[Read on Wikipedia](https://en.wikipedia.org/?curid=15)\n');
    assert.equal(requests.length, 3);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Readwise export requires a dedicated manifest and imports only selected live highlights', { skip: ADDONS_SKIP }, async () => {
  const permissions = { network: ['readwise.io'], credential: 'readwise' };
  assert.throws(() => parseManifest(manifest({ apiVersion: 2, permissions }), 'word-count'), /Readwise/);
  assert.equal(parseManifest(manifest({ permissions }), 'word-count').permissions, undefined);
  const root = await mkdtemp(path.join(tmpdir(), 'nb-readwise-'));
  const backend = await services(root, []);
  const file = (name: string) => readFile(new URL('../../../addons/readwise/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'readwise');
  assert.deepEqual(info.permissions, permissions);
  const urls: string[] = [];
  backend.networkGet = async (_, url) => {
    urls.push(url);
    const data = { nextPageCursor: urls.length === 1 ? 'a+b' : null, results: [
      { user_book_id: urls.length, title: 'Volume ' + urls.length, highlights: [
        { text: 'Example', note: 'Notes' }, { text: 'Hidden', is_deleted: true },
      ] },
    ] };
    return { status: 200, contentType: 'application/json', text: JSON.stringify(data) };
  };
  backend.prompt = async (_, label, options) => options!.length - 1;
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  try {
    assert.ok(await host.start());
    await host.run('readwise:import');
    assert.deepEqual(urls, ['https://readwise.io/api/v2/export/', 'https://readwise.io/api/v2/export/?pageCursor=a%2Bb']);
    assert.equal(await backend.readCard('Readwise 2.md'), '# Volume 2\n\n> Example\n\nNote — Notes\n');
    assert.equal((await backend.listCards()).length, 1);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('CSV add-on exchanges a selected table and requires separate save permission', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-csv-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/notion-excel/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'notion-excel');
  const code = await file('main.js');
  const answers = ['Inventory', 'Inventory', 0, 0, 'Inventory', 0, 0];
  backend.prompt = async () => answers.shift() ?? null;
  const saves: unknown[] = [];
  backend.file = async (_, action, rows) => {
    if (action === 'openCsv') return [['Item', 'Stock'], ['A|B', '2'], ['C\nD', '3']];
    saves.push(rows);
    return true;
  };
  const host = new AddonHost(info, vmWorker(code, 2), backend);
  const reader = new AddonHost({ ...info, permissions: { files: ['openCsv'] } }, vmWorker(code, 2), backend);
  try {
    assert.ok(await host.start());
    await host.run('notion-excel:import');
    assert.match(await backend.readCard('Inventory.md'), /A\\\|B/);
    await host.run('notion-excel:export');
    assert.deepEqual(saves, [[['Item', 'Stock'], ['A|B', '2'], ['C D', '3']]], notices.join(', '));
    assert.ok(await reader.start());
    await reader.run('notion-excel:export');
    assert.match(notices.at(-1)!, /not declared/);
    assert.equal(saves.length, 1);
    assert.throws(() => parseManifest(manifest({ apiVersion: 2, permissions: { files: ['all'] } }), 'word-count'), /file permissions/);
  } finally {
    await host.stop();
    await reader.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Pandoc worker imports a new card and exports the selected card as ODT', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-pandoc-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/pandoc/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'pandoc');
  const answers = ['Notes', 'Notes', 0, 1];
  backend.prompt = async () => answers.shift() ?? null;
  const calls: unknown[] = [];
  backend.file = async (_, action, payload) => {
    calls.push([action, payload]);
    return action === 'openDocument' ? 'Text.' : true;
  };
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  try {
    assert.ok(await host.start());
    await host.run('pandoc:import');
    await host.run('pandoc:export');
    assert.deepEqual(calls, [['openDocument', undefined], ['saveDocument', { markdown: '# Notes\n\nText.', format: 'odt' }]], notices.join(', '));
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Instapaper advances by changes plus deletions, retries and protects changed cards', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-instapaper-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/instapaper/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'instapaper');
  await mkdir(path.join(root, 'Notebauer/Add-ons/instapaper'), { recursive: true });
  const urls: URL[] = [];
  const responses = [
    { bookmarks: [{ id: 2, title: 'First' }], deleted_ids: Array.from({ length: 24 }, (_, i) => i + 100), total: 26 },
    { bookmarks: [{ id: 3, title: 'Second' }], total: 26 },
    null,
    { bookmarks: [{ id: 2, title: 'Updated' }, { id: 3, title: 'Replaced' }], deleted_ids: [22], total: 3 },
    { bookmarks: [{ id: 2, title: 'Stale' }], total: 1 },
  ];
  backend.prompt = async () => 0;
  backend.networkGet = async (_, url) => {
    urls.push(new URL(url));
    const response = responses.shift();
    return { status: response ? 200 : 503, text: JSON.stringify(response), contentType: 'application/json' };
  };
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  const sync = () => host.run('instapaper:sync');
  try {
    assert.ok(await host.start());
    await sync();
    assert.equal(urls[1]?.searchParams.get('offset'), '25', notices.join(', '));
    await backend.fs.writeText('Instapaper 3.md', (await backend.readCard('Instapaper 3.md')) + 'Local notes');
    await sync();
    await sync();
    assert.notEqual(urls[2].searchParams.get('since'), '1');
    assert.equal(urls[2].searchParams.get('since'), urls[3].searchParams.get('since'));
    assert.match(await backend.readCard('Instapaper 2.md'), /^# Updated/);
    assert.match(await backend.readCard('Instapaper 3.md'), /Local notes$/);
    const save = backend.modifyCard;
    backend.modifyCard = async (id, text, expected) => {
      await backend.fs.writeText(id, '# Concurrent edit');
      return save(id, text, expected);
    };
    await sync();
    assert.equal(await backend.readCard('Instapaper 2.md'), '# Concurrent edit');
    assert.match(notices.at(-1)!, /changed on disk/);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Notion imports complete pages only, discards link parameters and protects previous imports', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-notion-'));
  const notices: string[] = [];
  const backend = await services(root, notices);
  const file = (name: string) => readFile(new URL('../../../addons/notion-excel/' + name, import.meta.url), 'utf8');
  const info = parseManifest(await file('manifest.json'), 'notion-excel');
  assert.throws(() => parseManifest(manifest({ apiVersion: 2, permissions: info.permissions }), 'word-count'), /Notion/);
  const id = '12345678-1234-1234-1234-123456789abc';
  const compact = id.replaceAll('-', '');
  const link = 'https://www.notion.so/team/Notes-' + compact + '?share=private#block';
  const answers = [null, 'https://example.com/' + compact, id, id, id, id, link, 'Notes', compact, 'Replacement'];
  backend.prompt = async () => answers.shift() ?? null;
  const urls: string[] = [];
  const pages = [null, { truncated: true }, { unknown_block_ids: ['missing'] }, { id: 'other' }, {}, {}];
  backend.networkGet = async (_, url) => {
    urls.push(url);
    const page = pages.shift();
    return { status: page ? 200 : 403, contentType: 'application/json',
      text: JSON.stringify({ object: 'page_markdown', id, markdown: 'Body **text**', truncated: false, ...page }) };
  };
  const host = new AddonHost(info, vmWorker(await file('main.js'), 2), backend);
  const run = () => host.run('notion-excel:import-notion');
  try {
    assert.ok(await host.start());
    await run();
    await run();
    assert.equal(urls.length, 0);
    for (let i = 0; i < 4; i++) await run();
    assert.deepEqual(await backend.listCards(), []);
    await run();
    await run();
    assert.equal(urls.length, 6);
    assert.ok(urls.every(url => url === 'https://api.notion.com/v1/pages/' + id + '/markdown'));
    assert.equal(await backend.readCard('Notion ' + id + '.md'), '# Notes\n\nBody **text**\n\n[Open in Notion](https://www.notion.so/' + compact + ')\n');
    assert.match(notices.at(-1)!, /already exists/);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('account requests need an active command and abort when the add-on stops', { skip: ADDONS_SKIP }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-account-'));
  const backend = await services(root, []);
  const info = parseManifest(await readFile(new URL('../../../addons/readwise/manifest.json', import.meta.url), 'utf8'), 'readwise');
  let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; });
  let stopped = false;
  backend.accountGet = async (_, url, signal) => {
    started();
    await new Promise<void>(resolve => signal.addEventListener('abort', () => { stopped = true; resolve(); }));
    throw Error('cancelled');
  };
  const host = new AddonHost(info, vmWorker(`
    module.exports.onload = async nb => {
      const get = () => nb.network.get('https://readwise.io/api/v2/export/');
      try { await get(); throw Error('unexpected approval'); }
      catch (error) { if (!error.message.includes('active command')) throw error; }
      await nb.commands.add({ id: 'run', name: 'Account', callback: get });
    };
  `, 2), backend);
  try {
    assert.ok(await host.start(1000));
    const running = host.run('readwise:run', 1000);
    await Promise.race([requested, running]);
    await host.stop();
    await running;
    assert.ok(stopped);
  } finally {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  }
});
