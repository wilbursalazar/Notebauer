// Ported from Swift's Tests/BoardsAndTree (CardDiagram), plus a comparison with blocks Swift wrote:
// diagram.swift-fixture.json is the output of Swift's CardDiagram.swift for the same values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diagramAt, diagramInsertion, diagramKinds, diagramMarkdown, newDiagram, type CardDiagram, type DiagramKind } from './diagram.ts';

const swift = JSON.parse(readFileSync(new URL('./diagram.swift-fixture.json', import.meta.url), 'utf8'));

test('every kind reads back from its own block (Swift)', () => {
  for (const kind of diagramKinds) {
    const diagram = { ...newDiagram(kind), values: kind === 'Cartesian plane' ? ['Receipts', 'Archives', 'Memory', 'Letters'] : ['Reading', 'Evidence', 'Writing'] };
    assert.deepEqual(diagramAt(12, diagramMarkdown(diagram))?.diagram, diagram);
  }
});

test('blocks match the ones Swift writes, and Swift blocks read back', () => {
  for (const item of swift.slice(0, 4)) {
    const diagram: CardDiagram = { kind: item.kind as DiagramKind, values: item.values };
    const ours = diagramMarkdown(diagram).split('\n');
    const theirs = item.markdown.split('\n');
    // Line 2 is the base64 of the JSON, whose key order Swift varies between launches.
    assert.deepEqual([ours[0], ...ours.slice(2)], [theirs[0], ...theirs.slice(2)], item.kind);
    assert.deepEqual(diagramAt(12, item.markdown)?.diagram, diagram);
    assert.deepEqual(diagramAt(12, diagramMarkdown(diagram))?.diagram, diagram);
  }
});

test('position rules match Swift (inside, at the end, outside)', () => {
  const block = swift[0].markdown;
  const text = `Intro\n\n${block}\n\nTail`;
  const [location, length] = swift[4].at12;
  const match = diagramAt(12, text)!;
  assert.deepEqual([match.from, match.to - match.from], [location, length]);
  assert.equal(diagramAt(7 + block.length, text) != null, swift[4].atEnd);
  assert.equal(diagramAt(3, text) != null, swift[4].at3);
});

test('JSON is written like Foundation: slashes escaped, accents kept', () => {
  const block = diagramMarkdown({ kind: 'Flowchart', values: ['a/b', 'é'] });
  const json = new TextDecoder().decode(Uint8Array.from(atob(block.split('\n')[1].slice('// kaster-diagram '.length)), c => c.charCodeAt(0)));
  assert.equal(json, '{"kind":"Flowchart","values":["a\\/b","é"]}');
});

test('broken or mismatched blocks are refused', () => {
  const venn = diagramMarkdown({ kind: 'Venn diagram', values: ['a', 'b', 'c'] });
  const fourValues = btoa('{"kind":"Venn diagram","values":["a","b","c","d"]}');
  assert.equal(diagramAt(12, venn.replace(/kaster-diagram \S+/, `kaster-diagram ${fourValues}`)), null);
  assert.equal(diagramAt(12, venn.replace(/kaster-diagram \S+/, 'kaster-diagram bm90IGpzb24=')), null);
  assert.equal(diagramAt(12, venn.replace(/kaster-diagram \S+/, `kaster-diagram ${btoa('{"kind":"Pie","values":["a"]}')}`)), null);
});

test('Apply replaces an existing block, else inserts one set off by blank lines', () => {
  const old = diagramMarkdown({ kind: 'Timeline', values: ['One', 'Two', 'Three'] });
  const text = `# Card\n\n${old}\n`;
  const updated: CardDiagram = { kind: 'Timeline', values: ['One', 'Two', 'Three', 'Four'] };
  const inside = text.indexOf('~~~') + 20;
  const replace = diagramInsertion(text, { from: inside, to: inside }, updated);
  assert.deepEqual([replace.from, replace.to, replace.insert], [text.indexOf('~~~'), text.length - 1, diagramMarkdown(updated)]);
  const fresh = diagramInsertion('# Card', { from: 6, to: 6 }, updated);
  assert.equal(fresh.insert, `\n\n${diagramMarkdown(updated)}\n\n`);
});
