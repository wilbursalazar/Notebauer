import { encodeCsv, parseCsv } from '../../../../apps/desktop/addon-csv.cjs';

export async function readCsv(file, check) {
  check();
  if (!/\.csv$/i.test(file.name)) throw new Error('Choose a CSV file.');
  if (file.size > 1024 * 1024) throw new Error('CSV exceeds 1 MB.');
  const bytes = await file.arrayBuffer();
  check();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file.');
  return parseCsv(text);
}

// Use a real file control so the chooser always opens from a user gesture.
function confirmCsv(id, saving, signal) {
  const dialog = document.createElement('dialog');
  const label = document.createElement('p');
  label.textContent = saving ? id + ' wants to share Table.csv.' : id + ' will receive the contents of the CSV you choose.';
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  const control = document.createElement(saving ? 'button' : 'input');
  if (saving) control.textContent = 'Share CSV…';
  else {
    control.type = 'file';
    control.accept = '.csv,text/csv';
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

export async function exchangeCsv(id, action, payload, signal, check, share, confirm = confirmCsv) {
  if (action !== 'openCsv' && action !== 'saveCsv') throw new Error('Only CSV files are supported on this device.');
  check();
  const saving = action === 'saveCsv';
  const output = saving ? encodeCsv(payload) : null;
  const choice = await confirm(id, saving, signal);
  if (!choice) return null;
  check();
  return saving ? share(new TextEncoder().encode(output)) : readCsv(choice, check);
}
