import { placedItems } from './board-layout.js';
import { pinKey } from './pin-keys.js';

const cardOrder = new Intl.Collator(undefined, { numeric: true });
export const cardPath = card => card.id.replace(/\.md$/i, '');
export const inFolder = (path, folder) => folder === '' || path.startsWith(folder + '/');

function ordered(cards) {
  return cards.sort((a, b) => {
    if (a.order != null || b.order != null) {
      if (a.order == null) return 1;
      if (b.order == null) return -1;
      if (a.order !== b.order) return a.order - b.order;
    }
    return cardOrder.compare(a.number ?? '~' + a.title, b.number ?? '~' + b.title) ||
      cardOrder.compare(cardPath(a), cardPath(b));
  });
}

function pinFor(card, position) {
  const pin = { id: crypto.randomUUID().toUpperCase(), path: cardPath(card), position };
  if (card.uid) pin.uid = card.uid;
  return pin;
}

function syncFolderBoard(board, library, existing) {
  const retained = new Set();
  let changed = false;
  board.pins = board.pins.filter(pin => {
    const card = library.uids.get(pin.uid) ?? library.paths.get(pin.path);
    if (!card && existing.has(pin.path)) return true;
    const path = card && cardPath(card);
    if (!path || !inFolder(path, board.sourceFolder) || retained.has(path)) {
      changed = true;
      return false;
    }
    retained.add(path);
    if (pin.path !== path || pin.uid !== (card.uid ?? undefined)) {
      pin.path = path;
      if (card.uid) pin.uid = card.uid;
      else delete pin.uid;
      changed = true;
    }
    return true;
  });
  const cards = ordered(library.entries.filter(card => {
    const path = cardPath(card);
    return inFolder(path, board.sourceFolder) && !retained.has(path);
  }));
  if (!cards.length) return changed;
  const lastY = placedItems(board).reduce((last, item) => Math.max(last, item.position[1]), -Infinity);
  const top = Number.isFinite(lastY) ? lastY + 325 : 20;
  for (const [index, card] of cards.entries()) {
    board.pins.push(pinFor(card, [20 + index % 2 * 400, top + Math.floor(index / 2) * 325]));
  }
  return true;
}

export function syncLinkedFolders(board, cards) {
  let changed = false;
  for (const pile of board.piles ?? []) {
    if (!pile.folders?.length) continue;
    const excluded = new Set((pile.excluded ?? []).map(pinKey));
    const matches = card => {
      const path = cardPath(card);
      return !excluded.has(pinKey(path)) && pile.folders.some(folder => inFolder(path, folder));
    };
    const wanted = ordered(cards.filter(matches));
    const paths = new Set(wanted.map(card => pinKey(cardPath(card))));
    const before = board.pins.length;
    board.pins = board.pins.filter(pin => pin.pileID !== pile.id || !pin.fromFolder || paths.has(pinKey(pin.path)));
    changed ||= board.pins.length !== before;
    const present = new Set(board.pins.filter(pin => pin.pileID === pile.id).map(pin => pinKey(pin.path)));
    for (const card of wanted) {
      if (present.has(pinKey(cardPath(card)))) continue;
      board.pins.push({ ...pinFor(card, pile.position), pileID: pile.id, fromFolder: true });
      changed = true;
    }
  }
  return changed;
}

export function syncBoardFolders(board, library, existing) {
  const changed = board.sourceFolder != null && syncFolderBoard(board, library, existing);
  return syncLinkedFolders(board, library.entries) || changed;
}

export function linkFolder(board, pile, folder, cards) {
  pile.folders = [...new Set([...(pile.folders ?? []), folder])];
  if (pile.excluded) pile.excluded = pile.excluded.filter(path => !inFolder(path, folder));
  syncLinkedFolders(board, cards);
}

export function unlinkFolder(board, pile, folder) {
  const remaining = pile.folders.filter(path => path !== folder);
  if (remaining.length) pile.folders = remaining;
  else delete pile.folders;
  board.pins = board.pins.filter(pin => pin.pileID !== pile.id || !pin.fromFolder ||
    !inFolder(pin.path, folder) || remaining.some(path => inFolder(pin.path, path)));
}

export function excludeFolderPin(pile, path) {
  if (pile.folders?.some(folder => inFolder(path, folder))) {
    pile.excluded = [...new Set([...(pile.excluded ?? []), path])].sort();
  }
}
