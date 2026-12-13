const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { unzipSync, strFromU8 } = require('fflate');
const { chooseFile } = require('./addon-files.cjs');

test('Excel conversion preserves literal cells, rechecks access and refuses overwrites and malformed input', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-xlsx-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'Table.xlsx');
  const dialog = { showOpenDialog: async () => ({ filePaths: [file] }), showSaveDialog: async () => ({ filePath: file }) };
  const call = (action, rows, check = () => {}) => chooseFile(dialog, null, 'test', action, rows, check);
  const rows = [['Name', 'Code', 'Amount'], ['Café', '001', '=1+2'], ['- [ ] Read\n- [x] Cite', '', '7']];
  let checks = 0;
  await assert.rejects(call('saveXlsx', rows, () => { if (++checks === 2) throw Error('Revoked'); }), /Revoked/);
  assert.equal(await call('saveXlsx', rows), true);
  const xml = strFromU8(unzipSync(await readFile(file))['xl/worksheets/sheet1.xml']);
  assert.doesNotMatch(xml, /<f[ >]/);
  const sheets = await call('openXlsx');
  assert.deepEqual(sheets[0].rows, rows);
  await assert.rejects(call('saveXlsx', rows), /new Excel/);
  await assert.rejects(call('saveXlsx', [[{ formula: '1+1' }]]), /Cannot convert/);
  await writeFile(file, 'invalid');
  await assert.rejects(call('openXlsx'), /Cannot convert/);
  dialog.showOpenDialog = async () => ({ canceled: true });
  assert.equal(await call('openXlsx'), null);
});
