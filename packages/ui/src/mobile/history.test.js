import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyOf, createHistory, difference, EVERY, KEEP, withVersion } from './history.js';

const card = (body, uid = 'abc12345') => `---\nuid: ${uid}\n---\n${body}\n`;
function rig() {
  const files = new Map();
  let clock = 1e12, writes = 0;
  const store = { readRecovery: async key => files.get(key) ?? null, writeRecovery: async (key, text) => { writes++; files.set(key, text); } };
  return { history: createHistory(() => store, () => clock), files, pass: ms => { clock += ms; }, writes: () => writes, store };
}

test('the text before a change is kept, once in ten minutes', async () => {
  const { history, pass, writes } = rig();
  await history.keep('v', 'a.md', card('one'));
  pass(60e3); await history.keep('v', 'a.md', card('one two'));
  assert.equal(writes(), 1);
  pass(EVERY); await history.keep('v', 'a.md', card('one two three'));
  assert.deepEqual((await history.versions('v', 'a.md', card('now'))).map(item => bodyOf(item.text)), ['one two three\n', 'one\n']);
});

test('history follows the card when it is renamed, and never mixes cards or vaults', async () => {
  const { history, files } = rig();
  await history.keep('v', 'a.md', card('one'));
  assert.equal((await history.versions('v', 'Folder/b.md', card('two'))).length, 1);
  assert.equal((await history.versions('w', 'a.md', card('two'))).length, 0);
  assert.equal((await history.versions('v', 'a.md', card('two', 'other'))).length, 0);
  assert.ok([...files.keys()].every(key => /^[0-9a-f]{64}$/.test(key)));
});

test('a version like the card now is not offered; metadata alone is no version', async () => {
  const { history, pass } = rig();
  await history.keep('v', 'a.md', card('one'));
  assert.equal((await history.versions('v', 'a.md', '---\nuid: abc12345\ncolor: red\n---\none\n')).length, 0);
  pass(EVERY * 2); await history.keep('v', 'a.md', '---\nuid: abc12345\ncolor: red\n---\none\n');
  assert.equal((await history.versions('v', 'a.md', card('x'))).length, 1);
});

test('restoring keeps the present text at once, and old ones make way', () => {
  const some = withVersion([], card('a'), 1000);
  assert.equal(withVersion(some, card('b'), 2000), some);
  assert.equal(withVersion(some, card('b'), 2000, true).length, 2);
  assert.equal(withVersion(some, card(''), 2000, true), some);
  let many = [];
  for (let i = 0; i < KEEP + 5; i++) many = withVersion(many, card(`text ${i}`), i * EVERY);
  assert.equal(many.length, KEEP);
  assert.match(many[0].text, new RegExp(`text ${KEEP + 4}`));
});

test('a store that fails or holds nonsense never gets in the way of a save', async () => {
  const { history, files, store } = rig();
  store.writeRecovery = async () => { throw new Error('full'); };
  await history.keep('v', 'a.md', card('one'));
  store.readRecovery = async () => '{nonsense';
  assert.deepEqual(await history.versions('v', 'a.md', card('two')), []);
  assert.equal(files.size, 0);
});

test('a row says what the version had', () => {
  assert.equal(difference({ text: card('one lost words two') }, card('one two')), 'lost words');
  assert.equal(difference({ text: card('one') }, card('one and more')), 'Before words were added');
});
