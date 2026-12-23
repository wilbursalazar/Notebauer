// Ported from tauri/vault-core tests (lib.rs, preview.rs, search.rs). Run: node --test src/core/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, Vault } from './vault.ts';
import { label, previewText, tags, cardId, authoredTitle } from './text.ts';
import { nodeFileSystem } from './node/node-fs.ts';

test('board tree uses native card type and first body tag', () => {
  const text = "---\ncard_id: '21/3a'\nexample: '#Header'\n---\n`#Code`\n~~~text\n#Fenced\n~~~\n#Memory #Second\n";
  const card = describe('Other/Note.md', text, null);
  assert.ok(card.zettel);
  assert.equal(card.theme, 'Memory');
  assert.ok(!describe('Quick/Note.md', text, null).zettel);
  assert.ok(describe('zettel/21 Imported.md', '# Imported', null).zettel);
  assert.ok(!describe('Other/21 Imported.md', '# Imported', null).zettel);
  assert.ok(!describe('Zettel/202501011200 Imported.md', '# Imported', null).zettel);
});

test('opens native Markdown and preserves bytes on conflict', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notebauer-ts-vault-'));
  try {
    await mkdir(path.join(root, 'Manuscripts'), { recursive: true });
    await writeFile(path.join(root, '.Hidden.md'), '# Hidden');
    await writeFile(path.join(root, 'Manuscripts/Draft.md'), '# Draft');
    const relative = 'Card.MD';
    const old = '﻿---\r\nuid: example\r\n...\r\n# First\r\n';
    await writeFile(path.join(root, relative), old);
    const vault = new Vault(await nodeFileSystem(root));
    const cards = await vault.list();
    assert.equal(cards.length, 2);
    assert.equal(cards[0].title, 'First');
    assert.ok(cards[1].manuscript);
    const saved = await vault.save(relative, old, '---\nuid: example\n...\n# Edited\n');
    assert.equal(saved, '﻿---\r\nuid: example\r\n...\r\n# Edited\r\n');
    await assert.rejects(vault.save(relative, old, '# Conflict'));
    await assert.rejects(vault.read('../Card.MD'));
    assert.equal(await vault.read(relative), saved);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('preview skips title, footnotes and Markdown', () => {
  const body = '\n# Eco on reading cards\n\nRead **slowly** and see [[21/3a]] or [the note](x.md).\n[^1]: A footnote.\n## Part\nMore `code` here.';
  assert.equal(previewText(body), 'Read slowly and see 21/3a or the note. Part More code here.');
  assert.equal(previewText('# Only a title\n'), '');
  assert.equal(previewText('With $E = m c^2$, $x_1$ and $5 and $10.\n\n$$\n\\int_0^1 x\n$$\n\n```typst\n#align(center)[x]\n```\nAfter.'), 'With E = m c², x₁ and $5 and $10. After.');
  assert.equal(previewText('$$\\frac{1}{3}$$\n\n`a` =='), '1/3 a');
  assert.equal(previewText('Athanasius\n\n%% back %%\n\nBishop %%note%% of Alexandria'), 'Athanasius — Bishop of Alexandria');
  assert.equal(previewText('Chalcedon ({{c1::451}}) in {{c2::two natures::hint}}.'), 'Chalcedon (451) in two natures.');
  assert.equal(previewText('a\nb\nc\nd\ne'), 'a b c d');
  assert.equal(previewText('# T\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'), 'A · B 1 · 2', 'a table reads as its cells');
  assert.equal(previewText('# T\n\n- [ ] Buy ink\n1. First\n> [!note]\n> Careful\n---\n```\nprint\n```'), 'Buy ink First Careful');
  assert.equal([...previewText('x'.repeat(300))].length, 220);
  assert.equal(previewText('# Week\n\n| Habit | Mon | Tue | Wed | Thu | Fri | Sat | Sun |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| Pray | X |  |  |  |  |  |  |\n| Read \\| write |  | X |  |  |  |  |  |\n\nAfter'), 'Pray Read | write After', 'a habit tracker reads as its habit names');
});

test('labels accept only known colours', () => {
  assert.equal(label('Blue'), 'blue');
  assert.equal(label('teal'), null);
  assert.equal(label(null), null);
});

test('tags skip code, links and repeats', () => {
  assert.deepEqual(tags('# T\n`#code` [[Paper#link]] #memory #Memory #study\n    #indented'), ['memory', 'study']);
  assert.deepEqual(tags('a#b #ok'), ['ok']);
});

test('card_id reads quoted, commented and plain values', () => {
  assert.equal(cardId('---\ncard_id: "21/3a"\n---\n'), '21/3a');
  assert.equal(cardId("---\ncard_id: 'it''s'\n---\n"), "it's");
  assert.equal(cardId('---\ncard_id: 21/3 # note\n---\n'), '21/3');
  assert.equal(cardId('# no header'), null);
  assert.throws(() => cardId('---\ncard_id: 1\ncard_id: 2\n---\n'));
});

test('authored title skips research scaffolding and tag lines', () => {
  assert.equal(authoredTitle('---\nuid: a\n---\n\n#memory #study\n## Quotation\n# Real title\n', false), 'Real title');
  assert.equal(authoredTitle('#memory\n', true), '#memory');
});
