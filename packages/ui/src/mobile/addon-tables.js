import { encodeCsv, parseTable } from '../../../../apps/desktop/addon-csv.cjs';

export async function readCsv(file, check) {
  check();
  if (!/\.(csv|txt|tsv)$/i.test(file.name)) throw new Error('Choose a CSV or text file.');
  if (file.size > 1024 * 1024) throw new Error('CSV exceeds 1 MB.');
  const bytes = await file.arrayBuffer();
  check();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file.');
  return parseTable(text, file.name);
}

// Use a real file control so the chooser always opens from a user gesture.
function confirmTable(id, saving, signal, extension) {
  const dialog = document.createElement('dialog');
  const label = document.createElement('p');
  const format = extension.toUpperCase();
  label.textContent = saving ? `${id} wants to share Table.${extension}.` : `${id} will receive the contents of the ${extension === 'csv' ? 'CSV or text' : format} file you choose.`;
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  const control = document.createElement(saving ? 'button' : 'input');
  if (saving) control.textContent = `Share ${format}…`;
  else {
    control.type = 'file';
    control.accept = extension === 'csv' ? '.csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values' : '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    control.style.maxWidth = '100%';
  }
  dialog.append(label, control, cancel);
  return new Promise(resolve => {
    const close = () => dialog.close();
    let result = null;
    cancel.onclick = close;
    if (saving) control.onclick = () => { result = true; close(); };
    else control.onchange = () => { result = control.files[0] ?? null; close(); };
    dialog.onclose = () => {
      signal.removeEventListener('abort', close);
      dialog.remove();
      resolve(result);
    };
    document.body.append(dialog);
    dialog.showModal();
    signal.addEventListener('abort', close, { once: true });
  });
}

async function convertWorkbook(saving, input, signal) {
  const worker = new Worker(new URL('./workbook-worker.js', import.meta.url), { type: 'module' });
  let timer, abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(new Error('Workbook conversion cancelled.'));
      const fail = () => reject(new Error('Cannot convert this workbook. Use an unencrypted XLSX with up to 100,000 cells and 1 MB of text.'));
      timer = setTimeout(fail, 15000);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => data ? resolve(data) : fail();
      worker.postMessage({ saving, input }, saving ? [] : [input.buffer]);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}

export async function exchangeTable(id, action, payload, signal, check, share, confirm = confirmTable) {
  const excel = action === 'openXlsx' || action === 'saveXlsx';
  if (!excel && action !== 'openCsv' && action !== 'saveCsv') throw new Error('Only CSV and XLSX files are supported on this device.');
  check();
  const extension = excel ? 'xlsx' : 'csv';
  const saving = action.startsWith('save');
  const choice = await confirm(id, saving, signal, extension);
  if (!choice) return null;
  check();
  if (saving) {
    const bytes = excel ? await convertWorkbook(true, payload, signal) : new TextEncoder().encode(encodeCsv(payload));
    check();
    return share(bytes, 'Table.' + extension);
  }
  if (!excel) return readCsv(choice, check);
  if (!/\.xlsx$/i.test(choice.name)) throw new Error('Choose an XLSX file.');
  if (choice.size > 8 * 1024 * 1024) throw new Error('Workbook exceeds 8 MB.');
  const input = new Uint8Array(await choice.arrayBuffer());
  check();
  const sheets = await convertWorkbook(false, input, signal);
  check();
  return sheets;
}
