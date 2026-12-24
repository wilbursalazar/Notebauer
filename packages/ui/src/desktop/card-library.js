// Card library list logic, kept free of React so it can be tested with node:test.
import { mapCardResolver } from './map-zettel.js';
// Behaviour follows Swift's CardSidebar (Sources/App/CardSidebar.swift).

/** Swift's menu order. Manual reads each card's saved `order:` field. */
export const SORTS = [
  ['manual', 'Manual'],
  ['modified', 'Date Modified'],
  ['id', 'Card ID'],
  ['title', 'Title'],
  ['theme', 'Theme'],
];
export const DEFAULT_SORT = 'modified';
export const validSort = value => SORTS.some(([key]) => key === value) ? value : DEFAULT_SORT;

// Swift compares with localizedStandardCompare: Finder order, numbers by value, case ignored.
const standard = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const exact = new Intl.Collator(undefined, { numeric: true });
const compare = (a, b) => standard.compare(a, b) || exact.compare(a, b);
/**
 * Swift's Card ID key. The "~" collates before digits in localizedStandardCompare (and Intl.Collator),
 * so cards without an ID come first, by title; this matches the Swift app's actual order.
 */
export const idKey = entry => entry.number ?? `~${entry.title}`;

/** A sorted copy. Ties fall back to the path so the order never jumps between renders. */
export function sortCards(entries, sort) {
  const list = [...entries];
  const byPath = (a, b) => exact.compare(a.id, b.id);
  switch (validSort(sort)) {
    case 'manual':
      // Swift's sortedByOrder: cards with `order:` first, by value; the rest by Card ID.
      return list.sort((a, b) => {
        const x = Number.isFinite(a.order) ? a.order : null, y = Number.isFinite(b.order) ? b.order : null;
        if (x != null && y != null && x !== y) return x - y;
        if (x != null && y == null) return -1;
        if (x == null && y != null) return 1;
        return compare(idKey(a), idKey(b)) || byPath(a, b);
      });
    case 'modified':
      return list.sort((a, b) => (b.modified_at ?? -Infinity) - (a.modified_at ?? -Infinity) || byPath(a, b));
    case 'id':
      return list.sort((a, b) => compare(idKey(a), idKey(b)) || byPath(a, b));
    case 'title':
      return list.sort((a, b) => compare(a.title, b.title) || byPath(a, b));
    case 'theme': {
      const theme = card => (card.tags?.[0] ?? card.theme ?? '').normalize('NFC').toLowerCase();
      const names = new Map(list.map(card => [card.id, theme(card)]));
      return list.sort((a, b) => {
        const first = names.get(a.id);
        const second = names.get(b.id);
        return Number(!first) - Number(!second) || standard.compare(first, second) ||
          compare(a.title, b.title) || byPath(a, b);
      });
    }
  }
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Swift's NotebauerDates.relative: Today, Yesterday, "Nov 3", or "Nov 3, 2024" in other years. */
export function relativeDate(ms, now = new Date(), locale = undefined) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const date = new Date(ms);
  if (sameDay(date, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yesterday';
  const options = { month: 'short', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(locale, options).format(date);
}

/** The row's detail line: card ID and date, joined as Swift does. */
export function rowMeta(entry, now = new Date(), locale = undefined) {
  const date = relativeDate(entry.modified_at, now, locale);
  const id = entry.number ?? '';
  if (!id) return date;
  return date ? `${id} · ${date}` : id;
}

/** Mirrors the direct-child counts in Swift's manuscript folder rows. */
export function manuscriptFolderDetails(paths, folders, manuscripts) {
  const totals = new Map(paths.map(path => [path, { manuscripts: 0, folders: 0 }]));
  function count(path, kind) {
    const separator = path.lastIndexOf('/');
    if (separator < 0) return;
    const parent = totals.get(path.slice(0, separator));
    if (parent) parent[kind]++;
  }
  for (const folder of folders) count(folder, 'folders');
  for (const { id } of manuscripts) count(id, 'manuscripts');
  const label = (value, name) => `${value} ${name}${value === 1 ? '' : 's'}`;
  return new Map([...totals].map(([path, { manuscripts, folders }]) => [path, [
    manuscripts || !folders ? label(manuscripts, 'exposition') : null,
    folders ? label(folders, 'folder') : null,
  ].filter(Boolean).join(' · ')]));
}

const TYPES = { research: 'research', zettel: 'zettel', quick: 'quick', bibliography: 'bibliography' };
/** The card type from its top-level folder (Swift's cardType), or 'manuscript'. */
export function cardKind(entry) {
  if (entry.kind) return entry.kind;
  if (entry.manuscript) return 'manuscript';
  const slash = entry.id.indexOf('/');
  if (slash < 0) return null;
  return TYPES[entry.id.slice(0, slash).toLowerCase()] ?? null;
}

/** The next row for a navigation key, or null when the key does not move. */
export function nextIndex(key, index, count, page = 10) {
  if (!count) return null;
  const last = count - 1;
  const from = index < 0 ? -1 : Math.min(index, last);
  switch (key) {
    case 'ArrowDown': return from < 0 ? 0 : Math.min(from + 1, last);
    case 'ArrowUp': return from < 0 ? last : Math.max(from - 1, 0);
    case 'Home': return 0;
    case 'End': return last;
    case 'PageDown': return from < 0 ? Math.min(page - 1, last) : Math.min(from + page, last);
    case 'PageUp': return from < 0 ? 0 : Math.max(from - page, 0);
    default: return null;
  }
}

// ---- Choosing several cards for printing (Swift: ⌘-click and Shift-click in NativeNoteList) ----

/**
 * The cards chosen after a ⌘-click (toggle) or Shift-click (adds the range from the anchor). The open card
 * counts as already chosen, as the table's selection does in Swift. Ids not in the list are dropped.
 */
export function pickCards(picked, entries, index, { toggle = false, range = false, anchor = null, current = null } = {}) {
  const listed = new Set(entries.map(entry => entry.id));
  const start = [...picked].filter(id => listed.has(id));
  if (!start.length && current && listed.has(current)) start.push(current);
  const id = entries[index]?.id;
  if (id == null) return new Set(start);
  if (range) {
    const from = anchor ?? entries.findIndex(entry => entry.id === current);
    const origin = from < 0 ? index : from;
    const [low, high] = origin < index ? [origin, index] : [index, origin];
    const span = entries.slice(low, high + 1).map(entry => entry.id);
    // AppKit tables extend the existing selection with the range (Shift-click), keeping earlier ⌘-clicks.
    return new Set([...start, ...span]);
  }
  const next = new Set(start);
  if (toggle && next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** The chosen cards in list order, for printing. */
export const pickedInOrder = (picked, entries) => entries.filter(entry => picked.has(entry.id));

// ---- Smart lists: Recent, Favorites, Unprinted (Swift's library rail) ----

export const SMART_LISTS = [
  { key: 'all', title: 'Unfiled', icon: 'unfiled', empty: 'No unfiled cards. Browse folders or search the entire vault.' },
  { key: 'recent', title: 'Recent', icon: 'clock', empty: 'Cards you open appear here.' },
  { key: 'favorites', title: 'Favorites', icon: 'star', empty: 'Right-click a card and choose Add to Favorites.' },
  { key: 'unprinted', title: 'Unprinted', icon: 'printer', empty: 'Every card has been printed since it last changed.' },
  { key: 'inbox', title: 'Inbox', icon: 'inbox', empty: 'Nothing waiting: every card is linked, tagged or on a board.' },
];

/**
 * The Inbox (universal 1.0.19): cards captured but not yet worked in — no tags, no link to or from another card
 * (a quote's link to its source doesn't count), and on no board or stack. Sources themselves are left out.
 */
export function inboxCards(cards, { connected = new Set(), boards = [] } = {}) {
  const pinnedUids = new Set();
  const pinnedPaths = new Set();
  for (const board of boards) for (const pin of board.pins ?? []) {
    if (pin.uid) pinnedUids.add(pin.uid);
    if (typeof pin.path === 'string') pinnedPaths.add(pin.path.normalize('NFC').replace(/\.md$/i, '').toLowerCase());
  }
  return cards.filter(card => !card.manuscript && !card.external && card.kind !== 'bibliography'
    && !/^Bibliography\//i.test(card.id) && !card.tags?.length && !connected.has(card.id)
    && !(card.uid && pinnedUids.has(card.uid)) && !pinnedPaths.has(card.id.normalize('NFC').replace(/\.md$/i, '').toLowerCase()));
}
export const smartListInfo = (key, boards = []) => isStackKey(key) ? stackInfo(boards, key) : SMART_LISTS.find(list => list.key === key) ?? null;

/** Swift's NotebauerPathList.pushRecent: newest first, no repeats, at most 30. */
export function pushRecent(list, id, limit = 30) {
  return [id, ...list.filter(item => item !== id)].slice(0, limit);
}

/** Swift's NotebauerPathList.toggle: add at the end, or remove. */
export function toggleListed(list, id) {
  return list.includes(id) ? list.filter(item => item !== id) : [...list, id];
}

/**
 * Root manuscripts are visible in Unfiled. Other smart lists contain only cards.
 * Recent keeps opening order and is never re-sorted (`sorted: false`); the others follow the sort.
 */
export function smartListCards(key, cards, { recents = [], favorites = [], lastPrint = 0, boards = [], connected = new Set() } = {}) {
  if (isStackKey(key)) return { entries: stackCards(boards, key, cards), sorted: false };
  // Flashcards of their own live in Flashcards only, so they never mix with the notes.
  cards = cards.filter(card => !card.flashcard);
  const library = cards.filter(card => !card.manuscript);
  switch (key) {
    case 'all':
      // New cards are stored in type folders automatically. Only user filing removes them here.
      return { entries: cards.filter(({ id, external, manuscript }) => external || !id.includes('/') || !manuscript &&
        /^(Quick|Research|Zettel|Bibliography)\/[^/]+$/i.test(id)), sorted: true };
    case 'recent': {
      const byId = new Map(library.map(card => [card.id, card]));
      return { entries: recents.map(id => byId.get(id)).filter(Boolean), sorted: false };
    }
    case 'favorites': {
      const chosen = new Set(favorites);
      return { entries: library.filter(card => chosen.has(card.id)), sorted: true };
    }
    case 'inbox':
      return { entries: inboxCards(library, { connected, boards }), sorted: true };
    case 'unprinted':
      return { entries: library.filter(card => (card.modified_at ?? 0) > lastPrint), sorted: true };
    default:
      return { entries: library, sorted: true };
  }
}

/** Every list's count for the Library section, in one pass of the caller's data. */
export function smartCounts(cards, options = {}) {
  return Object.fromEntries(SMART_LISTS.map(list => [list.key, smartListCards(list.key, cards, options).entries.length]));
}

// ---- Sidebar width (Swift: 180–460 pt, 238 by default) ----
export const clampWidth = value => Math.min(460, Math.max(180, Number.isFinite(value) ? value : 238));

// ---- Folder tree ----

const folderOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const isExposition = path => /^Manuscripts(?:\/|$)/i.test(path);
export const manuscriptName = id => id.split('/').at(-1).replace(/\.md$/i, '');

const withParents = path => path.split('/').map((_part, index, parts) => parts.slice(0, index + 1).join('/'));
const KEPT_FOLDERS = /^(Quick|Research|Zettel|Bibliography|Exposition|Manuscripts|Attachments|Workspaces)$/i;

/**
 * The folders to browse notes in: ones that only hold flashcards are decks, and live in Flashcards (Wilbur, 24 Dec).
 * A folder with a note or a PDF of its own anywhere inside stays. `decks` names empty decks, `media` the vault's PDFs.
 */
export function noteFolders(folders, cards, { decks = [], media = [] } = {}) {
  const notes = new Set(), study = new Set();
  const add = (set, id) => { const at = id.lastIndexOf('/'); if (at > 0) for (const path of withParents(id.slice(0, at))) set.add(path); };
  for (const card of cards) add(card.flashcard ? study : notes, card.id);
  for (const path of media) add(notes, path);
  for (const deck of decks) add(study, `${deck}/`);
  if (!study.size) return folders;
  const hidden = new Set(folders.filter(path => study.has(path) && !notes.has(path) && !KEPT_FOLDERS.test(path)));
  return hidden.size ? folders.filter(path => !withParents(path).some(part => hidden.has(part))) : folders;
}

/** The Attachments folder is what the paperclip shows, so the folder list leaves it out, unless a note is kept in it. */
export function withoutAttachments(folders, cards) {
  const inside = path => /^Attachments(\/|$)/i.test(path);
  const kept = cards.some(card => inside(card.id));
  return kept || !folders.some(inside) ? folders : folders.filter(path => !inside(path));
}

/**
 * Children by parent path ('' is the vault root), sorted like Swift's sortedFolders.
 * Exposition stays in its own workspace, and an empty Workspaces folder is hidden.
 */
export function folderGroups(folders, cards = []) {
  const hasWorkspaceContent = folders.some(path => path.startsWith('Workspaces/') && !isExposition(path)) ||
    cards.some(card => !card.manuscript && card.id.startsWith('Workspaces/'));
  const groups = new Map();
  for (const path of folders) {
    if (isExposition(path) || (path === 'Workspaces' && !hasWorkspaceContent)) continue;
    const slash = path.lastIndexOf('/');
    const parent = slash < 0 ? '' : path.slice(0, slash);
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push({ path, name: path.slice(slash + 1) });
  }
  for (const list of groups.values()) list.sort((a, b) => folderOrder.compare(a.path, b.path) || a.path.localeCompare(b.path));
  return groups;
}

/**
 * The rows on screen, in order, for keyboard movement through the tree. A folder's board stacks
 * (Swift's BoardStacks.byFolder) come first among its children, then its folders.
 */
export function visibleFolders(groups, expanded, parent = '', depth = 0, out = [], stacks = null) {
  for (const stack of stacks?.get(parent) ?? []) {
    out.push({ path: ':' + stack.key, name: stack.title, depth, parent, children: false, open: false,
      smart: stack.key, icon: 'stack', count: stack.count });
  }
  for (const entry of groups.get(parent) ?? []) {
    const children = groups.has(entry.path) || Boolean(stacks?.get(entry.path)?.length);
    out.push({ ...entry, depth, parent, children, open: children && expanded.has(entry.path) });
    if (children && expanded.has(entry.path)) visibleFolders(groups, expanded, entry.path, depth + 1, out, stacks);
  }
  return out;
}

// ---- Board stacks in the folder tree (Swift: BoardStacks.byFolder and the .stack selection) ----

export const stackKey = (board, pile) => `stack:${board}:${pile}`;
export const isStackKey = key => typeof key === 'string' && key.startsWith('stack:');
const pinsOf = (board, pile) => (board.pins ?? []).filter(pin => pin.pileID === pile);

/**
 * A folder's stacks: piles on its folder board, or on a manuscript's board (listed in the
 * manuscript's folder, titled "Manuscript · Stack"). Boards with neither are not listed.
 */
export function stacksByFolder(boards = [], cards) {
  let resolve;
  const result = new Map();
  for (const board of boards) {
    let folder;
    if (typeof board.sourceFolder === 'string') folder = board.sourceFolder;
    else if (typeof board.manuscript === 'string') folder = board.manuscript.includes('/') ? board.manuscript.slice(0, board.manuscript.lastIndexOf('/')) : '';
    else continue;
    const prefix = typeof board.manuscript === 'string' ? board.manuscript.split('/').at(-1).replace(/\.[^.]*$/, '') + ' · ' : '';
    for (const pile of board.piles ?? []) {
      if (!result.has(folder)) result.set(folder, []);
      const pins = pinsOf(board, pile.id);
      const count = cards && pins.length ? resolvedStack(pins, resolve ??= mapCardResolver(cards)).length : pins.length;
      result.get(folder).push({ key: stackKey(board.id, pile.id), board: board.id, pile: pile.id,
        title: prefix + (pile.title ?? ''), count, manuscript: board.manuscript ?? null });
    }
  }
  return result;
}

/** A stack's cards in its own order (Swift ignores the sort for stacks). Pins find cards by uid, then path. */
export function stackCards(boards = [], key, cards = []) {
  const [, boardId, pileId] = key.split(':');
  const board = boards.find(item => item.id === boardId);
  if (!board) return [];
  return resolvedStack(pinsOf(board, pileId), mapCardResolver(cards));
}

function resolvedStack(pins, resolve) {
  const seen = new Set();
  return pins.map(resolve)
    .filter(card => card && !seen.has(card.id) && seen.add(card.id));
}

export function stackInfo(boards = [], key) {
  const [, boardId, pileId] = key.split(':');
  const board = boards.find(item => item.id === boardId);
  const pile = board?.piles?.find(item => item.id === pileId);
  if (!pile) return null;
  const prefix = typeof board.manuscript === 'string' ? board.manuscript.split('/').at(-1).replace(/\.[^.]*$/, '') + ' · ' : '';
  return { key, title: prefix + pile.title, icon: 'stack', empty: 'This stack is empty. Add cards to it on its board.' };
}

/** Every ancestor of a folder, so it can be revealed in the tree. */
export function ancestors(path) {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
}
