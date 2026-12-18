const limit = 1024 * 1024;
function parseCsv(text, delimiter = ',', ragged = false) {
  const stop = delimiter === ',' ? /[,\r\n]/ : new RegExp('[' + delimiter.replace(/[\\\]^-]/g, '\\$&') + '\\r\\n]');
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
      if (i < text.length && !stop.test(text[i])) throw new Error('Unexpected text after CSV quote.');
    } else {
      const start = i;
      while (i < text.length && !stop.test(text[i])) i++;
      value = text.slice(start, i);
      if (value.includes('"')) throw new Error('Unexpected CSV quote.');
    }
    row.push(value);
    if (++cells > 100000) throw new Error('Too many CSV cells.');
    if (text[i] === delimiter) {
      if (++i < text.length) continue;
      if (++cells > 100000) throw new Error('Too many CSV cells.');
      row.push('');
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (!ragged && rows.length && row.length !== rows[0].length) throw new Error('CSV rows must match the header width.');
    rows.push(row);
    row = [];
  }
  if (!rows.length) throw new Error('The CSV file is empty.');
  return rows;
}

// Anki's "Notes in Plain Text" and "Cards in Plain Text" exports: header lines such as
// #separator:tab and #deck column:3, then rows split by that separator (tab unless it says
// otherwise). The header lines come back as rows of their own, padded to the table's width.
const SEPARATORS = { comma: ',', semicolon: ';', tab: '\t', space: ' ', pipe: '|', colon: ':' };

function parseTable(text, name = '') {
  text = text.replace(/^\uFEFF/, '');
  const directives = [];
  let delimiter = /\.(txt|tsv)$/i.test(name) ? '\t' : ',';
  let rest = text;
  while (/^#(?:separator|html|columns|(?:deck|notetype|guid|tags) column):[^\r\n]*(\r?\n|$)/i.test(rest)) {
    const line = /^[^\r\n]*/.exec(rest)[0];
    rest = rest.slice(line.length).replace(/^\r?\n/, '');
    const separator = /^#separator:(.+)$/i.exec(line);
    if (!separator && !/^#(?:columns:|html:(?:true|false)$|(?:deck|notetype|guid|tags) column:\d+$)/i.test(line)) break;
    if (separator) {
      const value = separator[1].trim();
      delimiter = SEPARATORS[value.toLowerCase()] ?? (value.length === 1 && !/["\r\n]/.test(value) ? value : null);
      if (!delimiter) throw new Error('Unknown separator: ' + value + '.');
    }
    directives.push(line.trim());
  }
  if (!directives.length) return parseCsv(text, delimiter);
  if (!rest.trim()) throw new Error('The file has no notes.');
  const rows = parseCsv(rest.replace(/(\r?\n)+$/, ''), delimiter, true);
  const width = Math.max(...rows.map(row => row.length));
  const pad = row => row.concat(Array(width - row.length).fill(''));
  if ((directives.length + rows.length) * width > 100000) throw new Error('Too many CSV cells.');
  return [...directives.map(line => pad([line])), ...rows.map(pad)];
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

module.exports = { parseCsv, parseTable, encodeCsv };
