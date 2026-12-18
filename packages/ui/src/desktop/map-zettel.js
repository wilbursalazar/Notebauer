import { cardPath } from './board-folders.js';

const uuid = () => crypto.randomUUID().toUpperCase();
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function mapPin(card, position) {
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
  let top = 0, isolated = 0;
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
    levels.forEach((level,x) => level.forEach((key,y) => {
      pins.get(key).position = [x*320, top + (y + (height-level.length)/2)*170];
    }));
    top += height*170 + 60;
  }
  for (const [id,pin] of pins) if (!visited.has(id)) {
    pin.position = [isolated%4*270,top + Math.floor(isolated/4)*170];
    isolated++;
  }
  return { pins:[...pins.values()], links };
}
