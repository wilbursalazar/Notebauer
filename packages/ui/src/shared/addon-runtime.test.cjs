const assert = require('node:assert/strict');
const { test } = require('node:test');
for (const action of ['disable', 'close']) {
  test('a delayed script cannot start after ' + action, async () => {
    const { addonRuntime } = await import('./addon-runtime.js');
    const { ENABLED_ADDONS_FILE } = await import('@notebauer/core/addons.ts');
    let enabled = '["example"]';
    const fs = {
      async stat() { return { kind: 'directory' }; },
      async list() { return [{ name: 'example', kind: 'directory' }]; },
      async readText(file) {
        return file === ENABLED_ADDONS_FILE ? enabled : JSON.stringify({ id: 'example', name: 'Example', version: '1' });
      },
      async writeText(file, text) { assert.equal(file, ENABLED_ADDONS_FILE); enabled = text; },
    };
    const started = Promise.withResolvers(), resume = Promise.withResolvers();
    let launches = 0;
    const runtime = addonRuntime({
      storage: { getItem: () => 'on' },
      makeWorker() { launches++; throw Error('Unexpected worker'); },
    });
    const opening = runtime.open({ ...fs, async readBytes() {
      started.resolve();
      await resume.promise;
      return new TextEncoder().encode('module.exports = {};');
    } });
    await started.promise;
    if (action === 'disable') await runtime.enable('example', false);
    else await runtime.open(null);
    resume.resolve();
    await opening;
    assert.equal(launches, 0);
    assert.equal((await runtime.state()).addons[0]?.problem, undefined);
  });
}

test('a built-in add-on follows its feature, not the community switch, and is not listed as a vault add-on', async () => {
  const { addonRuntime } = await import('./addon-runtime.js');
  const fs = {
    async stat() { return null; },
    async list() { return []; },
    async readText() { throw Error('A built-in add-on reads nothing from the vault.'); },
  };
  let featureOn = false;
  const scripts = [];
  const runtime = addonRuntime({
    storage: { getItem: () => 'off' }, // community add-ons are off
    services: () => ({}),
    makeWorker(script) { scripts.push(script); return { postMessage() {}, terminate() {}, set onmessage(_) {}, set onerror(_) {} }; },
    builtIns: [{ manifest: { id: 'flashcards-anki', name: 'Flashcards', version: '1.0.0', apiVersion: 2 }, code: 'module.exports = {};', on: () => featureOn }],
  });
  await runtime.open(fs);
  assert.equal(scripts.length, 0, 'nothing starts while its feature is off');
  featureOn = true;
  void runtime.refreshBuiltIns();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(scripts.length, 1, 'switching the feature on starts it, with community add-ons off');
  assert.match(scripts[0], /module\.exports = \{\};/);
  assert.deepEqual((await runtime.state()).addons, [], 'it is not one of the vault’s add-ons');
});
