// Builds unsigned test-drive copies for Windows and Linux from this machine: Electron's own release
// for that platform (fetched by @electron/get, which Electron's installer already uses), the
// executable renamed, and the desktop shell, bridge and built interface in resources/app.
// Not signed: Windows shows SmartScreen's "More info → Run anyway"; Linux needs nothing.
// The Windows executable still carries Electron's icon and file details (changing them needs rcedit).
// Run: node package-other.cjs linux-x64 | linux-arm64 | win32-x64 | win32-arm64
//   →  out/Notebauer-Preview-<version>-<platform>-<arch>.zip (Windows) or .tar.gz (Linux)
const { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const target = process.argv[2] ?? '';
const [platform, arch] = target.split('-');
if (!['linux', 'win32'].includes(platform) || !['x64', 'arm64'].includes(arch)) {
  throw new Error('Name a target: linux-x64, linux-arm64, win32-x64 or win32-arm64.');
}
const here = __dirname;
const out = path.join(here, 'out');
const ui = path.join(here, '..', '..', 'packages', 'ui', 'dist');
if (!existsSync(path.join(here, '.build', 'node-fs.cjs')) || !existsSync(ui)) throw new Error('Build the bridge and the interface first.');
const { version } = require('./package.json');
const electronVersion = require('electron/package.json').version;
const name = `Notebauer-Preview-${version}-${platform}-${arch}`;
const folder = path.join(out, name);

(async () => {
  const { downloadArtifact } = await import('@electron/get');
  const zip = await downloadArtifact({ version: electronVersion, platform, arch, artifactName: 'electron' });
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  execFileSync('unzip', ['-q', zip, '-d', folder]);
  rmSync(path.join(folder, 'resources', 'default_app.asar'), { force: true });
  const executable = platform === 'win32' ? 'Notebauer Preview.exe' : 'notebauer-preview';
  renameSync(path.join(folder, platform === 'win32' ? 'electron.exe' : 'electron'), path.join(folder, executable));
  if (platform === 'linux') chmodSync(path.join(folder, executable), 0o755);

  const app = path.join(folder, 'resources', 'app');
  mkdirSync(app);
  const tools = ['smoke.cjs', 'bench.cjs', 'package-mac.cjs', 'package-other.cjs', 'mobile-check.cjs'];
  for (const file of readdirSync(here)) if (file.endsWith('.cjs') && !file.endsWith('.test.cjs') && !tools.includes(file)) cpSync(path.join(here, file), path.join(app, file));
  cpSync(path.join(here, 'assets'), path.join(app, 'assets'), { recursive: true });
  cpSync(path.join(here, '.build'), path.join(app, '.build'), { recursive: true });
  cpSync(ui, path.join(app, 'ui'), { recursive: true });
  cpSync(path.join(here, '..', '..', 'LICENSE'), path.join(folder, 'LICENSE.txt'));
  writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'notebauer-preview', productName: 'Notebauer Preview', version, license: 'GPL-3.0-or-later', main: 'main.cjs' }, null, 2));
  writeFileSync(path.join(folder, 'README.txt'), platform === 'win32'
    ? 'Notebauer Preview (unsigned pre-beta). Run "Notebauer Preview.exe". Windows may warn: More info, then Run anyway.\nTest on a copy of your vault. Free software under the GNU GPL v3 or later (LICENSE.txt).\n'
    : 'Notebauer Preview (unsigned pre-beta). Run ./notebauer-preview. If it stops with a sandbox message, run:\n  sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox\nTest on a copy of your vault. Free software under the GNU GPL v3 or later (LICENSE.txt).\n');

  const archive = path.join(out, platform === 'win32' ? `${name}.zip` : `${name}.tar.gz`);
  rmSync(archive, { force: true });
  if (platform === 'win32') execFileSync('zip', ['-qry', archive, name], { cwd: out });
  else execFileSync('tar', ['--no-xattrs', '--no-mac-metadata', '-czf', archive, name], { cwd: out, env: { ...process.env, COPYFILE_DISABLE: '1' } });
  console.log(archive);
})().catch(error => { console.error(error.message); process.exit(1); });
