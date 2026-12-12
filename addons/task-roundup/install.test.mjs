import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { nodeFileSystem } from '../../packages/core/src/node/node-fs.ts';
import { installAddon, readAddonFolder } from '../../packages/core/src/addon-catalog.ts';
import { AddonHost, addonScript, readAddonCode } from '../../packages/core/src/addons.ts';

import { parseFlashcard } from '../../packages/core/src/flashcards.ts';
import { SearchIndex } from '../../packages/core/src/search.ts';
import { describe } from '../../packages/core/src/vault.ts';

test('install, cancel, paginate and handle a missing source without partial writes', async t => {
  const id = 'task-roundup';
  const index = new SearchIndex();
  const cards = new Map();
  let choice = null, reads = 0;
  const services = {
    queryCards: query => index.queryCards(query),
    prompt: async () => choice,
    readCard: async path => {
      reads++;
      if (!cards.has(path)) throw new Error('Missing source');
      return cards.get(path);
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
  class FixedDay extends Date {
    constructor(...args) { super(...(args.length ? args : [2024, 1, 29, 23, 55])); }
  }
  const context = vm.createContext({ Date: FixedDay, setTimeout, crypto, TextEncoder, postMessage: data => port2.postMessage(data) });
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
    const run = () => host.run(id + ':collect');
    await run();
    assert.match(notices.pop(), /No open/);
    for (let i = 0; i < 101; i++) {
      const path = i + '.md';
      const text = '- [ ] Task ' + i + '\n- [x] Done\n~~~\n- [ ] Example\n~~~';
      index.update(describe(path, text, null), text);
      cards.set(path, text);
    }
    await run();
    assert.equal(reads, 0);
    choice = 0;
    await run();
    assert.equal(writes.length, 1, notices.join());
    assert.equal(writes[0].match(/- Task /g).length, 101);
    assert.doesNotMatch(writes[0], /Done|Example|\[ \]/);
    cards.delete('99.md');
    await run();
    assert.match(notices.pop(), /Missing source/);
    assert.equal(writes.length, 1);

    index.clear();
    cards.clear();
    const text = [
      '- [ ] Later 📅 2024-04-01',
      '- [ ] Past due: 2024-02-28',
      '- [ ] Today [due:: 2024-02-29]',
      '- [ ] Next 📅 2024-03-01',
      '- [ ] Invalid due: 2023-02-29',
      '- [ ] Conflicting 📅 2024-03-01 due: 2024-02-29',
      '- [ ] Undated {{c1::answer}} 2024-03-10',
      '- [x] Finished due: 2024-02-29',
      '~~~', '- [ ] Example due: 2024-03-01', '~~~',
    ].join('\n');
    cards.set('Plan.md', text);
    index.update(describe('Plan.md', text, null), text);
    choice = 2;
    await run();
    assert.equal(writes.length, 1);
    choice = 1;
    await run();
    assert.equal(writes.length, 2, notices.join());
    const agenda = writes[1];
    assert.match(agenda, /^# Task agenda for 2024-02-29/);
    assert.match(agenda, /## Overdue \(1\)\n\n- Past/);
    assert.match(agenda, /## Due today \(1\)\n\n- Today/);
    assert.match(agenda, /## Upcoming \(2\)\n\n- Next.*\n- Later/);
    assert.match(agenda, /## Check dates \(2\)\n\n- Invalid.*\n- Conflicting/);
    assert.match(agenda, /## No due date \(1\)\n\n- Undated/);
    assert.equal(agenda.split('[[/Plan.md]]').length, 8);
    assert.doesNotMatch(agenda, /Finished|Example|\[ \]/);
    assert.equal(parseFlashcard('Agenda.md', agenda), null);
    assert.equal(cards.get('Plan.md'), text);
  } finally {
    await host.stop();
  }
});
