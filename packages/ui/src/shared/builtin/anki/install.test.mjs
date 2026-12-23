import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../../../../core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../../../../core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../../../../core/src/addons.ts';

import csv from '../../../../../../apps/desktop/addon-csv.cjs';
import { SearchIndex } from '../../../../../core/src/search.ts';
import { describe } from '../../../../../core/src/vault.ts';
import { parseFlashcard } from '../../../../../core/src/flashcards.ts';

test('Flashcards’ Anki tools (built in, from Codex’s Anki Bridge): export all four Anki types and check decks', async t => {
  const id = 'flashcards-anki';
  const answers = [];
  const prompt = async (_, label, choices) => {
    const answer = answers.shift();
    return typeof answer === 'function' ? answer(choices) : answer ?? null;
  };
  const index = new SearchIndex();
  const installedCards = [];
  const saved = [];
  async function put(path, text) {
    await fs.writeText(path, text, { createOnly: true });
    index.update(describe(path, text, null), text);
    return path;
  }
  const services = {
    prompt, queryCards: filters => index.queryCards(filters),
    readCard: path => fs.readText(path),
    createCard: async (path, text) => {
      await put(path, text);
      installedCards.push({ path, text });
      return path;
    },
    file: async (manifest, action, rows) => {
      assert.deepEqual(manifest.permissions.files, ['saveCsv']);
      assert.equal(action, 'saveCsv');
      saved.push(csv.parseCsv(csv.encodeCsv(rows).slice(1)));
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
  const notices = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = async (command, ...choices) => {
      answers.push(...choices);
      await host.run(id + ':' + command);
      assert.deepEqual(answers, [], notices.join());
    };
    const samples = [
      ['Rome.md', '---\nuid: a\ndeck: World/Italy\nanki_tags: "history::rome"\n---\nCapital?\n\n%% back %%\n\nRome\n'],
      ['Sum.md', '---\ndeck: Study\nflashcard: reverse\n---\n=x\n\n%% back %%\n\none\ntwo\n'],
      ['Word.md', '---\ndeck: Study\nflashcard: typed\n---\nWord\n\n%% back %%\n\nAnswer\n'],
      ['Blank.md', '---\ndeck: Study\n---\nA {{c1::word::hint}} and {{c2::second}}\n\n%% back %%\n\nMore\n'],
    ];
    for (const [path, text] of samples) await put(path, text);
    const byLabel = text => choices => choices.findIndex(label => label.endsWith(text));
    await run('export', byLabel('Basic · World/Italy'), 1);
    assert.deepEqual(saved.pop(), [['Capital?', 'Rome', 'history::rome']]);
    await run('export', byLabel('reversed card) · Study'), 0);
    assert.deepEqual(saved.pop(), [['&#61;x', 'one<br>two']]);
    await run('export', byLabel('Cloze · Study'), 0);
    assert.deepEqual(saved.pop(), [['A {{c1::word::hint}} and {{c2::second}}', 'More']]);
    await run('export', null);
    assert.equal(saved.length, 0);
    for (let i = 0; i < 101; i++) await put('Filler' + i + '.md', '%% comment %%');
    await put('Other.md', samples[0][1]);
    await put('Missing.md', 'Question\n%% back %%\n');
    await fs.mkdir('Manuscripts');
    await put('Manuscripts/Novel.md', 'Hidden\n%% back %%\nNo');
    await run('audit', 0);
    const report = installedCards.at(-1).text;
    assert.match(report, /6 notes · 1 duplicate group · 1 incomplete/);
    assert.ok(report.includes('[[/Other.md]]') && report.includes('[[/Missing.md]]'));
    assert.equal(parseFlashcard('Report.md', report), null);
  } finally {
    await host.stop();
  }
});
