import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
import { parseFlashcard, reviewItems, itemSides } from '../../../../../core/src/flashcards.ts';

test('Flashcards’ Anki tools (built in, from Codex’s Anki Bridge): transfer all four Anki types, protect existing cards and audit decks', async t => {
  const id = 'flashcards-anki';
  const answers = [];
  const prompt = async (_, label, choices) => {
    const answer = answers.shift();
    return typeof answer === 'function' ? answer(choices) : answer ?? null;
  };
  const index = new SearchIndex();
  const installedCards = [];
  const saved = [];
  let source, sourceName = 'notes.csv', remaining = Infinity;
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
      if (action === 'openCsv') return source === null ? null : csv.parseTable(source, sourceName);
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
    for (let i = 0; i < 101; i++) await put('Filler' + i + '.md', '%% comment %%');
    await put('Other.md', installedCards[0].text);
    await put('Missing.md', 'Question\n%% back %%\n');
    await fs.mkdir('Manuscripts');
    await put('Manuscripts/Novel.md', 'Hidden\n%% back %%\nNo');
    await run('audit', 0);
    const report = installedCards.at(-1).text;
    assert.match(report, /6 notes · 1 duplicate group · 1 incomplete/);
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
    assert.match(notices.pop(), /Imported 1 note into/);

    const directives = '#separator:Comma\n#html:true\n#guid column:1\n' +
      '#notetype column:2\n#deck column:3\n#tags column:6\n';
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

    // Real exports written by Anki 25.09 (Notes in Plain Text with every column, and Cards in Plain Text).
    const ankiNotes = "#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nMv=_yJ?.=:\tBasic\tHistory::Rome\tWho won at the Milvian Bridge?\tConstantine, in <b>312</b>\temperors rome\nhbI_=Ps&)O\tBasic (and reversed card)\tHistory\tNicaea\tFirst council, 325<br>Against Arius\t\nd)L!)N[gzl\tBasic (type in the answer)\tHistory::Rome\tCapital of the East?\tConstantinople\tcities\nEX=CYV|<ve\tCloze\tLatin\t{{c1::Tolle}}, lege\t\"Augustine, \"\"Confessions\"\" 8.12 &amp; more\"\t\nA(5t!Q>MGx\tBasic\tDefault\t\"Has\ta tab; and \"\"quotes\"\"\"\t\"Line one\nline two\"\t\n";
    const ankiCards = "#separator:tab\n#html:true\nWho won at the Milvian Bridge?\tConstantine, in <b>312</b>\nNicaea\tFirst council, 325<br>Against Arius\nFirst council, 325<br>Against Arius\tNicaea\n\"Capital of the East?\n\n\"\t\n\"<span class=\"\"cloze\"\" data-cloze=\"\"Tolle\"\" data-ordinal=\"\"1\"\">[...]</span>, lege\"\t\"<span class=\"\"cloze\"\" data-ordinal=\"\"1\"\">Tolle</span>, lege<br>\nAugustine, \"\"Confessions\"\" 8.12 &amp; more\"\n\"Has\ta tab; and \"\"quotes\"\"\"\t\"Line one\nline two\"\n";
    const beforeReal = installedCards.length;
    source = ankiNotes; sourceName = 'History.txt';
    await run('import', 0);
    assert.match(notices.pop(), /Imported 5 notes into 4 decks/);
    const real = installedCards.slice(beforeReal).map(({path, text}) => parseFlashcard(path, text));
    assert.deepEqual(real.map(card => [card.deck, card.type]), [['History/Rome', 'basic'], ['History', 'reverse'],
      ['History/Rome', 'typed'], ['Latin', 'cloze'], ['Default', 'basic']]);
    assert.equal(real[0].back, 'Constantine, in **312**');
    assert.equal(real[1].back, 'First council, 325\nAgainst Arius');
    assert.equal(real[3].back, 'Augustine, "Confessions" 8.12 & more');
    assert.equal(real[4].front, 'Has\ta tab; and "quotes"');
    assert.equal(real[4].back, 'Line one\nline two');
    assert.match(installedCards[beforeReal].text, /anki_tags: "emperors rome"/);
    await run('import');
    assert.match(notices.pop(), /0 new · 5 duplicate/);
    source = ankiCards; sourceName = 'Cards.txt';
    await run('import');
    assert.equal(installedCards.length, beforeReal + 5);
    sourceName = 'notes.csv';

    const reading = [
      '---', 'title: {{hide:metadata}}', '---',
      'Just ==highlighted text==.',
      'The capital of {{hide:France}} is {{hide:Paris|city}}.',
      'The ==river== is the {{hide:Seine}}.',
      '~~~js', '{{hide:example}}', '~~~',
      '    {{hide:indented}}', '\x60{{hide:inline}}\x60', '{{hide:   }}', '{{hide:one}} and {{hide:unfinished',
      '{{hide:broken|}}', '\\{{hide:escaped}}', '{{c1::old}} and {{hide:new}}',
    ].join('\r\n');
    await put('Geography.md', reading);
    const start = installedCards.length;
    await run('highlights', 'Geography', 0, null);
    await run('highlights', 'Geography', 0, 0, 'Maps', null);
    assert.equal(installedCards.length, start);
    await run('highlights', 'Geography', 0, 0, 'Maps', 0);
    assert.equal(installedCards.length, start + 2, notices.join());
    const separate = installedCards.slice(start).map(({path, text}) => parseFlashcard(path, text));
    assert.deepEqual(separate[0].clozes, [1, 2]);
    assert.equal(itemSides(separate[0], reviewItems(separate[0])[1]).question, 'The capital of France is [city].');
    assert.equal(separate[1].front, 'The ==river== is the {{c1::Seine}}.');
    await run('highlights', 'Geography', 0, 0, 'Maps');
    assert.match(notices.pop(), /2 duplicate/);
    await run('highlights', 'Geography', 0, 1, 'Together', 0);
    const together = parseFlashcard('Grouped.md', installedCards.at(-2).text);
    assert.deepEqual(together.clozes, [1]);
    assert.equal(itemSides(together, reviewItems(together)[0]).question, 'The capital of […] is [city].');
    assert.equal(await fs.readText('Geography.md'), reading);
    await put('Ordinary.md', 'Just ==highlighted text==.');
    await run('highlights', 'Ordinary');
    assert.match(notices.pop(), /No matching/);
    assert.equal(parseFlashcard('Plain.md', '{{hide:word}} and ==normal=='), null);
    await put('Examples.md', '~~~\n{{hide:hidden}}\n~~~');
    await run('highlights', 'Examples', 0);
    assert.match(notices.pop(), /Mark answers/);
    for (const deck of ['Maps', 'Together']) {
      await run('export', choices => choices.findIndex(label => label.endsWith('Cloze · ' + deck)), 0);
      const rows = saved.pop();
      assert.equal(rows.length, 2);
      await fs.writeText(deck + '.csv', csv.encodeCsv(rows));
    }
    if (process.env.ANKI_TEST_PYTHON) {
      execFileSync(process.env.ANKI_TEST_PYTHON, ['-IB', fileURLToPath(new URL('verify-anki.py', import.meta.url))], { cwd: root });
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


    const study = [
      '| Skip | Example |', '| --- | --- |', '| 1 | 2 |', '',
      '| Subject | Answer | Term |', '| --- | --- | --- |',
      '| physics | A\\|B | Wave |', '| physics | Duplicate | Wave |', '| physics | | Blank |',
    ].join('\n');
    await put('Physics.md', study);
    const initial = installedCards.length;
    await run('table', 'Physics', 0, null);
    await run('table', 'Physics', 0, 1, 2, 2, 0);
    assert.match(notices.pop(), /different column/);
    assert.equal(installedCards.length, initial);
    await run('table', 'Physics', 0, 1, 2, 1, 1, 1, 'Sciences', 0);
    assert.equal(installedCards.length, initial + 1, notices.join());
    const rowCard = installedCards.at(-1);
    const parsed = parseFlashcard(rowCard.path, rowCard.text);
    assert.equal(parsed.front, 'Wave');
    assert.equal(parsed.back, 'A|B');
    assert.equal(parsed.type, 'reverse');
    assert.match(rowCard.text, /anki_tags: "physics"/);
    assert.equal(await fs.readText('Physics.md'), study);
    sourceName = 'Notes.txt';
    source = '#separator:tab\n#html:true\n#tags column:3\nQuestion\tFirst<br>Second\tstudy\n';
    await run('import', 0, 'Practice', 0);
    assert.match(notices.pop(), /Imported 1 note into Practice/);
    assert.match(installedCards.at(-1).text, /anki_tags: "study"/);
    assert.match(installedCards.at(-1).text, /First\nSecond/);
    source = '#separator:tab\n#deck column:1\nWorld::Italy\tCapital of Italy?\tRome\n';
    await run('import', 0, 0);
    assert.match(notices.pop(), /Imported 1 note into World\/Italy/);
    source = '#separator:tab\n#notetype column:1\nCloze\t{{c1::Venice}}\tItaly\n';
    await run('import', 'Cities', 0);
    assert.match(notices.pop(), /Imported 1 note into Cities/);
    source = '#separator:tab\n#html:true\n#guid column:1\na11\tPlace?\tA&#x2014;B\nb22\tPlace?\tParis\n';
    await run('import', 0, 'Cities', 0);
    assert.match(notices.pop(), /Imported 2 notes/);
    assert.match(installedCards.at(-2).text, /A—B/);
    await run('import', 0, 'Cities');
    assert.match(notices.pop(), /2 duplicate/);
    source = '#separator:tab\n#topic: History\tRome\n';
    await run('import', 0, 'Cities', 0);
    assert.match(installedCards.at(-1).text, /#topic: History/);
    source = '#separator:tab\nA\tB\tImportant\n';
    await run('import');
    assert.match(notices.pop(), /extra fields/);
  } finally {
    await host.stop();
  }
});
