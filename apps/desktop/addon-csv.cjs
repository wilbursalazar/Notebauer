const { open, writeFile } = require('node:fs/promises');
const { extname } = require('node:path');

const limit = 1024 * 1024;
function parseCsv(text) {
  const rows = [];
  let row = [], cells = 0, i = 0;
  while (i < text.length) {
    let value = '';
    if (text[i] === '"') {
      i++;
      while (true) {
        const end = text.indexOf('"', i);
        if (end < 0) throw new Error('Unclosed CSV quote.');
        value += text.slice(i, end);
        i = end + 1;
        if (text[i] !== '"') break;
        value += '"';
        i++;
      }
      if (i < text.length && !/[,\r\n]/.test(text[i])) throw new Error('Unexpected text after CSV quote.');
    } else {
      const start = i;
      while (i < text.length && !/[,\r\n]/.test(text[i])) i++;
      value = text.slice(start, i);
      if (value.includes('"')) throw new Error('Unexpected CSV quote.');
    }
    row.push(value);
    if (++cells > 100000) throw new Error('Too many CSV cells.');
    if (text[i] === ',') {
      if (++i < text.length) continue;
      row.push('');
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (rows.length && row.length !== rows[0].length) throw new Error('CSV rows must match the header width.');
    rows.push(row);
    row = [];
  }
  if (!rows.length) throw new Error('The CSV file is empty.');
  return rows;
}

function encodeCsv(rows) {
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(rows[0]) || !rows[0].length ||
      rows.length * rows[0].length > 100000) throw new Error('Provide 1 to 100000 CSV cells.');
  const parts = ['\uFEFF'];
  let length = 1;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== rows[0].length) throw new Error('Invalid CSV row.');
    const values = [];
    for (const cell of row) {
      if (typeof cell !== 'string' || cell.length > limit || cell.includes('\0')) throw new Error('Invalid CSV cell.');
      // Quote spreadsheet formulas as text, keeping ordinary negative numbers numeric.
      const prefix = /^\s*[=+@\-＝＋＠－]/u.test(cell) && !/^-\d+(\.\d+)?$/.test(cell) ? "'" : '';
      const quoted = '"' + prefix + cell.replaceAll('"', '""') + '"';
      values.push(quoted);
      length += quoted.length + 1;
      if (length > limit) throw new Error('CSV exceeds 1 MB.');
    }
    parts.push(values.join(','), '\r\n');
  }
  const output = parts.join('');
  if (Buffer.byteLength(output) > limit) throw new Error('CSV exceeds 1 MB.');
  return output;
}

async function chooseCsv(dialog, owner, id, action, rows, check) {
  const saving = action === 'saveCsv';
  if (!saving && action !== 'openCsv') throw new Error('Unknown CSV action.');
  const output = saving ? encodeCsv(rows) : null;
  const options = { title: saving ? 'Save CSV from ' + id : 'Share CSV with ' + id,
    filters: [{ name: 'CSV', extensions: ['csv'] }] };
  const result = saving ? await dialog.showSaveDialog(owner, { ...options, defaultPath: 'Table.csv' })
    : await dialog.showOpenDialog(owner, { ...options, properties: ['openFile'] });
  if (result.canceled) return null;
  const file = saving ? result.filePath : result.filePaths[0];
  if (extname(file).toLowerCase() !== '.csv') throw new Error('Choose a .csv file.');
  await check();
  if (saving) {
    try { await writeFile(file, output, { flag: 'wx', mode: 0o600 }); }
    catch (error) { throw new Error(error.code === 'EEXIST' ? 'Choose a new CSV filename.' : 'Could not save CSV.'); }
    return true;
  }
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
  } catch { throw new Error('Could not read CSV.'); }
  if (length > limit) throw new Error('CSV exceeds 1 MB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file.');
  await check();
  return parseCsv(text);
}

module.exports = { chooseCsv, parseCsv, encodeCsv };
