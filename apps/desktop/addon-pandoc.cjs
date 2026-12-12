const { execFile } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join, isAbsolute, dirname } = require('node:path');

function pandocPath() {
  const candidates = process.platform === 'win32'
    ? [process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(root => root && isAbsolute(root))
      .map(root => join(root, 'Pandoc', 'pandoc.exe'))
    : ['/opt/homebrew/bin/pandoc', '/usr/local/bin/pandoc', '/usr/bin/pandoc'];
  return candidates.find(existsSync);
}

// Paths, filters, templates and command-line arguments never come from workers.
function convert(input, format, importing, signal) {
  if (format !== 'docx' && format !== 'odt') throw new Error('Choose a Word or OpenDocument file.');
  const executable = pandocPath();
  if (!executable) throw new Error('Install Pandoc in its standard location to convert documents.');
  const markdown = 'gfm-raw_html';
  const args = ['--sandbox', '--wrap=none', '--from', importing ? format : markdown,
    '--to', importing ? markdown : format, '--output', '-'];
  return new Promise((resolve, reject) => {
    const child = execFile(executable, args, {
      cwd: dirname(executable), encoding: 'buffer', windowsHide: true,
      timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024, signal,
    }, (error, stdout) => {
      if (error) return reject(new Error('Pandoc conversion failed. Check the document and your Pandoc installation.'));
      resolve(importing ? stdout.toString('utf8') : stdout);
    });
    child.stdin.on('error', () => reject(new Error('Pandoc could not read the document.')));
    child.stdin.end(input);
  });
}

module.exports = { convert, pandocPath };
