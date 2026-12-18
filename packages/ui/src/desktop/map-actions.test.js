import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeMap, arrangeTree, branchOutline, branchTree } from './map-actions.js';

test('branch selection handles loops and excludes ancestors', () => {
  const links = ['ab','bc','bd','cd','db'].map(([from,to]) => ({ from, to }));
  assert.deepEqual(branchTree('b', links).map(n => n.id), ['b','c','d']);
  assert.deepEqual(branchTree('z', links).map(n => n.id), ['z']);
});

test('mixed card and idea sizes never overlap when arranged', () => {
  const boxes = [42, 195, 85, 40, 55].map((h, id) => ({ id, x: -id, y: id, w: 110 + id, h }));
  for (const mode of ['Row', 'Column', 'Grid']) {
    const result = arrangeMap(boxes, mode);
    for (const a of boxes) for (const b of boxes) if (a !== b) {
      const [x, y] = result.get(a.id), [u, v] = result.get(b.id);
      assert.ok(x + a.w <= u || u + b.w <= x || y + a.h <= v || v + b.h <= y);
    }
  }
});

test('tree layout anchors its root and exports linked cards just once', () => {
  const tree = branchTree('a', [{ from: 'a', to: 'b', label: 'Source' }, { from: 'a', to: 'c' },
    { from: 'b', to: 'd' }, { from: 'c', to: 'd' }, { from: 'd', to: 'a' }]);
  const nodes = new Map([['a', { text: 'Topic' }], ['b', { kind: 'card', path: 'Research/Note' }],
    ['c', { text: 'Other' }], ['d', { text: 'Two\nlines' }]]);
  assert.equal(branchOutline(tree, nodes), '- Topic\n  - Source: [[/Research/Note]]\n    - Two lines\n  - Other');
  const layout = arrangeTree(tree, new Map(tree.map(({ id }) => [id, { x: -10, y: 90, w: 100, h: 60 }])));
  assert.deepEqual(layout.get('a'), [-10, 90]);
  assert.ok(layout.get('b')[1] + 60 < layout.get('c')[1]);
  assert.ok(layout.get('d')[0] > layout.get('b')[0] + 100);
});

test('map saves preserve concurrent exposition research and reject concurrent canvas edits', async () => {
  const { mergeMapChanges } = await import('./map-actions.js');
  const map = {id:'map'}, edit = {...map,name:'Changed'}, research = {id:'research',pins:[1]};
  assert.deepEqual(mergeMapChanges([map],[edit],[map,research]),[edit,research]);
  assert.throws(() => mergeMapChanges([map],[edit],[{...map,name:'Other'}]),/changed/);
});
