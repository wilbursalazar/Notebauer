// Layout data for Swift's window chrome (CardSidebar.iconRail, NotebauerChrome, ContentView+CardTypes),
// kept free of React for node:test.
import { accentColor, readThemePacks, resolveAppearance } from './appearance.js';
import { withPlainMath } from '@notebauer/core/text.ts';
export { accentColor };

/** Swift's railNodes, in order. Media, Index and Bibliography appear only when available. */
export function railItems({ counts = {}, media = true, index = false, bibliography = false, debate = false, flashcards = false, flashcardsDue = 0, inbox = false } = {}) {
  return [
    { key: 'all', title: 'Unfiled', icon: 'unfiled', count: counts.all },
    { key: 'recent', title: 'Recent', icon: 'clock', count: counts.recent },
    { key: 'favorites', title: 'Favorites', icon: 'star', count: counts.favorites },
    { key: 'unprinted', title: 'Unprinted', icon: 'printer', count: counts.unprinted },
    ...(inbox ? [{ key: 'inbox', title: 'Inbox', icon: 'inbox', count: counts.inbox }] : []),
    ...(media ? [{ key: 'media', title: 'Attachments', icon: 'media', count: counts.media }] : []),
    { key: 'search', title: 'Search', icon: 'search', detail: '⌥⌘F', action: true },
    { key: 'boards', title: 'Maps', icon: 'mindmap', action: true },
    ...(debate ? [{ key: 'debate', title: 'Debate', icon: 'debate', action: true }] : []),
    ...(flashcards ? [{ key: 'flashcards', title: 'Flashcards', icon: 'flashcards', action: true, ...(flashcardsDue ? { count: flashcardsDue } : {}) }] : []),
    ...(index ? [{ key: 'index', title: 'Index', icon: 'index', action: true }] : []),
    ...(bibliography ? [{ key: 'bibliography', title: 'Source Library', icon: 'bibliography', action: true }] : []),
  ];
}

/**
 * Which rail icons show, in order. Search (in the title bar), Refresh (the vault is watched), Settings
 * (app menu), Unprinted and Bibliography are off unless the person adds them (right-click the icons).
 */
// Four by default (Wilbur: too many icons); Recent and Boards are a right-click away.
export const RAIL_DEFAULT = ['all', 'favorites', 'boards', 'media', 'index'];
export function railLayout(stored, available) {
  const keys = Array.isArray(stored) ? stored.filter(key => typeof key === 'string') : RAIL_DEFAULT;
  const shown = keys.filter((key, index) => available.includes(key) && keys.indexOf(key) === index);
  return shown.length ? shown : RAIL_DEFAULT.filter(key => available.includes(key));
}

/** Swift's rail tooltip: "Recent (3)", "Search  ⌥⌘F". */
export const railHelp = item => item.title + (item.count != null ? ` (${item.count})` : '') + (item.detail ? `  ${item.detail}` : '');

/** Swift's card types in the ribbon, in order; Exposition follows after a divider. */
export const CARD_TYPES = [
  { key: 'research', title: 'Research', icon: 'research', summary: 'a source, its quotations and your response' },
  { key: 'zettel', title: 'Zettel', icon: 'zettel', summary: 'one idea with its place in the sequence' },
  { key: 'quick', title: 'Quick', icon: 'quick', summary: 'a quick note to file later' },
];

const addressOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function zettelTreeTarget(cards, entry, direction) {
  const numbered = cards.filter(card => card.number && /^\d{1,6}(?:[/,]\d+)?(?:[a-z]+\d*)*(?:[/,][a-z\d]+)*$/i.test(card.number))
    .sort((left, right) => addressOrder.compare(left.number, right.number));
  const groups = new Map();
  for (const card of numbered) {
    const address = card.number.toLowerCase();
    const group = groups.get(address) ?? [];
    group.push(card);
    groups.set(address, group);
  }
  const parent = card => {
    const id = card.number.toLowerCase();
    for (let end = id.length - 1; end > 0; end--) {
      const candidates = groups.get(id.slice(0, end));
      if (candidates?.length === 1 && (/[\/.,]/.test(id[end]) || /\d/.test(id[end - 1]) !== /\d/.test(id[end]))) return candidates[0];
    }
    return undefined;
  };
  const current = numbered.find(card => card.id === entry.id);
  if (!current) return undefined;
  const ancestor = parent(current);
  if (direction === 'arrowup') return ancestor;
  if (direction === 'arrowdown') return numbered.find(card => parent(card)?.id === current.id);
  const siblings = numbered.filter(card => parent(card)?.id === ancestor?.id);
  return siblings[siblings.indexOf(current) + (direction === 'arrowleft' ? -1 : 1)];
}

const CARD_ID = /^card_id:/m;
const HEADER = /^(?:﻿)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export function draftFields(text = '') {
  const front = HEADER.exec(text)?.[0] ?? '';
  const field = label => new RegExp(`^${label}:[ \\t]*["']?([^\\s"'#]+)`, 'm').exec(front)?.[1];
  return { number: field('card_id'), color: field('color') };
}

/** Swift's NotebauerText.wordCount: words with a letter or digit; front matter skipped when the card has an ID. */
export function wordCount(text = '') {
  let body = text;
  const header = HEADER.exec(text);
  if (header && CARD_ID.test(header[0])) body = text.slice(header[0].length);
  return body.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
}

/** "1 word", "23 words", "— words" while unknown (Swift's WritingWordCount). */
export const wordLabel = count => count == null ? '— words' : `${count} ${count === 1 ? 'word' : 'words'}`;

export function displayCardTitle(title) {
  // A card that opens with a code or Typst block is named for it (```typst → Typst); inline code loses its backticks, math reads as symbols.
  const block = /^(?:```|~~~)\s*(\w*)/.exec(title);
  if (block) return block[1] ? block[1][0].toUpperCase() + block[1].slice(1) : 'Code';
  // A cloze shows its answer, as list previews do (clozes are new in this app; Swift has none).
  const plain = withPlainMath(title).replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, '$1').replace(/(\*\*|__|~~)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/(?<!\x60)\x60([^\x60\s](?:[^\x60]*[^\x60\s])?)\x60(?!\x60)/g, '$1');
  return plainTitle(plain) || title;
}

export function sidebarButton(visible) {
  return visible ? { icon: 'hideLibrary', help: 'Hide Library' }
    : { icon: 'showLibrary', help: 'Show Library' };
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

/** Leaving card search (for Attachments, Exposition, a folder or a list) ends it and clears the query. */
export const LEAVE_SEARCH = Object.freeze({ searching: false, query: '' });

// ---- Settings (Swift's WorkflowSettings: the core options) ----

export const EDITOR_SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['extra-large', 'Extra Large']];
export const INTERFACE_ZOOM = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5];
export const ZOOM_OPTIONS = INTERFACE_ZOOM.map(scale => [scale, `${Math.round(scale * 100)}%`]);
export const EXPOSITION_FONTS = [['sans', 'Clean sans'], ['serif', 'Classic serif']];
export const EXPOSITION_WIDTHS = [['narrow', 'Narrow'], ['medium', 'Medium'], ['wide', 'Wide']];
export const EXPOSITION_SPACING = [['tight', 'Tight'], ['comfortable', 'Comfortable'], ['airy', 'Airy']];
// When the text no longer fits one printed card: say nothing, offer a new card, or stop typing.
export const CARD_OVERFLOW = [['off', 'Off'], ['note', 'Quietly show the card count'], ['warn', 'Offer a new card'], ['stop', 'Stop at the card\u2019s edge']];
export const ZETTEL_ID_STYLES = [['luhmann', 'Luhmann'], ['date', 'DD-MM-YY'], ['minute', 'DD-MM-YY-HHmm']];
// The card list: one line per card (Wilbur, 17 Dec: "minimalist and nicer"), or Swift's title, preview and date.
export const CARD_ROWS = [['line', 'One line'], ['detailed', 'Title, preview and date']];
export const COLOUR_MARKS = [['bar', 'Bar along the top'], ['dot', 'Dot']];
// Research cards: the card's whole text under its title, or the title alone (Wilbur, 17 Dec: "minimalist, full info from card. optional").
export const RESEARCH_CARDS = [['full', 'Title and full text'], ['title', 'Title only']];

export function zettelTimestamp(style, at = new Date()) {
  if (style !== 'date' && style !== 'minute') return null;
  const two = value => String(value).padStart(2, '0');
  const date = [two(at.getDate()), two(at.getMonth() + 1), two(at.getFullYear() % 100)].join('-');
  return style === 'date' ? date : `${date}-${two(at.getHours())}${two(at.getMinutes())}`;
}

export function stepZoom(scale, direction) {
  const index = INTERFACE_ZOOM.indexOf(scale);
  return INTERFACE_ZOOM[Math.min(INTERFACE_ZOOM.length - 1, Math.max(0, index + direction))];
}

export function changeStoredZoom(storage, key, shortcut) {
  const preferences = interfacePreferences(storage);
  const scale = key === 'interface-zoom' ? preferences.zoom : preferences.expositionTextSize;
  storage.setItem(key, String(shortcut === '0' ? 1 : stepZoom(scale, shortcut === '-' ? -1 : 1)));
  return interfacePreferences(storage);
}

export function interfacePreferences(storage) {
  const scale = Number(storage.getItem('interface-zoom'));
  const textScale = Number(storage.getItem('exposition-text-size'));
  return {
    zoom: INTERFACE_ZOOM.includes(scale) ? scale : 1,
    accent: accentColor(storage.getItem('accent-color')),
    manuscriptOutlineBar: storage.getItem('manuscript-outline-bar') === 'true',
    typewriter: storage.getItem('typewriter-mode') === 'true',
    researchColors: storage.getItem('research-colour-labels') !== 'false',
    researchCards: valid(RESEARCH_CARDS, storage.getItem('research-cards'), 'full'),
    inbox: storage.getItem('show-inbox') !== 'false',
    highlightsButton: storage.getItem('zotero-highlights-button') !== 'false',
    colourMark: valid(COLOUR_MARKS, storage.getItem('colour-mark'), 'bar'),
    cardRows: valid(CARD_ROWS, storage.getItem('card-rows'), 'line'),
    zettelIdStyle: valid(ZETTEL_ID_STYLES, storage.getItem('zettel-id-style'), 'luhmann'),
    cardOverflow: valid(CARD_OVERFLOW, storage.getItem('card-overflow'), 'warn'),
    expositionFont: valid(EXPOSITION_FONTS, storage.getItem('exposition-font'), 'sans'),
    expositionWidth: valid(EXPOSITION_WIDTHS, storage.getItem('exposition-width'), 'medium'),
    expositionSpacing: valid(EXPOSITION_SPACING, storage.getItem('exposition-spacing'), 'comfortable'),
    expositionTextSize: INTERFACE_ZOOM.includes(textScale) ? textScale : 1,
  };
}
// Swift: "New card type (⌘N)": Last used, or a type. "Ask" keeps the type dialog.
export const NEW_CARD_TYPES = [['last', 'Last used'], ['ask', 'Ask each time'], ['research', 'Research'], ['zettel', 'Zettel'], ['quick', 'Quick']];
const valid = (options, value, fallback) => options.some(([key]) => key === value) ? value : fallback;

/** The stored preferences, with Swift's defaults. `storage` is localStorage-like. */
export function readPreferences(storage) {
  const read = key => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
  return {
    appearance: resolveAppearance(read('appearance'), readThemePacks(storage)),
    editorSize: valid(EDITOR_SIZES, read('editorSize'), 'medium'),
    newCardType: valid(NEW_CARD_TYPES, read('new-card-type'), 'last'),
    // Swift's kasterLastMode starts as Zettel, so "Last used" never asks; "Ask each time" does.
    lastCardType: valid(CARD_TYPES.map(type => [type.key]), read('last-card-type'), 'zettel'),
  };
}

/** What ⌘N / New Card does: a draft of this type, or null to ask with the type dialog.
 *  Only use the last-used type when no fixed type or prompt has been requested. */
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
 * The manuscript's Markdown headings outside code and the metadata block, with their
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
  const usedKeys = new Set();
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
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if (!heading) continue;
    const title = plainTitle(heading[2].replace(/<!--nb-(?:target|ref):[\w-]+-->/g, '').replace(/[ \t]+#+[ \t]*$/, '').replace(/(?<!\\)\[\^[^\]\s]+\](?!:)/g, ''));
    if (!title) continue;
    let count = (seen.get(title) ?? 0) + 1;
    let key = count === 1 ? title : `${title} (${count})`;
    while (usedKeys.has(key)) key = `${title} (${++count})`;
    seen.set(title, count);
    usedKeys.add(key);
    sections.push({ title, level: heading[1].length, line: index + 1, index: sections.length, key });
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
