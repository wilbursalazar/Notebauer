import { PinPaths } from './pin-keys.js';
import { cardPath } from './board-folders.js';

const uuid = () => crypto.randomUUID().toUpperCase();
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function mapCardResolver(cards) {
  const byUid = new Map(cards.filter(card => card.uid).map(card => [card.uid, card]));
  const byPath = new PinPaths(cards.map(card => [cardPath(card), card]));
  return pin => (pin.uid && byUid.get(pin.uid)) || byPath.get(pin.path);
}

function mapPin(card, position) {
  return { id: uuid(), path: cardPath(card), ...(card.uid ? { uid: card.uid } : {}), position };
}

// A spanning forest controls placement only. Keep every directed citation, including cycles.
export function zettelLayout(cards, outgoing) {
  const entries = cards.filter(c => !c.manuscript && (c.zettel || c.kind === 'zettel'))
    .sort((a,b) => order.compare(a.number ?? a.title, b.number ?? b.title));
  const pins = new Map(entries.map(c => [c.id, mapPin(c, [0,0])]));
  const numbers = new Map(), neighbors = new Map(), links = [];
  for (const card of entries) {
    const number = card.number?.toLowerCase();
    if (number) numbers.set(number, numbers.has(number) ? null : card.id);
    neighbors.set(card.id, new Set());
  }
  function connect(a,b,dotted) {
    if (a === b || !pins.has(b)) return;
    neighbors.get(a).add(b);
    neighbors.get(b).add(a);
    links.push({ id:uuid(), from:pins.get(a).id, to:pins.get(b).id, dotted, arrow:true,
      ...(dotted ? { route:'curve', fromSide:'bottom', toSide:'top' } : { route:'elbow', fromSide:'right', toSide:'left' }) });
  }
  for (const card of entries) {
    const number = card.number?.toLowerCase() ?? '';
    for (let i = number.length - 1; i > 0; i--) {
      const ancestor = numbers.get(number.slice(0,i));
      if (ancestor && (/[/.,]/.test(number[i]) || /\d/.test(number[i-1]) !== /\d/.test(number[i]))) {
        connect(ancestor,card.id,false);
        break;
      }
    }
  }
  for (const card of entries) for (const id of new Set(outgoing[card.id])) connect(card.id,id,true);

  const visited = new Set();
  // Pack disconnected trees into rows, leaving space between components.
  const columns = Math.max(2, Math.ceil(Math.sqrt(entries.length)));
  let left = 0, top = 0, rowHeight = 0, isolated = 0;
  for (const { id } of entries) {
    if (visited.has(id) || !neighbors.get(id).size) continue;
    const levels = [[id]];
    visited.add(id);
    let height = 1;
    for (const level of levels) {
      const next = [];
      for (const parent of level) for (const child of neighbors.get(parent)) {
        if (visited.has(child)) continue;
        visited.add(child);
        next.push(child);
      }
      if (next.length) levels.push(next);
      height = Math.max(height, next.length);
    }
    if (left && left + levels.length > columns) {
      top += rowHeight + 60;
      left = rowHeight = 0;
    }
    levels.forEach((level,x) => level.forEach((key,y) => {
      pins.get(key).position = [(left+x)*320, top + (y + (height-level.length)/2)*170];
    }));
    left += levels.length;
    rowHeight = Math.max(rowHeight, height * 170);
  }
  top += rowHeight;
  for (const [id,pin] of pins) if (!visited.has(id)) {
    pin.position = [isolated%columns*270,top + Math.floor(isolated/columns)*170];
    isolated++;
  }
  return { pins:[...pins.values()], links };
}

/** A map made by the Zettelkasten button (older maps are known by their name). */
export const isZettelMap = board => Boolean(board?.zettelkasten) || /^Zettelkasten(?: \d+)?$/.test(board?.name ?? '');

/**
 * Brings a Zettelkasten map up to date: new Zettel cards and their links are added, and every card already on
 * the map keeps its place (you may have arranged it). New cards are laid out as a fresh map would place them,
 * below what is there. Nothing is removed.
 */
export function updateZettelMap(board, cards, outgoing) {
  const fresh = zettelLayout(cards, outgoing);
  const resolve = mapCardResolver(cards);
  const existing = new Map();
  const pins = (board.pins ?? []).map(pin => {
    const card = resolve(pin);
    if (!card) return pin;
    const path = cardPath(card);
    if (!existing.has(path)) existing.set(path, pin.id);
    return path === pin.path ? pin : { ...pin, path };
  });
  const bottom = pins.length ? Math.max(...pins.map(pin => (pin.position?.[1] ?? 0) + 170)) + 60 : 0;
  const added = fresh.pins.filter(pin => !existing.has(pin.path));
  const top = added.length ? Math.min(...added.map(pin => pin.position[1])) : 0;
  const placed = added.map(pin => ({ ...pin, position: [pin.position[0], pin.position[1] - top + bottom] }));
  const idOf = new Map();
  for (const pin of fresh.pins) idOf.set(pin.id, existing.get(pin.path) ?? pin.id);
  const links = [...(board.links ?? [])];
  const existingLinks = new Map();
  for (const link of links) {
    const key = link.from + '>' + link.to;
    existingLinks.set(key, existingLinks.has(key) ? null : link);
  }
  // A pair can have both a hierarchy edge and an explicit reference. A single edge may be restyled.
  const first = new Map();
  for (const link of fresh.links) {
    const from = idOf.get(link.from), to = idOf.get(link.to);
    const key = from + '>' + to;
    if (!existingLinks.has(key)) {
      links.push({ ...link, from, to });
      continue;
    }
    const saved = existingLinks.get(key);
    if (!saved) continue;
    if (!first.has(key)) first.set(key, link);
    else links.push({ ...(Boolean(saved.dotted) === link.dotted ? first.get(key) : link), from, to });
  }
  return { board: { ...board, zettelkasten: true, pins: [...pins, ...placed], links }, added: placed.length, linked: links.length - (board.links ?? []).length };
}
