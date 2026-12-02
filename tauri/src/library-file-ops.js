// The sidebar's file actions, kept free of React for node:test. Swift references: CardSidebar.swift
// (card drops and reordering, the card and folder menus) and ContentView+SidebarActions.swift (prompts).
// The app (main.jsx) supplies the editor side: saving drafts and following moved or removed cards.

import { cardLink } from './card-links.js';
import { isExposition } from './card-library.js';

export const DRAG_TYPE = 'application/x-notebauer-library';
export const MANUSCRIPT_DRAG_TYPE = 'application/x-notebauer-manuscript';

export function writeCardDrag(transfer, ids, cards, section) {
  transfer.effectAllowed = 'copyMove';
  transfer.setData(DRAG_TYPE, JSON.stringify({ cards: ids, section }));
  if (ids.length === 1 && isExposition(ids[0])) transfer.setData(MANUSCRIPT_DRAG_TYPE, '1');
  transfer.setData('text/plain', ids.map(id => cardLink(id, cards)).join(' '));
}

export function readCardDrag(transfer) {
  try {
    const payload = JSON.parse(transfer.getData(DRAG_TYPE));
    return {
      ids: Array.isArray(payload?.cards) ? payload.cards.filter(id => typeof id === 'string' && id) : [],
      section: typeof payload?.section === 'string' ? payload.section : null,
      folder: typeof payload?.folder === 'string' ? payload.folder : null,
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

/** Place a chapter from an open tab or from the current manuscript folder. */
export function manuscriptDrop(ids, source, folder, target = null, after = false) {
  if (!isExposition(source) || source === target) return null;
  const moves = parentOf(source) !== folder;
  const chapter = moves ? `${folder}/${source.split('/').at(-1)}` : source;
  // Keep the anchor explicit. A duplicate name is reported by relocation, never treated as a reorder.
  const before = target && after ? ids.slice(ids.indexOf(target) + 1).find(id => id !== chapter) : target;
  const order = reorderedIds(moves ? [...ids, chapter] : ids, [chapter], before);
  return { folder, moves, order };
}

export function convertsToManuscript(source, entry) {
  return !isExposition(source) && entry?.manuscript === true;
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

/** Swift's confirmTrash text. */
export function trashPrompt(id, closesOpenCard) {
  const name = id.split('/').at(-1);
  return {
    title: 'Move this note to Trash?',
    message: `${name} will move to the Trash. Links to this note may no longer work.${closesOpenCard ? ' The open note will close.' : ''}`,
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
