const { watch } = require('node:fs');
const path = require('node:path');

function watchVault(folder, report) {
  let active = false;
  let timer;
  let full = false;
  const paths = new Set();

  function schedule() {
    if (!active || timer || (!full && !paths.size)) return;
    timer = setTimeout(() => {
      timer = undefined;
      const changes = full ? null : [...paths];
      paths.clear();
      full = false;
      report(changes);
    }, 250);
  }

  const watcher = watch(folder, { recursive: true }, (event, filename) => {
    const id = filename?.split(path.sep).join('/');
    if (id?.split('/').some(part => part.startsWith('.') || /[\\:]/.test(part))) return;
    if (id && /\.(?:md|pdf)$/i.test(id) && !full) paths.add(id);
    else if (!id || event === 'rename') full = true;
    if (paths.size > 128) full = true;
    if (full) paths.clear();
    schedule();
  });
  watcher.on('error', error => {
    report(null, error);
  });
  return {
    start() { active = true; schedule(); },
    close() { active = false; clearTimeout(timer); watcher.close(); },
  };
}

module.exports = { watchVault };
