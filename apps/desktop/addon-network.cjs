const { lookup } = require('node:dns/promises');
const { get } = require('node:https');
const { BlockList } = require('node:net');

const privateV4 = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) privateV4.addSubnet(address, bits, 'ipv4');

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  reservedV6.addSubnet(address, bits, 'ipv6');
}

function isPublic({ address, family }) {
  if (family === 4) return !privateV4.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !reservedV6.check(address, 'ipv6');
}

const MAX_BYTES = 2 * 1024 * 1024;

function getAddonPage(url, { resolve = lookup, request = get, authorization, signal = AbortSignal.timeout(15_000) } = {}) {
  return new Promise((result, reject) => {
    const connection = request(url, {
      signal, agent: false, autoSelectFamily: false,
      headers: { 'User-Agent': 'Notebauer-Addons/2 (https://notebauer.com)', 'Accept-Encoding': 'identity', ...(authorization ? { Authorization: authorization } : {}),
        ...(authorization && url.origin === 'https://api.notion.com' ? { 'Notion-Version': '2026-12-01' } : {}) },
      lookup(host, _options, done) {
        // Validate the addresses used by this socket. TLS still uses the hostname in the URL.
        resolve(host, { all: true }).then(addresses => {
          if (!addresses.length || addresses.some(address => !isPublic(address))) {
            done(new Error('Add-ons can only connect to public addresses.'));
            return;
          }
          done(null, addresses[0].address, addresses[0].family);
        }, done);
      },
    }, response => {
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('The add-on request was interrupted.')));
      const status = response.statusCode;
      const encoding = response.headers['content-encoding'];
      const fail = message => { reject(new Error(message)); response.destroy(); };
      if (status >= 300 && status < 400) return fail('Add-on requests cannot follow redirects.');
      if (encoding && encoding.toLowerCase() !== 'identity') return fail('The server did not send an uncompressed response.');
      if (Number(response.headers['content-length']) > MAX_BYTES) return fail('The add-on response is larger than 2 MB.');
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) return fail('The add-on response is larger than 2 MB.');
        chunks.push(chunk);
      });
      response.on('end', () => result({
        status, contentType: response.headers['content-type'] ?? '', text: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    connection.on('error', reject);
  });
}

module.exports = { getAddonPage };
