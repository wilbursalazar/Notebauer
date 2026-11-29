// Layout data for Swift's window chrome (CardSidebar.iconRail, NotebauerChrome, ContentView+CardTypes),
// kept free of React for node:test. Not wired into main.jsx yet; see CARD-LIBRARY-HANDOFF.md.

/** Swift's railNodes, in order. Media, Index and Bibliography appear only when available. */
export function railItems({ counts = {}, media = true, index = false, bibliography = false } = {}) {
  return [
    { key: 'all', title: 'All Cards', icon: 'cards', count: counts.all },
    { key: 'recent', title: 'Recent', icon: 'clock', count: counts.recent },
    { key: 'favorites', title: 'Favorites', icon: 'star', count: counts.favorites },
    { key: 'unprinted', title: 'Unprinted', icon: 'printer', count: counts.unprinted },
    ...(media ? [{ key: 'media', title: 'Media', icon: 'media', count: counts.media }] : []),
    { key: 'search', title: 'Search', icon: 'search', detail: '⌥⌘F', action: true },
    { key: 'boards', title: 'Boards', icon: 'boards', action: true },
    ...(index ? [{ key: 'index', title: 'Index', icon: 'index', action: true }] : []),
    ...(bibliography ? [{ key: 'bibliography', title: 'Bibliography', icon: 'bibliography', action: true }] : []),
  ];
}

/** Swift's rail tooltip: "Recent (3)", "Search  ⌥⌘F". */
export const railHelp = item => item.title + (item.count != null ? ` (${item.count})` : '') + (item.detail ? `  ${item.detail}` : '');

/** Swift's card types in the ribbon, in order; Exposition follows after a divider. */
export const CARD_TYPES = [
  { key: 'research', title: 'Research', icon: 'research', summary: 'a source, its quotations and your response' },
  { key: 'zettel', title: 'Zettel', icon: 'zettel', summary: 'one idea with its place in the sequence' },
  { key: 'quick', title: 'Quick', icon: 'quick', summary: 'a quick note to file later' },
];

const CARD_ID = /^card_id:/m;
const HEADER = /^(?:﻿)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** Swift's NotebauerText.wordCount: words with a letter or digit; front matter skipped when the card has an ID. */
export function wordCount(text = '') {
  let body = text;
  const header = HEADER.exec(text);
  if (header && CARD_ID.test(header[0])) body = text.slice(header[0].length);
  return body.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
}

/** "1 word", "23 words", "— words" while unknown (Swift's WritingWordCount). */
export const wordLabel = count => count == null ? '— words' : `${count} ${count === 1 ? 'word' : 'words'}`;

// ---- Title bar (Swift: Cardify.cardWorkspace's top row and ContentView+Chrome.cycleSidebars) ----

/** One button, three steps: Library and card list → card list only → just the writing → both again. */
export function nextSidebars({ library, list }) {
  if (library && list) return { library: false, list: true };
  if (list) return { library: false, list: false };
  return { library: true, list: true };
}

export function sidebarButton({ library, list }) {
  if (library && list) return { icon: 'sidebarLeft', help: 'Hide the Library (keep the card list)' };
  if (list) return { icon: 'sidebarSquares', help: 'Hide the card list too (just the writing)' };
  return { icon: library ? 'sidebarLeft' : 'rectangle', help: 'Show the Library and the card list' };
}

/** Swift's WorkspaceArrangement icons: the Preview's side is shaded. */
export const ARRANGEMENT_ICONS = { 'editor-left': 'previewRight', 'preview-left': 'previewLeft', 'editor-above': 'previewBelow' };

// ---- Search on demand (Swift's CardSidebar `searching`) ----

/**
 * What the library shows for search. Card search exists only among cards (not Media, which has
 * its own "Find a PDF" field, nor Exposition): there `searching` or a typed query make the header
 * read Search and hide the folders; an empty query waits ("Type to search every card.").
 */
export function searchView({ media = false, writing = false, searching = false, query = '' } = {}) {
  const typed = query.trim() !== '';
  const cardSearch = !media && !writing && (searching || typed);
  return { cardSearch, field: media || cardSearch, waiting: cardSearch && !typed, typed };
}

/** Leaving card search (for Media, Exposition, a folder or a list) ends it and clears the query. */
export const LEAVE_SEARCH = Object.freeze({ searching: false, query: '' });

// ---- Title-bar drag region (macOS native event monitor; see window_drag_macos.m) ----

const round = value => Math.round(value * 100) / 100;
const box = rect => ({ x: round(rect.left), y: round(rect.top), width: round(rect.right - rect.left), height: round(rect.bottom - rect.top) });

/**
 * The region the native side drags from: the bar right of `inset` (the window's own buttons sit
 * in the inset), minus every control. Rects are DOMRect-like, in page coordinates.
 */
export function titleDragRegion(bar, inset, controls = []) {
  const left = Math.min(bar.right, bar.left + inset);
  return {
    bar: box({ left, top: bar.top, right: bar.right, bottom: bar.bottom }),
    controls: controls.filter(rect => rect.right > left && rect.left < bar.right && rect.bottom > bar.top && rect.top < bar.bottom
      && rect.right > rect.left && rect.bottom > rect.top).map(box),
  };
}

/** The native hit test, mirrored for tests: inside the bar and outside every control. */
export function inTitleDragRegion(region, x, y) {
  const inside = rect => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
  return inside(region.bar) && !region.controls.some(inside);
}

// ---- Settings (Swift's WorkflowSettings: the core options) ----

export const APPEARANCES = [['system', 'System'], ['pencil', 'Pencil'], ['fog', 'Fog'], ['midnight', 'Midnight'], ['inkwell', 'Inkwell'], ['harbor', 'Harbor']];
export const EDITOR_SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['extra-large', 'Extra Large']];
// Swift: "New card type (⌘N)": Last used, or a type. "Ask" keeps the type dialog.
export const NEW_CARD_TYPES = [['last', 'Last used'], ['ask', 'Ask each time'], ['research', 'Research'], ['zettel', 'Zettel'], ['quick', 'Quick']];
const valid = (options, value, fallback) => options.some(([key]) => key === value) ? value : fallback;

/** The stored preferences, with Swift's defaults. `storage` is localStorage-like. */
export function readPreferences(storage) {
  const read = key => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
  return {
    appearance: valid(APPEARANCES, read('appearance'), 'system'),
    editorSize: valid(EDITOR_SIZES, read('editorSize'), 'medium'),
    newCardType: valid(NEW_CARD_TYPES, read('new-card-type'), 'last'),
    // Swift's kasterLastMode starts as Zettel, so "Last used" never asks; "Ask each time" does.
    lastCardType: valid(CARD_TYPES.map(type => [type.key]), read('last-card-type'), 'zettel'),
  };
}

/** What ⌘N / New Card does: a draft of this type, or null to ask with the type dialog. */
export function newCardKind({ newCardType, lastCardType }) {
  if (newCardType === 'ask') return null;
  if (newCardType === 'last') return lastCardType ?? null;
  return newCardType;
}

// ---- Exposition outline (Swift's ManuscriptOutline.sections) ----

/** A heading as words: link labels kept, brackets dropped, spaces collapsed. */
export function plainTitle(raw) {
  return raw.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replaceAll('[[', '').replaceAll(']]', '').replace(/\s+/g, ' ').trim();
}

/**
 * The manuscript's #, ## and ### headings outside code and the metadata block, with their
 * 1-based line numbers. A repeated title gets " (2)", " (3)" in its key, as in Swift.
 */
export function manuscriptOutline(text = '') {
  if (!text.includes('#')) return [];
  const lines = text.split('\n');
  let start = 0;
  if (/^(?:﻿)?---[ \t]*\r?$/.test(lines[0] ?? '')) {
    const end = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)[ \t]*\r?$/.test(line));
    if (end > 0) start = end + 1;
  }
  const sections = [];
  const seen = new Map();
  let fence = null;
  for (let index = start; index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '');
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,3})[ \t]+(.+?)[ \t#]*$/.exec(line);
    if (!heading) continue;
    const title = plainTitle(heading[2].replace(/`[^`]*`/g, match => match));
    if (!title) continue;
    const count = (seen.get(title) ?? 0) + 1;
    seen.set(title, count);
    sections.push({ title, level: heading[1].length, line: index + 1, index: sections.length, key: count === 1 ? title : `${title} (${count})` });
  }
  return sections;
}

/** The section a line belongs to: the last heading at or before it (null before the first). */
export function sectionAtLine(sections, line) {
  let found = null;
  for (const section of sections) {
    if (section.line > line) break;
    found = section;
  }
  return found;
}
