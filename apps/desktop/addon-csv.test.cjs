const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { chooseFile } = require('./addon-files.cjs');
const { parseCsv, encodeCsv } = require('./addon-csv.cjs');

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
  dialog.showOpenDialog = async () => ({ filePaths: [file + '.txt'] });
  await assert.rejects(call('openCsv'), /\.csv/);
  dialog.showOpenDialog = async () => ({ canceled: true });
  assert.equal(await call('openCsv'), null);
});
