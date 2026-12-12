import assert from 'node:assert/strict';
import test from 'node:test';
import { addonCapabilities, removeAddon } from './addon-access.js';
import { addonAccessText } from '../mobile/mobile-model.js';

test('removing a credential add-on succeeds without a native credential store', async () => {
  const removed = [];
  await removeAddon({ remove: id => removed.push(id) }, {}, 'vault', 'readwise');
  assert.deepEqual(removed, ['readwise']);
});

test('credentials are cleared only after successful removal and only for account add-ons', async () => {
  const calls = [];
  const host = { addonToken: (...args) => calls.push(args) };
  await assert.rejects(removeAddon({ remove() { throw Error('busy'); } }, host, 'v', 'readwise'), /busy/);
  for (const id of ['legacy', 'notion-excel']) await removeAddon({ remove() {} }, host, 'v', id);
  assert.deepEqual(calls, [['v', 'notion-excel', null]]);
});

test('mobile shows each requested permission and flags missing host services independently', () => {
  const support = addonCapabilities({ addonFile() {} });
  assert.equal(addonAccessText(undefined, support), '');
  assert.equal(addonAccessText({ network: ['api.notion.com'], credential: 'notion', files: ['openCsv', 'saveXlsx'] }, support),
    'HTTPS to api.notion.com (unavailable on this device) · Use saved credentials for notion (unavailable on this device) · Open CSV, Save Excel');
});
