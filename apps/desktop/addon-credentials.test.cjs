const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, rm, readdir, readFile, copyFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { readwiseExport, instapaperList, notionPage, addonToken } = require('./addon-credentials.cjs');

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
  const first = addonToken(root, '/one', storage, 'readwise', 'linux');
  const second = addonToken(root, '/two', storage, 'readwise', 'linux');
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
  const ip = addonToken(root, '/one', storage, 'instapaper', 'linux');
  await assert.rejects(ip.authorization(), /Instapaper/);
  await ip.save('synthetic-token');
  assert.equal(await ip.authorization(), 'Bearer synthetic-token');
  assert.equal(await first.authorization(), 'Token replacement');
  const notion = addonToken(root, '/one', storage, 'notion-excel', 'linux');
  await assert.rejects(notion.authorization(), /Notion/);
  await notion.save('ntn_sample');
  assert.equal(await notion.authorization(), 'Bearer ntn_sample');
  await notion.clear();
  assert.equal(await ip.authorization(), 'Bearer synthetic-token');
  await ip.clear();
  storage.getSelectedStorageBackend = () => 'basic_text';
  await assert.rejects(first.save('insecure'), /unavailable/);
  await assert.rejects(first.authorization(), /unavailable/);
  storage.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(first.save('locked'), /unavailable/);
  await first.clear();
  assert.deepEqual(await readdir(folder), [other]);
});

test('Instapaper credentials apply only to approved bookmark lists', () => {
  const manifest = { id: 'instapaper', permissions: { credential: 'instapaper' } };
  const url = new URL('https://www.instapaper.com/api/2/bookmarks?since=1&limit=25&offset=0');
  assert.equal(instapaperList(manifest, url), true);
  assert.equal(instapaperList({ ...manifest, id: 'other' }, url), false);
  assert.equal(readwiseExport(manifest, url), false);
  for (const target of [url.href.replace('www.instapaper.com', 'readwise.io'), url.href + '&tag=other',
    url.href.replace('bookmarks', 'bookmarks/1'), url.href.replace('offset=0', 'offset=-5')]) {
    assert.throws(() => instapaperList(manifest, new URL(target)), /limited/);
  }
});

test('Notion credentials only apply to individual Markdown page reads', () => {
  const manifest = { id: 'notion-excel', permissions: { credential: 'notion' } };
  const url = new URL('https://api.notion.com/v1/pages/12345678-1234-1234-1234-123456789abc/markdown');
  assert.equal(notionPage(manifest, url), true);
  assert.equal(notionPage({ ...manifest, id: 'other' }, url), false);
  assert.equal(notionPage({ id: 'notion-excel' }, url), false);
  for (const target of [url.href + '?extra=1', url.href.replace('api.notion.com', 'example.com'),
    url.href.replace('markdown', 'properties'), url.href.replace('12345678-', 'bad-')]) {
    assert.throws(() => notionPage(manifest, new URL(target)), /limited/);
  }
});
