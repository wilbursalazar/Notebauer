// The sidebar's file actions, kept free of React for node:test. Swift references: CardSidebar.swift
// (card drops and reordering, the card and folder menus) and ContentView+SidebarActions.swift (prompts).
// The app (main.jsx) supplies the editor side: saving drafts and following moved or removed cards.

import { cardLink } from './card-links.js';

export const DRAG_TYPE = 'application/x-notebauer-library';
export const MANUSCRIPT_DRAG_TYPE = 'application/x-notebauer-manuscript';
const STACK_DRAG_TYPE = 'application/x-notebauer-stack-cards';

export function manuscriptParentShortcut(event, folder, root, mac) {
  const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!folder?.startsWith(root + '/') || event.key !== 'ArrowUp' || !modifier || event.shiftKey ||
      event.altKey || event.repeat || event.defaultPrevented) return null;
  return parentOf(folder);
}

export function writeCardDrag(transfer, ids, cards, section, manuscript) {
  transfer.effectAllowed = 'copyMove';
  transfer.setData(DRAG_TYPE, JSON.stringify({ cards: ids, section, manuscript }));
  transfer.setData('text/plain', ids.map(id => cardLink(id, cards)).join(' '));
}

export function writeManuscriptDrag(transfer, ids, cards) {
  writeCardDrag(transfer, ids, cards);
  transfer.setData(MANUSCRIPT_DRAG_TYPE, 'true');
}

export function writeStackDrag(transfer, ids) {
  transfer.effectAllowed = 'copy';
  transfer.setData(STACK_DRAG_TYPE, JSON.stringify({ cards: ids }));
}

export function researchDragEffect(transfer, move) {
  if (transfer.types.includes(STACK_DRAG_TYPE)) return 'copy';
  if (transfer.types.includes(DRAG_TYPE)) return move ? 'move' : 'copy';
  return null;
}

export function readResearchDrag(transfer) {
  return readCardDrag(transfer, transfer.types.includes(STACK_DRAG_TYPE) ? STACK_DRAG_TYPE : DRAG_TYPE);
}

export function readCardDrag(transfer, type = DRAG_TYPE) {
  try {
    const payload = JSON.parse(transfer.getData(type));
    return {
      ids: Array.isArray(payload?.cards) ? payload.cards.filter(id => typeof id === 'string' && id) : [],
      section: typeof payload?.section === 'string' ? payload.section : null,
      folder: typeof payload?.folder === 'string' ? payload.folder : null,
      ...(typeof payload?.manuscript === 'string' && { manuscript: payload.manuscript }),
    };
  } catch {
    return { ids: [], section: null, folder: null };
  }
}

export const parentOf = id => id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '';

/** A card list's ids after dropping `dragged` before `target` (Swift: insert at the target's index). */
export function reorderedIds(ids, dragged, target) {
  const moving = new Set(dragged);
  const rest = ids.filter(id => !moving.has(id));
  const at = rest.indexOf(target);
  rest.splice(at < 0 ? rest.length : at, 0, ...dragged.filter(id => ids.includes(id)));
  return rest;
}

/** Keeps the displayed chapter order while inserting chapters from this folder or another. */
export function manuscriptDrop(listIds, draggedIds, target, after, folder = parentOf(target ?? '')) {
  const index = listIds.indexOf(target);
  const dragged = [...new Set(draggedIds)];
  if (!folder || (target != null && index < 0) || !dragged.length || dragged.includes(target)) return null;
  const moved = dragged.filter(id => parentOf(id) !== folder);
  const before = target != null && after ? listIds.slice(index + 1).find(id => !dragged.includes(id)) : target;
  const order = reorderedIds([...listIds, ...moved], dragged, before);
  return { folder, moved, order };
}

/**
 * What dropping cards on a card does (Swift's card drop): cards from another folder move into the
 * target's folder; cards from the same folder take the target's place, and the list becomes Manual.
 */
export function cardDrop(listIds, draggedIds, targetId) {
  if (!draggedIds.length || draggedIds.includes(targetId)) return null;
  const folder = parentOf(targetId);
  const elsewhere = draggedIds.filter(id => parentOf(id) !== folder);
  if (elsewhere.length) return { kind: 'move', ids: elsewhere, folder };
  return { kind: 'reorder', ids: reorderedIds(listIds, draggedIds, targetId) };
}

/** What dropping on a folder row does; null when it would do nothing or is not allowed. */
export function folderDrop(payload, folder) {
  if (payload?.folder != null) {
    const path = payload.folder;
    if (path === folder || folder.startsWith(path + '/') || parentOf(path) === folder) return null;
    return { kind: 'moveFolder', path, into: folder };
  }
  const ids = (payload?.cards ?? []).filter(id => parentOf(id) !== folder);
  return ids.length ? { kind: 'move', ids, folder } : null;
}

/** The Move to Trash question, in the app's own words: a card, or a document for writing. */
export function trashPrompt(id, closesOpenCard) {
  const name = id.split('/').at(-1);
  const kind = /^Manuscripts\//i.test(id) ? 'document' : 'card';
  return {
    title: `Move this ${kind} to the Trash?`,
    message: `${name} will move to the Trash. Links to this ${kind} may no longer work.${closesOpenCard ? ` The open ${kind} will close.` : ''}`,
    confirm: 'Move to Trash',
  };
}

/**
 * A dry run names the files the change touches. The app
 * saves those drafts (false = stop, keeping the text); then the change runs with the texts the app
 * holds for open cards. Returns the relocate result, or null when saving stopped it.
 */
export async function relocateWithDrafts({ invoke, request, saveDrafts, savedTexts, confirmDestination }) {
  const plan = await invoke('relocate', { request, dryRun: true });
  if (!(await saveDrafts(plan.affected))) return null;
  if (confirmDestination) {
    const destination = plan.moved[0]?.to ?? request.id;
    if (!(await confirmDestination(destination))) return null;
    request = { ...request, confirmedDestination: destination };
  }
  return invoke('relocate', { request, expected: savedTexts(plan.affected), preparedIds: plan.affected, dryRun: false });
}

const READABLE = /\.(pdf|epub)$/i;

/**
 * Swift's VaultImport.link: "[report.pdf](../Attachments/report.pdf)", relative to the card's
 * folder (a picture is shown: "![…]"), each path segment percent-encoded so the link stays one token; "]" in the label escaped.
 */
export function attachmentLink(attachment, card) {
  const target = attachment.split('/');
  const base = card ? card.split('/').slice(0, -1) : [];
  let common = 0;
  while (common < base.length && common < target.length - 1 && target[common] === base[common]) common++;
  const relative = [...Array(base.length - common).fill('..'), ...target.slice(common)];
  const label = target.at(-1).replaceAll(']', '\\]');
  return `${/\.(png|jpe?g|gif|webp|svg)$/i.test(attachment) ? '!' : ''}[${label}](${relative.map(part => part === '..' ? part : encodeURIComponent(part)).join('/')})`;
}

/** The links a Finder drop on the editor inserts (Swift's importDroppedFiles with linkNotes). */
export function dropLinks({ imported = [], inside = [] }, card) {
  const name = id => `[[${id.split('/').at(-1).replace(/\.(md|markdown|txt)$/i, '')}]]`;
  return [
    ...inside.filter(id => READABLE.test(id) || /\.(png|jpe?g|gif|heic|tiff?|webp|svg)$/i.test(id)).map(id => attachmentLink(id, card)),
    ...imported.filter(item => item.kind === 'attachment').map(item => attachmentLink(item.to, card)),
    ...imported.filter(item => item.kind === 'note').map(item => name(item.to)),
    ...inside.filter(id => /\.md$/i.test(id)).map(name),
  ];
}

const parentFolder = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const baseName = path => path.split('/').pop();
/** "Research › Rome", or "the top of the vault" for the vault's own folder. */
export const folderLabel = folder => folder ? folder.replaceAll('/', ' › ') : 'the top of the vault';

/**
 * What a move did, in words that name where the files went, and the move that puts them back (null when it
 * cannot be put back exactly: a file was renamed to avoid a clash, or a manuscript's order changed).
 */
export function relocationSummary(request, result) {
  const kind = request?.kind;
  const warning = result?.boardsWarning ? ` ${result.boardsWarning}` : '';
  if (kind === 'moveFolder' || kind === 'renameFolder') {
    const folder = result?.folder;
    if (!folder || folder.from === folder.to) return null;
    const renamed = parentFolder(folder.from) === parentFolder(folder.to);
    return {
      message: (renamed ? `Renamed the folder ${baseName(folder.from)} to ${baseName(folder.to)}.`
        : `Moved the folder ${baseName(folder.to)} into ${folderLabel(parentFolder(folder.to))}.`) + warning,
      undo: renamed ? { kind: 'renameFolder', path: folder.to, name: baseName(folder.from) }
        : baseName(folder.from) === baseName(folder.to) ? { kind: 'moveFolder', path: folder.to, into: parentFolder(folder.from) } : null,
    };
  }
  if (kind !== 'moveCard' && kind !== 'moveCards') return null;
  const moved = (result?.moved ?? []).filter(entry => entry.from !== entry.to);
  if (!moved.length) return null;
  const destinations = [...new Set(moved.map(entry => parentFolder(entry.to)))];
  const where = destinations.length === 1 ? folderLabel(destinations[0]) : `${destinations.length} folders`;
  const what = moved.length === 1 ? `“${baseName(moved[0].to).replace(/\.md$/i, '')}”` : `${moved.length} cards`;
  const exact = moved.every(entry => baseName(entry.from) === baseName(entry.to));
  const back = new Map();
  for (const entry of moved) back.set(parentFolder(entry.from), [...(back.get(parentFolder(entry.from)) ?? []), entry.to]);
  return {
    message: `Moved ${what} to ${where}.${warning}`,
    undo: exact ? [...back].map(([folder, ids]) => ({ kind: 'moveCards', ids, folder })) : null,
  };
}
