// Debate: Swift's DebateNotes, DebateIDs, DebateTemplates and DebateHierarchy (Sources/Core/Debate*.swift).
// Debate cards are ordinary Markdown. A marker line gives a card's kind, visible wiki-link lines give its
// connections, so they stay readable in the editor, in Obsidian and in notebauer for Mac:
//   <!-- cardify:debate=aff -->              the kind (project = a resolution)
//   <!-- cardify:stance=supports -->         how it relates to its primary parent
//   Debate project: [[Debates/Resolution]]   an affirmative or negative point's resolution(s)
//   Primary parent: [[Debate/AFF-01 Point]] — why     its home in the tree
//   Related parent: [[Debate/DEF-01 Point]] — why     a cross-link
import { cardId } from './text.ts';

const DATE_ID = /^((?:[0-9]{12}|[0-9]{8}|[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)/;
const LUHMANN_ID = /^([0-9]+(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)/;
const DEBATE_ID = /^((?:AFF|NEG|DEF)-[0-9]+(?:[a-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[a-z]+[0-9]*)*)*)(?:[ _-]|$)/i;

export const DEBATE_ROLES = ['project', 'aff', 'def', 'evidence', 'objection', 'argument', 'reply'] as const;
export type DebateRole = typeof DEBATE_ROLES[number];
export type DebateStance = 'supports' | 'challenges';
export interface DebateRelation { path: string; explanation: string }
export interface DebateInfo {
  role: DebateRole | null;
  projects: DebateRelation[];
  primary: DebateRelation | null;
  related: DebateRelation[];
  valid: boolean;
  explicitStance: DebateStance | null;
  /** The stance of the primary connection; none without a primary parent. */
  primaryStance: DebateStance | null;
}

type Field = 'role' | 'stance' | 'project' | 'primary' | 'related';
interface Item { field: Field; start: number; end: number; fullEnd: number; relation: DebateRelation | null; role: DebateRole | null; stance: DebateStance | null }
interface Doc { source: string; items: Item[]; valid: boolean; newline: string }

const isRole = (value: string): value is DebateRole => (DEBATE_ROLES as readonly string[]).includes(value);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isOpening = (line: string) => { const value = line.startsWith('﻿') ? line.slice(1) : line; return value.startsWith('---') && /^[ \t]*$/.test(value.slice(3)); };
const isClosing = (line: string) => (line.startsWith('---') || line.startsWith('...')) && /^[ \t]*$/.test(line.slice(3));

/** Links are vault-relative paths; traversal, absolute paths and link syntax are refused. */
export function validDebatePath(path: string): boolean {
  if (!path || path !== path.trim() || path.startsWith('/') || path.includes('%%') || /[\[\]|#^:\n\r\\]/.test(path)) return false;
  return path.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

function document(source: string): Doc {
  const items: Item[] = [];
  let valid = true, offset = 0, firstNewline: string | null = null;
  let fence: [string, number] | null = null, frontmatter = false, firstLine = true, htmlComment = false;
  const scanComments = (value: string) => {
    let cursor = 0;
    for (;;) {
      const at = value.indexOf(htmlComment ? '-->' : '<!--', cursor);
      if (at < 0) return;
      cursor = at + (htmlComment ? 3 : 4);
      htmlComment = !htmlComment;
    }
  };
  while (offset < source.length) {
    let end = offset;
    while (end < source.length && source[end] !== '\n' && source[end] !== '\r') end++;
    let fullEnd = end;
    if (source[fullEnd] === '\r') fullEnd++;
    if (source[fullEnd] === '\n' && (fullEnd === end || source[end] === '\r')) fullEnd++;
    if (firstNewline === null && fullEnd > end) firstNewline = source.slice(end, fullEnd);
    const start = offset === 0 && source.charCodeAt(0) === 0xFEFF ? 1 : offset;
    const value = source.slice(start, end);
    const next = () => { offset = fullEnd; };
    if (firstLine) {
      firstLine = false;
      if (isOpening(value)) { frontmatter = true; next(); continue; }
    } else if (frontmatter) {
      if (isClosing(value)) frontmatter = false;
      next(); continue;
    }
    if (htmlComment) { scanComments(value); next(); continue; }
    const trimmed = value.replace(/^ +/, '');
    const indent = value.length - trimmed.length;
    const first = trimmed[0];
    if (indent <= 3 && (first === '`' || first === '~')) {
      let count = 0;
      while (trimmed[count] === first) count++;
      if (count >= 3) {
        if (fence) {
          if (fence[0] === first && count >= fence[1] && !trimmed.slice(count).trim()) fence = null;
        } else fence = [first, count];
        next(); continue;
      }
    }
    if (fence) { next(); continue; }
    if (value.startsWith('<!-- cardify:debate=')) {
      const role = value.slice('<!-- cardify:debate='.length, -4);
      if (!value.endsWith(' -->') || !isRole(role)) valid = false;
      else items.push({ field: 'role', start, end, fullEnd, relation: null, role, stance: null });
    } else if (value.startsWith('<!-- cardify:stance=')) {
      const stance = value.slice('<!-- cardify:stance='.length, -4);
      if (!value.endsWith(' -->') || (stance !== 'supports' && stance !== 'challenges')) valid = false;
      else items.push({ field: 'stance', start, end, fullEnd, relation: null, role: null, stance });
    } else {
      scanComments(value);
      const fields: Array<[string, Field]> = [['Debate project: ', 'project'], ['Primary parent: ', 'primary'], ['Related parent: ', 'related']];
      const found = fields.find(([prefix]) => value.startsWith(prefix));
      if (found) {
        const [prefix, field] = found;
        const remainder = value.slice(prefix.length);
        const close = remainder.indexOf(']]');
        if (!remainder.startsWith('[[') || close <= 2) valid = false;
        else {
          const path = remainder.slice(2, close), suffix = remainder.slice(close + 2);
          if (!validDebatePath(path) || !(suffix === '' || suffix.startsWith(' — ')) || (field === 'project' && suffix !== '')) valid = false;
          else items.push({ field, start, end, fullEnd, relation: { path, explanation: suffix ? suffix.slice(3) : '' }, role: null, stance: null });
        }
      }
    }
    next();
  }
  // Appending into an unfinished YAML, fence or comment would put the new line inside it.
  if (frontmatter || fence || htmlComment) valid = false;
  const count = (field: Field) => items.filter(item => item.field === field).length;
  if (count('role') > 1 || count('stance') > 1 || count('primary') > 1) valid = false;
  for (const field of ['project', 'related'] as const) {
    const seen = new Set<string>();
    for (const item of items.filter(item => item.field === field)) {
      const key = item.relation!.path.toLowerCase();
      if (seen.has(key)) valid = false;
      seen.add(key);
    }
  }
  const primary = items.find(item => item.field === 'primary')?.relation;
  if (primary && items.some(item => item.field === 'related' && same(item.relation!.path, primary.path))) valid = false;
  return { source, items, valid, newline: firstNewline ?? '\n' };
}

export function parseDebate(text: string): DebateInfo {
  const doc = document(text);
  const primary = doc.items.find(item => item.field === 'primary')?.relation ?? null;
  const explicitStance = doc.items.find(item => item.field === 'stance')?.stance ?? null;
  return {
    role: doc.items.find(item => item.field === 'role')?.role ?? null,
    projects: doc.items.filter(item => item.field === 'project').map(item => item.relation!),
    primary,
    related: doc.items.filter(item => item.field === 'related').map(item => item.relation!),
    valid: doc.valid,
    explicitStance,
    primaryStance: doc.valid && primary ? explicitStance : null,
  };
}

const relationLine = (prefix: string, path: string, explanation = '') => {
  const clean = explanation.split(/\r\n|\r|\n/).join(' ').trim();
  return `${prefix}[[${path}]]${clean ? ` — ${clean}` : ''}`;
};
const append = (line: string, doc: Doc) => {
  const text = doc.source;
  return text + (text === '' || text.endsWith('\n') || text.endsWith('\r') ? '' : doc.newline) + line + doc.newline;
};
const replace = (doc: Doc, item: Item, value: string) => doc.source.slice(0, item.start) + value + doc.source.slice(item.end);
const remove = (doc: Doc, item: Item) => doc.source.slice(0, item.start) + doc.source.slice(item.fullEnd);
const checked = (text: string) => document(text).valid ? text : null;
const find = (doc: Doc, field: Field, path?: string) => doc.items.find(item => item.field === field && (path === undefined || same(item.relation!.path, path)));

/** Each edit returns the new text, or null when the note's debate lines can't be edited safely. */
export function setDebateRole(role: DebateRole, text: string): string | null {
  const doc = document(text);
  if (!doc.valid) return null;
  const value = `<!-- cardify:debate=${role} -->`;
  const current = find(doc, 'role');
  return checked(current ? replace(doc, current, value) : append(value, doc));
}

/** A stance describes the primary connection only; it needs a primary parent. null removes it. */
export function setDebateStance(stance: DebateStance | null, text: string): string | null {
  const doc = document(text);
  if (!doc.valid) return null;
  const current = find(doc, 'stance');
  if (!stance) return current ? checked(remove(doc, current)) : text;
  if (!find(doc, 'primary')) return null;
  const value = `<!-- cardify:stance=${stance} -->`;
  return checked(current ? replace(doc, current, value) : append(value, doc));
}

export function addDebateProject(path: string, text: string): string | null {
  const doc = document(text);
  if (!doc.valid || !validDebatePath(path) || find(doc, 'project', path)) return null;
  return checked(append(relationLine('Debate project: ', path), doc));
}

export function removeDebateProject(path: string, text: string): string | null {
  const doc = document(text);
  if (!doc.valid) return null;
  const item = find(doc, 'project', path);
  return item ? checked(remove(doc, item)) : text;
}

/** Sets (or with null removes) the primary parent. A new parent clears the old connection's stance. */
export function setDebatePrimary(path: string | null, explanation: string, text: string): string | null {
  const doc = document(text);
  if (!doc.valid) return null;
  const current = find(doc, 'primary');
  if (path === null) {
    if (find(doc, 'related')) return null; // related parents need a primary one
    if (!current) return text;
    const without = checked(remove(doc, current));
    return without === null ? null : setDebateStance(null, without);
  }
  if (!validDebatePath(path) || find(doc, 'related', path)) return null;
  const value = relationLine('Primary parent: ', path, explanation);
  if (current) {
    const updated = checked(replace(doc, current, value));
    if (updated === null) return null;
    return same(current.relation!.path, path) ? updated : setDebateStance(null, updated);
  }
  const updated = checked(append(value, doc));
  if (updated === null) return null;
  return find(doc, 'stance') ? setDebateStance(null, updated) : updated;
}

export function addDebateRelated(path: string, explanation: string, text: string): string | null {
  const doc = document(text);
  if (!doc.valid || !validDebatePath(path) || !find(doc, 'primary') || find(doc, 'primary', path) || find(doc, 'related', path)) return null;
  return checked(append(relationLine('Related parent: ', path, explanation), doc));
}

export function removeDebateRelated(path: string, text: string): string | null {
  const doc = document(text);
  if (!doc.valid) return null;
  const item = find(doc, 'related', path);
  return item ? checked(remove(doc, item)) : text;
}

/** Swift's DebateTemplates: the starting paragraphs for each kind of card. */
export function debateTemplate(role: DebateRole | null): string {
  switch (role) {
    case 'aff': return 'Argument:\n\nReasons:\n\nSource:\n\n';
    case 'def': return 'Defense:\n\nReasons:\n\nSource:\n\n';
    case 'evidence': return 'Evidence:\n\nSource:\n\n';
    case 'objection': return 'Objection:\n\nResponse:\n\nSource:\n\n';
    case 'argument': return 'Argument:\n\nReasoning:\n\nSource:\n\n';
    case 'reply': return 'Reply:\n\nSource:\n\n';
    default: return '';
  }
}

// ---- IDs (DebateIDs.swift) ----

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
const CODES: Partial<Record<DebateRole, string>> = { objection: 'OB', evidence: 'EV', argument: 'AR', reply: 'RE' };

/** The next AFF-nn or NEG-nn. Each series counts up from the greatest number used in any form.
 * Negative points are `debate=def` in the files, and were numbered DEF-nn until 1.0.55; those keep their numbers. */
export function suggestDebateId(role: DebateRole, existing: Iterable<string>): string | null {
  if (role !== 'aff' && role !== 'def') return null;
  const prefix = role === 'aff' ? 'AFF' : 'NEG';
  const pattern = /^(AFF|NEG|DEF)-([0-9]+)(?:[A-Za-z]+[0-9]*)*(?:(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[A-Za-z]+[0-9]*)*)*|[/.][A-Za-z0-9./-]*)$/i;
  let largest = 0;
  for (const value of existing) {
    const match = pattern.exec(value);
    if (!match || (match[1].toUpperCase() === 'AFF') !== (role === 'aff')) continue;
    const serial = Number(match[2]);
    if (Number.isSafeInteger(serial)) largest = Math.max(largest, serial);
  }
  const digits = String(largest + 1);
  return `${prefix}-${digits.length < 2 ? '0' : ''}${digits}`;
}

/** A child's ID: the full parent ID, its kind's code and the next number (AFF-01-OB-02). */
export function suggestDebateChildId(parentId: string, role: DebateRole | null, existing: Iterable<string>): string | null {
  const prefix = parentId.trim();
  if (!prefix || prefix !== parentId || /[\n\r\t\f\v]/.test(prefix)) return null;
  const code = role === null ? 'NT' : CODES[role];
  if (!code) return null;
  const head = `${prefix}-${code}-`;
  const pattern = new RegExp(`^${escapeRegex(head)}([0-9]+)(?:[A-Za-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[A-Za-z]+[0-9]*)*)*$`, 'i');
  let largest = 0;
  for (const value of existing) {
    const match = pattern.exec(value);
    if (!match) continue;
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number)) return null;
    largest = Math.max(largest, number);
  }
  const digits = String(largest + 1);
  return `${head}${digits.length < 2 ? '0' : ''}${digits}`;
}

/** Adds `card_id` to a note, as Swift's NoteEditing.addID does for a note without one. */
export function addCardId(id: string, text: string): string | null {
  let current: string | null;
  try { current = cardId(text); } catch { return null; }
  if (current !== null) return text;
  const clean = id.trim();
  if (!clean || /[\r\n]/.test(id)) return null;
  const bom = text.startsWith('﻿') ? 1 : 0;
  const newline = /\r\n/.test(text) ? '\r\n' : /\r/.test(text) ? '\r' : '\n';
  const firstEnd = text.search(/\r\n|\r|\n/);
  const firstLine = text.slice(bom, firstEnd < 0 ? text.length : firstEnd);
  if (isOpening(firstLine)) {
    // Insert before the closing line, keeping the rest.
    const lines = text.slice(bom).split(/(\r\n|\r|\n)/);
    let at = bom;
    for (let index = 0; index < lines.length; index += 2) {
      if (index > 0 && isClosing(lines[index])) {
        if (/^card_id:/m.test(text.slice(bom, at))) return null; // an empty card_id is left for the person to fix
        return text.slice(0, at) + `card_id: ${JSON.stringify(clean)}${newline}` + text.slice(at);
      }
      at += lines[index].length + (lines[index + 1]?.length ?? 0);
    }
    return null; // unfinished frontmatter
  }
  return text.slice(0, bom) + `---${newline}card_id: ${JSON.stringify(clean)}${newline}---${newline}${newline}` + text.slice(bom);
}

/** The ID a parent card carries: its card_id, else one in its filename (imported notes). */
export function debateParentId(text: string, path: string): string | null {
  try { const id = cardId(text); if (id) return id; } catch { return null; }
  if (/^card_id:[ \t]*\S/m.test(text)) return null;
  const stem = path.split('/').pop()!.replace(/\.md$/i, '');
  return DEBATE_ID.exec(stem)?.[1] ?? DATE_ID.exec(stem)?.[1] ?? LUHMANN_ID.exec(stem)?.[1] ?? null;
}

/** A new affirmative or negative point gets the next ID; other kinds and cards that already have one are unchanged. */
export function prepareDebateCard(draft: string, existing: Iterable<string>): string | null {
  const info = parseDebate(draft);
  if (!info.valid) return null;
  let current: string | null;
  try { current = cardId(draft); } catch { return null; }
  if (current !== null) return draft;
  if (info.role !== 'aff' && info.role !== 'def') return draft;
  const id = suggestDebateId(info.role, existing);
  return id ? addCardId(id, draft) : null;
}

/** A new connected card's ID follows its parent's (AFF-01 → AFF-01-OB-01). */
export function prepareDebateChild(draft: string, parentId: string, existing: Iterable<string>): string | null {
  const info = parseDebate(draft);
  if (!info.valid || !info.primary) return null;
  let current: string | null;
  try { current = cardId(draft); } catch { return null; }
  if (current !== null) return draft;
  const id = suggestDebateChildId(parentId, info.role, existing);
  return id ? addCardId(id, draft) : null;
}

/** Swift's NoteEditing.filename: "ID Title", with / : \ replaced, at most 220 bytes. */
export function debateFilename(id: string | null, title: string): string {
  const clean = (input: string) => input.replace(/[/:\\\u0000-\u001F\u007F]/g, '-').trim().replace(/^\.+|\.+$/g, '');
  const base = [clean(id ?? ''), clean(title)].filter(Boolean).join(' ') || 'Index Card';
  let short = '';
  const encoder = new TextEncoder();
  for (const character of base) {
    if (encoder.encode(short + character).length > 220) break;
    short += character;
  }
  return short.trim() || 'Index Card';
}

// ---- the argument map (DebateHierarchy.swift) ----

/** A card as the map sees it: its vault path without ".md", title, card ID and text. */
export interface DebateCard { path: string; title: string; cardId: string | null; content: string }
export interface DebateSnapshot { cards: DebateCard[]; unreadable: number }
export interface DebateBranch { parent: DebateCard; primary: DebateCard[]; related: DebateCard[]; primaryBranches: DebateBranch[] }
export interface DebateFocus { selected: DebateCard; ancestors: DebateCard[]; children: DebateCard[]; related: DebateCard[]; relatedOnly: boolean }

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

class Lookup {
  info: DebateInfo[];
  byPath = new Map<string, number[]>();
  byName = new Map<string, number[]>();
  incomplete: boolean;
  snapshot: DebateSnapshot;
  constructor(snapshot: DebateSnapshot) {
    this.snapshot = snapshot;
    this.info = snapshot.cards.map(card => parseDebate(card.content));
    this.incomplete = snapshot.unreadable > 0;
    snapshot.cards.forEach((card, index) => {
      const add = (map: Map<string, number[]>, key: string) => map.set(key, [...(map.get(key) ?? []), index]);
      add(this.byPath, card.path.toLowerCase());
      add(this.byName, card.path.split('/').pop()!.toLowerCase());
    });
  }
  get cards() { return this.snapshot.cards; }
  exact(path: string) { const found = this.byPath.get(path.toLowerCase()); return found?.length === 1 ? found[0] : null; }
  /** A bare name resolves only when one card has it and every note was read. */
  resolve(path: string) {
    if (!path.includes('/')) {
      const found = this.byName.get(path.toLowerCase());
      return !this.incomplete && found?.length === 1 ? found[0] : null;
    }
    return this.exact(path);
  }
  isParent(index: number) { return this.info[index].valid && this.info[index].role !== 'project'; }
  isProject(index: number) { return this.info[index].valid && this.info[index].role === 'project'; }
}

/** "AFF-01 · A readable point", without repeating an ID already in the title. */
export function debateDisplayName(card: Pick<DebateCard, 'title' | 'cardId'>): string {
  const title = card.title.trim();
  const id = card.cardId?.trim();
  if (!id) return title;
  if (!title || same(title, id)) return id;
  const lowered = title.toLowerCase(), prefix = id.toLowerCase();
  if (lowered.startsWith(`${prefix} `) || lowered.startsWith(`${prefix} · `) || lowered.startsWith(`${prefix} — `)) return title;
  return `${id} · ${title}`;
}

export function debateProjects(snapshot: DebateSnapshot): DebateCard[] {
  return snapshot.cards.filter(card => { const info = parseDebate(card.content); return info.valid && info.role === 'project'; })
    .sort((a, b) => compare(a.path, b.path));
}

/** Whether `proposed` can become `current`'s primary parent: its chain must resolve and not loop back. */
export function canSetDebatePrimary(snapshot: DebateSnapshot, currentPath: string | null, proposed: DebateCard): boolean {
  const lookup = new Lookup(snapshot);
  const parent = lookup.exact(proposed.path);
  if (parent === null || !lookup.isParent(parent)) return false;
  let current: number | null = null;
  if (currentPath !== null) {
    current = lookup.exact(currentPath);
    if (current === null) return false;
  }
  const seen = new Set<number>();
  let node = parent;
  for (;;) {
    if (node === current || seen.has(node) || !lookup.isParent(node)) return false;
    seen.add(node);
    const info = lookup.info[node];
    if (!info.primary) return info.related.length === 0;
    const next = lookup.resolve(info.primary.path);
    if (next === null) return false;
    node = next;
  }
}

/** The resolutions a card belongs to, found through its primary ancestry. */
export function debateProjectsForCard(snapshot: DebateSnapshot, cardPath: string): string[] {
  const lookup = new Lookup(snapshot);
  const start = lookup.exact(cardPath);
  if (start === null) return [];
  let node: number = start;
  const seen = new Set<number>();
  while (!seen.has(node)) {
    seen.add(node);
    const info: DebateInfo = lookup.info[node];
    if (!info.valid) return [];
    if (lookup.isProject(node)) return [lookup.cards[node].path];
    if (info.role === 'aff' || info.role === 'def') {
      if (!canSetDebatePrimary(snapshot, null, lookup.cards[node])) return [];
      const paths: string[] = [];
      for (const link of info.projects) {
        const target = lookup.resolve(link.path);
        if (target === null || !lookup.isProject(target)) return [];
        paths.push(lookup.cards[target].path);
      }
      return paths.sort(compare);
    }
    const next = info.primary ? lookup.resolve(info.primary.path) : null;
    if (next === null || !lookup.isParent(next)) return [];
    node = next;
  }
  return [];
}

export class DebateHierarchy {
  project: DebateCard | null; aff: DebateBranch[]; def: DebateBranch[]; unresolved: number; unreadable: number;
  constructor(project: DebateCard | null, aff: DebateBranch[], def: DebateBranch[], unresolved: number, unreadable: number) {
    this.project = project; this.aff = aff; this.def = def; this.unresolved = unresolved; this.unreadable = unreadable;
  }

  /** Every card on the map once: the resolution, points, descendants and related cards. */
  get visibleCards(): DebateCard[] {
    const result: DebateCard[] = [], seen = new Set<string>();
    const add = (card: DebateCard) => { if (!seen.has(card.path)) { seen.add(card.path); result.push(card); } };
    if (this.project) add(this.project);
    const stack = [...this.aff, ...this.def].reverse();
    while (stack.length) {
      const branch = stack.pop()!;
      add(branch.parent);
      branch.related.forEach(add);
      stack.push(...[...branch.primaryBranches].reverse());
    }
    return result;
  }

  /** A card's primary ancestry, children and related cards. */
  focus(path: string | null): DebateFocus | null {
    if (path === null) return null;
    if (this.project?.path === path) {
      return { selected: this.project, ancestors: [], children: [...this.aff, ...this.def].map(branch => branch.parent), related: [], relatedOnly: false };
    }
    const pending: Array<[DebateBranch, DebateCard[]]> = [...this.aff, ...this.def].reverse().map(branch => [branch, this.project ? [this.project] : []]);
    let relatedOnly: DebateCard | undefined;
    while (pending.length) {
      const [branch, ancestors] = pending.pop()!;
      if (branch.parent.path === path) {
        return { selected: branch.parent, ancestors, children: branch.primaryBranches.map(child => child.parent), related: branch.related, relatedOnly: false };
      }
      relatedOnly ??= branch.related.find(card => card.path === path);
      const next = [...ancestors, branch.parent];
      pending.push(...[...branch.primaryBranches].reverse().map(child => [child, next] as [DebateBranch, DebateCard[]]));
    }
    return relatedOnly ? { selected: relatedOnly, ancestors: [], children: [], related: [], relatedOnly: true } : null;
  }

  /** The map for one resolution (projectPath), or for points without one (null). */
  static build(snapshot: DebateSnapshot, projectPath: string | null): DebateHierarchy {
    const lookup = new Lookup(snapshot);
    const { cards, info } = lookup;
    const isPoint = (index: number) => info[index].valid && (info[index].role === 'aff' || info[index].role === 'def');
    let projectIndex: number | null = null;
    if (projectPath !== null) {
      const index = lookup.exact(projectPath);
      if (index !== null && lookup.isProject(index)) projectIndex = index;
    }
    let unresolved = info.filter(item => !item.valid).length;
    if (projectPath !== null && projectIndex === null) unresolved++;
    const points: number[] = [];
    cards.forEach((_, index) => {
      if (!isPoint(index)) return;
      const resolved: number[] = [];
      for (const relation of info[index].projects) {
        const target = lookup.resolve(relation.path);
        if (target !== null && lookup.isProject(target)) resolved.push(target); else unresolved++;
      }
      if (projectIndex !== null) { if (resolved.includes(projectIndex)) points.push(index); }
      else if (projectPath === null && !resolved.length) points.push(index);
    });
    const parentFor = new Map<number, number>();
    cards.forEach((_, child) => {
      if (!lookup.isParent(child) || !info[child].primary) return;
      const target = lookup.resolve(info[child].primary!.path);
      if (target !== null && lookup.isParent(target) && target !== child) parentFor.set(child, target); else unresolved++;
    });
    // Each card has one primary parent, so each chain has at most one loop: drop the loop's edges.
    const complete = new Set<number>(), cyclic = new Set<number>();
    cards.forEach((_, start) => {
      if (complete.has(start)) return;
      const path: number[] = [], positions = new Map<number, number>();
      let current: number | undefined = start;
      while (current !== undefined && !complete.has(current)) {
        const position = positions.get(current);
        if (position !== undefined) { path.slice(position).forEach(node => cyclic.add(node)); break; }
        positions.set(current, path.length); path.push(current);
        current = parentFor.get(current);
      }
      path.forEach(node => complete.add(node));
    });
    for (const child of cyclic) { parentFor.delete(child); unresolved++; }
    const primary = new Map<number, number[]>(), related = new Map<number, number[]>();
    for (const [child, parent] of parentFor) primary.set(parent, [...(primary.get(parent) ?? []), child]);
    cards.forEach((_, child) => {
      if (!lookup.isParent(child)) return;
      for (const relation of info[child].related) {
        const target = lookup.resolve(relation.path);
        if (!parentFor.has(child) || target === null || !lookup.isParent(target) || target === child) { unresolved++; continue; }
        related.set(target, [...(related.get(target) ?? []), child]);
      }
    });
    const sorted = (indexes: number[]) => [...indexes].sort((a, b) => compare(cards[a].path, cards[b].path));
    const branch = (root: number): DebateBranch => {
      const pending: Array<[number, boolean]> = [[root, false]];
      const built = new Map<number, DebateBranch>();
      while (pending.length) {
        const [node, ready] = pending.pop()!;
        const children = sorted(primary.get(node) ?? []);
        if (ready) {
          built.set(node, { parent: cards[node], primary: children.map(index => cards[index]),
            related: sorted(related.get(node) ?? []).map(index => cards[index]),
            primaryBranches: children.map(index => built.get(index)!).filter(Boolean) });
        } else {
          pending.push([node, true]);
          for (const child of [...children].reverse()) pending.push([child, false]);
        }
      }
      return built.get(root)!;
    };
    const branches = points.map(branch).sort((a, b) => compare(a.parent.path, b.parent.path));
    const roleOf = (card: DebateCard) => parseDebate(card.content).role;
    return new DebateHierarchy(projectIndex === null ? null : cards[projectIndex],
      branches.filter(item => roleOf(item.parent) === 'aff'), branches.filter(item => roleOf(item.parent) === 'def'),
      unresolved, snapshot.unreadable);
  }
}
