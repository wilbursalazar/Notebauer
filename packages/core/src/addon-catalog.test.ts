import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { ADDONS_FOLDER, listAddons, readAddonCode, setAddonEnabled } from './addons.ts';
import { addonDigest, decodeAddonCatalog, installAddon, newerAddon, readAddonFolder } from './addon-catalog.ts';

const code = 'module.exports = {};';
const manifest = { id: 'example', name: 'Example', version: '1.0.0', apiVersion: 2, permissions: { files: ['openCsv'] } };
const decode = (...addons: unknown[]) => decodeAddonCatalog(JSON.stringify({ format: 1, addons }));

test('the catalog refuses malformed IDs, versions, digests, duplicate releases and unknown APIs', async () => {
  const entry = { manifest, sha256: await addonDigest(code) };
  assert.equal(decode(entry)[0].manifest.id, 'example');
  for (const change of [{ id: '../x' }, { version: '1.0.0-beta' }, { apiVersion: 3 }]) {
    assert.throws(() => decode({ ...entry, manifest: { ...manifest, ...change } }));
  }
  assert.throws(() => decode(entry, entry));
  assert.throws(() => decode({ ...entry, sha256: 'abc' }));
  assert.equal(newerAddon('1.10.0', '1.9.0'), true);
  assert.equal(newerAddon('2.0.0', '2.0.0'), false);
  assert.equal(newerAddon('1.0.0', '2.0.0'), false);
});

test('catalog installs stay off, preserve data, roll back failures and protect local changes', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const [first] = decode({ manifest, sha256: await addonDigest(code) });
  const updated = code + '\n// updated';
  const [next] = decode({ manifest: { ...manifest, version: '1.1.0' }, sha256: await addonDigest(updated) });
  const folder = ADDONS_FOLDER + '/example';
  await assert.rejects(installAddon(fs, first, updated, null), /does not match/);
  assert.equal(await fs.stat(folder), null);
  await installAddon(fs, first, code, null);
  assert.deepEqual(await listAddons(fs), [{ manifest: first.manifest, enabled: false }]);
  await assert.rejects(installAddon(fs, first, code, null), /already exists/);
  await fs.writeText(folder + '/data.json', '{"setting":1}');
  await setAddonEnabled(fs, 'example', true);
  await assert.rejects(installAddon(fs, next, updated, '1.0.0'), /Switch off/);
  await setAddonEnabled(fs, 'example', false);
  await assert.rejects(installAddon({ ...fs, async writeText(file, value, options) {
    if (file.endsWith('manifest.json')) throw Error('Full disk');
    await fs.writeText(file, value, options);
  } }, next, updated, '1.0.0'), /Full disk/);
  assert.equal(await fs.readText(folder + '/main.js'), code);
  await fs.writeText(folder + '/main.js', '// local');
  await assert.rejects(installAddon(fs, next, updated, '1.0.0'), /edited locally/);
  assert.equal(await fs.readText(folder + '/main.js'), '// local');
  await fs.writeText(folder + '/main.js', code);
  await installAddon(fs, next, updated, '1.0.0');
  assert.equal(await fs.readText(folder + '/data.json'), '{"setting":1}');
  assert.deepEqual(await listAddons(fs), [{ manifest: next.manifest, enabled: false }]);
  await assert.rejects(installAddon(fs, first, code, '1.1.0'), /Refresh/);
});

test('a leftover "on" entry for a deleted add-on folder does not block installing it again', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const [first] = decode({ manifest, sha256: await addonDigest(code) });
  await installAddon(fs, first, code, null);
  await setAddonEnabled(fs, 'example', true);
  await fs.remove(ADDONS_FOLDER + '/example');
  await installAddon(fs, first, code, null);
  assert.equal(await readAddonCode(fs, 'example', first.manifest), code);
  assert.deepEqual(await listAddons(fs), [{ manifest: first.manifest, enabled: false }]);
});

test('local folder review reads just the package, checks its ID and verifies a supplied digest', async () => {
  const entry = (path: string, text: string) => ({
    webkitRelativePath: path, size: text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  });
  const info = entry('example/manifest.json', JSON.stringify(manifest));
  const script = entry('example/main.js', code);
  const data = { ...script, webkitRelativePath: 'example/data.json', arrayBuffer: async () => assert.fail('read settings') };
  const reviewed = await readAddonFolder([data, script, info]);
  assert.equal(reviewed.code, code);
  assert.equal(reviewed.release.sha256, await addonDigest(code));
  assert.deepEqual(reviewed.release.manifest.permissions, manifest.permissions);
  await assert.rejects(readAddonFolder([info]), /Choose one/);
  await assert.rejects(readAddonFolder([info, entry('other/main.js', code)]), /Choose one/);
  await assert.rejects(readAddonFolder([info, { ...script, size: 2097153 }]), /too large/);
  await assert.rejects(readAddonFolder([script, entry('example/manifest.json', JSON.stringify({ ...manifest, id: 'other' }))]), /folder/);
  await assert.rejects(readAddonFolder([script, entry('example/manifest.json', JSON.stringify({ ...manifest, sha256: '0'.repeat(64) }))]), /checksum/);
});

test('startup refuses incomplete updates and changed permissions while preserving manual API v1 packages', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-start-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const [release] = decode({ manifest, sha256: await addonDigest(code) });
  await installAddon(fs, release, code, null);
  const folder = ADDONS_FOLDER + '/example/';
  const info = await fs.readText(folder + 'manifest.json');
  const start = () => readAddonCode(fs, 'example', release.manifest);
  assert.equal(await start(), code);
  await fs.writeText(folder + 'main.js', code + '\n// new script');
  await assert.rejects(start(), /checksum/);
  await fs.writeText(folder + 'main.js', code);
  await fs.writeText(folder + 'manifest.json', JSON.stringify({ ...JSON.parse(info), permissions: { files: ['saveCsv'] } }));
  await assert.rejects(start(), /manifest changed/);
  await fs.writeText(folder + 'manifest.json', JSON.stringify({ ...manifest, apiVersion: 1, version: '1' }));
  const [legacy] = await listAddons(fs);
  assert.equal(await readAddonCode(fs, 'example', legacy.manifest), code);
});
