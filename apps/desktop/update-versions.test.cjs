const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions, newerRelease } = require('./update-versions.cjs');

test('versions sort as semver: pre-releases before their release, numbers numerically', () => {
  const order = ['1.14.2', '2.0.0-beta.1', '2.1.0-prebeta.2', '2.1.0-prebeta.3', '2.1.0-prebeta.10', '2.1.0', '2.1.1', '2.10.0'];
  for (let i = 0; i < order.length - 1; i++) {
    assert.equal(compareVersions(order[i], order[i + 1]), -1, `${order[i]} < ${order[i + 1]}`);
    assert.equal(compareVersions(order[i + 1], order[i]), 1);
  }
  assert.equal(compareVersions('v2.1.0', '2.1.0'), 0);
});

test('a feed offers only newer, well-formed versions, and links only to notebauer.com', () => {
  assert.equal(newerRelease({ version: '2.1.0' }, '2.1.0'), null);
  assert.equal(newerRelease({ version: '2.0.9' }, '2.1.0-prebeta.3'), null);
  assert.equal(newerRelease({ version: 'soon' }, '1.0.0'), null);
  assert.equal(newerRelease(null, '1.0.0'), null);
  assert.deepEqual(newerRelease({ version: 'v2.1.0', notes: 'Fixes.', url: 'https://notebauer.com/download/' }, '2.1.0-prebeta.3'),
    { version: '2.1.0', notes: 'Fixes.', url: 'https://notebauer.com/download/' });
  assert.equal(newerRelease({ version: '3.0.0', url: 'https://evil.example/notebauer.com/' }, '2.1.0').url, 'https://notebauer.com/#download');
  assert.equal(newerRelease({ version: '3.0.0', url: 'http://notebauer.com/' }, '2.1.0').url, 'https://notebauer.com/#download');
});
