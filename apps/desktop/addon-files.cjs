const { open, writeFile } = require('node:fs/promises');
const { Worker } = require('node:worker_threads');
const { existsSync } = require('node:fs');
const { extname, join } = require('node:path');

const { parseTable, encodeCsv } = require('./addon-csv.cjs');
const { convert } = require('./addon-pandoc.cjs');

async function workbook(saving, input, signal) {
  const bundle = join(__dirname, '.build/workbook.cjs');
  const worker = new Worker(existsSync(bundle) ? bundle : join(__dirname, 'workers/workbook.mjs'), {
    workerData: { saving, input }, resourceLimits: { maxOldGenerationSizeMb: 192 },
  });
  const stop = () => worker.terminate();
  const timer = setTimeout(stop, 15000);
  signal?.addEventListener('abort', stop);
  try {
    const result = await new Promise(resolve => {
      worker.once('message', resolve);
      worker.once('error', () => resolve(null));
      worker.once('exit', () => resolve(null));
    });
    if (!result) throw new Error('Cannot convert this workbook. Use an unencrypted XLSX with up to 100,000 cells and 1 MB of text.');
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    await worker.terminate();
  }
}

async function chooseFile(dialog, owner, id, action, payload, check, signal) {
  const csv = action === 'openCsv' || action === 'saveCsv';
  const excel = action === 'openXlsx' || action === 'saveXlsx';
  if (!csv && !excel && action !== 'openDocument' && action !== 'saveDocument') throw new Error('Unknown file action.');
  const saving = action === 'saveXlsx' || action === 'saveCsv' || action === 'saveDocument';
  if (action === 'saveDocument' && (!['docx', 'odt'].includes(payload?.format) ||
      typeof payload.markdown !== 'string' || Buffer.byteLength(payload.markdown) > 1048576)) {
    throw new Error('Choose DOCX or ODT and provide at most 1 MB of Markdown.');
  }
  const extensions = excel ? ['xlsx'] : csv ? (saving ? ['csv'] : ['csv', 'txt', 'tsv']) : saving ? [payload.format] : ['docx', 'odt'];
  const name = excel ? 'Excel workbook' : csv ? (saving ? 'CSV' : 'CSV or text') : 'Pandoc document';
  const options = { title: saving ? 'Save ' + name + ' from ' + id : 'Share ' + name + ' with ' + id,
    filters: [{ name, extensions }] };
  const result = saving ? await dialog.showSaveDialog(owner, { ...options, defaultPath: csv || excel ? 'Table.' + extensions[0] : 'Card.' + payload.format })
    : await dialog.showOpenDialog(owner, { ...options, properties: ['openFile'] });
  if (result.canceled) return null;
  const file = saving ? result.filePath : result.filePaths[0];
  const format = extname(file).slice(1).toLowerCase();
  if (!extensions.includes(format)) throw new Error('Choose a .' + extensions.join(' or .') + ' file.');
  await check();
  if (saving) {
    const output = excel ? await workbook(true, payload, signal) : csv ? encodeCsv(payload) : await convert(payload.markdown, format, false, signal);
    await check();
    try { await writeFile(file, output, { flag: 'wx', mode: 0o600 }); }
    catch (error) { throw new Error(error.code === 'EEXIST' ? 'Choose a new ' + name + ' filename.' : 'Could not save ' + name + '.'); }
    return true;
  }
  const limit = (csv ? 1 : 8) * 1024 * 1024;
  const bytes = Buffer.alloc(limit + 1);
  let length = 0;
  try {
    const handle = await open(file, 'r');
    try {
      if (!(await handle.stat()).isFile()) throw new Error();
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(bytes, length, bytes.length - length);
        if (!bytesRead) break;
        length += bytesRead;
      }
    } finally { await handle.close(); }
  } catch { throw new Error('Could not read ' + name + '.'); }
  if (length > limit) throw new Error(csv ? 'CSV exceeds 1 MB.' : 'Document exceeds 8 MB.');
  if (!csv) {
    const data = bytes.subarray(0, length);
    const result = excel ? await workbook(false, data, signal) : await convert(data, format, true, signal);
    await check();
    return result;
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file.');
  await check();
  return parseTable(text, file);
}

module.exports = { chooseFile };
