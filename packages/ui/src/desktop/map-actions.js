// A spanning tree gives shared children one home and stops cycles.
export function branchTree(root, links) {
  const outgoing = new Map();
  for (const link of links) {
    if (!outgoing.has(link.from)) outgoing.set(link.from, []);
    outgoing.get(link.from).push(link);
  }
  const seen = new Set([root]);
  const tree = [{ id: root, depth: 0, children: [] }];
  for (const parent of tree) {
    for (const { to, label } of outgoing.get(parent.id) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      const child = { id: to, label, depth: parent.depth + 1, children: [] };
      parent.children.push(child);
      tree.push(child);
    }
  }
  return tree;
}

export function branchOutline(tree, nodes) {
  const lines = [];
  const stack = [tree[0]];
  while (stack.length) {
    const { id, depth, children, label } = stack.pop();
    const node = nodes.get(id);
    const text = node.kind === 'card' ? '[[/' + node.path + ']]' : node.text;
    lines.push('  '.repeat(depth) + '- ' + (label ? label + ': ' : '') + text.replace(/\s*\n\s*/g, ' '));
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return lines.join('\n');
}

export function arrangeTree(tree, boxes) {
  const positions = new Map(), spans = new Map(), tops = new Map();
  const root = boxes.get(tree[0].id);
  const left = [root.x];
  for (let i = tree.length - 1; i >= 0; i--) {
    const { id, children } = tree[i];
    const height = children.reduce((total, child) => total + spans.get(child.id) + 32, -32);
    spans.set(id, Math.max(height, boxes.get(id).h));
  }
  tops.set(tree[0].id, root.y + (root.h - spans.get(tree[0].id)) / 2);
  for (const { id, depth, children } of tree) {
    const { w, h } = boxes.get(id);
    left[depth + 1] = Math.max(left[depth + 1] ?? -Infinity, left[depth] + w + 84);
    const top = tops.get(id);
    positions.set(id, [Math.round(left[depth]), Math.round(top + (spans.get(id) - h) / 2)]);
    let y = top;
    for (const child of children) {
      tops.set(child.id, children.length === 1 ? top + (spans.get(id) - spans.get(child.id)) / 2 : y);
      y += spans.get(child.id) + 32;
    }
  }
  return positions;
}

export function arrangeMap(boxes, mode) {
  const columns = mode === 'Row' ? boxes.length : mode === 'Column' ? 1 : Math.ceil(Math.sqrt(boxes.length));
  const left = Math.min(...boxes.map(b => b.x));
  let y = Math.min(...boxes.map(b => b.y));
  const positions = new Map();
  const ordered = [...boxes].sort((a, b) => mode === 'Row' ? a.x - b.x : a.y - b.y || a.x - b.x);
  for (let i = 0; i < ordered.length; i += columns) {
    const row = ordered.slice(i, i + columns);
    let x = left;
    for (const box of row) {
      positions.set(box.id, [Math.round(x), Math.round(y)]);
      x += box.w + 40;
    }
    y += Math.max(...row.map(b => b.h)) + 32;
  }
  return positions;
}

// Only replace maps edited here. A manuscript drop can update the same file between saves.
export function mergeMapChanges(before, after, disk) {
  const old = new Map(before.map(b => [b.id,b]));
  const next = new Map(after.map(b => [b.id,b]));
  const saved = new Map(disk.map(b => [b.id,b]));
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    if (old.get(id) === next.get(id)) continue;
    if (JSON.stringify(old.get(id)) !== JSON.stringify(saved.get(id))) throw Error('This map changed on disk.');
    if (next.has(id)) saved.set(id,next.get(id));
    else saved.delete(id);
  }
  return [...saved.values()];
}
