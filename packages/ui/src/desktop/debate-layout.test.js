import test from 'node:test';
import assert from 'node:assert/strict';
import { belowBranch, debateBoxes, debateNodes } from './debate-layout.js';

const branch = (path, ...children) => ({ parent: { path, title: path }, primaryBranches: children, related: [] });
const map = { project: { path: 'R', title: 'R' }, aff: [branch('A1', branch('A1o', branch('A1or')), branch('A1e')), branch('A2')], def: [branch('D1')] };

test('a debate reads downward: resolution, points in a row, replies stacked beneath', () => {
  const nodes = debateNodes(map), { boxes: b, next } = debateBoxes(nodes, { A1o: 120 });
  assert.deepEqual(nodes.map(node => node.id), ['R', 'A1', 'A1o', 'A1or', 'A1e', 'A2', 'D1']);
  assert.ok(b.R.y < b.A1.y && b.A1.y === b.A2.y && b.A2.y === b.D1.y);
  assert.ok(b.A2.x < b.A1.x && b.A1.x + b.A1.w < 0 && b.D1.x > 0);
  assert.ok(b.A1o.y > b.A1.y && b.A1or.x > b.A1o.x && b.A1e.y > b.A1or.y && b.A1e.x === b.A1o.x);
  assert.ok(next.aff.x < b.A2.x && next.def.x > b.D1.x + b.D1.w);
  const all = Object.values(b);
  for (const p of all) for (const q of all) if (p !== q) assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y);
});

test('a new card goes below the whole branch it belongs to', () => {
  const nodes = debateNodes(map), { boxes } = debateBoxes(nodes);
  assert.deepEqual(belowBranch(nodes, boxes, 'A1o'), { x: boxes.A1or.x, y: boxes.A1or.y + boxes.A1or.h + 10 });
  assert.ok(belowBranch(nodes, boxes, 'A1').y > boxes.A1e.y);
});

test('one branch alone keeps the way up to the resolution', () => {
  assert.deepEqual(debateNodes(map, 'A1o').map(node => node.id), ['R', 'A1', 'A1o', 'A1or']);
});

test('points without a resolution still have their sides', () => {
  const { boxes } = debateBoxes(debateNodes({ project: null, aff: [branch('A')], def: [branch('D')] }));
  assert.ok(boxes.A.x + boxes.A.w < 0 && boxes.D.x > 0);
});
