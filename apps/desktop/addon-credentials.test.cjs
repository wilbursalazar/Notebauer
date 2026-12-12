const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, rm, readdir, readFile, copyFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { readwiseExport, readwiseToken } = require('./addon-credentials.cjs');

test('only the declared Readwise export endpoint can receive authorization', () => {
  const manifest = { id: 'readwise', permissions: { credential: 'readwise' } };
  const url = new URL('https://readwise.io/api/v2/export/?pageCursor=next');
  assert.equal(readwiseExport(manifest, url), true);
  assert.equal(readwiseExport({ ...manifest, id: 'other' }, url), false);
  assert.equal(readwiseExport({ id: 'readwise' }, url), false);
  for (const target of ['https://other.org/api/v2/export/', 'https://readwise.io/', 'https://readwise.io/api/v2/export/?other=1']) {
    assert.throws(() => readwiseExport(manifest, new URL(target)), /limited/);
  }
});

test('tokens stay scoped to a vault and can be replaced or forgotten even if the keyring locks', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'nb-tokens-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async text => Buffer.from(text).reverse(),
    decryptStringAsync: async bytes => ({ result: bytes.reverse().toString() }),
  };
  const first = readwiseToken(root, '/one', storage, 'linux');
  const second = readwiseToken(root, '/two', storage, 'linux');
  await assert.rejects(first.save('bad\nvalue'), /Invalid/);
  await first.save('sample-token');
  const folder = path.join(root, 'addon-credentials');
  const [name] = await readdir(folder);
  assert.equal((await readFile(path.join(folder, name))).includes('sample-token'), false);
  await assert.rejects(second.authorization(), /Save your/);
  await first.save('replacement');
  assert.equal(await first.authorization(), 'Token replacement');
  await second.save('other');
  const other = (await readdir(folder)).find(file => file !== name);
  await copyFile(path.join(folder, name), path.join(folder, other));
  await assert.rejects(second.authorization(), /Save your/);
  storage.getSelectedStorageBackend = () => 'basic_text';
  await assert.rejects(first.save('insecure'), /unavailable/);
  await assert.rejects(first.authorization(), /unavailable/);
  storage.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(first.save('locked'), /unavailable/);
  await first.clear();
  assert.deepEqual(await readdir(folder), [other]);
});
