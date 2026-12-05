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
}

interface Pile {
  id: string;
  title: string;
  position: [number, number];
  layer: number;
  sectionTitle?: string;
  sectionAnchor?: string;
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
  links?: unknown[];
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

export function moveSectionResearch(boards: Board[], manuscriptId: string, plan: NonNullable<ReturnType<typeof planSectionMove>>) {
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

export function attachResearch(boards: Board[], manuscript: Note, sections: Section[], section: Section, card: Note) {
  const existing = boards.find(board => board.manuscript === manuscript.id);
  const board: Board = existing ? structuredClone(existing) : {
    id: crypto.randomUUID().toUpperCase(), name: `Exposition · ${manuscript.title}`, manuscript: manuscript.id,
    pins: [], piles: [], freeform: true, snap: false, groups: [], links: [],
  };
  board.pins ??= [];
  board.piles ??= [];
  const matches = sectionPiles(sections, board.piles);
  let pile = matches.get(section.key);
  const path = cardPath(card.id);
  const uid = cardUID(card.text);
  if (pile && board.pins.some(pin => pin.pileID === pile?.id && ((uid && pin.uid === uid) || cardPath(pin.path) === path))) return boards;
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
  const top = [...board.pins, ...board.piles].reduce((layer, item) => Math.max(layer, item.layer ?? 0), 0);
  board.pins.push({ id: crypto.randomUUID().toUpperCase(), path, uid, position: [...pile.position], pileID: pile.id, layer: top + 1 });
  return existing ? boards.map(item => item === existing ? board : item) : [...boards, board];
}
