// Where the cards of a debate sit: the resolution at the top, AFF points then DEF points in a row beneath it, and
// everything said about a point stacked under it, stepped in like a conversation. Places come from the files' own links.
export const NODE_WIDTH = 208, ROOT_WIDTH = 300;
const BESIDE = 28, SIDES = 64, DOWN = 10, STEP = 22, UNDER_ROOT = 64;

/** The hierarchy (core/debate.ts) as cards, each once, parents first. `only`: that card with the way up to it and its branch. */
export function debateNodes(map, only = null) {
  const nodes = [], placed = new Set(), root = map.project?.path ?? null;
  const holds = branch => branch.parent.path === only || branch.primaryBranches.some(holds);
  const add = (branch, parent, side, depth, inside) => {
    const id = branch.parent.path, here = inside || id === only;
    if (placed.has(id) || (!here && !holds(branch))) return;
    placed.add(id);
    nodes.push({ id, card: branch.parent, parent, side, depth });
    for (const child of branch.primaryBranches) add(child, id, side, depth + 1, here);
  };
  if (map.project) { nodes.push({ id: root, card: map.project, parent: null, side: null, depth: 0 }); placed.add(root); }
  for (const side of ['aff', 'def']) for (const branch of map[side]) add(branch, root, side, 1, only === null || only === root);
  return nodes;
}

/** Each card's box by id, and where the next AFF and DEF points would go. `heights` are measured. */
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
