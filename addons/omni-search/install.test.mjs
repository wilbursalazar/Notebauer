import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { SearchIndex, wikiLinks } from '../../packages/core/src/search.ts';
import { describe } from '../../packages/core/src/vault.ts';
import { parseFlashcard } from '../../packages/core/src/flashcards.ts';

test('rank, filter, preview and save search results through the installer', async t => {
  const id = 'omni-search';
  const answers = [];
  const index = new SearchIndex(), texts = new Map(), dialogs = [], reads = [];
  function put(path, text) {
    index.update(describe(path, text, null), text);
    texts.set(path, text);
  }
  const services = {
    queryCards: filters => index.queryCards(filters),
    readCard: async path => {
      reads.push(path);
      if (!texts.has(path)) throw Error('Source moved');
      return texts.get(path);
    },
    prompt: async (_, label, options) => {
      if (options) dialogs.push({ label, options });
      const answer = answers.shift();
      if (typeof answer !== 'function') return answer ?? null;
      const choice = options.findIndex(answer);
      if (choice < 0) throw Error('Expected option missing: ' + options.join(', '));
      return choice;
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
    createCard: async (path, text) => { if (await fs.stat(path)) throw new Error('Already exists'); await fs.writeText(path, text); writes.push(text); return path; },
    ...services,
  });
  try {
    assert.ok(await host.start());
    const run = async (...input) => {
      dialogs.length = reads.length = 0;
      answers.push(...input);
      await host.run(id + ':search');
      assert.deepEqual(answers, [], notices.join());
    };
    const action = label => option => option === label;
    await run(null);
    await run('"unfinished');
    assert.match(notices.pop(), /Close/);
    await run('missing', action('New search'), null);
    assert.equal(reads.length, 0);
    put('Research Notes/A.md', '# Gravity\nBefore\nThe falling apple and gravity.\nAfter\n#physics');
    put('Research Notes/B.md', '# Gravity and light\nThe falling apple. #physics #draft');
    put('Other/Gravity.md', '# Motion\nHidden');
    put('Manuscripts/Book.md', '# Book\nGravity and the falling apple\n#physics');
    put('Quick/G.md', '# Graivty\nOld spelling');
    put('Quick/Other.md', '# Other\nAn apple was falling');
    await run('gravity', null);
    const labels = dialogs[0].options;
    assert.match(labels[0], /^Gravity · Research Notes\/A.md.*L3/);
    assert.match(labels[1], /^Gravity and light/);
    assert.match(labels[2], /^Motion/);
    assert.match(labels[3], /^Book/);
    assert.match(labels[4], /^≈ Graivty/);
    await run('"gravity"', null);
    assert.equal(reads.length, 4);
    await run('grvaity', null);
    assert.match(dialogs[0].options[0], /^≈ Gravity/);
    await run('"falling apple" #physics -draft folder:"Research Notes"', 0, 0, null, null);
    assert.ok(dialogs[2].options.some(line => line.includes('After')));
    assert.deepEqual([...new Set(reads)], ['Research Notes/A.md']);
    await run('gravity kind:manuscript', null);
    assert.deepEqual(reads, ['Manuscripts/Book.md']);
    await run('gravity -"falling apple"', null);
    assert.ok(!reads.includes('Research Notes/A.md'));
    assert.equal(writes.length, 0);
    for (let i = 0; i < 2000; i++) put('Archive/' + i + '.md', '# Record ' + i + '\nShared passage about migration.');
    const started = performance.now();
    await run('migration', action('Next results'), action('Previous results'), action('Save this page as a linked card'));
    t.diagnostic('2,006 cards, three pages viewed and saved in ' + Math.round(performance.now() - started) + ' ms');
    assert.match(dialogs[0].label, /1–10 of 2000/);
    assert.match(dialogs[1].label, /11–20 of 2000/);
    assert.equal(reads.length, 20);
    assert.equal(writes.length, 1);
    assert.equal(wikiLinks(writes[0]).length, 10);
    assert.equal(parseFlashcard('Report.md', writes[0]), null);
    put('Journal.md', '# Journal\nDeep space\n' + 'a'.repeat(350) + ' comet {{c1::ice}} [[Secret]]');
    put('A.md', '# A\nDeep blue space');
    await run('deep space', 0, action('Find in this card'), 'comet', 0, action('Save full line with source link'), null);
    assert.match(dialogs[0].options[0], /Journal/);
    assert.ok(dialogs[2].options[0].includes('comet'));
    assert.ok(writes[1].includes('a'.repeat(350) + ' comet'));
    assert.equal(wikiLinks(writes[1]).length, 1);
    assert.equal(parseFlashcard('Excerpt.md', writes[1]), null);
    await run('gravity', action('Refine search'), 'kind:manuscript', action('Refine search'), 'absentword',
      action('Undo refinement'), action('Undo refinement'), null);
    assert.match(dialogs[1].label, /1–1 of 1/);
    assert.match(dialogs[2].label, /No matches/);
    assert.deepEqual(dialogs[3], dialogs[1]);
    assert.deepEqual(dialogs[4], dialogs[0]);
    put('Long.md', '# Long\nmatchpoint' + 'x'.repeat(1500) + ' ending');
    await run('matchpoint', 0, 0, action('Read from here'), action('Later text'), action('Earlier text'),
      action('Back to passages'), null, null);
    assert.ok(dialogs[4].options.some(row => row.includes('ending')));
    assert.deepEqual(dialogs[3], dialogs[5]);
    texts.delete('Manuscripts/Book.md');
    await run('gravity kind:manuscript');
    assert.match(notices.pop(), /Source moved/);
    assert.equal(writes.length, 2);
  } finally {
    await host.stop();
  }
});
