// Debate cards on disk: the map's snapshot of the vault and new cards, named and placed as Swift's
// CardStore does for a Debate draft (the vault's "Debate" folder, "AFF-01-OB-02 Title.md").
import {
  addDebateProject, addDebateRelated, canSetDebatePrimary, removeDebateProject, removeDebateRelated, debateFilename, debateParentId, debateTemplate, parseDebate, prepareDebateCard, prepareDebateChild,
  setDebatePrimary, setDebateRole, setDebateStance, validDebatePath, type DebateRole, type DebateSnapshot, type DebateStance,
} from './debate.ts';
import type { Drafts } from './drafts.ts';
import { cardId, filenameIds, HEADER } from './text.ts';
import { isManuscript } from './vault.ts';

export const DEBATE_FOLDER = 'Debate';
const linkPath = (id: string) => id.replace(/\.md$/i, '');

/** Every readable card (manuscripts aside) as the argument map sees it, plus the IDs in use. */
export async function debateSnapshot(drafts: Drafts): Promise<DebateSnapshot & { ids: string[] }> {
  const { cards, texts } = await drafts.vault.listWithFolders();
  const ids = new Set<string>();
  const list = [];
  for (const card of cards) {
    if (isManuscript(card.id)) continue;
    const text = texts.get(card.id) ?? '';
    let id: string | null = null;
    try { id = cardId(text); } catch { id = null; }
    if (id) ids.add(id);
    for (const found of filenameIds(card.id.split('/').pop()!.replace(/\.md$/i, ''), id !== null)) ids.add(found);
    list.push({ path: linkPath(card.id), title: card.title, cardId: id ?? card.number, content: text });
  }
  return { cards: list, unreadable: 0, ids: [...ids] };
}

export interface NewDebateCard {
  role: DebateRole | null;
  title: string;
  /** The vault card (with .md) this one answers, for a connected card. */
  parent?: string | null;
  stance?: DebateStance | null;
  /** The resolution card (with .md) a new affirmative or negative point belongs to. */
  project?: string | null;
  portrait?: boolean;
}

/** Writes a new debate card and returns it with its text. The parent is re-read, so a card changed
 * or removed since the map was drawn isn't linked by mistake. */
export async function createDebateCard(drafts: Drafts, request: NewDebateCard) {
  const title = request.title.trim();
  if (!title) throw new Error('Give the card a title.');
  const header = HEADER.exec(await drafts.beginDraft('research', Boolean(request.portrait)))![0];
  let text: string | null = `${header}# ${title}\n\n${debateTemplate(request.role)}`;
  if (request.role) text = setDebateRole(request.role, text);
  const { ids } = await debateSnapshot(drafts);
  if (request.project) {
    const project = parseDebate(await drafts.vault.read(request.project));
    if (!project.valid || project.role !== 'project') throw new Error('That resolution changed. Refresh the map and try again.');
    if (!validDebatePath(linkPath(request.project))) throw new Error('This resolution can’t be linked safely. Rename it without # | : or brackets.');
    text = text && addDebateProject(linkPath(request.project), text);
  }
  if (request.parent) {
    const parentText = await drafts.vault.read(request.parent);
    const parent = parseDebate(parentText);
    if (!parent.valid || parent.role === 'project') throw new Error('That card changed. Refresh the map and try again.');
    if (!validDebatePath(linkPath(request.parent))) throw new Error('This card can’t be linked safely. Rename it without # | : or brackets.');
    text = text && setDebatePrimary(linkPath(request.parent), '', text);
    text = text && setDebateStance(request.stance ?? null, text);
    const parentId = debateParentId(parentText, request.parent);
    if (text && parentId) text = prepareDebateChild(text, parentId, ids);
  } else if (text) text = prepareDebateCard(text, ids);
  if (!text) throw new Error('Could not make this debate card.');
  const card = await drafts.publish(DEBATE_FOLDER, debateFilename(cardId(text), title), text, true, false);
  return { card, text };
}

export type DebateEdit =
  | { kind: 'role'; role: DebateRole }
  | { kind: 'stance'; stance: DebateStance | null }
  | { kind: 'primary'; parent: string | null; explanation?: string }
  | { kind: 'related'; parent: string; explanation?: string }
  | { kind: 'removeRelated'; parent: string }
  | { kind: 'project'; project: string }
  | { kind: 'removeProject'; project: string };

/** Changes one card's debate lines on disk (its kind, stance or connections) and returns the new text.
 * Paths are vault cards with .md. A new primary parent must not loop back to this card. */
export async function editDebateCard(drafts: Drafts, id: string, edit: DebateEdit) {
  const before = await drafts.vault.read(id);
  let after: string | null;
  switch (edit.kind) {
    case 'role': after = setDebateRole(edit.role, before); break;
    case 'stance': after = setDebateStance(edit.stance, before); break;
    case 'primary': {
      if (edit.parent !== null) {
        const snapshot = await debateSnapshot(drafts);
        const proposed = snapshot.cards.find(card => card.path === linkPath(edit.parent!));
        if (!proposed || !canSetDebatePrimary(snapshot, linkPath(id), proposed)) {
          throw new Error('That card can’t be its parent: it would loop back, or its own chain can’t be followed.');
        }
      }
      after = setDebatePrimary(edit.parent === null ? null : linkPath(edit.parent), edit.explanation ?? '', before);
      break;
    }
    case 'related': after = addDebateRelated(linkPath(edit.parent), edit.explanation ?? '', before); break;
    case 'removeRelated': after = removeDebateRelated(linkPath(edit.parent), before); break;
    case 'project': after = addDebateProject(linkPath(edit.project), before); break;
    case 'removeProject': after = removeDebateProject(linkPath(edit.project), before); break;
  }
  if (after === null) {
    throw new Error(edit.kind === 'primary' && edit.parent === null
      ? 'Remove its related parents first, so the card keeps a home.'
      : edit.kind === 'related' ? 'Give the card a primary parent first, and don’t link the same card twice.'
      : 'This card’s debate lines need fixing by hand first.');
  }
  if (after === before) return before;
  return drafts.vault.save(id, before, after);
}
