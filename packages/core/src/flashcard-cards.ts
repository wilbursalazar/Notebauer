// Flashcards on disk: every flashcard in the vault, the review file (.notebauer/flashcards.json) and
// imported flashcards, written as ordinary cards in their deck's folder.
import { frontKey, wholeKey, type ImportCard, type KnownCards } from './anki-import.ts';
import { IMAGE_FORMATS } from './assets.ts';
import { imageMarkdown } from './attachments.ts';
import { cleanTitle, newUid, type Drafts } from './drafts.ts';
import {
  cleanDeckName, deckOf, emptyFlashcardData, FLASHCARD_BACK, FLASHCARD_CLOZE, FLASHCARDS_FILE, flashcardTemplate, normalizeFlashcardData, parseFlashcard,
  renameFlashcards, type Flashcard, type FlashcardData, withDeck,
} from './flashcards.ts';
import { CONFIG_FOLDER, ExistsError, type FileSystem } from './fs.ts';
import { encodeLink } from './reader.ts';
import { metadata } from './text.ts';
import { isManuscript, type Card } from './vault.ts';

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

const readable = (text: string): boolean => { try { const value = JSON.parse(text); return Boolean(value) && typeof value === 'object'; } catch { return false; } };

/** Saves the review file; refuses when it changed on disk since `revision` (another window or device). */
export async function writeFlashcardData(drafts: Drafts, revision: string | null, data: FlashcardData): Promise<string> {
  const fs = drafts.vault.fs;
  if (!(await fs.stat(CONFIG_FOLDER))) await fs.mkdir(CONFIG_FOLDER);
  const text = `${JSON.stringify(normalizeFlashcardData(data), null, 1)}\n`;
  if (revision?.trim() && !readable(revision)) {
    // Half synced, or damaged: what is there is kept beside it before anything is written over it.
    for (let number = 1; ; number++) {
      try { await fs.writeText(FLASHCARDS_FILE.replace(/\.json$/, ` (damaged${number > 1 ? ` ${number}` : ''}).json`), revision, { createOnly: true }); break; }
      catch (error) { if (!(error instanceof ExistsError)) throw error; }
    }
  }
  if (revision === null) await fs.writeText(FLASHCARDS_FILE, text, { createOnly: true });
  else await fs.writeText(FLASHCARDS_FILE, text, { expected: revision });
  return text;
}

/** Puts cards filed by a `deck:` line in new decks by editing that line (cards filed by their folder move instead). Returns what was written;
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

/** Review records follow cards that were renamed or moved. Without this a card with no uid would start over as new. */
export async function followFlashcards(fs: FileSystem, moves: Array<{ from: string; to: string }>): Promise<void> {
  if (!moves.length || !(await fs.stat(FLASHCARDS_FILE))) return;
  const text = await fs.readText(FLASHCARDS_FILE);
  let data: FlashcardData;
  try { data = normalizeFlashcardData(JSON.parse(text)); } catch { return; }
  const next = renameFlashcards(data, moves);
  if (next !== data) await fs.writeText(FLASHCARDS_FILE, `${JSON.stringify(next, null, 1)}\n`, { expected: text });
}

// ---------- decks are folders ----------

/** Makes a deck's folder, and the ones it sits in. */
export async function makeDeckFolder(fs: FileSystem, deck: string): Promise<void> {
  if (deck === 'Default') return;
  const parts = deck.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join('/');
    const info = await fs.stat(path);
    if (!info) await fs.mkdir(path);
    else if (info.kind !== 'directory') throw new Error(`“${path}” is a file, so it can’t be a deck.`);
  }
}

/** Moves an empty deck's folder to the Trash; one that holds anything at all stays. */
export async function trashDeckFolder(fs: FileSystem, deck: string): Promise<boolean> {
  if ((await fs.stat(deck))?.kind !== 'directory' || (await fs.list(deck)).some(entry => entry.name !== '.DS_Store')) return false;
  await fs.trash(deck);
  return true;
}

/** Made to be studied, as opposed to a note that only has questions in it. */
const isStudyCard = (text: string) => metadata(text, 'notebauer_kind:') === 'flashcard' || Boolean(metadata(text, 'anki_guid:')?.trim())
  || (FLASHCARD_BACK.test(text) && !metadata(text, 'card_id:')?.trim());

/** What deleting a deck takes, its subdecks included: `going` are cards made to be studied; `staying` counts notes that
 *  only have questions in them (a numbered card, or a note with hidden words), which are never deleted with a deck. */
export async function deckContents(drafts: Drafts, deck: string): Promise<{ going: string[]; staying: number }> {
  const going: string[] = [];
  let staying = 0;
  if (deck === 'Default') return { going, staying };
  for (const card of (await flashcardSnapshot(drafts)).cards) {
    if (card.deck !== deck && !card.deck.startsWith(`${deck}/`)) continue;
    const text = await drafts.vault.read(card.path);
    if (isStudyCard(text)) going.push(card.path);
    else staying++;
  }
  return { going, staying };
}

/** Moves a deck's flashcards to the Trash, as whole folders where nothing else is in them, so they can be put back in one go.
 *  Only cards in `agreed` (what the person was shown) go; anything else keeps its folder. */
export async function trashDeck(drafts: Drafts, deck: string, agreed: string[]): Promise<{ trashed: string[]; left: boolean }> {
  const fs = drafts.vault.fs, going = new Set<string>();
  // Anything moved, refiled or turned into a note since it was shown stays.
  for (const path of agreed) {
    const text = await drafts.vault.read(path).catch(() => null), filed = text === null ? '' : deckOf(path, text);
    if (text !== null && isStudyCard(text) && (filed === deck || filed.startsWith(`${deck}/`))) going.add(path);
  }
  const trashed: string[] = [];
  const clear = async (folder: string): Promise<boolean> => {
    const entries = (await fs.list(folder)).filter(entry => entry.name !== '.DS_Store');
    const inside: string[] = [];
    const only = async (path: string, entry: { name: string; kind: string }): Promise<boolean> => {
      if (entry.kind !== 'directory') { inside.push(path); return going.has(path); }
      for (const child of await fs.list(path)) if (child.name !== '.DS_Store' && !(await only(`${path}/${child.name}`, child))) return false;
      return true;
    };
    let all = true;
    for (const entry of entries) if (!(await only(`${folder}/${entry.name}`, entry))) { all = false; break; }
    if (all) { await fs.trash(folder); trashed.push(...inside); return true; }
    for (const entry of entries) {
      const path = `${folder}/${entry.name}`;
      if (entry.kind === 'directory') await clear(path);
      else if (going.has(path)) { await fs.trash(path); trashed.push(path); }
    }
    return false;
  };
  const folder = (await fs.stat(deck))?.kind === 'directory', cleared = folder ? await clear(deck) : true;
  // Cards filed here by their `deck:` line live in other folders.
  const done = new Set(trashed);
  for (const path of going) if (!done.has(path)) { await fs.trash(path); trashed.push(path); }
  return { trashed, left: !cleared };
}

// ---------- making one while reading or writing ----------

export interface NewFlashcard {
  type: 'basic' | 'reverse' | 'cloze'; deck: string;
  /** The question, or a cloze card's text with its blanks. */
  front: string;
  /** The answer, or what a cloze card adds under it. */
  back: string;
  /** What it was made from: a card in the vault, or a place in a source with its address. */
  source?: { card: string; title: string } | { href: string; label: string } | null;
}

const plainLabel = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The link back: a wiki link for a card (so it counts as a backlink and follows renames), else an ordinary one. */
function sourceLink(source: NewFlashcard['source']): string {
  if (!source) return '';
  if ('card' in source) {
    if (/[#|[\]]/.test(source.card)) return sourceLink({ href: `/${encodeLink(source.card)}`, label: source.title });
    const path = source.card.replace(/\.md$/i, ''), title = plainLabel(source.title.replace(/[[\]|#]/g, ' '));
    return `[[/${path}${title ? `|${title}` : ''}]]`;
  }
  return `[${plainLabel(source.label).replace(/[\\[\]]/g, '\\$&') || 'Source'}](${source.href})`;
}

/** Pictures and files a passage links to by their place beside its card, as links that work from the deck's folder. */
function movedLinks(text: string, card: string, deck: string): string {
  const up = deck === 'Default' ? '' : '../'.repeat(deck.split('/').length);
  return text.replace(/(\]\()(<?)([^)\s>]+)(>?)(\))/g, (all, open, lt, href, gt, close) => {
    if (/^(?:[a-z][a-z\d+.-]*:|[/#])/i.test(href)) return all;
    const parts = card.split('/').slice(0, -1);
    for (const part of href.split('/')) {
      if (part === '..') { if (!parts.length) return all; parts.pop(); } else if (part !== '.') parts.push(part);
    }
    return `${open}${lt}${up}${parts.join('/')}${gt}${close}`;
  });
}

/** Writes one flashcard as its own small file in its deck's folder. What it was made from is never touched. */
export async function createFlashcard(drafts: Drafts, card: NewFlashcard): Promise<{ card: Card; text: string }> {
  const deck = cleanDeckName(card.deck) || 'Flashcards';
  const own = (text: string) => {
    const moved = card.source && 'card' in card.source ? movedLinks(text, card.source.card, deck) : text;
    return moved.replace(/\[\^[^\]\s]+\](?!:)/g, '').trim(); // a footnote's text stays with the note
  };
  const front = own(card.front), back = own(card.back);
  if (!front && !back) throw new Error('Write something on the flashcard first.');
  if (card.type === 'cloze' && !(front.match(FLASHCARD_CLOZE))) throw new Error('Hide at least one word first.');
  if (isManuscript(`${deck}/`)) throw new Error('A deck can’t be inside your writing folder.');
  await makeDeckFolder(drafts.vault.fs, deck);
  const link = sourceLink(card.source);
  const text = `---\nuid: ${newUid()}\nnotebauer_kind: flashcard\n${card.type === 'reverse' ? 'flashcard: reverse\n' : ''}---\n${front}\n`
    + (card.type !== 'cloze' || back ? `\n%% back %%\n\n${back}\n` : '') + (link ? `\n%% source %%\n\n${link}\n` : '');
  const made = await drafts.publish(deck === 'Default' ? '' : deck, flashcardName(front || back), text, true, false);
  return { card: made, text };
}

/** Writes the question a flashcard was saved without. Returns the new text. */
export async function writeQuestion(drafts: Drafts, path: string, question: string): Promise<string> {
  const text = await drafts.vault.read(path), card = parseFlashcard(path, text), asked = question.trim();
  if (!asked) throw new Error('Write the question first.');
  if (!card || card.front) throw new Error('This flashcard has a question already.');
  const split = FLASHCARD_BACK.exec(text)!;
  return drafts.vault.save(path, text, `${text.slice(0, split.index).trimEnd()}\n${asked}\n\n${text.slice(split.index)}`);
}

/** Moves chosen flashcards to the Trash. Notes that only have questions in them stay. */
export async function trashFlashcards(drafts: Drafts, paths: string[]): Promise<{ trashed: string[]; staying: number }> {
  const trashed: string[] = [];
  let staying = 0;
  for (const path of paths) {
    if (!isStudyCard(await drafts.vault.read(path))) { staying++; continue; }
    await drafts.vault.fs.trash(path);
    trashed.push(path);
  }
  return { trashed, staying };
}

/** Takes back a flashcard just made, unless it has been changed since. */
export async function undoFlashcard(drafts: Drafts, id: string, text: string): Promise<boolean> {
  const fs = drafts.vault.fs;
  if ((await fs.readText(id)) !== text) return false;
  await fs.trash(id);
  return true;
}

/** A file name from a flashcard's words. */
function flashcardName(text: string): string {
  return cleanTitle(text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1').replace(/<[^>]+>|[*_`=~$▶]|^\s*(?:#+|>)\s+/gm, ' ')).slice(0, 60).trim() || 'Flashcard';
}

// ---------- importing ----------

export const SOUND_FORMATS: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };

/** What the vault already has, so importing a deck twice adds only what is new. */
export function knownCards(cards: Flashcard[]): KnownCards {
  return {
    guids: cards.map(card => card.guid).filter(Boolean),
    // A card with Anki's ID is recognised by it alone: two notes may well ask the same question.
    keys: cards.filter(card => !card.guid).flatMap(card => [frontKey(card.deck, card.front), wholeKey(card.front, card.back)]),
  };
}

/** Saves a picture or recording in Attachments; the same file is never kept twice. */
async function saveMedia(fs: FileSystem, name: string, bytes: Uint8Array): Promise<string | null> {
  const dot = name.lastIndexOf('.'), ext = name.slice(dot + 1).toLowerCase();
  if (dot < 1 || !IMAGE_FORMATS.has(ext) && !(ext in SOUND_FORMATS)) return null;
  const stem = name.slice(0, dot).replace(/[\\/:\u0000-\u001f]/g, ' ').replace(/^\.+/, '').trim() || 'Anki';
  await makeDeckFolder(fs, 'Attachments');
  for (let number = 1; ; number++) {
    const path = `Attachments/${number === 1 ? stem : `${stem} ${number}`}.${ext}`;
    try { await fs.writeBytes(path, bytes, { createOnly: true }); return path; }
    catch (error) {
      if (!(error instanceof ExistsError)) throw error;
      const there = await fs.readBytes(path);
      if (there.length === bytes.length && there.every((byte, i) => byte === bytes[i])) return path;
    }
  }
}

export interface ImportResult { created: Array<{ id: string; text: string }>; error: string | null }

/** Writes imported cards into their decks' folders, with their pictures, recordings and review progress. Stops at the
 *  first card that can't be written and says how far it got; importing again carries on from there. */
export async function importFlashcards(drafts: Drafts, cards: ImportCard[], readMedia: (name: string) => Promise<Uint8Array | null>,
  progress: (done: number) => void = () => {}): Promise<ImportResult> {
  const fs = drafts.vault.fs;
  const created: ImportResult['created'] = [], schedules: FlashcardData['items'] = {};
  const media = new Map<string, string | null>();
  let error: string | null = null;
  try {
    for (const card of cards) {
      for (const name of card.media) {
        if (media.has(name)) continue;
        const bytes = await readMedia(name);
        media.set(name, bytes && await saveMedia(fs, name, bytes));
      }
      const folder = card.deck === 'Default' ? '' : card.deck;
      const place = `${folder ? `${folder}/` : ''}card.md`;
      const own = (text: string) => text.replace(/(!?)\[([^\]]*)\]\(anki:([^)]+)\)/g, (_all, image, label, encoded) => {
        const path = media.get(decodeURIComponent(encoded));
        if (!path) return image ? '' : label;
        const markdown = imageMarkdown(path, place);
        return image ? markdown : `[${label}]${markdown.slice(markdown.indexOf(']('  ) + 1)}`;
      });
      const uid = newUid();
      const header = ['---', `uid: ${uid}`, 'notebauer_kind: flashcard', ...(card.type === 'reverse' || card.type === 'typed' ? [`flashcard: ${card.type}`] : []),
        ...(card.guid ? [`anki_guid: "${card.guid}"`] : []), ...(card.tags ? [`anki_tags: "${card.tags}"`] : []), '---'].join('\n');
      const text = `${header}\n${flashcardTemplate(card.type, own(card.front), own(card.back))}${card.type === 'cloze' && card.back ? `\n%% back %%\n\n${own(card.back)}\n` : ''}`;
      const name = flashcardName(card.front);
      const { id } = await drafts.publish(folder, name, text, true, false);
      created.push({ id, text });
      for (const [side, schedule] of Object.entries(card.schedules)) schedules[`${uid}#${side}`] = schedule;
      progress(created.length);
    }
  } catch (problem) { error = problem instanceof Error ? problem.message : String(problem); }
  if (Object.keys(schedules).length) {
    // Another window may be saving an answer at this moment: read again and add to what is there now.
    for (let attempt = 0; ; attempt++) {
      const { data, revision } = await readFlashcardData(drafts);
      try { await writeFlashcardData(drafts, revision, { ...data, items: { ...data.items, ...schedules } }); break; }
      catch (problem) { if (attempt >= 4) { error ??= 'The cards are in, but their review progress couldn’t be saved.'; break; } }
    }
  }
  return { created, error };
}
