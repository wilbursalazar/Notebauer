// Writing that isn't in the vault yet. Each open editor keeps its unsaved text here; it goes to the app's own
// storage 0.3 s later (the desktop's draft recovery, which holds one draft; this holds one per editor), leaves
// when the text is saved, and is put back into the vault the next time it opens.
import { invoke } from '../desktop/backend.js';

const plain = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
export const sameText = (a, b) => a != null && b != null && plain(a) === plain(b);

/** The one stretch that turns `from` into `to`, or null when they are the same. */
export function textEdit(from, to) {
  if (from === to) return null;
  const most = Math.min(from.length, to.length);
  let start = 0;
  while (start < most && from[start] === to[start]) start++;
  let end = 0;
  while (end < most - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}

/** What was written changed something in what was sent: the edit for an editor that may have been typed in since. */
export function writtenEdit(sent, written, current) {
  const edit = textEdit(sent, plain(written));
  return edit && current.slice(0, edit.to) === sent.slice(0, edit.to) ? edit : null;
}

const journal = { key: null, items: new Map(), timer: null, pending: Promise.resolve() };
let slots = 0;
export const newSlot = () => `editor-${Date.now()}-${++slots}`;

function write() {
  clearTimeout(journal.timer);
  journal.timer = null;
  const { key } = journal;
  if (!key) return journal.pending;
  const items = [...journal.items.values()];
  journal.pending = journal.pending.then(() => invoke('checkpoint_draft', { key, draft: items.length ? { id: null, kind: null, baseline: '', text: '', items } : null })).catch(() => {});
  return journal.pending;
}

/** `item`: { id, baseline, text, draft }, or null once it is saved. */
export function keepUnsaved(slot, item) {
  if (item) journal.items.set(slot, item);
  else if (!journal.items.delete(slot)) return;
  if (journal.timer === null) journal.timer = setTimeout(write, 300);
}
/** The app is being left: don't wait. */
export const keepUnsavedNow = () => (journal.timer === null ? journal.pending : write());

const gone = error => /ENOENT|does not exist|not found/i.test(`${error?.code ?? ''} ${error?.message ?? error}`);

/** The card changed elsewhere, or went away: `text` is kept as a card of its own. Null when the vault already has it. */
export async function keepBoth(id, text) {
  let disk = null;
  try { disk = await invoke('read_card', { id }); } catch (error) { if (!gone(error)) throw error; }
  if (sameText(disk, text)) return { same: disk };
  return invoke('keep_copy', { id, text });
}

async function putBack(item, cards) {
  if (!item.id) {
    // Killed between making the card and noting that it was made: it is already there.
    const body = text => plain(text).replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*\n/, '').trim();
    if (!body(item.text).replace(/^#+\s*/, '')) return null;
    for (const card of cards.filter(card => item.text.includes(card.title))) {
      const text = await invoke('read_card', { id: card.id }).catch(() => null);
      if (text != null && body(text) === body(item.text)) return null;
    }
    const { kind, parent = null, continuation = false, folder = null } = item.draft ?? {};
    return (await invoke('create_card', { kind: kind ?? 'quick', text: item.text, folder, parent, continuation, proposedNumber: null }))?.card ?? null;
  }
  let disk = null;
  try { disk = await invoke('read_card', { id: item.id }); } catch (error) { if (!gone(error)) throw error; }
  if (sameText(disk, item.text)) return null;
  if (disk !== null && disk === item.baseline) return (await invoke('save_card', { id: item.id, expected: disk, text: item.text })).card;
  return (await invoke('keep_copy', { id: item.id, text: item.text })).card;
}

/** A vault opened: what an earlier run left unsaved goes back into it. Returns the cards it became. */
export async function recoverUnsaved({ key, left, cards }) {
  if (journal.key === key) return [];
  await write();
  journal.key = key;
  journal.items = new Map((left?.items ?? []).map((item, index) => [`left-${index}-${Date.now()}`, item]));
  const back = [];
  for (const [slot, item] of [...journal.items]) {
    try {
      const card = await putBack(item, cards);
      if (journal.key !== key) return back;
      if (card) back.push(card);
      keepUnsaved(slot, null);
    } catch { /* it stays here for the next time */ }
  }
  await keepUnsavedNow();
  return back;
}

/** The open editors: { id(), save() } each. */
const editors = new Set();
export function openEditor(editor) { editors.add(editor); return () => editors.delete(editor); }
/** Saves what is open before its file is moved or trashed. Returns where a card is now (a save can rename its file). */
export async function settleEditors() {
  const now = new Map();
  for (const editor of [...editors]) {
    const before = editor.id();
    await editor.save();
    if (before && editor.id() !== before) now.set(before, editor.id());
  }
  return id => now.get(id) ?? id;
}
