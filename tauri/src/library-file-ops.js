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
