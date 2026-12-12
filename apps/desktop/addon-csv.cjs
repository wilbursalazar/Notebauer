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
      if (++cells > 100000) throw new Error('Too many CSV cells.');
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
  if (new TextEncoder().encode(output).byteLength > limit) throw new Error('CSV exceeds 1 MB.');
  return output;
}

module.exports = { parseCsv, encodeCsv };
