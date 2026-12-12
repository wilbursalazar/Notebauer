const { open, writeFile } = require('node:fs/promises');
const { extname } = require('node:path');

const { parseCsv, encodeCsv } = require('./addon-csv.cjs');
const { convert } = require('./addon-pandoc.cjs');

async function chooseFile(dialog, owner, id, action, payload, check, signal) {
  const csv = action === 'openCsv' || action === 'saveCsv';
  if (!csv && action !== 'openDocument' && action !== 'saveDocument') throw new Error('Unknown file action.');
  const saving = action === 'saveCsv' || action === 'saveDocument';
  if (action === 'saveDocument' && (!['docx', 'odt'].includes(payload?.format) ||
      typeof payload.markdown !== 'string' || Buffer.byteLength(payload.markdown) > 1048576)) {
    throw new Error('Choose DOCX or ODT and provide at most 1 MB of Markdown.');
  }
  const extensions = csv ? ['csv'] : saving ? [payload.format] : ['docx', 'odt'];
  const name = csv ? 'CSV' : 'Pandoc document';
  const options = { title: saving ? 'Save ' + name + ' from ' + id : 'Share ' + name + ' with ' + id,
    filters: [{ name, extensions }] };
  const result = saving ? await dialog.showSaveDialog(owner, { ...options, defaultPath: csv ? 'Table.csv' : 'Card.' + payload.format })
    : await dialog.showOpenDialog(owner, { ...options, properties: ['openFile'] });
  if (result.canceled) return null;
  const file = saving ? result.filePath : result.filePaths[0];
  const format = extname(file).slice(1).toLowerCase();
  if (!extensions.includes(format)) throw new Error('Choose a .' + extensions.join(' or .') + ' file.');
  await check();
  if (saving) {
    const output = csv ? encodeCsv(payload) : await convert(payload.markdown, format, false, signal);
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
    const markdown = await convert(bytes.subarray(0, length), format, true, signal);
    await check();
    return markdown;
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file.');
  await check();
  return parseCsv(text);
}

module.exports = { chooseFile };
