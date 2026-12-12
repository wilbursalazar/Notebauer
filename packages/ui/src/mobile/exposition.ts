import type { Note } from './vault';

export interface Section {
  key: string;
  title: string;
  level: number;
  line: number;
  anchor?: string;
}

interface Pin {
  id: string;
  path: string;
  uid?: string;
  pileID?: string;
  position: [number, number];
  layer?: number;
  fromFolder?: boolean;
  fromGroup?: boolean;
}

interface Pile {
  id: string;
  title: string;
  position: [number, number];
  layer: number;
  sectionTitle?: string;
  sectionAnchor?: string;
  folders?: string[];
  excluded?: string[];
  boardGroups?: unknown[];
  excludedGroupCards?: string[];
}

interface BoardLink {
  id: string;
  from: string;
  to: string;
}

export interface Board {
  id: string;
  name: string;
  manuscript?: string;
  pins?: Pin[];
  piles?: Pile[];
  freeform?: boolean;
  snap?: boolean;
  groups?: unknown[];
  links?: BoardLink[];
}

export interface BoardSnapshot {
  boards: Board[];
  revision: string | null;
}

function metadataEnd(lines: string[]) {
  return /^\uFEFF?---[ \t]*$/.test(lines[0] ?? '')
    ? lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line)) + 1
    : 0;
}

export function cardUID(text = '') {
  if (!/^\uFEFF?---[ \t]*(?:\r\n?|\n)/.test(text)) return undefined;
  const lines = text.split(/\r\n?|\n/);
  const end = metadataEnd(lines);
  if (!end) return undefined;
  const match = /^uid:[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|([^#'"\n]+?))[ \t]*(?:#.*)?$/m.exec(lines.slice(1, end - 1).join('\n'));
  return match && (match[1] ?? match[2] ?? match[3]).trim() || undefined;
}

export function cardBody(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  return lines.slice(metadataEnd(lines)).join('\n');
}

// Match the Swift manuscript outline and the section keys used in existing vaults.
export function manuscriptSections(text: string): Section[] {
  if (!text.includes('#')) return [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const sections: Section[] = [];
  const seen = new Map<string, number>();
  const keys = new Set<string>();
  let fence: string | null = null;
  for (let index = metadataEnd(lines); index < lines.length; index++) {
    const line = lines[index];
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if (!heading) continue;
    const title = heading[2].replace(/[ \t]+#+[ \t]*$/, '').replace(/(?<!\\)\[\^[^\]\s]+\](?!:)/g, '')
      .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1')
      .replaceAll('[[', '').replaceAll(']]', '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    let count = (seen.get(title) ?? 0) + 1;
    let key = count === 1 ? title : `${title} (${count})`;
    while (keys.has(key)) key = `${title} (${++count})`;
    seen.set(title, count);
    keys.add(key);
    sections.push({ key, title, level: heading[1].length, line: index + 1 });
  }
  const following: Section[] = [];
  for (let index = sections.length - 1; index >= 0; index--) {
    const section = sections[index];
    while (following.at(-1) && following.at(-1)!.level > section.level) following.pop();
    const end = (following.at(-1)?.line ?? lines.length + 1) - 1;
    const body = lines.slice(section.line, end).join('\n').trimEnd();
    if (body) {
      let hash = 2166136261;
      for (let offset = 0; offset < body.length; offset++) hash = Math.imul(hash ^ body.charCodeAt(offset), 16777619);
      section.anchor = JSON.stringify([section.level, body.length, hash >>> 0]);
    }
    following.push(section);
  }
  return sections;
}

export function activeManuscriptSection(sections: Section[], line: number) {
  let start = 0;
  let end = sections.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (sections[middle].line <= line) start = middle + 1;
    else end = middle;
  }
  return sections[start - 1];
}

// The editor supplies LF text. The vault adapter restores the file's line endings on save.
export function planSectionMove(text: string, key: string, beforeKey: string | null) {
  const original = manuscriptSections(text);
  const moved = original.find(section => section.key === key);
  const target = beforeKey === null ? null : original.find(section => section.key === beforeKey);
  if (!moved || target === undefined) return null;

  const lines = text.split('\n');
  const last = text.endsWith('\n') ? lines.length - 1 : lines.length;
  const start = moved.line - 1;
  const next = original.find(section => section.line > moved.line && section.level <= moved.level);
  const end = next ? next.line - 1 : last;
  const destination = target ? target.line - 1 : last;
  if (destination >= start && destination <= end) return null;

  const length = end - start;
  const at = destination < start ? destination : destination - length;
  const remainder = lines.slice(0, start).concat(lines.slice(end));
  const result = remainder.slice(0, at).concat(lines.slice(start, end), remainder.slice(at)).join('\n');
  const byLine = new Map(manuscriptSections(result).map(section => [section.line, section]));
  if (byLine.size !== original.length) return null;
  const mapped = new Map<string, Section>();
  for (const section of original) {
    const index = section.line - 1;
    const outside = index < start ? index : index - length;
    const offset = index >= start && index < end ? at + index - start : outside < at ? outside : outside + length;
    const relocated = byLine.get(offset + 1);
    if (!relocated || relocated.title !== section.title || relocated.level !== section.level) return null;
    mapped.set(section.key, relocated);
  }
  return { text: result, line: at + 1, original, mapped };
}

export function siblingSectionMoves(sections: Section[], index: number) {
  const { level } = sections[index];
  let previous = index - 1;
  let next = index + 1;
  while (previous >= 0 && sections[previous].level > level) previous--;
  while (next < sections.length && sections[next].level > level) next++;
  const earlier = sections[previous]?.level === level ? sections[previous].key : undefined;
  if (sections[next]?.level !== level) return { earlier, later: undefined };
  do { next++; } while (next < sections.length && sections[next].level > level);
  return { earlier, later: sections[next]?.key ?? null };
}

function uniqueBy<T>(items: T[], identity: (item: T) => string | undefined) {
  const unique = new Map<string, T | null>();
  for (const item of items) {
    const key = identity(item);
    if (key) unique.set(key, unique.has(key) ? null : item);
  }
  return unique;
}

export function sectionPiles(sections: Section[], piles: Pile[]) {
  const matches = new Map<string, Pile>();
  const used = new Set<string>();
  function assign(section: Section, pile: Pile) {
    matches.set(section.key, pile);
    used.add(pile.id);
  }
  function matchBody(withTitle: boolean) {
    const identity = (anchor?: string, title?: string) => anchor && (withTitle ? JSON.stringify([anchor, title]) : anchor);
    const candidates = uniqueBy(piles.filter(pile => !used.has(pile.id)), pile => identity(pile.sectionAnchor, pile.sectionTitle));
    const remaining = uniqueBy(sections.filter(section => !matches.has(section.key)), section => identity(section.anchor, section.title));
    for (const [key, section] of remaining) {
      const pile = candidates.get(key);
      if (section && pile) assign(section, pile);
    }
  }
  matchBody(true);
  const byTitle = new Map(piles.map(pile => [pile.title, pile]));
  for (const section of sections) {
    const pile = byTitle.get(section.key);
    if (!matches.has(section.key) && pile && !used.has(pile.id)) assign(section, pile);
  }
  matchBody(false);
  return matches;
}

export function moveSectionResearch(boards: Board[], manuscriptId: string,
  plan: Pick<NonNullable<ReturnType<typeof planSectionMove>>, 'original' | 'mapped'>) {
  const board = boards.find(item => item.manuscript === manuscriptId);
  if (!board?.piles?.length) return boards;
  const moved = new Map<string, Section>();
  for (const [key, pile] of sectionPiles(plan.original, board.piles)) {
    const section = plan.mapped.get(key);
    if (section) moved.set(pile.id, section);
  }
  if (!moved.size) return boards;
  const piles = [...board.piles].sort((a, b) => (moved.get(a.id)?.line ?? Infinity) - (moved.get(b.id)?.line ?? Infinity));
  for (const [index, pile] of piles.entries()) {
    const section = moved.get(pile.id);
    if (section) piles[index] = { ...pile, title: section.key, sectionTitle: section.title, sectionAnchor: section.anchor };
  }
  return boards.map(item => item === board ? { ...board, piles } : item);
}

export const cardPath = (path: string) => path.replace(/\.md$/i, '').normalize('NFC');

export interface ResearchSource {
  manuscriptId: string;
  pileId: string;
  pinId: string;
}

export interface ResearchCard {
  cardId: string;
  source?: ResearchSource;
}

export function researchCardLookup(cards: Note[]) {
  const paths = uniqueBy(cards, card => cardPath(card.id));
  const uids = uniqueBy(cards, card => cardUID(card.text));
  return (pin: Pin) => (pin.uid && uids.get(pin.uid)) || paths.get(cardPath(pin.path));
}

export function attachResearch(boards: Board[], manuscript: Note, sections: Section[], section: Section, card: Note,
  { source, before }: { source?: ResearchSource; before?: string | null } = {}) {
  const existing = boards.find(board => board.manuscript === manuscript.id);
  const board: Board = existing ? structuredClone(existing) : {
    id: crypto.randomUUID().toUpperCase(), name: `Manuscript · ${manuscript.title}`, manuscript: manuscript.id,
    pins: [], piles: [], freeform: true, snap: false, groups: [], links: [],
  };
  board.pins ??= [];
  board.piles ??= [];
  const matches = sectionPiles(sections, board.piles);
  let pile = matches.get(section.key);
  const path = cardPath(card.id);
  const uid = cardUID(card.text);
  const matchesCard = (pin: Pin) => uid && pin.uid ? pin.uid === uid : cardPath(pin.path) === path;
  const sourcePile = source && [...matches.values()].find(item => item.id === source.pileId);
  const moving = source && sourcePile && board.pins.find(pin => pin.id === source.pinId && pin.pileID === sourcePile.id && matchesCard(pin));
  if (source && (source.manuscriptId !== manuscript.id || !moving)) throw new Error('The card’s source stack changed. Select it again.');
  const target = before && pile && board.pins.find(pin => pin.id === before && pin.pileID === pile?.id);
  if (before && !target) throw new Error('The destination stack changed. Select the position again.');
  const existingPin = pile && board.pins.find(pin => pin.pileID === pile?.id && matchesCard(pin));
  if ((!moving && existingPin && before === undefined) || (target && target === existingPin && (!moving || moving === existingPin))) return boards;
  for (const item of sections) {
    const match = matches.get(item.key);
    if (!match) continue;
    match.title = item.key;
    match.sectionTitle = item.title;
    match.sectionAnchor = item.anchor;
  }
  if (!pile) {
    const index = board.piles.length;
    pile = { id: crypto.randomUUID().toUpperCase(), title: section.key, position: [20 + (index % 4) * 360, 20 + Math.floor(index / 4) * 360],
      layer: 0, sectionTitle: section.title, sectionAnchor: section.anchor };
    board.piles.push(pile);
  }
  let placed = existingPin ?? moving;
  if (sourcePile && moving && sourcePile.id !== pile.id) {
    if (sourcePile.folders?.some(folder => folder === '' || path.startsWith(`${folder.normalize('NFC')}/`))) {
      sourcePile.excluded = [...new Set([...(sourcePile.excluded ?? []), path])];
    }
    if (sourcePile.boardGroups?.length) {
      sourcePile.excludedGroupCards = [...new Set([...(sourcePile.excludedGroupCards ?? []), uid ? `uid:${uid}` : path])];
    }
    if (placed === moving) {
      placed = { ...moving, path, uid, pileID: pile.id, position: [...pile.position] };
      delete placed.fromFolder;
      delete placed.fromGroup;
    } else if (placed && board.links) {
      const destination = placed.id;
      board.links = board.links.flatMap(link => {
        if (link.from !== moving.id && link.to !== moving.id) return [link];
        const from = link.from === moving.id ? destination : link.from;
        const to = link.to === moving.id ? destination : link.to;
        return from === to ? [] : [{ ...link, from, to }];
      });
    }
  }
  if (target && target === placed) {
    board.pins = board.pins.filter(pin => pin !== moving || pin === placed);
  } else {
    if (!placed) {
      const top = [...board.pins, ...board.piles].reduce((layer, item) => Math.max(layer, item.layer ?? 0), 0);
      placed = { id: crypto.randomUUID().toUpperCase(), path, uid, position: [...pile.position], pileID: pile.id, layer: top + 1 };
    }
    const pins = board.pins.filter(pin => pin !== moving && pin !== existingPin);
    let index = target ? pins.indexOf(target) : pins.length;
    if (!target && (moving || before !== undefined)) {
      for (let last = pins.length - 1; last >= 0; last--) {
        if (pins[last].pileID !== pile.id) continue;
        index = last + 1;
        break;
      }
    }
    pins.splice(index, 0, placed);
    board.pins = pins;
  }
  return existing ? boards.map(item => item === existing ? board : item) : [...boards, board];
}
