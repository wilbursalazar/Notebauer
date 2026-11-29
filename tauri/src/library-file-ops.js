// The sidebar's file actions, kept free of React for node:test. Swift references: CardSidebar.swift
// (card drops and reordering, the card and folder menus) and ContentView+SidebarActions.swift (prompts).
// The app (main.jsx) supplies the editor side: saving drafts and following moved or removed cards.

export const DRAG_TYPE = 'application/x-notebauer-library';

export const parentOf = id => id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '';

/** A card list's ids after dropping `dragged` before `target` (Swift: insert at the target's index). */
export function reorderedIds(ids, dragged, target) {
  const moving = new Set(dragged);
  const rest = ids.filter(id => !moving.has(id));
  const at = rest.indexOf(target);
  rest.splice(at < 0 ? rest.length : at, 0, ...dragged.filter(id => ids.includes(id)));
  return rest;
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
 * The contract in CARD-LIBRARY-HANDOFF.md: a dry run names the files the change touches; the app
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
 * folder, each path segment percent-encoded so the link stays one token; "]" in the label escaped.
 */
export function attachmentLink(attachment, card) {
  const target = attachment.split('/');
  const base = card ? card.split('/').slice(0, -1) : [];
  let common = 0;
  while (common < base.length && common < target.length - 1 && target[common] === base[common]) common++;
  const relative = [...Array(base.length - common).fill('..'), ...target.slice(common)];
  const label = target.at(-1).replaceAll(']', '\\]');
  return `[${label}](${relative.map(part => part === '..' ? part : encodeURIComponent(part)).join('/')})`;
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
