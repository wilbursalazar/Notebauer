// Finder ▸ Quick Actions ▸ Send to notebauer (macOS): the release installs its Quick Action into
// ~/Library/Services on launch (and refreshes it when the app's copy changes), so a right-click on a
// Markdown, text or HTML file can hand it to notebauer (sent-files.cjs takes it from there).
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const NAME = 'Send to notebauer.workflow';

function install() {
  if (process.platform !== 'darwin' || !app.isPackaged) return;
  try {
    const source = path.join(__dirname, 'assets', 'finder', NAME);
    const target = path.join(app.getPath('home'), 'Library', 'Services', NAME);
    const ours = fs.readFileSync(path.join(source, 'Contents', 'document.wflow'));
    let installed = null;
    try { installed = fs.readFileSync(path.join(target, 'Contents', 'document.wflow')); } catch { /* not yet */ }
    if (installed && installed.equals(ours)) return;
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(source, target, { recursive: true });
    // Tell the Services menu about it now rather than at next login.
    require('node:child_process').execFile('/System/Library/CoreServices/pbs', ['-update'], () => {});
  } catch { /* Finder's menu is a convenience; the app works without it */ }
}

module.exports = { install };
