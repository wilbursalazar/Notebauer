const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { getAddonPage } = require('./addon-network.cjs');

const url = new URL('https://openlibrary.org/search.json?q=test');
const address = { address: '93.184.215.14', family: 4 };

function transport(addresses, statusCode, headers, body) {
  const socket = [];
  return {
    socket,
    resolve: async (host, options) => {
      assert.equal(host, url.hostname);
      assert.deepEqual(options, { all: true });
      return addresses;
    },
    request(target, options, connected) {
      const connection = new EventEmitter();
      assert.equal(target.href, url.href);
      assert.equal(options.agent, false);
      assert.deepEqual(options.headers, { 'User-Agent': 'Notebauer-Addons/2 (https://notebauer.com)', 'Accept-Encoding': 'identity' });
      options.lookup(target.hostname, {}, (error, ip, family) => {
        if (error) { connection.emit('error', error); return; }
        socket.push({ ip, family });
        const response = Object.assign(new PassThrough(), { statusCode, headers });
        connected(response);
        response.end(body);
      });
      return connection;
    },
  };
}

test('the HTTPS socket uses only the public address checked by the broker', async () => {
  const options = transport([address], 200, { 'content-type': 'application/json' }, '{"ok":true}');
  assert.deepEqual(await getAddonPage(url, options), { status: 200, contentType: 'application/json', text: '{"ok":true}' });
  assert.deepEqual(options.socket, [{ ip: address.address, family: 4 }]);
});

test('private, loopback, link-local, shared and nonpublic IPv6 resolutions refuse the entire request', async () => {
  for (const privateHost of ['127.0.0.1', '10.1.2.3', '100.100.10.7', '169.254.169.254', '192.168.1.3',
    '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2001:db8::1', '2002:7f00:1::']) {
    const options = transport([address, { address: privateHost, family: privateHost.includes(':') ? 6 : 4 }], 200, {}, '');
    await assert.rejects(getAddonPage(url, options), /only connect to public addresses/);
    assert.deepEqual(options.socket, []);
  }
});

test('redirects, oversize streams and compressed responses are rejected', async () => {
  await assert.rejects(getAddonPage(url, transport([address], 302, { location: 'https://other.example.com/' }, '')), /cannot follow redirects/);
  await assert.rejects(getAddonPage(url, transport([address], 200, { 'content-length': '3000000' }, '')), /larger than 2 MB/);
  await assert.rejects(getAddonPage(url, transport([address], 200, {}, Buffer.alloc(2 * 1024 * 1024 + 1))), /larger than 2 MB/);
  await assert.rejects(getAddonPage(url, transport([address], 200, { 'content-encoding': 'gzip' }, '')), /uncompressed/);
  assert.equal((await getAddonPage(url, transport([address], 404, {}, 'Not found'))).status, 404);
});

test('native authorization travels in a header and stays out of the request URL', async () => {
  const endpoint = new URL('https://readwise.io/api/v2/export/');
  const result = await getAddonPage(endpoint, {
    authorization: 'Token synthetic',
    request(target, options, connected) {
      assert.equal(target.href, 'https://readwise.io/api/v2/export/');
      assert.equal(options.headers.Authorization, 'Token synthetic');
      const response = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
      connected(response);
      response.end('{}');
      return new EventEmitter();
    },
  });
  assert.equal(result.text, '{}');
});

test('Notion page reads use a fixed API version and bearer token', async () => {
  const endpoint = new URL('https://api.notion.com/v1/pages/12345678-1234-1234-1234-123456789abc/markdown');
  await getAddonPage(endpoint, {
    authorization: 'Bearer synthetic',
    request(target, options, connected) {
      assert.equal(options.headers['Notion-Version'], '2026-12-01');
      assert.equal(options.headers.Authorization, 'Bearer synthetic');
      const response = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
      connected(response);
      response.end('{}');
      return new EventEmitter();
    },
  });
});
