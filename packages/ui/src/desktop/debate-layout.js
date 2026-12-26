// Where the cards of a debate sit: the resolution at the top, affirmative points then negative points in a row beneath it, and
// everything said about a point stacked under it, stepped in like a conversation. Places come from the files' own links.
import { parseDebate } from '@notebauer/core/debate.ts';

export const NODE_WIDTH = 208, ROOT_WIDTH = 300;
const BESIDE = 28, SIDES = 64, DOWN = 10, STEP = 22, UNDER_ROOT = 64;

/** Who is speaking, 'aff' or 'neg'. A point speaks for its side; what is said about a card speaks for the same side when
 * it supports it, for the other when it challenges it. Without a stance, an objection or a response answers back. */
export const saidBy = (voice, role, stance) => {
  const against = stance ? stance === 'challenges' : role === 'objection' || role === 'reply';
  return !against ? voice : voice === 'aff' ? 'neg' : 'aff';
};

/** The hierarchy (core/debate.ts) as cards, each once, parents first. `only`: that card with the way up to it and its branch. */
export function debateNodes(map, only = null) {
  const nodes = [], placed = new Set(), root = map.project?.path ?? null;
  const holds = branch => branch.parent.path === only || branch.primaryBranches.some(holds);
  const add = (branch, parent, side, voice, depth, inside) => {
    const id = branch.parent.path, here = inside || id === only;
    if (placed.has(id) || (!here && !holds(branch))) return;
    placed.add(id);
    nodes.push({ id, card: branch.parent, parent, side, voice, depth });
    for (const child of branch.primaryBranches) {
      const info = parseDebate(child.parent.content ?? '');
      add(child, id, side, saidBy(voice, info.role, info.primaryStance), depth + 1, here);
    }
  };
  if (map.project) { nodes.push({ id: root, card: map.project, parent: null, side: null, depth: 0 }); placed.add(root); }
  for (const side of ['aff', 'def']) for (const branch of map[side]) add(branch, root, side, side === 'aff' ? 'aff' : 'neg', 1, only === null || only === root);
  return nodes;
}

/** Each card's box by id, and where the next affirmative and negative points would go. `heights` are measured. */
export function debateBoxes(nodes, heights = {}) {
  const boxes = {}, height = id => heights[id] ?? 58;
  const root = nodes.find(node => !node.side), columns = { aff: [], def: [] };
  // Cards come parents first and branch by branch, so each point's column is simply the cards that follow it.
  for (const node of nodes) if (node.side) { if (node.depth === 1) columns[node.side].push([]); columns[node.side].at(-1).push(node); }
  const width = column => NODE_WIDTH + STEP * (Math.max(...column.map(node => node.depth)) - 1);
  const top = root ? height(root.id) + UNDER_ROOT : 0;
  const place = (column, x) => {
    let y = top;
    for (const node of column) {
      boxes[node.id] = { x: x + STEP * (node.depth - 1), y, w: NODE_WIDTH, h: height(node.id) };
      y += height(node.id) + DOWN;
    }
  };
  // Each side grows outward from the middle.
  let left = -SIDES / 2;
  for (const column of columns.aff) { left -= width(column); place(column, left); left -= BESIDE; }
  let right = SIDES / 2;
  for (const column of columns.def) { place(column, right); right += width(column) + BESIDE; }
  if (root) boxes[root.id] = { x: -ROOT_WIDTH / 2, y: 0, w: ROOT_WIDTH, h: height(root.id) };
  return { boxes, next: { aff: { x: left, y: top }, def: { x: right, y: top } } };
}

/** The same debate on a phone: one column read down the page, each card stepped in under the one it answers, affirmative before negative.
 * `gap`: room kept for a card being written, { y, h }. */
export const STACK_WIDTH = 250;
export function debateStack(nodes, heights = {}, gap = null) {
  const boxes = {}, next = {}, root = nodes.find(node => !node.side), base = root ? 1 : 0;
  let y = 0;
  const clear = () => { if (gap && y === gap.y) y += gap.h + DOWN; };
  const put = (node, x, w) => { const h = heights[node.id] ?? 58; boxes[node.id] = { x, y, w, h }; y += h + DOWN; };
  if (root) { put(root, 0, ROOT_WIDTH); y += DOWN; }
  for (const side of ['aff', 'def']) {
    for (const node of nodes) if (node.side === side) { clear(); put(node, STEP * (node.depth - 1 + base), STACK_WIDTH); }
    clear();
    next[side] = { x: STEP * base, y };
    y += 44 + DOWN; // the + for the next point
  }
  return { boxes, next };
}

/** Where a new card under `id` goes: below everything already under it. */
export function belowBranch(nodes, boxes, id) {
  const at = nodes.findIndex(node => node.id === id), depth = nodes[at].depth;
  let last = at;
  while (nodes[last + 1] && nodes[last + 1].depth > depth && nodes[last + 1].side === nodes[at].side) last++;
  return { x: boxes[id].x + STEP, y: boxes[nodes[last].id].y + boxes[nodes[last].id].h + DOWN };
}

/** From the resolution down to a point: down, across, down, with rounded turns. */
export function trunk(from, to) {
  const x = from.x + from.w / 2, y = from.y + from.h, u = to.x + NODE_WIDTH / 2, middle = to.y - UNDER_ROOT / 2 + 6;
  const r = Math.min(8, Math.abs(u - x) / 2), sign = u < x ? -1 : 1;
  return `M${x} ${y}V${middle - r}Q${x} ${middle} ${x + sign * r} ${middle}H${u - sign * r}Q${u} ${middle} ${u} ${middle + r}V${to.y}`;
}

/** From a card down its left side to one stepped in beneath it. */
export const step = (from, to) => {
  const x = from.x + STEP / 2, y = to.y + (to.h ?? 58) / 2;
  return `M${x} ${from.y + from.h}V${y - 7}Q${x} ${y} ${x + 7} ${y}H${to.x}`;
};
