// Ported from Swift's Tests/QuickCapture (capture panel saving), plus QuickCapture.swift's title rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeFileSystem } from './node/node-fs.ts';
import { Vault } from './vault.ts';
import { captureMarkdown, captureTitle, saveCapture } from './quick-capture.ts';

test('the title: typed, else the first line of the thought, else the time', () => {
  const now = new Date(2026, 11, 5, 9, 7);
  assert.equal(captureTitle('  Idea  ', 'ignored', now), 'Idea');
  assert.equal(captureTitle('', '\n  First line \nSecond', now), 'First line');
  assert.equal(captureTitle('', 'x'.repeat(90), now), `${'x'.repeat(80)}…`);
  assert.equal(captureTitle(' ', ' \n ', now), 'Quick note 2026-12-05 09.07');
});

test('the card: a uid, the heading, then the thought', () => {
  assert.equal(captureMarkdown('A\ntitle ', '  thought \n', 'abc'), '---\nuid: abc\n---\n# A title\n\nthought\n');
  assert.equal(captureMarkdown('Only', '', 'abc'), '---\nuid: abc\n---\n# Only\n');
});

test('saves Quick/<Title>.md, never over an existing card', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'notebauer-capture-')));
  try {
    const vault = new Vault(await nodeFileSystem(root));
    const first = await saveCapture(vault, 'Shopping: eggs?', 'Milk too');
    assert.equal(first.id, 'Quick/Shopping eggs.md');
    assert.match(await readFile(path.join(root, 'Quick', 'Shopping eggs.md'), 'utf8'), /^---\nuid: [a-z2-9]{8}\n---\n# Shopping: eggs\?\n\nMilk too\n$/);
    const second = await saveCapture(vault, 'Shopping: eggs?', '');
    assert.equal(second.id, 'Quick/Shopping eggs 2.md');
    await assert.rejects(saveCapture(vault, ' ', '\n'), /Type a title or a thought first/);
    // No title: the thought's first line becomes the title; slashes and colons never reach the name.
    assert.equal((await saveCapture(vault, '', 'Ask why the index decays\nmore detail')).id, 'Quick/Ask why the index decays.md');
    assert.equal(captureTitle('A/B: test', ''), 'A/B: test');
    const slashed = await saveCapture(vault, 'A/B: test', '');
    assert.ok(!slashed.id.slice('Quick/'.length).includes('/') && !slashed.id.includes(':'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
