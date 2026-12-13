const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { BUILTIN_MANIFESTS } = require('./builtin-addons.cjs');

test('the main process trusts the same manifests the app ships for its built-in add-ons', () => {
  const shipped = JSON.parse(readFileSync(path.join(__dirname, '../../packages/ui/src/shared/builtin/anki/manifest.json'), 'utf8'));
  assert.deepEqual(JSON.parse(JSON.stringify(BUILTIN_MANIFESTS[shipped.id])), shipped);
  assert.deepEqual(Object.keys(BUILTIN_MANIFESTS), ['flashcards-anki']);
});
