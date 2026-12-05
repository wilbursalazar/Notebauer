// Swift's UIDRepair: keeps permanent uids unique. A card copied outside Notebauer (Finder,
// Obsidian) carries its original's uid, and Notebauer would treat the two as one card. The oldest
// card keeps the uid; every newer copy gets a fresh one. Port of uid_repair.rs.
import { newUid, setField } from './drafts.ts';
import type { Card, Vault } from './vault.ts';

const UID = /^uid:[^\r\n]*/m;
const COPY_SUFFIX = /(^|[ _-])copy( [0-9]+)?$/;
const NUMBER_SUFFIX = / [0-9]+$/;

export interface UidFix {
  /** The copy that gets a new uid. */
  id: string;
  title: string;
  /** The card that keeps the uid. */
  keeper: string;
  uid: string;
  /** The copy's text when the fix was planned; the write needs the file to still hold it. */
  original: string;
  text: string;
}

/** "Canon copy", "Canon copy 2", "Copy of Canon", "Canon 2": the names Finder, Obsidian and Notebauer give duplicates. */
export function looksLikeCopy(id: string): boolean {
  const file = id.split('/').pop() ?? id;
  const name = file.replace(/\.(md|MD)$/, '').toLowerCase();
  return name.startsWith('copy of ') || COPY_SUFFIX.test(name) || (NUMBER_SUFFIX.test(name) && !name.includes('-'));
}

export function uidRepairMessage(fixes: UidFix[]): string {
  if (!fixes.length) return '';
  if (fixes.length === 1) return `“${fixes[0].title}” had the same permanent ID as “${fixes[0].keeper}”; it now has its own.`;
  return `${fixes.length} copied cards had the same permanent ID as their originals; each now has its own.`;
}

/** Fixes for every uid on more than one card. Age is the file's creation date (then its
 * modification date, then its path), and a file named like a copy is always the copy. */
export async function duplicateUidFixes(vault: Vault): Promise<UidFix[]> {
  const cards = await vault.list();
  const sharing = new Map<string, Card[]>();
  for (const card of cards) if (card.uid) sharing.set(card.uid, [...(sharing.get(card.uid) ?? []), card]);
  const used = new Set(cards.map(card => card.uid).filter((uid): uid is string => Boolean(uid)));
  const fixes: UidFix[] = [];
  for (const uid of [...sharing.keys()].sort()) {
    const list = sharing.get(uid)!;
    if (list.length < 2) continue;
    const ages = new Map<string, number>();
    for (const card of list) ages.set(card.id, (await vault.fs.stat(card.id))?.createdAt ?? card.modified_at ?? Infinity);
    list.sort((a, b) => Number(looksLikeCopy(a.id)) - Number(looksLikeCopy(b.id))
      || ages.get(a.id)! - ages.get(b.id)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const keeper = list[0].title;
    for (const copy of list.slice(1)) {
      const original = await vault.read(copy.id);
      let fresh = newUid();
      while (used.has(fresh)) fresh = newUid();
      let text: string;
      try { text = setField(original, UID, `uid: ${fresh}`); } catch { continue; }
      if (text === original) continue;
      used.add(fresh);
      fixes.push({ id: copy.id, title: copy.title, keeper, uid: fresh, original, text });
    }
  }
  return fixes;
}

/** Applies the fixes, except for cards in `skip` (open with unsaved edits) and cards that changed since planning. */
export async function repairDuplicateUids(vault: Vault, skip: string[]): Promise<{ fixed: UidFix[]; message: string }> {
  const fixed: UidFix[] = [];
  for (const fix of await duplicateUidFixes(vault)) {
    if (skip.includes(fix.id)) continue;
    try { await vault.save(fix.id, fix.original, fix.text); fixed.push(fix); } catch { /* changed since planning */ }
  }
  return { fixed, message: uidRepairMessage(fixed) };
}
