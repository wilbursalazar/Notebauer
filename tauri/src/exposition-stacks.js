// Exposition section stacks, ported from Swift's ManuscriptBoards and ManuscriptOutline.moving
// (Sources/Core/ManuscriptStacks.swift). A manuscript has one freeform board in .kaster-boards.json
// ("Exposition · Title", manuscript: its path) with one pile per section, titled by the section's
// key; cards dropped on a section join its pile. Kept free of React for node:test.

import { PinPaths } from './pin-keys.js';
import { manuscriptOutline } from './app-layout.js';

const uuid = () => crypto.randomUUID().toUpperCase();
const cardPath = id => id.replace(/\.md$/i, '');

/**
 * The manuscript's board (made the first time) with one pile per section, in outline order.
 * Piles follow headings by title; a renamed heading keeps its pile (an unmatched pile in the same
 * place takes it). Piles whose heading is gone stay if they hold cards; empty ones are removed.
 */
export function syncManuscriptBoard(boards, path, title, sections, makeId = uuid) {
  const list = structuredClone(boards ?? []);
  let board = list.find(item => item.manuscript === path);
  if (!board) {
    board = { id: makeId(), name: `Exposition · ${title}`, pins: [], piles: [], freeform: true, snap: false, groups: [], links: [], manuscript: path };
    list.push(board);
  }
  board.piles ??= [];
  board.pins ??= [];
  const members = id => board.pins.filter(pin => pin.pileID === id);
  const matched = new Map();
  const used = new Set();
  for (const section of sections) {
    const pile = board.piles.find(item => !used.has(item.id) && item.title === section.key);
    if (pile) { matched.set(section.key, pile.id); used.add(pile.id); }
  }
  const unmatched = board.piles.map((pile, offset) => ({ pile, offset })).filter(entry => !used.has(entry.pile.id));
  for (const section of sections) {
    if (matched.has(section.key)) continue;
    const entry = unmatched.find(item => !used.has(item.pile.id) && item.offset === section.index);
    if (entry) { entry.pile.title = section.key; matched.set(section.key, entry.pile.id); used.add(entry.pile.id); }
  }
  for (const section of sections) {
    if (matched.has(section.key)) continue;
    const index = board.piles.length;
    const pile = { id: makeId(), title: section.key, position: [20 + (index % 4) * 360, 20 + Math.floor(index / 4) * 360], layer: 0 };
    board.piles.push(pile);
    matched.set(section.key, pile.id);
  }
  const live = new Set(matched.values());
  board.piles = board.piles.filter(pile => live.has(pile.id) || members(pile.id).length);
  const order = new Map(sections.filter(section => matched.has(section.key)).map(section => [matched.get(section.key), section.index]));
  board.piles = board.piles.map((pile, offset) => ({ pile, offset }))
    .sort((a, b) => (order.get(a.pile.id) ?? Infinity) - (order.get(b.pile.id) ?? Infinity) || a.offset - b.offset)
    .map(entry => entry.pile);
  board.name = `Exposition · ${title}`;
  return { boards: list, boardId: board.id, piles: Object.fromEntries(matched) };
}

/** Cards join a pile once each, at its end (Swift's ManuscriptBoards.attach). */
export function attachCards(boards, boardId, pileId, cards) {
  const list = structuredClone(boards);
  const board = list.find(item => item.id === boardId);
  const pile = board?.piles?.find(item => item.id === pileId);
  if (!pile) return { boards: list, added: 0 };
  let added = 0;
  for (const card of cards) {
    const path = cardPath(card.id);
    if (board.pins.some(pin => pin.pileID === pileId && pin.path === path)) continue;
    const layer = [...board.pins, ...board.piles].reduce((top, entry) => Math.max(top, entry.layer ?? 0), 0) + 1;
    const pin = { id: uuid(), path, position: [...(pile.position ?? [0, 0])], pileID: pileId, layer };
    if (card.uid) pin.uid = card.uid;
    board.pins.push(pin);
    added++;
  }
  return { boards: list, added };
}

/** A card leaves a pile (its pin goes; the card file is untouched). */
export function detachCard(boards, boardId, pileId, id) {
  const list = structuredClone(boards);
  const board = list.find(item => item.id === boardId);
  if (board) board.pins = board.pins.filter(pin => !(pin.pileID === pileId && pin.path === cardPath(id)));
  return list;
}

/** A pile's cards in its order, found by uid, then by path (NFC-insensitive). */
export function pileCards(boards, boardId, pileId, cards) {
  const board = (boards ?? []).find(item => item.id === boardId);
  if (!board || !pileId) return [];
  const byUid = new Map(cards.filter(card => card.uid).map(card => [card.uid, card]));
  const byPath = new PinPaths(cards.map(card => [cardPath(card.id), card]));
  const seen = new Set();
  return board.pins.filter(pin => pin.pileID === pileId)
    .map(pin => (pin.uid && byUid.get(pin.uid)) || byPath.get(pin.path))
    .filter(card => card && !seen.has(card.id) && seen.add(card.id));
}

/**
 * The text with a section (and what's under it) moved just before another section (null = to the
 * end). Null when nothing would change or the target is inside the moved section (Swift's moving).
 */
export function moveSection(text, key, beforeKey) {
  const sections = manuscriptOutline(text);
  const moved = sections.find(section => section.key === key);
  if (!moved || beforeKey === key) return null;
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
  return result === text ? null : result;
}

/**
 * Swift's place(_:before:in:): puts cards just before `beforeId` in the pile (null = at the end),
 * adding any that are not in it yet. The stack's order is the pins' order on the board.
 */
export function placeCards(boards, boardId, pileId, cards, beforeId) {
  const { boards: list } = attachCards(boards, boardId, pileId, cards);
  const board = list.find(item => item.id === boardId);
  if (!board) return list;
  const moving = new Set(cards.map(card => cardPath(card.id)));
  const target = beforeId == null ? null : cardPath(beforeId);
  if (target != null && moving.has(target)) return list;
  const movingPins = cards.map(card => board.pins.find(pin => pin.pileID === pileId && pin.path === cardPath(card.id))).filter(Boolean);
  const rest = board.pins.filter(pin => !movingPins.includes(pin));
  let at = target == null ? -1 : rest.findIndex(pin => pin.pileID === pileId && pin.path === target);
  if (at < 0) {
    const lastInPile = rest.map(pin => pin.pileID === pileId).lastIndexOf(true);
    at = lastInPile + 1;
    if (lastInPile < 0) at = rest.length;
  }
  rest.splice(at, 0, ...movingPins);
  board.pins = rest;
  return list;
}
