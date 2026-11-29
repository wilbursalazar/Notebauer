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

// ---- Title-bar dragging (Tauri's drag.js rule, for the macOS native drag command) ----

const CLICKABLE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY']);
const INTERACTIVE_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'switch', 'option']);
const clickable = node => CLICKABLE_TAGS.has(node.tagName)
  || (node.hasAttribute?.('contenteditable') && node.getAttribute('contenteditable') !== 'false')
  || (node.hasAttribute?.('tabindex') && node.getAttribute('tabindex') !== '-1')
  || INTERACTIVE_ROLES.has(node.getAttribute?.('role'));

/**
 * Whether a press on `path` (the target, then its ancestors) should drag the window: the first
 * element marked data-tauri-drag-region="deep" is reached before any button, link, field or menu.
 * Non-HTML nodes (SVG icons) are skipped, as in Tauri's drag.js.
 */
export function isTitleDragTarget(path) {
  for (const node of path) {
    if (!node || typeof node.getAttribute !== 'function' || !node.tagName || node.namespaceURI === 'http://www.w3.org/2000/svg') continue;
    const region = node.getAttribute('data-tauri-drag-region');
    if (clickable(node) && region === null) return false;
    if (region === null) continue;
    return region === 'deep' || ((region === '' || region === 'true') && node === path[0]);
  }
  return false;
}
