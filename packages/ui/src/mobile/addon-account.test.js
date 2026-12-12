import test from 'node:test';
import assert from 'node:assert/strict';
import { accountRequest, requestAccount } from './addon-account.js';

const account = (id, credential = id) => ({ id, permissions: { credential } });
const readwise = account('readwise');
const url = 'https://readwise.io/api/v2/export/';
const page = '01234567-89ab-cdef-0123-456789abcdef';

test('account imports send only the permitted request parameters to native code', () => {
  assert.equal(accountRequest(readwise, url).query, '');
  assert.equal(accountRequest(readwise, url + '?pageCursor=ab%2B%2F%3D').query, 'ab+/=');
  const sync = 'since=10&limit=25&offset=0';
  assert.equal(accountRequest(account('instapaper'), 'https://www.instapaper.com/api/2/bookmarks?' + sync).query, sync);
  assert.equal(accountRequest(account('notion-excel', 'notion'), 'https://api.notion.com/v1/pages/' + page + '/markdown').query, page);
});

test('invalid accounts, missing permissions and alternate endpoints cannot ask for approval', async () => {
  for (const [addon, target] of [
    [account('other', 'readwise'), url], [{ id: 'readwise' }, url], [readwise, url + '?pageCursor=x&other=y'],
    [readwise, 'https://readwise.io/api/v2/books/'], [account('instapaper'), 'https://www.instapaper.com/api/2/bookmarks?since=1&limit=100&offset=0'],
    [account('notion-excel', 'notion'), 'https://api.notion.com/v1/pages/' + page + '/markdown?other=1'],
  ]) await assert.rejects(requestAccount(addon, target, new AbortController().signal, assert.fail, assert.fail), /not permitted/);
});

test('approval is per request and revocation prevents sending or returning private data', async () => {
  const controller = new AbortController();
  const run = (approve, send) => requestAccount(readwise, url, controller.signal, approve, send);
  assert.equal(await run(() => true, () => 'ok'), 'ok');
  await assert.rejects(run(() => false, assert.fail), /declined/);
  await assert.rejects(run(() => true, () => { controller.abort(); return 'private'; }), /ended/);
  await assert.rejects(run(assert.fail, assert.fail), /declined/);
});
