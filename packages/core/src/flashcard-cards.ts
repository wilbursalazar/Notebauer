// Flashcards on disk: every flashcard in the vault, the review file (.notebauer/flashcards.json) and
// new flashcards, written as ordinary cards in their deck's folder.
import type { Drafts } from './drafts.ts';
import {
  emptyFlashcardData, FLASHCARDS_FILE, flashcardTemplate, normalizeFlashcardData, parseFlashcard,
  type Flashcard, type FlashcardData, type FlashcardType, withDeck,
} from './flashcards.ts';
import { CONFIG_FOLDER } from './fs.ts';
import { HEADER } from './text.ts';
import { isManuscript } from './vault.ts';

export interface FlashcardSnapshot { cards: Flashcard[]; folders: string[]; data: FlashcardData; revision: string | null }

/** The vault's flashcards, its folders (where new decks can go) and the review file. */
export async function flashcardSnapshot(drafts: Drafts): Promise<FlashcardSnapshot> {
  const { cards, texts, folders } = await drafts.vault.listWithFolders();
  const list: Flashcard[] = [];
  for (const card of cards) {
    if (isManuscript(card.id)) continue;
    const found = parseFlashcard(card.id, texts.get(card.id) ?? '');
    if (found) list.push(found);
  }
  const { data, revision } = await readFlashcardData(drafts);
  return { cards: list, folders: folders.filter(folder => !isManuscript(`${folder}/x.md`)).sort(), data, revision };
}

export async function readFlashcardData(drafts: Drafts): Promise<{ data: FlashcardData; revision: string | null }> {
  const fs = drafts.vault.fs;
  if (!(await fs.stat(FLASHCARDS_FILE))) return { data: emptyFlashcardData(), revision: null };
  const text = await fs.readText(FLASHCARDS_FILE);
  let parsed: unknown = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { data: normalizeFlashcardData(parsed), revision: text };
}

/** Saves the review file; refuses when it changed on disk since `revision` (another window or device). */
export async function writeFlashcardData(drafts: Drafts, revision: string | null, data: FlashcardData): Promise<string> {
  const fs = drafts.vault.fs;
  if (!(await fs.stat(CONFIG_FOLDER))) await fs.mkdir(CONFIG_FOLDER);
  const text = `${JSON.stringify(normalizeFlashcardData(data), null, 1)}\n`;
  if (revision === null) await fs.writeText(FLASHCARDS_FILE, text, { createOnly: true });
  else await fs.writeText(FLASHCARDS_FILE, text, { expected: revision });
  return text;
}

export interface NewFlashcard { deck: string; type: FlashcardType; front: string; back: string; portrait?: boolean }

/** Writes a new flashcard in its deck's folder ("Default" means the top of the vault). */
export async function createFlashcard(drafts: Drafts, request: NewFlashcard) {
  const front = request.front.trim(), back = request.back.trim();
  if (!front) throw new Error('Write the front of the card.');
  if (request.type !== 'cloze' && !back) throw new Error('Write the back of the card.');
  if (request.type === 'cloze' && !/\{\{c\d+::/.test(front)) throw new Error('Mark the hidden part like {{c1::this}}.');
  const folder = request.deck === 'Default' ? '' : request.deck.split('/').map(part => part.trim()).filter(Boolean).join('/');
  const header = HEADER.exec(await drafts.beginDraft('quick', Boolean(request.portrait)))![0];
  const typed = request.type === 'reverse' || request.type === 'typed' ? `flashcard: ${request.type}\n` : '';
  const frontmatter = typed ? header.replace(/(\r?\n)(---|\.\.\.)[ \t]*(\r?\n|$)$/, `$1${typed}$2$3`) : header;
  const text = `${frontmatter}${flashcardTemplate(request.type, front, back)}`;
  const name = front.replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1').replace(/[#*_`>\[\]\\/:?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '') || 'Flashcard';
  const card = await drafts.publish(folder, name, text, true, false);
  return { card, text };
}

/** Puts cards in new decks by editing each one's `deck:` line (files stay where they are). Returns what was written;
 *  a card that changed on disk meanwhile is left alone and listed in `skipped`. */
export async function moveFlashcards(drafts: Drafts, moves: Array<{ path: string; deck: string }>) {
  const written: Array<{ id: string; text: string }> = [];
  const skipped: string[] = [];
  for (const { path, deck } of moves) {
    try {
      const text = await drafts.vault.read(path);
      const next = withDeck(path, text, deck);
      if (next !== text) written.push({ id: path, text: await drafts.vault.save(path, text, next) });
    } catch { skipped.push(path); }
  }
  return { written, skipped };
}
