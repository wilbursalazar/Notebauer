import test from 'node:test';
import assert from 'node:assert/strict';
import { exchangeTable, readCsv } from './addon-tables.js';
import { addonCapabilities } from '../desktop/addon-access.js';
import { addonAccessText } from './mobile-model.js';

const check = () => {};
const signal = new AbortController().signal;
const file = data => new File([data], 'notes.CSV');

test('mobile CSV reads only the selected table and shares formula-safe UTF-8', async () => {
  const rows = await exchangeTable('example', 'openCsv', null, signal, check, assert.fail, (id, saving) => {
    assert.equal(id, 'example');
    assert.equal(saving, false);
    return file('\uFEFFName,Value\r\n"Café, tea",=1+2');
  });
  assert.deepEqual(rows, [['Name', 'Value'], ['Café, tea', '=1+2']]);
  const output = await exchangeTable('example', 'saveCsv', rows, signal, check, bytes => file(bytes), () => true);
  assert.deepEqual(await readCsv(output, check), [['Name', 'Value'], ['Café, tea', "'=1+2"]]);
});

test('unsupported formats, cancelled requests and stale vaults never share data', async () => {
  const rows = [['a']];
  await assert.rejects(exchangeTable('id', 'saveDocument', rows, signal, check, assert.fail, assert.fail), /Only CSV and XLSX/);
  assert.equal(await exchangeTable('id', 'saveCsv', rows, signal, check, assert.fail, () => null), null);
  let stale = false;
  const guard = () => { if (stale) throw Error('stale'); };
  await assert.rejects(exchangeTable('id', 'saveCsv', rows, signal, guard, assert.fail, () => { stale = true; return true; }), /stale/);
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

test('mobile supports Excel and CSV without document access', () => {
  assert.equal(addonAccessText({ files: ['openCsv', 'saveXlsx', 'openDocument'] }, addonCapabilities({ addonTableFile() {} })),
    'Open CSV · Save Excel · Open documents (unavailable on this device)');
});

test('mobile rejects invalid and oversize workbook selections before reading them', async () => {
  const open = (name, size) => exchangeTable('id', 'openXlsx', null, signal, check, assert.fail,
    () => ({ name, size, arrayBuffer: assert.fail }));
  await assert.rejects(open('book.xls', 20), /Choose an XLSX/);
  await assert.rejects(open('book.xlsx', 8388609), /8 MB/);
  assert.equal(await exchangeTable('id', 'saveXlsx', [['a']], signal, check, assert.fail, () => null), null);
});

test('mobile abort terminates the workbook worker without sharing', async t => {
  const controller = new AbortController();
  let stopped = false;
  const original = globalThis.Worker;
  t.after(() => { if (original) globalThis.Worker = original; else delete globalThis.Worker; });
  globalThis.Worker = class {
    postMessage() { controller.abort(); }
    terminate() { stopped = true; }
  };
  await assert.rejects(exchangeTable('id', 'saveXlsx', [['a']], controller.signal, check, assert.fail, () => true), /cancelled/);
  assert.equal(stopped, true);
});

test('mobile reads Anki text exports chosen as .txt', async () => {
  const text = '#separator:tab\n#deck column:1\nRome\tWho?\t"Constantine\nthe Great"\n';
  const chosen = { name: 'Notes.txt', size: text.length, arrayBuffer: async () => new TextEncoder().encode(text) };
  assert.deepEqual(await readCsv(chosen, () => {}), [['#separator:tab', '', ''], ['#deck column:1', '', ''], ['Rome', 'Who?', 'Constantine\nthe Great']]);
  await assert.rejects(readCsv({ ...chosen, name: 'Notes.json' }, () => {}), /CSV or text/);
});
