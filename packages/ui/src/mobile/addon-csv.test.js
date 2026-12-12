import test from 'node:test';
import assert from 'node:assert/strict';
import { exchangeCsv, readCsv } from './addon-csv.js';
import { addonCapabilities } from '../desktop/addon-access.js';
import { addonAccessText } from './mobile-model.js';

const check = () => {};
const signal = new AbortController().signal;
const file = data => new File([data], 'notes.CSV');

test('mobile CSV reads only the selected table and shares formula-safe UTF-8', async () => {
  const rows = await exchangeCsv('example', 'openCsv', null, signal, check, assert.fail, (id, saving) => {
    assert.equal(id, 'example');
    assert.equal(saving, false);
    return file('\uFEFFName,Value\r\n"Café, tea",=1+2');
  });
  assert.deepEqual(rows, [['Name', 'Value'], ['Café, tea', '=1+2']]);
  const output = await exchangeCsv('example', 'saveCsv', rows, signal, check, bytes => file(bytes), () => true);
  assert.deepEqual(await readCsv(output, check), [['Name', 'Value'], ['Café, tea', "'=1+2"]]);
});

test('unsupported formats, cancelled requests and stale vaults never share data', async () => {
  const rows = [['a']];
  await assert.rejects(exchangeCsv('id', 'saveXlsx', rows, signal, check, assert.fail, assert.fail), /Only CSV/);
  assert.equal(await exchangeCsv('id', 'saveCsv', rows, signal, check, assert.fail, () => null), null);
  let stale = false;
  const guard = () => { if (stale) throw Error('stale'); };
  await assert.rejects(exchangeCsv('id', 'saveCsv', rows, signal, guard, assert.fail, () => { stale = true; return true; }), /stale/);
  stale = false;
  await assert.rejects(readCsv({ name: 'a.csv', size: 1, arrayBuffer() { stale = true; return new Uint8Array([65]); } }, guard), /stale/);
});

test('mobile CSV rejects oversized input, malformed UTF-8, binary data and excess trailing cells', async () => {
  await assert.rejects(readCsv({ name: 'notes.csv', size: 1048577, arrayBuffer: assert.fail }, check), /1 MB/);
  await assert.rejects(readCsv(file(new Uint8Array([255])), check), TypeError);
  await assert.rejects(readCsv(file('a\0b'), check), /UTF-8/);
  await assert.rejects(readCsv(file(','.repeat(100000)), check), /Too many/);
  assert.equal((await readCsv(file(','.repeat(99999)), check))[0].length, 100000);
});

test('a CSV-only device marks Excel actions unavailable', () => {
  assert.equal(addonAccessText({ files: ['openCsv', 'saveXlsx'] }, addonCapabilities({ addonCsv() {} })),
    'Open CSV · Save Excel (unavailable on this device)');
});
