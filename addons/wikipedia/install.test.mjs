import { parseFlashcard } from '../../packages/core/src/flashcards.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

test('install and import a complete article only after selection', async t => {
  const id = 'wikipedia';
  let selection = null, requests = 0;
  const page = { pageid: 62, title: 'C++', extract: 'Intro\n%% BACK %%\n{{c1::example}}\n- [ ] Example\n== History ==\n' + 'a'.repeat(65000) + '\n![remote](url)\nEnd' };
  const result = { batchcomplete: true, query: { pages: [page] } };
  const services = {
    prompt: async (_, label, options) => options ? selection : 'C++',
    networkGet: async (_, url) => {
      requests++;
      const params = new URL(url).searchParams;
      if (params.get('gsrsearch') === 'C++') return {
        status: 200, text: JSON.stringify({ query: { pages: [
          { index: 2, pageid: 15, title: 'C' }, { index: 1, pageid: 62, title: 'C++' },
        ] } }),
      };
      assert.equal(params.get('pageids'), '62');
      assert.ok(!params.has('exintro') && !params.has('exchars'));
      return { status: 200, text: JSON.stringify(result) };
    },
  };
  const root = await mkdtemp(tmpdir() + '/nb-addon-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const fs = await nodeFileSystem(root);
  const files = await Promise.all(['manifest.json', 'main.js'].map(async name => {
    const data = await readFile(new URL(name, import.meta.url));
    return { webkitRelativePath: id + '/' + name, size: data.length, arrayBuffer: async () => data };
  }));
  const { release, code } = await readAddonFolder(files);
  await installAddon(fs, release, code, null);
  const installed = await readAddonCode(fs, id, release.manifest);
  assert.equal(installed, code);
  const { port1, port2 } = new MessageChannel();
  port1.terminate = () => { port1.close(); port2.close(); };
  t.after(port1.terminate);
  const context = vm.createContext({ setTimeout, crypto, TextEncoder, postMessage: data => port2.postMessage(data) });
  context.self = context;
  port2.onmessage = event => context.onmessage(event);
  vm.runInContext(addonScript(installed, release.manifest.apiVersion), context);
  const notices = [], writes = [];
  const host = new AddonHost(release.manifest, port1, {
    fs, notice: (_, message) => notices.push(message),
    createCard: async (path, text) => { await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = () => host.run(id + ':search');
    await run();
    assert.equal(requests, 1);
    assert.equal(writes.length, 0);
    selection = 0;
    await run();
    assert.equal(writes.length, 1, notices.join());
    assert.ok(writes[0].includes('%%') && writes[0].includes('example'));
    assert.ok(!parseFlashcard('Imported.md', writes[0]), 'Imported plain text became a flashcard');
    assert.doesNotMatch(writes[0], /^\s*[-*+]\s+\[ \]/m);
    assert.equal(await fs.readText('Wikipedia 62 - Full article.md'), writes[0]);
    assert.ok(writes[0].includes('\\%% BACK %%'));
    assert.match(writes[0], /curid=62.*CC BY-SA 4\.0/);
    assert.ok(writes[0].includes('## History\n\n' + 'a'.repeat(65000)));
    assert.ok(writes[0].includes('\\!\\[remote\\]') && writes[0].trimEnd().endsWith('End'));
    result.continue = { excontinue: 1 };
    await run();
    assert.equal(writes.length, 1);
    assert.match(notices.pop(), /complete article/);
  } finally {
    await host.stop();
  }
});
