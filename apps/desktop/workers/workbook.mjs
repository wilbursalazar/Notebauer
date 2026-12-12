import { parentPort, workerData } from 'node:worker_threads';
import { unzipSync } from 'fflate';
import read from 'read-excel-file/universal-single-thread';
import write from 'write-excel-file/universal';

async function workbook({ saving, input }) {
  if (!saving) {
    // Inspect the ZIP directory without inflating its entries.
    let bytes = 0, files = 0;
    unzipSync(input, { filter(entry) {
      bytes += entry.originalSize;
      if (++files > 1000 || bytes > 32 * 1024 * 1024) throw Error();
      return false;
    } });
  }
  const sheets = saving ? [{ sheet: 'Table', data: input }] : await read(input, { trim: false });
  const result = [];
  let cells = 0, length = 0;
  for (const { sheet, data } of sheets) {
    if (!Array.isArray(data)) throw Error();
    if (!data.length) continue;
    const width = data[0].length;
    cells += width * data.length;
    if (!width || width > 16384 || cells > 100000) throw Error();
    const rows = data.map(row => {
      if (!Array.isArray(row) || row.length !== width) throw Error();
      return Array.from(row, value => {
        if (saving && typeof value !== 'string') throw Error();
        const text = value instanceof Date ? value.toISOString() : String(value ?? '');
        length += text.length;
        if (text.length > 32767 || length > 1048576) throw Error();
        return text;
      });
    });
    result.push({ name: sheet, rows });
  }
  if (!result.length) throw Error();
  if (!saving) return result;
  // Explicit strings preserve leading zeros and never turn user text into formulas.
  const rows = result[0].rows.map((row, index) => row.map(value => ({ type: String, value, fontWeight: index ? undefined : 'bold' })));
  const blob = await write(rows, { stickyRowsCount: 1 }).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

workbook(workerData).then(result => parentPort.postMessage(result), () => parentPort.postMessage(null));
