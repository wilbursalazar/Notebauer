// The mobile interface's rules, kept apart from React so they can be tested: which layout a screen
// gets, which cards a list shows and in what order (Swift's PadColumns), and where Back goes.

/** iPad and wide windows get columns; iPhone (and iPad in a narrow Split View) a stack. */
// `shortSide` is the screen's own short side: a phone held sideways is wide, but too low for columns (with the
// keyboard up nothing of the card was left), so it keeps one screen at a time.
export const layoutFor = (width, shortSide = Infinity) => (width >= 700 && shortSide >= 500 ? 'regular' : 'compact');

/** The card's preview sits beside the editor when there's room, else below it (Swift's CardDetailView). */
export const previewPlacement = width => (width >= 700 ? 'beside' : 'below');

const parentOf = id => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The cards a list shows: a folder's own cards (not its subfolders'), or all of them; filtered by the
 * search results when there are any; manuscripts left to Exposition. Sorted by card ID, then title
 * (Swift: `cardID ?? "~" + title`, localizedStandardCompare, which in fact puts the "~" titles, cards
 * without an ID, before the numbered ones; checked by running Swift's comparison).
 */
export function visibleCards(cards, { folder = null, matches = null } = {}) {
  return cards
    .filter(card => !card.manuscript && !card.flashcard && (folder == null || parentOf(card.id) === folder) && (!matches || matches.has(card.id)))
    .sort((a, b) => (matches?.ranked ? matches.get(a.id) - matches.get(b.id) : 0) || collator.compare(a.number ?? `~${a.title}`, b.number ?? `~${b.title}`) || collator.compare(a.id, b.id));
}

/** Folders as the sidebar lists them: sorted, indented by depth, Workspaces left out. */
export function sidebarFolders(folders) {
  return folders.filter(path => path && !/^(workspaces|manuscripts)(\/|$)/i.test(path))
    .sort((a, b) => collator.compare(a, b))
    .map(path => ({ path, name: path.split('/').pop(), depth: path.split('/').length - 1 }));
}

/** The list's title: the folder's name, or All Cards. */
export const listTitle = folder => (folder ? folder.split('/').pop() : 'All Cards');

/** iPhone's stack: Library → Cards → Card. Back from a card goes to its list, from a list to the library. */
export function backFrom(screen) {
  if (screen === 'card') return 'cards';
  if (screen === 'cards') return 'library';
  return null;
}

/** A horizontal drag that starts at the left edge and travels far enough goes back (iOS's edge swipe). */
export function isEdgeSwipe(start, end, width) {
  const dx = end.x - start.x, dy = Math.abs(end.y - start.y);
  return start.x <= 24 && dx >= Math.min(120, width * 0.3) && dy < dx * 0.6;
}

/** A row dragged left past this many points shows its Trash button; released further, trashes. */
export const SWIPE_REVEAL = 72;
export function swipeOutcome(dx, width) {
  if (dx <= -Math.max(220, width * 0.6)) return 'trash';
  if (dx <= -SWIPE_REVEAL / 2) return 'reveal';
  return 'close';
}

/** Changes from the vault (the core's VaultChanges) applied to the cards and folders on screen. */
export function applyChanges(state, change) {
  if (!state || change.session !== state.session) return state;
  let cards = change.full ?? state.cards;
  if (!change.full && (change.updated.length || change.removed.length)) {
    const gone = new Set([...change.removed, ...change.updated.map(card => card.id)]);
    cards = [...cards.filter(card => !gone.has(card.id)), ...change.updated];
  }
  return { ...state, cards, folders: change.folders ?? state.folders, waiting: change.waiting ?? state.waiting };
}

/** The title a card shows: its first heading, else its file name (Swift's displayTitle). */
export function displayTitle(id, text) {
  const body = text.replace(/^﻿/, '').replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
  const heading = /^#[ \t]+(.+?)[ \t#]*$/m.exec(body)?.[1]?.trim();
  return heading || (id ?? '').split('/').pop().replace(/\.md$/i, '') || 'New Card';
}

/** Read a PDF…: the vault's PDFs (Swift's PadPDFPicker: PDFs only, filtered by path, sorted). */
export function pdfChoices(files, query = '') {
  const words = query.trim().toLowerCase();
  return files.filter(file => /\.pdf$/i.test(file.path) && (!words || file.path.toLowerCase().includes(words)))
    .sort((a, b) => collator.compare(a.path, b.path))
    .map(file => ({ path: file.path, name: file.path.split('/').pop(), folder: file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '' }));
}

/**
 * Where the Reader goes (Swift's PadRootView): on iPad beside the open card, or alone when expanded
 * or when no card is open; on iPhone it is a screen of its own.
 */
export function readerPlacement(layout, { cardOpen, expanded }) {
  if (layout === 'compact') return 'screen';
  return expanded || !cardOpen ? 'alone' : 'beside';
}

/** Exposition's manuscripts (Swift's Exposition.files): by path, Swift's localizedStandardCompare. */
export function manuscriptList(cards) {
  const root = 'manuscripts/';
  return cards.filter(card => card.manuscript && card.id.toLowerCase().startsWith(root))
    .map(card => {
      const relative = card.id.slice(root.length);
      return { id: card.id, name: relative.split('/').pop().replace(/\.md$/i, ''), folder: relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '' };
    })
    .sort((a, b) => collator.compare(a.id, b.id));
}

const fileActions = {
  openCsv: 'Open CSV', saveCsv: 'Save CSV', openXlsx: 'Open Excel', saveXlsx: 'Save Excel',
  openDocument: 'Open documents', saveDocument: 'Save documents',
};

export function addonAccessText(permissions, capabilities, id) {
  const requests = [];
  function add(kind, label) {
    requests.push(label + (capabilities[kind] ? '' : ' (unavailable on this device)'));
  }
  if (permissions?.network?.length) {
    if (typeof capabilities.network === 'object') {
      for (const host of permissions.network) requests.push('HTTPS to ' + host +
        (capabilities.network[id] !== host ? ' (unavailable on this device)' :
          permissions.credential ? ' (read only, with approval)' : ' (search only)'));
    } else add('network', 'HTTPS to ' + permissions.network.join(', '));
  }
  if (permissions?.credential) add('credential', 'Use saved credentials for ' + permissions.credential);
  if (permissions?.files?.length) {
    const supported = capabilities.files;
    if (Array.isArray(supported)) {
      for (const action of permissions.files) requests.push(fileActions[action] + (supported.includes(action) ? '' : ' (unavailable on this device)'));
    } else add('files', permissions.files.map(action => fileActions[action]).join(', '));
  }
  return requests.join(' · ');
}

/** Where pictures go: after the line at `at` (in its place when it is empty), with blank lines around them. */
export function pictureEdit(text, at, markdown) {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const stop = text.indexOf('\n', at), end = stop < 0 ? text.length : stop;
  const empty = !text.slice(start, end).trim();
  const before = text.slice(0, empty ? start : end), after = text.slice(end);
  const lead = !before.trim() ? '' : '\n'.repeat(Math.max(0, 2 - /\n*$/.exec(before)[0].length));
  const tail = '\n'.repeat(Math.max(0, (after.trim() ? 2 : 1) - /^\n*/.exec(after)[0].length));
  const insert = lead + markdown.join('\n\n') + tail;
  return { changes: { from: before.length, to: end, insert }, caret: before.length + insert.length + (tail ? 0 : 1) };
}

const subjectOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** The Index as shown: subjects A–Z, each link with the card's own title (the link's words when it leads nowhere). */
export function indexRows(subjects, cards) {
  const byId = new Map(cards.map(card => [card.id, card]));
  return subjects.filter(subject => byId.has(subject.id)).map(subject => ({ id: subject.id, title: byId.get(subject.id).title,
    links: subject.links.map(link => ({ target: byId.has(link.target) ? link.target : null, number: link.number ?? null, title: byId.get(link.target)?.title ?? link.label })) }))
    .sort((a, b) => subjectOrder.compare(a.title, b.title));
}
/** The subjects a card can be filed under for what is typed, and the new one it would make. */
export function fileable(subjects, typed, id) {
  const name = typed.trim(), words = name.toLowerCase();
  const found = subjects.filter(subject => subject.id !== id && subject.title.toLowerCase().includes(words))
    .map(subject => ({ ...subject, has: subject.links.some(link => link.target === id) }));
  return { found, fresh: name && !subjects.some(subject => subject.title.toLowerCase() === words) ? name : null };
}
