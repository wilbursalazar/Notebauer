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

export function linkedFolderFilter(pile) {
  const excluded = new Set((pile.excluded ?? []).map(pinKey));
  return card => {
    const path = cardPath(card);
    return !excluded.has(pinKey(path)) && pile.folders.some(folder => inFolder(path, folder));
  };
}

export function syncLinkedFolders(board, cards) {
  let changed = false;
  for (const pile of board.piles ?? []) {
    if (!pile.folders?.length) continue;
    const matches = linkedFolderFilter(pile);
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
