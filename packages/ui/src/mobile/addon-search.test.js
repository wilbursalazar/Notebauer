import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { searchHosts, searchRequest } from './addon-search.js';
import { addonCapabilities } from '../desktop/addon-access.js';
import { addonAccessText } from './mobile-model.js';

for (const id of ['wikipedia', 'open-library']) {
  test(id + ' search permits the shipped command and refuses changed endpoints or extra parameters',
    { skip: existsSync(new URL('../../../../addons', import.meta.url)) ? false : 'the add-ons live apart from the app' }, async () => {
    const code = await readFile(new URL('../../../../addons/' + id + '/main.js', import.meta.url), 'utf8');
    const module = { exports: {} };
    runInNewContext(code, { module });
    let command, url;
    const query = "O'Brien & 漢字 + 50% #1";
    module.exports.onload({
      commands: { add: value => { command = value; } },
      ui: { prompt: () => query, notice() {} },
      network: { get(value) { url = new URL(value).href; return { status: 200, text: '{"docs":[]}' }; } },
    });
    await command.callback();
    assert.deepEqual(searchRequest(id, url), { id, query });
    assert.throws(() => searchRequest('another', url));
    assert.throws(() => searchRequest(id, url.replace('https:', 'http:')));
    assert.throws(() => searchRequest(id, url.replace(new URL(url).hostname, 'other.org')));
    assert.throws(() => searchRequest(id, url + '&format=xml'));
    assert.throws(() => searchRequest(id, url + '%00'));
    assert.throws(() => searchRequest(id, url + 'a'.repeat(301)));
  });
}

test('search-only platforms distinguish unavailable account access', () => {
  const capabilities = addonCapabilities({ addonSearchHosts: searchHosts });
  assert.match(addonAccessText({ network: ['en.wikipedia.org'] }, capabilities, 'other'), /unavailable/);
  assert.equal(addonAccessText({ network: ['en.wikipedia.org', 'readwise.io'] }, capabilities, 'wikipedia'),
    'HTTPS to en.wikipedia.org (search only) · HTTPS to readwise.io (unavailable on this device)');
});
