// The browser extension (browser-clipper/): Chromium and Firefox share their code, and both ask only for the
// local clipper endpoint, the menus, and the page they're used on.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const folder = name => path.join(__dirname, 'browser-clipper', name);
test('Chromium and Firefox carry the same code and the same permissions', () => {
  for (const file of ['background.js', 'options.html', 'options.js', 'page.css', 'page.js', 'popup.css', 'popup.html', 'popup.js', 'reader.js']) {
    assert.equal(fs.readFileSync(path.join(folder('chromium'), file), 'utf8'), fs.readFileSync(path.join(folder('firefox'), file), 'utf8'), file);
  }
  const chromium = JSON.parse(fs.readFileSync(path.join(folder('chromium'), 'manifest.json'), 'utf8'));
  const firefox = JSON.parse(fs.readFileSync(path.join(folder('firefox'), 'manifest.json'), 'utf8'));
  assert.deepEqual(chromium.permissions, ['activeTab', 'scripting', 'contextMenus', 'storage']);
  assert.deepEqual(chromium.host_permissions, ['http://127.0.0.1:23120/*']);
  assert.deepEqual({ ...firefox, background: undefined, browser_specific_settings: undefined }, { ...chromium, background: undefined, browser_specific_settings: undefined });
  assert.equal(chromium.background.service_worker, 'background.js');
  assert.deepEqual(firefox.background.scripts, ['background.js']);
  // Browsers refuse extension files with characters that aren't valid text; plain ASCII can't have any.
  assert.match(fs.readFileSync(path.join(folder('chromium'), 'reader.js'), 'latin1'), /^[\x00-\x7f]*$/);
});
test('the right-click menu: Notebauer ▸ Clip Selection, Clip Page, Highlighter, Pair with Notebauer…', () => {
  const code = fs.readFileSync(path.join(folder('chromium'), 'background.js'), 'utf8');
  for (const title of ["title: 'Notebauer'", "title: 'Clip Selection'", "title: 'Clip Page'", "title: 'Highlighter'", "title: 'Pair with Notebauer…'"]) assert.ok(code.includes(title), title);
  assert.match(code, /endpoint = 'http:\/\/127\.0\.0\.1:23120\/clip'/);
});
