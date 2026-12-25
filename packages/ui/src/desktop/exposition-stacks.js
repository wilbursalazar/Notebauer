// Exposition section stacks, ported from Swift's ManuscriptBoards and ManuscriptOutline.moving
// (Sources/Core/ManuscriptStacks.swift). A manuscript has one freeform board in .kaster-boards.json
// ("Manuscript · Title", manuscript: its path) with one pile per section, titled by the section's
// key; cards dropped on a section join its pile. Kept free of React for node:test.

import { notesStart, tidyNotes } from '../shared/note-numbers.mjs';
import { pinKey, PinPaths } from './pin-keys.js';
import { manuscriptOutline } from './app-layout.js';
import { excludeFolderPin, linkedFolderFilter } from './board-folders.js';
import { groupMembers } from './board-layout.js';
import { sortCards } from './card-library.js';

const uuid = () => crypto.randomUUID().toUpperCase();
const cardPath = id => id.replace(/\.md$/i, '');
const pinMatches = (pin, pileId, card) => pin.pileID === pileId && (
  (card.uid && pin.uid === card.uid) || pinKey(pin.path) === pinKey(cardPath(card.id))
);

/** Preserve duplicate headings' identities across moves without storing manuscript text on the board. */
export function manuscriptSections(text) {
  const lines = text.split(/\r?\n/);
  const sections = manuscriptOutline(text);
  const parents = [];
  for (let index = sections.length - 1; index >= 0; index--) {
    const section = sections[index];
    while (parents.length && parents.at(-1).level > section.level) parents.pop();
    const end = (parents.at(-1)?.line ?? lines.length + 1) - 1;
    const body = lines.slice(section.line, end).join('\n').trimEnd();
    if (body) {
      let hash = 2166136261;
      for (let offset = 0; offset < body.length; offset++) {
        hash = Math.imul(hash ^ body.charCodeAt(offset), 16777619);
      }
      section.anchor = JSON.stringify([section.level, body.length, hash >>> 0]);
    }
    parents.push(section);
  }
  return sections;
}

export function resolveManuscriptSection(sections, selected) {
  const matches = sections.filter(section => section.title === selected.title && section.level === selected.level);
  if (matches.length === 1 && !selected.repeated) return matches[0];
  const contents = matches.filter(section => section.anchor === selected.anchor);
  if (contents.length === 1 && selected.anchor) return contents[0];
  return contents.find(section => section.key === selected.key && section.line === selected.line);
}

export function manuscriptSectionReference(sections, key) {
  const section = sections.find(item => item.key === key);
  if (!section) return null;
  return { ...section, repeated: sections.some(item => item !== section && item.level === section.level && item.title === section.title) };
}

function uniqueBy(items, keyOf) {
  const index = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key) index.set(key, index.has(key) ? null : item);
  }
  return index;
}

/**
 * The manuscript's board (made the first time) with one pile per section, in outline order.
 * Match the section's content and title before occurrence-numbered keys. Fall back to the
 * heading key and position for edits and older boards. Removed piles with research are retained.
 */
export function syncManuscriptBoard(boards, path, title, sections, makeId = uuid) {
  const list = structuredClone(boards ?? []);
  let board = list.find(item => item.manuscript === path);
  if (!board) {
    board = { id: makeId(), name: `Manuscript · ${title}`, pins: [], piles: [], freeform: true, snap: false, groups: [], links: [], manuscript: path };
    list.push(board);
  }
  board.piles ??= [];
  board.pins ??= [];
  const pinned = new Set(board.pins.map(pin => pin.pileID));
  const matched = new Map();
  const used = new Set();
  function match(section, pile) {
    matched.set(section.key, pile.id);
    used.add(pile.id);
    pile.title = section.key;
    if (section.anchor) pile.sectionAnchor = section.anchor;
    else delete pile.sectionAnchor;
    pile.sectionTitle = section.title;
  }
  function matchAnchors(withTitle) {
    const key = (anchor, title) => anchor && JSON.stringify(withTitle ? [anchor, title] : [anchor]);
    const old = uniqueBy(board.piles.filter(pile => !used.has(pile.id)), pile => key(pile.sectionAnchor, pile.sectionTitle));
    const next = uniqueBy(sections.filter(section => !matched.has(section.key)), section => key(section.anchor, section.title));
    for (const [anchor, section] of next) {
      const pile = old.get(anchor);
      if (section && pile) match(section, pile);
    }
  }
  matchAnchors(true);
  for (const section of sections) {
    if (matched.has(section.key)) continue;
    const pile = board.piles.find(item => !used.has(item.id) && item.title === section.key);
    if (pile) match(section, pile);
  }
  matchAnchors(false);
  for (const section of sections) {
    if (matched.has(section.key)) continue;
    const pile = board.piles[section.index];
    if (pile && !used.has(pile.id)) match(section, pile);
  }
  for (const section of sections) {
    if (matched.has(section.key)) continue;
    const index = board.piles.length;
    const pile = { id: makeId(), title: section.key, position: [20 + (index % 4) * 360, 20 + Math.floor(index / 4) * 360], layer: 0 };
    board.piles.push(pile);
    match(section, pile);
  }
  board.piles = board.piles.filter(pile => used.has(pile.id) || pinned.has(pile.id) || pile.folders?.length || pile.boardGroups?.length);
  const order = new Map(sections.map(section => [matched.get(section.key), section.index]));
  board.piles = board.piles.map((pile, offset) => ({ pile, offset }))
    .sort((a, b) => (order.get(a.pile.id) ?? Infinity) - (order.get(b.pile.id) ?? Infinity) || a.offset - b.offset)
    .map(entry => entry.pile);
  board.name = `Manuscript · ${title}`;
  return { boards: list, boardId: board.id, piles: Object.fromEntries(matched) };
}

/** Cards join a pile once each, at its end (Swift's ManuscriptBoards.attach). */
export function attachCards(boards, boardId, pileId, cards) {
  const list = structuredClone(boards);
  const board = list.find(item => item.id === boardId);
  const pile = board?.piles?.find(item => item.id === pileId);
  return { boards: list, added: pile ? attachCardsToPile(board, pile, cards) : 0 };
}

function attachCardsToPile(board, pile, cards) {
  let added = 0;
  let layer = [...board.pins, ...board.piles].reduce((top, entry) => Math.max(top, entry.layer ?? 0), 0);
  for (const card of cards) {
    const path = cardPath(card.id);
    if (board.pins.some(pin => pinMatches(pin, pile.id, card))) continue;
    const pin = { id: uuid(), path, position: [...(pile.position ?? [0, 0])], pileID: pile.id, layer: ++layer };
    if (card.uid) pin.uid = card.uid;
    board.pins.push(pin);
    added++;
  }
  return added;
}

export function researchBoardFromGroups(title, groups) {
  const board = { id: uuid(), name: `${title} · Research`, pins: [], piles: [], freeform: true, snap: false, groups: [], links: [] };
  for (const group of groups) {
    if (!group.cards.length) continue;
    const x = 40 + board.groups.length * 320;
    const members = [];
    for (const card of new Set(group.cards)) {
      const id = uuid();
      board.pins.push({ id, path: cardPath(card.id), ...(card.uid ? { uid:card.uid } : {}), position:[x, 64 + members.length * 170] });
      members.push(id);
    }
    board.groups.push({ id:uuid(), title: group.title, members, frame:[[x-16,20],[252, members.length*170+32]] });
  }
  return board;
}

/** A card leaves a pile (its pin goes; the card file is untouched). */
export function detachCard(boards, boardId, pileId, card) {
  return changeStackMembership(boards, boardId, pileId, [], [card]);
}

export function changeStackMembership(boards, boardId, pileId, additions, removals) {
  const { boards: list } = attachCards(boards, boardId, pileId, additions);
  const board = list.find(item => item.id === boardId);
  const pile = board?.piles?.find(item => item.id === pileId);
  if (!pile || !removals.length) return list;
  const paths = new Set();
  const uids = new Set();
  const excluded = new Set(pile.excludedGroupCards ?? []);
  for (const card of removals) {
    paths.add(pinKey(cardPath(card.id)));
    if (card.uid) uids.add(card.uid);
    excludeFolderPin(pile, cardPath(card.id));
    if (pile.boardGroups?.length) excluded.add(card.uid ? `uid:${card.uid}` : pinKey(cardPath(card.id)));
  }
  if (pile.boardGroups?.length) pile.excludedGroupCards = [...excluded];
  board.pins = board.pins.filter(pin => pin.pileID !== pileId || (!uids.has(pin.uid) && !paths.has(pinKey(pin.path))));
  return list;
}

export function syncResearchGroups(boards, target, cards) {
  const indexed = new Map(boards.map(board => [board.id, board]));
  const byUid = new Map(cards.filter(card => card.uid).map(card => [card.uid, card]));
  const byPath = new PinPaths(cards.map(card => [cardPath(card.id), card]));
  for (const pile of target.piles) {
    if (!pile.boardGroups) continue;
    const wanted = new Map();
    const excluded = new Set(pile.excludedGroupCards ?? []);
    for (const reference of pile.boardGroups) {
      const source = indexed.get(reference.board);
      const group = source?.groups?.find(item => item.id === reference.id);
      if (!group) continue;
      reference.title = group.title;
      const members = new Set(groupMembers(source, group).map(member => member.id));
      for (const pin of source.pins) {
        if (!members.has(pin.id) && !members.has(pin.pileID)) continue;
        const card = byUid.get(pin.uid) ?? byPath.get(pin.path);
        if (card && !excluded.has(pinKey(cardPath(card.id))) && !(card.uid && excluded.has(`uid:${card.uid}`))) {
          wanted.set(card.id, card);
        }
      }
    }
    const fromFolder = pile.folders?.length ? linkedFolderFilter(pile) : null;
    target.pins = target.pins.filter(pin => {
      if (pin.pileID !== pile.id || !pin.fromGroup) return true;
      const card = byUid.get(pin.uid) ?? byPath.get(pin.path);
      if (!card) return false;
      if (wanted.has(card.id)) return true;
      if (!fromFolder?.(card)) return false;
      // The linked folder still supplies this card. Keep its position and identity.
      delete pin.fromGroup;
      pin.fromFolder = true;
      pin.path = cardPath(card.id);
      return true;
    });
    for (const card of wanted.values()) {
      if (target.pins.some(pin => pinMatches(pin, pile.id, card))) continue;
      const pin = { id: uuid(), path: cardPath(card.id), position: [...pile.position], pileID: pile.id, fromGroup: true };
      if (card.uid) pin.uid = card.uid;
      target.pins.push(pin);
    }
  }
}

/** A pile's cards in its order, found by uid, then by path (NFC-insensitive). */
export function pileCards(boards, boardId, pileId, cards) {
  const board = (boards ?? []).find(item => item.id === boardId);
  if (!board || !pileId) return [];
  return pinCardResolver(cards)(board.pins.filter(pin => pin.pileID === pileId));
}

export function pileCardsById(board, cards) {
  const pinsByPile = new Map();
  if (!board?.pins.length) return pinsByPile;
  for (const pin of board.pins) {
    if (!pin.pileID) continue;
    if (!pinsByPile.has(pin.pileID)) pinsByPile.set(pin.pileID, []);
    pinsByPile.get(pin.pileID).push(pin);
  }
  const resolve = pinCardResolver(cards);
  return new Map([...pinsByPile].map(([id, pins]) => [id, resolve(pins)]));
}

function pinCardResolver(cards) {
  const byUid = new Map(cards.filter(card => card.uid).map(card => [card.uid, card]));
  const byPath = new PinPaths(cards.map(card => [cardPath(card.id), card]));
  return pins => {
    const seen = new Set();
    return pins.map(pin => (pin.uid && byUid.get(pin.uid)) || byPath.get(pin.path))
      .filter(card => card && !seen.has(card.id) && seen.add(card.id));
  };
}

export function isEditableMap(board) {
  return board.freeform && board.sourceFolder == null && board.manuscript == null;
}

export function researchSources(cards, boards, destination) {
  const folders = new Map();
  for (const card of sortCards(cards, 'manual')) {
    const parts = card.id.split('/').slice(0, -1);
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join('/');
      if (!folders.has(path)) folders.set(path, []);
      folders.get(path).push(card);
    }
  }
  const resolve = pinCardResolver(cards);
  const namedBoards = [];
  const stacks = [];
  for (const board of boards) {
    if (!board.manuscript && !isEditableMap(board)) continue;
    if (!board.manuscript) {
      const entries = resolve(board.pins ?? []);
      if (entries.length) namedBoards.push({ id: board.id, label: board.name, cards: entries });
    }
    for (const pile of board.piles ?? []) {
      if (destination?.boardId === board.id && destination.pileId === pile.id) continue;
      const entries = resolve((board.pins ?? []).filter(pin => pin.pileID === pile.id));
      if (entries.length) stacks.push({ id: `${board.id}:${pile.id}`, label: `${board.name} › ${pile.title}`, cards: entries });
    }
  }
  const order = new Intl.Collator(undefined, { numeric: true });
  const byLabel = (a, b) => order.compare(a.label, b.label);
  return {
    folders: [...folders].map(([id, cards]) => ({ id, label: id.replaceAll('/', ' › '), cards })).sort(byLabel),
    stacks: stacks.sort(byLabel),
    boards: namedBoards.sort(byLabel),
  };
}

/**
 * The text with a section (and what's under it) moved just before another section (null = to the
 * end). Null when nothing would change or the target is inside the moved section (Swift's moving).
 */
export function planSectionMove(text, key, beforeKey) {
  const sections = manuscriptOutline(text);
  const moved = sections.find(section => section.key === key);
  if (!moved || beforeKey === key) return null;
  // The footnotes that close the exposition belong to all of it: they stay last, whichever section moves.
  const notes = notesStart(text);
  if (notes > 0) {
    const planned = planSectionMove(text.slice(0, notes), key, beforeKey);
    if (!planned) return null;
    const whole = planned.text.replace(/\n*$/, '\n\n') + text.slice(notes);
    const tidy = tidyNotes(whole);
    return { text: tidy ? whole.slice(0, tidy.from) + tidy.insert : whole, line: planned.line };
  }
  const lines = text.split('\n');
  const start = moved.line - 1;
  const next = sections.find(section => section.index > moved.index && section.level <= moved.level);
  const end = next ? next.line - 1 : (text.endsWith('\n') ? lines.length - 1 : lines.length);
  const piece = lines.slice(start, end);
  const rest = [...lines.slice(0, start), ...lines.slice(end)];
  let at;
  if (beforeKey != null) {
    const target = sections.find(section => section.key === beforeKey);
    if (!target) return null;
    const line = target.line - 1;
    if (line >= start && line < end) return null;
    at = line > start ? line - piece.length : line;
  } else {
    at = text.endsWith('\n') ? rest.length - 1 : rest.length;
  }
  rest.splice(at, 0, ...piece);
  const result = rest.join('\n');
  return result === text ? null : { text: result, line: at + 1 };
}

export const moveSection = (text, key, beforeKey) => planSectionMove(text, key, beforeKey)?.text ?? null;

/**
 * Swift's place(_:before:in:): puts cards just before `beforeId` in the pile (null = at the end),
 * adding any that are not in it yet. The stack's order is the pins' order on the board.
 */
export function placeCards(boards, boardId, pileId, cards, beforeCard) {
  const { boards: list } = attachCards(boards, boardId, pileId, cards);
  const board = list.find(item => item.id === boardId);
  if (!board) return list;
  const target = beforeCard && board.pins.find(pin => pinMatches(pin, pileId, beforeCard));
  const movingPins = new Set(cards.map(card => board.pins.find(pin => pinMatches(pin, pileId, card))).filter(Boolean));
  if (movingPins.has(target)) return list;
  const rest = board.pins.filter(pin => !movingPins.has(pin));
  let at = rest.indexOf(target);
  if (at < 0) {
    const lastInPile = rest.map(pin => pin.pileID === pileId).lastIndexOf(true);
    at = lastInPile + 1;
    if (lastInPile < 0) at = rest.length;
  }
  rest.splice(at, 0, ...movingPins);
  board.pins = rest;
  return list;
}

export function moveCardsBetweenPiles(boards, boardId, source, target, cards, beforeCard) {
  const piles = boards.find(item => item.id === boardId)?.piles;
  if (source === target || !piles?.some(pile => pile.id === source) || !piles.some(pile => pile.id === target)) return boards;
  const placed = placeCards(boards, boardId, target, cards, beforeCard);
  return changeStackMembership(placed, boardId, source, [], cards);
}

/**
 * Where a card is used: each manuscript chapter or section whose research holds it (a reference; the card file
 * stays where it is). [{ manuscript: 'Manuscripts/Book.md', title: 'Book', section: 'Chapter Two' }], in board order.
 */
export function manuscriptUses(boards, card) {
  if (!card?.id) return [];
  const uses = [];
  for (const board of boards ?? []) {
    if (typeof board?.manuscript !== 'string' || !Array.isArray(board.pins)) continue;
    const title = board.manuscript.split('/').pop().replace(/\.md$/i, '');
    for (const pile of board.piles ?? []) {
      if (!pileCards([board], board.id, pile.id, [card]).length) continue;
      uses.push({ manuscript: board.manuscript, title, section: pile.sectionTitle ?? null });
    }
  }
  return uses;
}
