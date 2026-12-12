import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import csv from '../../apps/desktop/addon-csv.cjs';
import { SearchIndex } from '../../packages/core/src/search.ts';
import { describe } from '../../packages/core/src/vault.ts';
import { parseFlashcard, reviewItems } from '../../packages/core/src/flashcards.ts';

test('transfer all four Anki types, protect existing cards and audit decks', async t => {
  const id = 'anki-bridge';
  const answers = [];
  const prompt = async () => answers.shift() ?? null;
  const index = new SearchIndex();
  const installedCards = [];
  const saved = [];
  let source, remaining = Infinity;
  async function put(path, text) {
    await fs.writeText(path, text, { createOnly: true });
    index.update(describe(path, text, null), text);
    return path;
  }
  const services = {
    prompt, queryCards: filters => index.queryCards(filters),
    readCard: path => fs.readText(path),
    createCard: async (path, text) => {
      if (remaining-- === 0) throw Error('Disk full');
      await put(path, text);
      installedCards.push({ path, text });
      return path;
    },
    file: async (manifest, action, rows) => {
      assert.deepEqual(manifest.permissions.files, ['openCsv', 'saveCsv']);
      if (action === 'openCsv') return source === null ? null : csv.parseCsv(source);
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
    source = null;
    await run('import');
    source = 'One field';
    await run('import');
    assert.match(notices.pop(), /at least two/);
    source = 'Tags,Answer,Prompt\nhistory::rome,Rome,Capital?\nother,Change,Capital?\n,,Blank';
    await run('import', 1, 2, 1, 1, 0, 'World/Italy', null);
    assert.equal(installedCards.length, 0);
    await run('import', 1, 2, 1, 1, 0, 'World/Italy', 0);
    assert.equal(installedCards.length, 1, notices.join());
    await run('import', 1, 2, 1, 1, 0, 'World/Italy');
    assert.match(notices.pop(), /0 new · 2 duplicate · 1 unsupported/);
    await run('export', 0, 1);
    assert.deepEqual(saved.pop(), [['Capital?', 'Rome', 'history::rome']]);
    const examples = ['=x,one<br>two', 'Word,Answer', 'A {{c1::word::hint}} and {{c2::second}},More'];
    for (const [i, row] of examples.entries()) {
      source = row;
      await run('import', 0, i + 1, 'Study', 0);
    }
    const cards = installedCards.map(({ path, text }) => parseFlashcard(path, text));
    assert.deepEqual(cards.map(card => card.type), ['basic', 'reverse', 'typed', 'cloze']);
    assert.equal(cards[0].deck, 'World/Italy');
    assert.equal(cards[1].back, 'one\ntwo');
    assert.deepEqual(cards.map(card => reviewItems(card).length), [1, 2, 1, 2]);
    await run('export', 0, 0);
    assert.deepEqual(saved.pop(), [['&#61;x', 'one<br>two']]);
    await run('export', 3, 0);
    assert.deepEqual(saved.pop(), [['A {{c1::word::hint}} and {{c2::second}}', 'More']]);
    for (let i = 0; i < 4; i++) {
      await run('export', i, 1);
      const rows = saved.pop();
      assert.equal(rows.length, 1);
      await fs.writeText('sample-' + i + '.csv', csv.encodeCsv(rows));
    }
    if (process.env.ANKI_TEST_PYTHON) {
      execFileSync(process.env.ANKI_TEST_PYTHON, ['-IB', fileURLToPath(new URL('verify-anki.py', import.meta.url))], { cwd: root });
    }
    for (let i = 0; i < 101; i++) await put('Filler' + i + '.md', '%% comment %%');
    await put('Other.md', installedCards[0].text);
    await put('Missing.md', 'Question\n%% back %%\n');
    await fs.mkdir('Manuscripts');
    await put('Manuscripts/Novel.md', 'Hidden\n%% back %%\nNo');
    await run('audit', 0);
    const report = installedCards.at(-1).text;
    assert.match(report, /6 notes · 1 duplicate groups · 1 incomplete/);
    assert.ok(report.includes('[[/Other.md]]') && report.includes('[[/Missing.md]]'));
    assert.equal(parseFlashcard('Report.md', report), null);
    const original = 'Q: Real question\n\nA: A & B\n~~~\nQ: Code\nA: Skip\n~~~\nQ: Missing';
    await put('Lecture.md', original);
    await run('from-note', 'Lecture', 0, 1, 'Practice', 0);
    const converted = installedCards.at(-1);
    const pair = parseFlashcard(converted.path, converted.text);
    assert.equal(pair.front, 'Real question');
    assert.equal(pair.back, 'A & B');
    assert.equal(pair.type, 'reverse');
    assert.equal(await fs.readText('Lecture.md'), original);
    await run('from-note', 'Lecture', 0, 1, 'Practice');
    assert.match(notices.pop(), /0 new · 1 duplicate/);
    source = 'One,1\nTwo,2';
    remaining = 1;
    await run('import', 0, 0, 'Study', 0);
    assert.match(notices.pop(), /Stopped after 1 of 2/);
    remaining = Infinity;
    await run('import', 0, 0, 'Study', 0);
    assert.match(notices.pop(), /Imported 1 notes/);

    const directives = '#separator:tab,,,,,\n#html:true,,,,,\n#guid column:1,,,,,\n' +
      '#notetype column:2,,,,,\n#deck column:3,,,,,\n#tags column:6,,,,,\n';
    const mixed = directives + 'id1,Basic,World::Spain,Capital?,Madrid,geo::cities\n' +
      'id2,Cloze,Languages,{{c1::uno}},one<br>two,words\n' +
      'id3,Custom,Other,Ignored,Answer,';
    const before = installedCards.length;
    source = mixed.replace('deck column:3', 'deck column:2');
    await run('import');
    assert.match(notices.pop(), /Invalid Anki/);
    source = mixed;
    await run('import', null);
    assert.equal(installedCards.length, before);
    await run('import', 0);
    assert.match(notices.pop(), /2 notes into 2 decks/);
    const imported = installedCards.slice(before).map(({path, text}) => parseFlashcard(path, text));
    assert.deepEqual(imported.map(card => card.deck), ['World/Spain', 'Languages']);
    assert.equal(imported[1].back, 'one\ntwo');
    assert.match(installedCards[before].text, /geo::cities/);
    source = mixed.replace('Capital?', 'Renamed?');
    await run('import');
    assert.match(notices.pop(), /0 new · 2 duplicate · 1 unsupported/);
    assert.equal(installedCards.length, before + 2);

    if (process.env.ANKI_TEST_PYTHON) {
      source = await fs.readText('returned.csv');
      await run('import', 0);
      assert.match(notices.pop(), /Imported 4 notes into Default/);
      const returned = installedCards.slice(-4).map(({path, text}) => parseFlashcard(path, text));
      for (const card of cards) {
        const result = returned.find(item => item.type === card.type);
        assert.equal(result.front, card.front);
        assert.equal(result.back, card.back);
      }
    }
  } finally {
    await host.stop();
  }
});
