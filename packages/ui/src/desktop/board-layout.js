const cardOrder = new Intl.Collator(undefined, { numeric: true });

export function branches(cards) {
  const ordered = cards.filter(card => card?.zettel)
    .sort((a, b) => cardOrder.compare(a.number, b.number));
  const addresses = new Map();
  for (const card of ordered) {
    const address = card.number.toLowerCase();
    const matches = addresses.get(address) ?? [];
    matches.push(card);
    addresses.set(address, matches);
  }

  const children = new Map();
  for (const card of ordered) {
    const address = card.number.toLowerCase();
    let parent = '';
    // A prefix within the same digit or letter component is a sibling, not an ancestor.
    for (let end = address.length - 1; end > 0; end--) {
      const before = address[end - 1];
      const after = address[end];
      if (!'/,'.includes(before) && !'/,'.includes(after) &&
          /[0-9]/.test(before) === /[0-9]/.test(after)) continue;
      const matches = addresses.get(address.slice(0, end));
      if (matches?.length === 1) {
        parent = matches[0].id;
        break;
      }
    }
    const siblings = children.get(parent) ?? [];
    siblings.push(card);
    children.set(parent, siblings);
  }
  return { children, themes: [...new Set(ordered.map(card => card.theme).filter(Boolean))].sort() };
}

export function readingOrder(board) {
  const piles = new Map((board.piles ?? []).map(pile => [pile.id, pile]));
  const members = new Map();
  const groups = [];
  for (const pin of board.pins) {
    const pile = piles.get(pin.pileID);
    if (!pile) {
      groups.push({ position: pin.position, cards: [pin] });
      continue;
    }
    if (!members.has(pile.id)) {
      const cards = [];
      members.set(pile.id, cards);
      groups.push({ position: pile.position, cards });
    }
    members.get(pile.id).push(pin);
  }
  return groups.sort((a, b) =>
    Math.floor(a.position[1] / 80) - Math.floor(b.position[1] / 80) ||
    a.position[0] - b.position[0] || a.position[1] - b.position[1]
  ).flatMap(group => group.cards);
}

export function placedItems(board) {
  return [...board.pins.filter(pin => !pin.pileID), ...(board.piles ?? [])];
}

export function groupFrame(rects, chosen) {
  const selected = rects.filter(item => chosen.includes(item.id));
  if (selected.length < 2) {
    const bottom = rects.reduce((max, { position: [, y], size: [, height] }) => Math.max(max, y + height), 0);
    return [[40, bottom + 60], [700, 480]];
  }
  const minX = Math.min(...selected.map(item => item.position[0]));
  const minY = Math.min(...selected.map(item => item.position[1]));
  const maxX = Math.max(...selected.map(item => item.position[0] + item.size[0]));
  const maxY = Math.max(...selected.map(item => item.position[1] + item.size[1]));
  return [[minX - 28, minY - 44], [maxX - minX + 56, maxY - minY + 56]];
}

export function groupMembers(board, group) {
  if (group.members) {
    const ids = new Set(group.members);
    return board.pins.filter(pin => ids.has(pin.id));
  }
  const [[x, y], [width, height]] = group.frame;
  return placedItems(board).filter(({ position: [left, top] }) =>
    left >= x && left < x + width && top >= y && top < y + height);
}

export function offsetPosition(point, delta) {
  return point.map((value, index) => Math.max(0, value + delta[index]));
}
