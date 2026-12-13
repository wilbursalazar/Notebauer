const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { chooseFile } = require('./addon-files.cjs');
const { parseCsv, parseTable, encodeCsv } = require('./addon-csv.cjs');

test('CSV handles quoted delimiters, doubled quotes, CRLF, blank cells, Unicode and multiline values', () => {
  const rows = [['A', 'B', 'C'], ['a,b', 'x"y', ''], ['漢', 'two\nlines', '']];
  assert.deepEqual(parseCsv('A,B,C\r\n"a,b","x""y",\r\n漢,"two\nlines",'), rows);
  assert.deepEqual(parseCsv(encodeCsv(rows).slice(1)), rows);
  for (const input of ['a,b\nc', 'a"b', '"abc', '"x"z', '']) assert.throws(() => parseCsv(input));
  assert.throws(() => encodeCsv([['a'], []]));
  assert.throws(() => encodeCsv([['a'.repeat(1048576)]]));
  assert.deepEqual(parseCsv(encodeCsv([['=A1', ' +2', '-2', '@SUM()', '-1+2']]).slice(1)),
    [["'=A1", "' +2", '-2', "'@SUM()", "'-1+2"]]);
});

test('Anki text exports: header lines, tab or named separators, quoted tabs and line breaks, ragged rows', () => {
  const anki = '\uFEFF#separator:tab\n#html:true\n#deck column:1\nRome\tWho?\t"Con\tstantine\nthe Great"\nLatin\tshort\n';
  assert.deepEqual(parseTable(anki, 'x.txt'), [
    ['#separator:tab', '', ''], ['#html:true', '', ''], ['#deck column:1', '', ''],
    ['Rome', 'Who?', 'Con\tstantine\nthe Great'], ['Latin', 'short', '']]);
  assert.deepEqual(parseTable('#separator:Semicolon\na;b\n', 'x.csv'), [['#separator:Semicolon', ''], ['a', 'b']]);
  assert.deepEqual(parseTable('#separator:|\na|b', 'x.txt'), [['#separator:|', ''], ['a', 'b']]);
  assert.deepEqual(parseTable('a\tb\nc\td', 'cards.txt'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(parseTable('a,b\nc,d', 'cards.csv'), [['a', 'b'], ['c', 'd']]);
  assert.throws(() => parseTable('#separator:wave\na', 'x.txt'), /Unknown separator/);
  assert.throws(() => parseTable('#separator:tab\n#html:true\n', 'x.txt'), /no notes/);
});

test('CSV dialogs recheck permissions, hide paths, reject oversized input and never overwrite files', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-csv-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'example.csv');
  const rows = [['Header'], ['Café']];
  const dialog = { showSaveDialog: async () => ({ filePath: file }), showOpenDialog: async () => ({ filePaths: [file] }) };
  const call = (action, check = async () => {}) => chooseFile(dialog, null, 'test', action, rows, check);
  await assert.rejects(call('saveCsv', async () => { throw Error('Revoked'); }), /Revoked/);
  assert.equal(await call('saveCsv'), true);
  assert.deepEqual(await call('openCsv'), rows);
  await assert.rejects(call('saveCsv'), /new CSV/);
  assert.equal(await readFile(file, 'utf8'), encodeCsv(rows));
  await writeFile(file, Buffer.alloc(1048577));
  await assert.rejects(call('openCsv'), /1 MB/);
  dialog.showOpenDialog = async () => ({ filePaths: [file + '.json'] });
  await assert.rejects(call('openCsv'), /\.csv or \.txt/);
  await writeFile(file + '.txt', '#separator:tab\n#deck column:1\nRome\tWho?\tConstantine\n');
  dialog.showOpenDialog = async () => ({ filePaths: [file + '.txt'] });
  assert.deepEqual(await call('openCsv'), [['#separator:tab', '', ''], ['#deck column:1', '', ''], ['Rome', 'Who?', 'Constantine']]);
  dialog.showOpenDialog = async () => ({ canceled: true });
  assert.equal(await call('openCsv'), null);
});
