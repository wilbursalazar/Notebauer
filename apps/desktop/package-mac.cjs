// Builds an unsigned test-drive app for this Mac: Electron's own bundle, renamed "Notebauer Preview"
// with its own bundle id (so it never stands in for Notebauer Swift), carrying the desktop shell, the
// bridge and the built interface. Ad-hoc signed so Apple silicon runs it. Shared as an unsigned
// pre-beta (people open it with Open Anyway); a proper release needs a Developer ID signature and
// notarization. The GPL text goes inside the app.
// Run: npm run package:mac   →   out/Notebauer Preview.app
const { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const here = __dirname;
const out = path.join(here, 'out');
const appPath = path.join(out, 'Notebauer Preview.app');
const electronApp = path.join(here, '..', '..', 'node_modules', 'electron', 'dist', 'Electron.app');
const ui = path.join(here, '..', '..', 'packages', 'ui', 'dist');
if (!existsSync(path.join(here, '.build', 'node-fs.cjs')) || !existsSync(ui)) throw new Error('Build the bridge and the interface first.');

rmSync(appPath, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
execFileSync('ditto', [electronApp, appPath]);
const resources = path.join(appPath, 'Contents', 'Resources');
const app = path.join(resources, 'app');
mkdirSync(app);
for (const file of readdirSync(here)) {
  if (file.endsWith('.cjs') && !file.endsWith('.test.cjs') && !['smoke.cjs', 'bench.cjs', 'package-mac.cjs', 'package-other.cjs', 'mobile-check.cjs'].includes(file)) cpSync(path.join(here, file), path.join(app, file));
}
cpSync(path.join(here, 'assets'), path.join(app, 'assets'), { recursive: true });
cpSync(path.join(here, '.build'), path.join(app, '.build'), { recursive: true });
cpSync(ui, path.join(app, 'ui'), { recursive: true });
cpSync(path.join(here, '..', '..', 'LICENSE'), path.join(app, 'LICENSE'));
const { version } = require('./package.json');
writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'notebauer-preview', productName: 'Notebauer Preview', version, license: 'GPL-3.0-or-later', main: 'main.cjs' }, null, 2));

const plist = path.join(appPath, 'Contents', 'Info.plist');
const set = (key, value) => execFileSync('plutil', ['-replace', key, '-string', value, plist]);
set('CFBundleName', 'Notebauer Preview');
set('CFBundleDisplayName', 'Notebauer Preview');
set('CFBundleIdentifier', 'com.wilbursalazar.notebauer.universal-preview');
set('CFBundleShortVersionString', version.replace(/-.*/, ''));
set('NSHumanReadableCopyright', 'Free software under the GNU GPL v3 or later');
set('CFBundleVersion', `${version.replace(/-.*/, '')}.${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`);
execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath]);
console.log(appPath);
