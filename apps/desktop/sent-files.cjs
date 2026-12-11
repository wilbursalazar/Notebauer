// Send to notebauer (Finder ▸ Quick Actions, or Open With): macOS hands the app files with
// 'open-file'. They wait here until the main window takes them for the open vault: a file already in
// the vault opens; any other Markdown, text or HTML file is read so the page can copy it in.
const { app } = require('electron');
const path = require('node:path');
const { readFile, realpath, stat } = require('node:fs/promises');

const SENDABLE = /\.(md|markdown|txt|html?)$/i;
const MAX_BYTES = 5 * 1024 * 1024;
const pending = [];
let notify = null;

function receive(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return;
  pending.push(file);
  notify?.();
}
// Registered at load (before 'ready'): a launch from Finder delivers the file before the window exists.
app.on('open-file', (event, file) => { event.preventDefault(); receive(file); });
// Windows and Linux pass files on the command line.
if (process.platform !== 'darwin') for (const arg of process.argv.slice(1)) if (SENDABLE.test(arg) && path.isAbsolute(arg)) receive(arg);

/** Calls back whenever files arrive (and at once if some are waiting). */
function onSent(callback) { notify = callback; if (pending.length) callback(); }

/** The waiting files for the vault at `root`: { inside } for vault files, else { name, text, html }. */
async function take(root) {
  const files = pending.splice(0);
  const vault = await realpath(root);
  const out = [];
  for (const file of files) {
    try {
      const real = await realpath(file);
      const relative = path.relative(vault, real);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) { out.push({ inside: relative.split(path.sep).join('/') }); continue; }
      if (!SENDABLE.test(real)) { out.push({ skipped: path.basename(real) }); continue; }
      const info = await stat(real);
      if (!info.isFile() || info.size > MAX_BYTES) { out.push({ skipped: path.basename(real) }); continue; }
      out.push({ name: path.basename(real), text: await readFile(real, 'utf8'), html: /\.html?$/i.test(real) });
    } catch { out.push({ skipped: path.basename(file) }); }
  }
  return out;
}

module.exports = { onSent, take, receive };
