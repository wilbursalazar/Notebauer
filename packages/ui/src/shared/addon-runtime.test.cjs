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
