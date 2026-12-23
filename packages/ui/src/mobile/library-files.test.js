import test from 'node:test';
import assert from 'node:assert/strict';
import { libraryFiles, sortReleases } from './library-files.js';

test('only the Library is asked, by name, and a refusal is said', async () => {
  const asked = [];
  const files = libraryFiles(async url => { asked.push(url); return { status: url.includes('gone') ? 404 : 200, text: 'x' }; });
  await files.library(null);
  await files.library('themes/a.notebauer-theme');
  await files.addonDownload(null);
  await files.addonDownload('task-roundup', '1.1.0');
  const base = 'https://raw.githubusercontent.com/wilbursalazar/notebauer-library/main/';
  assert.deepEqual(asked, ['catalog.json', 'themes/a.notebauer-theme', 'addons/catalog.json', 'addons/task-roundup/main.js'].map(name => base + name));
  await assert.rejects(files.library('../elsewhere'), /won't download/);
  await assert.rejects(files.addonDownload('../x', '1.0.0'), /Invalid/);
  await assert.rejects(files.addonDownload('gone', '1.0.0'), /404/);
  assert.equal(asked.length, 5);
});

test('add-ons are sorted by what this device can do', () => {
  const release = (id, version = '1.1.0', permissions) => ({ manifest: { id, name: id, version, permissions }, sha256: '' });
  const sorted = sortReleases([release('task-roundup'), release('omni-search'), release('quick-capture', '1.0.0'), release('writers-workshop'),
    release('zotero-highlights'), release('pandoc', '1.0.0', { files: ['openDocument'] }), release('wikipedia', '1.0.0', { network: ['en.wikipedia.org'] })],
  [{ manifest: { id: 'omni-search', version: '1.0.0' } }, { manifest: { id: 'quick-capture', version: '1.0.0' } }],
  { network: { wikipedia: 'en.wikipedia.org' }, files: ['openCsv'], credential: true });
  assert.deepEqual(sorted.updates.map(({ release: { manifest } }) => manifest.id), ['omni-search']);
  assert.deepEqual(sorted.available.map(({ manifest }) => manifest.id), ['task-roundup', 'wikipedia']);
  assert.deepEqual(sorted.mac, ['zotero-highlights', 'pandoc']);
});
