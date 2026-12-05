const minimum = 200;
const spine = 30;
export const paneGap = 6;

export function paneLayout(ids, width, focus, weights) {
  if (ids.length === 1) return [{ width, folded: false }];
  const available = Math.max(0, width - (ids.length + 1) * paneGap);
  let openCount = ids.length;
  while (openCount > 1 && openCount * minimum + (ids.length - openCount) * spine > available) openCount--;
  const focused = Math.max(0, ids.indexOf(focus));
  const order = ids.map((_, i) => i).sort((a, b) => Math.abs(a - focused) - Math.abs(b - focused) || b - a);
  const open = new Set(order.slice(0, openCount));
  const contents = Math.max(0, available - (ids.length - openCount) * spine);
  const minWidth = Math.min(minimum, contents / openCount);
  const slots = ids.map((_, i) => ({ width: spine, folded: !open.has(i) }));
  let free = [...open];
  let remaining = contents;
  while (free.length) {
    const total = free.reduce((sum, i) => sum + (weights[ids[i]] ?? 1), 0);
    const shares = free.map(i => remaining * (weights[ids[i]] ?? 1) / total);
    const small = free.filter((_, i) => shares[i] < minWidth);
    if (!small.length || small.length === free.length) {
      free.forEach((i, j) => { slots[i].width = small.length ? remaining / free.length : shares[j]; });
      break;
    }
    for (const i of small) slots[i].width = minWidth;
    remaining -= small.length * minWidth;
    free = free.filter(i => !small.includes(i));
  }
  return slots;
}

export function resizePanes(weights, ids, slots, index, distance) {
  const left = slots[index].width;
  const right = slots[index + 1].width;
  const split = Math.max(minimum, Math.min(left + distance, left + right - minimum));
  const next = { ...weights };
  ids.forEach((id, i) => { if (!slots[i].folded) next[id] = slots[i].width; });
  next[ids[index]] = split;
  next[ids[index + 1]] = left + right - split;
  return next;
}
