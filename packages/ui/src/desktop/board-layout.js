function placedItems(board) {
  return [...board.pins.filter(pin => !pin.pileID), ...(board.piles ?? [])];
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
