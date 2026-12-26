// Moving and renaming cards and folders with links following, card type changes, the Exposition
// order file, manual order and Trash. Port of relocate.rs, manuscript_order.rs, order.rs and the
// board-following part of library.rs (Swift's CardMutationService).
//
// Contract with the app:
// - The app saves affected drafts first. `expected` holds the text it last saved for files it has
//   open; a file whose disk text differs is reported and nothing is written.
// - Every file is checked again just before it is written.
// - All or nothing: on a failure, finished steps are undone.
import { ConflictError, visible } from './fs.ts';
import { cardId, folded, HEADER, OPENING, authoredTitle } from './text.ts';
import { cleanTitle, draftKind, Drafts, FOLDERS, keepKind, setField, fieldRange, type DraftKind } from './drafts.ts';
import { followFlashcards } from './flashcard-cards.ts';
import { linkMapping, rewriteLinks } from './relink.ts';
import { titleFollowingName } from './filename-policy.ts';
import { describe, isManuscript, isManuscriptFolder, LEGACY_MANUSCRIPT_ROOT, MANUSCRIPT_ROOT, requireAll, type Card, type Vault } from './vault.ts';

export type Relocation =
  | { kind: 'moveCard'; id: string; folder: string }
  | { kind: 'moveCards'; ids: string[]; folder: string; preserveKind?: boolean; asCard?: boolean }
  | { kind: 'moveManuscripts'; ids: string[]; folder: string; entries: string[]; expectedOrder?: string | null }
  | { kind: 'renameCard'; id: string; title: string }
  | { kind: 'followTitle'; id: string }
  | { kind: 'changeCardType'; id: string; cardType: string; parent?: string | null; timestamp?: string | null; confirmedDestination?: string | null }
  | { kind: 'moveFolder'; path: string; into: string; preserveKind?: boolean }
  | { kind: 'renameFolder'; path: string; name: string; preserveKind?: boolean }
  /** Only for moving the old manuscript folder to the new one; see migrateManuscripts. */
  | { kind: 'moveLegacyManuscripts'; path: string; to: string };

export interface Moved { from: string; to: string }

export interface Relocated {
  moved: Moved[];
  folder: Moved | null;
  updated: Array<{ id: string; text: string }>;
  cards: Card[];
  affected: string[];
  boardsUpdated: boolean;
  boardsWarning: string | null;
}

/** Keeps the search index current as files move and change. */
export interface IndexHooks {
  forget(id: string): void;
  remember(id: string, text: string): void;
}

interface Plan {
  moves: Moved[];
  folder: Moved | null;
  manuscriptOrder: { folder: string; entries: string[]; expectedOrder: string | null } | null;
  writes: Array<[id: string, text: string, original: string]>;
  untouched: Array<[id: string, original: string]>;
}

type Commit = (moves: Moved[], folder: Moved | null) => Promise<void>;

const ORDER_FILE = '.kaster-order';
const BOARDS_FILE = '.kaster-boards.json';
const DATE_ID = /^((?:[0-9]{12}|[0-9]{8}|[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[0-9]{4})?)(?:-[0-9]{2,})?(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)/;
const LUHMANN_ID = /^([0-9]+(?:[A-Za-z]+[0-9]*)*)(?:[ _-]|$)/;
const DEBATE_ID = /^((?:AFF|NEG|DEF)-[0-9]+(?:[a-z]+[0-9]*)*(?:-(?:OB|EV|AR|RE|NT)-[0-9]+(?:[a-z]+[0-9]*)*)*)(?:[ _-]|$)/i;
const FILENAME_POLICY = /^kaster_filename:[^\r\n]*/m;
const CARD_TYPE = /^card_type:[^\r\n]*/m;
const ORDER = /^order:[^\r\n]*/m;

export class InvalidRequest extends Error {}
const invalid = (message: string) => new InvalidRequest(message);
const stale = (id: string) => new Error(`${id} changed on disk. Save or reopen it, then try again.`);
export const staleOrder = () => new Error('The exposition order changed on disk. Try the reorder again.');

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
const parentOf = (id: string) => { const slash = id.lastIndexOf('/'); return slash < 0 ? '' : id.slice(0, slash); };
const fileName = (id: string) => id.split('/').pop() ?? id;
const withoutMd = (id: string) => (id.toLowerCase().endsWith('.md') ? id.slice(0, -3) : id);
const orderNames = (text: string) => text.split(/[\n\r\u0085\u000b\u000c\u2028\u2029]/).filter(Boolean);

function folderCardKind(id: string): string | null {
  const slash = id.indexOf('/');
  if (slash < 0) return null;
  const top = id.slice(0, slash).toLowerCase();
  return ['zettel', 'quick', 'research', 'bibliography'].includes(top) ? top : null;
}

/** Swift's NoteEditing.setTitle: replace the first `# ` heading after the front matter, or add one. */
export function setTitle(title: string, text: string): string {
  const safe = title.split(/\r?\n/).join(' ');
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const header = HEADER.exec(text);
  if (OPENING.test(text) && !header) return text;
  const bom = text.startsWith('﻿') ? 1 : 0;
  const bodyStart = header ? header[0].length : bom;
  let offset = bodyStart;
  for (const line of text.slice(bodyStart).split(/(?<=\n)/)) {
    const content = line.replace(/[\r\n]+$/, '');
    if (content.startsWith('# ')) return `${text.slice(0, offset)}# ${safe}${text.slice(offset + content.length)}`;
    offset += line.length;
  }
  const before = bodyStart > bom && !text.slice(0, bodyStart).endsWith('\n') ? newline : '';
  return `${text.slice(0, bodyStart)}${before}# ${safe}${newline}${newline}${text.slice(bodyStart)}`;
}

/** Swift's "kaster_filename: explicit": the filename was chosen, so automatic renaming leaves it. */
const explicitFilename = (text: string) => setField(text, FILENAME_POLICY, 'kaster_filename: explicit');

/** Swift's retitledFilename: Zettel cards with an ID use "21-3a-Title"; a filename ID keeps its separator. */
export function retitledFilename(id: string, text: string, title: string): string | null {
  const safe = cleanTitle(title);
  if (!safe) return null;
  if (id.includes('/') && id.split('/')[0].toLowerCase() === 'zettel') {
    let number: string | null = null;
    try { number = cardId(text); } catch { /* malformed: fall through */ }
    if (number) return `${number.replace(/[/,]/g, '-')}-${safe}.md`;
  }
  const stem = withoutMd(fileName(id));
  const found = [DEBATE_ID, DATE_ID, LUHMANN_ID].map(pattern => pattern.exec(stem)?.[1]).filter((value): value is string => Boolean(value))
    .reduce<string | null>((best, value) => (best === null || value.length > best.length ? value : best), null);
  if (found === null) return `${safe}.md`;
  return `${found}${stem[found.length] ?? ' '}${safe}.md`;
}

/** The text with `order: value` in its front matter, or null when it already has it. */
export function setOrder(text: string, value: string): string | null {
  const range = fieldRange(text, ORDER);
  if (range && range[0] !== range[1]) {
    const current = text.slice(range[0], range[1]).replace(/^order:/, '').trim().replace(/^['"]+|['"]+$/g, '');
    if (current === value) return null;
  }
  return setField(text, ORDER, `order: ${value}`);
}

/** Swift's BoardFiles.following: pins and folder boards follow moved cards and folders. */
export function followMoves(boards: Array<Record<string, any>>, moved: Moved[], folder: Moved | null): boolean {
  const strip = (id: string) => (id.endsWith('.md') || id.endsWith('.MD') ? id.slice(0, -3) : id);
  const paths = new Map(moved.map(entry => [strip(entry.from), strip(entry.to)]));
  const manuscripts = new Map(moved.map(entry => [entry.from, entry.to]));
  let changed = false;
  for (const board of boards) {
    const manuscript = typeof board.manuscript === 'string' ? manuscripts.get(board.manuscript) : undefined;
    if (manuscript !== undefined) { board.manuscript = manuscript; changed = true; }
    const source = board.sourceFolder;
    if (folder && typeof source === 'string' && (source === folder.from || source.startsWith(`${folder.from}/`))) {
      const path = folder.to + source.slice(folder.from.length);
      board.sourceFolder = path;
      board.name = path;
      changed = true;
    }
    if (Array.isArray(board.pins)) {
      for (const pin of board.pins) {
        const next = typeof pin?.path === 'string' ? paths.get(pin.path) : undefined;
        if (next !== undefined) { pin.path = next; changed = true; }
      }
    }
  }
  return changed;
}

export class Relocator {
  readonly vault: Vault;
  readonly drafts: Drafts;
  private hooks: IndexHooks | null;

  constructor(vault: Vault, hooks: IndexHooks | null = null) {
    this.vault = vault;
    this.drafts = new Drafts(vault);
    this.hooks = hooks;
  }

  private get fs() { return this.vault.fs; }

  // ---- paths ----

  /** A card file: an .md path whose parts are real folders and a regular file. */
  private async cardPath(id: string): Promise<string> {
    const message = 'Invalid vault card path.';
    if (!id.toLowerCase().endsWith('.md')) throw invalid(message);
    const parts = id.split('/');
    for (let i = 0; i < parts.length; i++) {
      if (!visible(parts[i])) throw invalid(message);
      const info = await this.fs.stat(parts.slice(0, i + 1).join('/'));
      if (!info) throw new Error(`${id} is no longer in the vault.`);
      if (info.kind !== (i === parts.length - 1 ? 'file' : 'directory')) throw invalid(message);
    }
    return id;
  }

  /** Whether a folder exists ("" is the vault). Throws for invalid or non-folder paths. */
  private async folderExists(path: string): Promise<boolean> {
    if (!path) return true;
    const parts = path.split('/');
    for (let i = 0; i < parts.length; i++) {
      if (!visible(parts[i]) || parts[i] === '..') throw invalid('Invalid vault folder path.');
      const info = await this.fs.stat(parts.slice(0, i + 1).join('/'));
      if (!info) return false;
      if (info.kind !== 'directory') throw invalid('Invalid vault folder path.');
    }
    return true;
  }

  private async sameFile(a: string, b: string): Promise<boolean> {
    const [first, second] = await Promise.all([this.fs.stat(a), this.fs.stat(b)]);
    return Boolean(first?.identity && first.identity === second?.identity);
  }

  /** True when something other than `self` is already at `path`. */
  private async taken(path: string, self: string): Promise<boolean> {
    return (await this.fs.stat(path)) !== null && !(await this.sameFile(path, self));
  }

  private async moveDestination(folder: string): Promise<void> {
    let exists: boolean;
    try { exists = await this.folderExists(folder); } catch { throw invalid('Choose a folder in this vault.'); }
    if (!exists && folder.toLowerCase() !== FOLDERS.manuscript.toLowerCase()) throw invalid('Choose a folder in this vault.');
  }

  private async uniqueName(folder: string, filename: string, excluding: string): Promise<string> {
    const dot = filename.lastIndexOf('.');
    const [base, extension] = dot < 0 ? [filename, 'md'] : [filename.slice(0, dot), filename.slice(dot + 1)];
    let candidate = filename;
    for (let counter = 2; await this.taken(join(folder, candidate), excluding); counter++) candidate = `${base} ${counter}.${extension}`;
    return candidate;
  }

  /** Replaces a file's text if it still holds `original`. */
  private async replaceText(id: string, original: string, text: string, label = id) {
    if (await this.fs.readText(id) !== original) throw stale(label);
    try {
      await this.fs.writeText(id, text, { expected: original });
    } catch (error) {
      if (error instanceof ConflictError) throw stale(label);
      throw error;
    }
  }

  /** Renames without replacing an existing item (a case-only rename of the same file is allowed). */
  private async moveItem(from: string, to: string) {
    if (await this.taken(to, from)) throw new Error(`${fileName(to)} already exists there.`);
    await this.fs.rename(from, to);
  }

  // ---- manuscript order ----

  private async readOrder(path: string): Promise<string | null> {
    const info = await this.fs.stat(path);
    if (!info) return null;
    if (info.kind !== 'file') throw new Error('The exposition order must be a regular file.');
    return this.fs.readText(path);
  }

  async manuscriptOrder(folder: string): Promise<string | null> {
    if (!isManuscriptFolder(folder)) throw new Error('Choose a folder in Manuscripts.');
    if (!(await this.folderExists(folder))) return null;
    return this.readOrder(join(folder, ORDER_FILE));
  }

  /** Writes one entry name per line in the folder, if the file still holds `expected`. */
  async saveManuscriptOrder(folder: string, entries: string[], expected: string | null): Promise<string> {
    if (!isManuscriptFolder(folder)) throw new Error('Choose a folder in Manuscripts.');
    if (!(await this.folderExists(folder))) throw invalid('Invalid vault folder path.');
    const path = join(folder, ORDER_FILE);
    const seen = new Set<string>();
    for (const name of entries) {
      if (!visible(name) || name.includes('/') || orderNames(name)[0] !== name || seen.has(name)) throw new Error('Choose distinct expositions or folders in Manuscripts.');
      seen.add(name);
      const info = await this.fs.stat(join(folder, name));
      if (!info || !(info.kind === 'directory' || (info.kind === 'file' && name.toLowerCase().endsWith('.md')))) throw staleOrder();
    }
    const text = `${entries.join('\n')}\n`;
    if (await this.readOrder(path) !== expected) throw staleOrder();
    if (expected !== null) {
      if (expected !== text) await this.replaceText(path, expected, text, 'The exposition order');
    } else {
      try { await this.fs.writeText(path, text, { createOnly: true }); } catch { throw staleOrder(); }
    }
    return text;
  }

  private async restoreManuscriptOrder(folder: string, original: string | null, written: string) {
    const path = join(folder, ORDER_FILE);
    if (original !== null) return this.replaceText(path, written, original, 'The exposition order');
    if (await this.readOrder(path) !== written) throw staleOrder();
    await this.fs.remove(path);
  }

  private async manuscriptOrderRename(moved: Moved): Promise<[string, string, string] | null> {
    const from = parentOf(moved.from), to = parentOf(moved.to);
    if (!moved.from.includes('/') || !moved.to.includes('/') || from !== to || !isManuscriptFolder(from)) return null;
    const path = join(from, ORDER_FILE);
    const original = await this.readOrder(path);
    const before = fileName(moved.from), after = fileName(moved.to);
    if (original === null) return null;
    const oldKey = before.normalize('NFC'), newKey = after.normalize('NFC');
    const names = orderNames(original);
    // A moved-out chapter may still have a slot under the destination name.
    const updated: string[] = [];
    let placed = false;
    for (const name of names) {
      const key = name.normalize('NFC');
      if (key === oldKey) {
        if (!placed) updated.push(after);
        placed = true;
      } else if (key !== newKey) updated.push(name);
    }
    if (!placed && updated.length === names.length) return null;
    return [path, original, `${updated.join('\n')}\n`];
  }

  // ---- planning ----

  private async planCardMoves(ids: string[], folder: string): Promise<Moved[]> {
    await this.moveDestination(folder);
    const sources = new Set<string>(), names = new Set<string>();
    const moves: Moved[] = [];
    for (const id of ids) {
      if (sources.has(id)) continue;
      sources.add(id);
      await this.cardPath(id);
      const name = fileName(id);
      const to = join(folder, name);
      if (to === id) continue;
      if (names.has(folded(name)) || await this.taken(to, id)) {
        throw invalid(`${name} already exists in ${folder || 'the vault'} or in the selection.`);
      }
      names.add(folded(name));
      moves.push({ from: id, to });
    }
    return moves;
  }

  private async planFolder(path: string, to: string, into: string): Promise<Moved> {
    if (!path) throw invalid('The vault itself cannot be moved.');
    const root = FOLDERS.manuscript.toLowerCase();
    if (root === path.toLowerCase() || root.startsWith(`${path.toLowerCase()}/`)) throw invalid('The Manuscripts folder stays in place.');
    let exists = false;
    try { exists = await this.folderExists(path); } catch { /* reported below */ }
    if (!exists) throw invalid('That folder is no longer in the vault.');
    await this.moveDestination(into);
    if (into === path || into.startsWith(`${path}/`)) throw invalid('A folder cannot move inside itself.');
    if (await this.taken(join(into, fileName(to)), path)) throw invalid(`A folder named ${fileName(to)} already exists there.`);
    return { from: path, to };
  }

  private async plan(request: Relocation): Promise<Plan> {
    const { texts } = requireAll(await this.vault.listWithFolders()); // a card not here yet may link to what moves
    const read = async (id: string) => texts.get(id) ?? this.vault.read(id);
    let moves: Moved[] = [];
    let folder: Moved | null = null;
    let manuscriptOrder: Plan['manuscriptOrder'] = null;
    let renamed: [string, string] | null = null;
    switch (request.kind) {
      case 'moveCard': moves = await this.planCardMoves([request.id], request.folder); break;
      case 'moveCards': moves = await this.planCardMoves(request.ids, request.folder); break;
      case 'moveManuscripts': {
        const expectedOrder = request.expectedOrder ?? null;
        if (!isManuscriptFolder(request.folder) || request.ids.some(id => !isManuscript(id))) throw invalid('Choose expositions and a destination in Manuscripts.');
        if (await this.manuscriptOrder(request.folder) !== expectedOrder) throw staleOrder();
        moves = await this.planCardMoves(request.ids, request.folder);
        if (!moves.length || moves.some(entry => !request.entries.includes(fileName(entry.to)))) throw invalid('Choose a position for each exposition in the destination folder.');
        manuscriptOrder = { folder: request.folder, entries: request.entries, expectedOrder };
        break;
      }
      case 'renameCard': {
        const { id } = request;
        const title = request.title.trim();
        await this.cardPath(id);
        let name: string;
        if (describe(id, await read(id), null).manuscript) {
          const clean = cleanTitle(withoutMd(title));
          if (!clean) throw invalid('Enter an exposition filename.');
          name = `${clean}.md`;
          if (await this.taken(join(parentOf(id), name), id)) throw new Error('An exposition with that name already exists.');
        } else {
          const text = await read(id);
          const filename = retitledFilename(id, text, title);
          if (!filename) throw invalid('Enter a title.');
          renamed = [id, explicitFilename(setTitle(title, text))];
          name = await this.uniqueName(parentOf(id), filename, id);
        }
        const to = join(parentOf(id), name);
        if (to !== id) moves.push({ from: id, to });
        break;
      }
      case 'followTitle': {
        // Swift's followSavedTitle: an automatic card's file takes its title's name; links follow,
        // and the card stays automatic. Nothing moves when it's explicit or already so named.
        const { id } = request;
        await this.cardPath(id);
        if (describe(id, await read(id), null).manuscript) break;
        const name = titleFollowingName(id, await read(id));
        if (!name) break;
        const to = join(parentOf(id), await this.uniqueName(parentOf(id), name, id));
        if (to !== id) moves.push({ from: id, to });
        break;
      }
      case 'changeCardType': {
        const { id } = request;
        const kind: DraftKind = draftKind(request.cardType);
        await this.cardPath(id);
        const text = await read(id);
        const card = describe(id, text, null);
        if (card.manuscript || kind === 'manuscript') throw invalid('Choose a card type for a Markdown card.');
        let next = await this.drafts.changeCardType(kind, text, request.parent ?? null, request.timestamp ?? null);
        const body = text.slice(HEADER.exec(text)?.[0].length ?? 0);
        const heading = body.split(/\r?\n/).map(line => line.replace(/^﻿/, '')).find(line => line.startsWith('# '))?.slice(2).trim() || null;
        const stem = withoutMd(fileName(id));
        let title = heading ?? authoredTitle(text, false);
        if (!title) {
          const prefix = (card.number ?? '').replace(/[/,]/g, '-');
          const rest = prefix && stem.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase() ? stem.slice(prefix.length).replace(/^[ _-]+|[ _-]+$/g, '') : '';
          title = rest || stem;
        }
        if (!heading) next = setTitle(title, next);
        const clean = cleanTitle(title);
        if (!clean) throw invalid('Enter a title.');
        let filename = `${clean}.md`;
        if (kind === 'zettel') {
          const number = cardId(next);
          if (!number) throw invalid('The card needs an ID.');
          await this.drafts.checkNumber(number, id);
          filename = `${cleanTitle(number.replace(/[/,]/g, '-'))}-${clean}.md`;
        }
        const directory = FOLDERS[kind];
        const to = join(directory, await this.uniqueName(directory, filename, id));
        if (request.confirmedDestination != null && request.confirmedDestination !== to) throw new Error('The destination changed. Review the new location and try again.');
        if (to !== id) moves.push({ from: id, to });
        renamed = [id, next];
        break;
      }
      case 'moveFolder':
        folder = await this.planFolder(request.path, join(request.into, fileName(request.path)), request.into);
        break;
      case 'moveLegacyManuscripts': {
        const legacy = LEGACY_MANUSCRIPT_ROOT.toLowerCase();
        if (request.path.toLowerCase() !== legacy && !request.path.toLowerCase().startsWith(`${legacy}/`)) throw invalid('Only the old Workspaces/Exposition folder moves this way.');
        if (await this.fs.stat(request.to)) throw invalid(`${request.to} already exists.`);
        folder = { from: request.path, to: request.to };
        break;
      }
      case 'renameFolder': {
        const name = cleanTitle(request.name).trim();
        if (!name || !visible(name)) throw invalid('Enter a folder name.');
        const into = parentOf(request.path);
        folder = await this.planFolder(request.path, join(into, name), into);
        break;
      }
    }
    if (folder) {
      const prefix = `${folder.from}/`;
      const inside = [...texts.keys()].filter(id => id.startsWith(prefix)).sort();
      moves.push(...inside.map(id => ({ from: id, to: `${folder!.to}/${id.slice(prefix.length)}` })));
    }
    const mapping = linkMapping([...texts.keys()].map(withoutMd), moves.map(entry => [withoutMd(entry.from), withoutMd(entry.to)]));
    const destinations = new Map(moves.map(entry => [entry.from, entry.to]));
    const writes: Plan['writes'] = [];
    for (const id of [...texts.keys()].sort()) {
      const original = texts.get(id)!;
      let base = renamed && renamed[0] === id ? renamed[1] : original;
      const destination = destinations.get(id);
      if (destination && 'preserveKind' in request && request.preserveKind) {
        base = keepKind(destination, base, describe(id, original, null).kind);
      } else if (destination && request.kind === 'moveCards' && request.asCard) {
        base = keepKind(destination, base, folderCardKind(destination) ?? 'quick');
      } else if (request.kind === 'changeCardType' && request.id === id) {
        base = keepKind(destination ?? id, base, request.cardType);
      } else if (destination && isManuscript(destination) && !isManuscript(id)) {
        base = keepKind(destination, base, 'manuscript');
      } else if (destination !== undefined && folderCardKind(destination) === null && !isManuscript(destination)) {
        const kind = describe(id, original, null).kind;
        if ((kind === 'research' || kind === 'bibliography') && describe(destination, base, null).kind !== kind) {
          base = setField(base, CARD_TYPE, `card_type: ${kind}`);
        }
      }
      const updated = rewriteLinks(base, mapping) ?? base;
      if (updated !== original) writes.push([id, updated, original]);
    }
    const written = new Set(writes.map(([id]) => id));
    const untouched: Plan['untouched'] = [];
    for (const entry of moves) if (!written.has(entry.from)) untouched.push([entry.from, await read(entry.from)]);
    return { moves, folder, manuscriptOrder, writes, untouched };
  }

  // ---- applying ----

  /** Moves or renames; links follow. With `dryRun`, only reports what would change. */
  async relocate(request: Relocation, expected: Record<string, string> = {}, dryRun = false,
    preparedIds: string[] | null = null, commit?: Commit): Promise<Relocated> {
    const plan = await this.plan(request);
    for (const [id, , original] of plan.writes) if (id in expected && expected[id] !== original) throw stale(id);
    for (const [id, original] of plan.untouched) if (id in expected && expected[id] !== original) throw stale(id);
    const affected = [...new Set([...plan.writes.map(([id]) => id), ...plan.untouched.map(([id]) => id)])].sort();
    if (preparedIds && affected.some(id => !preparedIds.includes(id))) {
      throw new Error('More cards would change than the workspace prepared. Try the file action again.');
    }
    const result: Relocated = { moved: plan.moves, folder: plan.folder, updated: [], cards: [], affected, boardsUpdated: false, boardsWarning: null };
    if (dryRun) return result;
    for (const [id, original] of plan.untouched) if (await this.vault.read(id) !== original) throw stale(id);
    await this.apply(plan, commit ?? (async (moves, folder) => {
      const outcome = await this.followBoards(moves, folder);
      result.boardsUpdated = outcome.updated;
      result.boardsWarning = outcome.warning;
    }));
    // The files have moved; not being able to update the review file is no reason to undo that.
    await followFlashcards(this.fs, plan.moves).catch(() => {});
    const newId = (id: string) => plan.moves.find(entry => entry.from === id)?.to ?? id;
    result.updated = plan.writes.map(([id, text]) => ({ id: newId(id), text })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const texts = new Map(result.updated.map(entry => [entry.id, entry.text]));
    for (const [id, original] of plan.untouched) texts.set(newId(id), original);
    for (const entry of plan.moves) this.hooks?.forget(entry.from);
    for (const id of [...new Set([...plan.moves.map(entry => entry.to), ...texts.keys()])].sort()) {
      const text = texts.get(id) ?? await this.vault.read(id);
      result.cards.push(await this.vault.describeFile(id, text));
      this.hooks?.remember(id, text);
    }
    return result;
  }

  /** Writes, then moves; on any failure, undoes what was done. */
  private async apply(plan: Plan, commit: Commit) {
    const orderChanges = [];
    for (const entry of [...(plan.folder ? [plan.folder] : []), ...plan.moves]) orderChanges.push(await this.manuscriptOrderRename(entry));
    const written: Array<[string, string, string]> = [];
    const moved: Array<[string, string]> = [];
    const made: string[] = [];
    let placedOrder: string | null = null;
    try {
      for (const [id, text, original] of plan.writes) {
        await this.cardPath(id);
        await this.replaceText(id, original, text);
        written.push([id, original, text]);
      }
      const steps: Array<[string, string]> = plan.folder ? [[plan.folder.from, plan.folder.to]] : plan.moves.map(entry => [entry.from, entry.to]);
      for (const [from, to] of steps) {
        if (!plan.folder) await this.cardPath(from);
        const destination = parentOf(to);
        if (!(await this.folderExists(destination))) {
          const parts = destination.split('/');
          for (let i = 1; i <= parts.length; i++) {
            const prefix = parts.slice(0, i).join('/');
            if (await this.folderExists(prefix)) continue;
            await this.fs.mkdir(prefix);
            made.push(prefix);
          }
        }
        await this.moveItem(from, to);
        moved.push([from, to]);
      }
      for (const change of orderChanges) {
        if (!change) continue;
        const [path, original, text] = change;
        await this.replaceText(path, original, text, 'The exposition order');
        written.push([path, original, text]);
      }
      if (plan.manuscriptOrder) {
        const { folder, entries, expectedOrder } = plan.manuscriptOrder;
        placedOrder = await this.saveManuscriptOrder(folder, entries, expectedOrder);
      }
      await commit(plan.moves, plan.folder);
    } catch (error) {
      if (placedOrder !== null && plan.manuscriptOrder) {
        await this.restoreManuscriptOrder(plan.manuscriptOrder.folder, plan.manuscriptOrder.expectedOrder, placedOrder).catch(() => {});
      }
      for (const [from, to] of moved.reverse()) await this.fs.rename(to, from).catch(() => {});
      for (const folder of made.reverse()) {
        if (!(await this.fs.list(folder).catch(() => [1])).length) await this.fs.remove(folder).catch(() => {});
      }
      for (const [id, original, text] of written.reverse()) await this.replaceText(id, text, original, '').catch(() => {});
      throw error;
    }
  }

  /** Rewrites the board file to follow a move, if it still holds what it held before. */
  private async followBoards(moves: Moved[], folder: Moved | null): Promise<{ updated: boolean; warning: string | null }> {
    if (!moves.length && !folder) return { updated: false, warning: null };
    const manuscriptMove = [...moves, ...(folder ? [folder] : [])].some(entry => isManuscriptFolder(entry.from) || isManuscriptFolder(entry.to));
    try {
      const original = await this.readOrder(BOARDS_FILE).catch(error => { throw error; });
      if (original === null) return { updated: false, warning: null };
      const boards = JSON.parse(original);
      if (!Array.isArray(boards) || !followMoves(boards, moves, folder)) return { updated: false, warning: null };
      await this.replaceText(BOARDS_FILE, original, JSON.stringify(boards), 'Boards');
      return { updated: true, warning: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (manuscriptMove) throw new Error(`Could not update the exposition’s research stacks: ${message}`);
      return { updated: false, warning: `The cards moved, but boards could not follow: ${message}` };
    }
  }

  // ---- moving the old manuscript folder ----

  /**
   * Moves manuscripts from Manuscripts (Swift's place, hidden from view in the Library) to
   * the top-level Manuscripts folder, links and research stacks following. When Manuscripts already
   * exists, each item moves in unless its name is taken; those stay behind and are reported.
   * Returns a message for what stayed behind, or null.
   */
  async migrateManuscripts(): Promise<string | null> {
    const legacy = await this.fs.stat(LEGACY_MANUSCRIPT_ROOT);
    if (legacy?.kind !== 'directory') {
      await this.repairLegacyBoardPaths();
      return null;
    }
    const entries = (await this.fs.list(LEGACY_MANUSCRIPT_ROOT)).filter(entry => visible(entry.name));
    if (!(await this.fs.stat(MANUSCRIPT_ROOT))) {
      await this.relocate({ kind: 'moveLegacyManuscripts', path: LEGACY_MANUSCRIPT_ROOT, to: MANUSCRIPT_ROOT });
    } else {
      for (const entry of entries) {
        const to = join(MANUSCRIPT_ROOT, entry.name);
        if (await this.fs.stat(to)) continue;
        await this.relocate({ kind: 'moveLegacyManuscripts', path: join(LEGACY_MANUSCRIPT_ROOT, entry.name), to });
      }
    }
    const left = (await this.fs.stat(LEGACY_MANUSCRIPT_ROOT)) ? (await this.fs.list(LEGACY_MANUSCRIPT_ROOT)).filter(entry => visible(entry.name)) : [];
    if (!left.length) {
      for (const path of [LEGACY_MANUSCRIPT_ROOT, 'Workspaces']) {
        const rest = await this.fs.list(path).catch(() => null);
        if (rest && rest.every(entry => !visible(entry.name) && entry.kind === 'file' && /^\.(DS_Store|kaster-order)$/.test(entry.name))) {
          for (const entry of rest) await this.fs.remove(join(path, entry.name)).catch(() => {});
          await this.fs.remove(path).catch(() => {});
        }
      }
      return null;
    }
    return `Some expositions stayed in ${LEGACY_MANUSCRIPT_ROOT} because Manuscripts already has items with the same names: ${left.map(entry => entry.name).join(', ')}.`;
  }

  /**
   * Research stacks and pins that still name Workspaces/Exposition/… after the manuscripts moved
   * (a move interrupted before the board file was updated, as the iPhone's crash of 11 Dec did) are
   * pointed at the same file in Manuscripts, when it is there.
   */
  async repairLegacyBoardPaths(): Promise<boolean> {
    // Runs as the vault opens, so it doesn't wait for iCloud to bring the file; the next opening sees to it.
    const original = this.fs.readTexts ? (await this.fs.readTexts([BOARDS_FILE]))[0]?.text ?? null : await this.readOrder(BOARDS_FILE).catch(() => null);
    if (original === null || !original.includes(`${LEGACY_MANUSCRIPT_ROOT}/`)) return false;
    let boards: Array<Record<string, any>>;
    try { boards = JSON.parse(original); } catch { return false; }
    if (!Array.isArray(boards)) return false;
    const prefix = `${LEGACY_MANUSCRIPT_ROOT}/`;
    const moved = new Map<string, string>();
    const consider = async (path: unknown, extension: string) => {
      if (typeof path !== 'string' || !path.startsWith(prefix) || moved.has(path)) return;
      const to = `${MANUSCRIPT_ROOT}/${path.slice(prefix.length)}`;
      if (await this.fs.stat(to + extension).catch(() => null)) moved.set(path, to);
    };
    for (const board of boards) {
      await consider(board?.manuscript, '');
      for (const pin of Array.isArray(board?.pins) ? board.pins : []) await consider(pin?.path, '.md');
    }
    if (!moved.size) return false;
    const entries = [...moved].map(([from, to]) => ({ from, to }));
    if (!followMoves(boards, entries, null)) return false;
    await this.replaceText(BOARDS_FILE, original, JSON.stringify(boards), 'Boards');
    return true;
  }

  // ---- order and trash ----

  /** Saves a dragged Manual order: `order:` 10, 20, 30… on the cards whose value changes, all or none. */
  async saveManualOrder(ids: string[], expected: Record<string, string> = {}): Promise<{ updated: Array<{ id: string; text: string }>; cards: Card[] }> {
    const writes: Array<[string, string, string]> = [];
    for (const [index, id] of ids.entries()) {
      await this.cardPath(id);
      const original = await this.vault.read(id);
      if (id in expected && expected[id] !== original) throw stale(id);
      const updated = setOrder(original, String((index + 1) * 10));
      if (updated !== null) writes.push([id, original, updated]);
    }
    const done: typeof writes = [];
    try {
      for (const write of writes) { await this.replaceText(write[0], write[1], write[2]); done.push(write); }
    } catch (error) {
      for (const [id, original, updated] of done.reverse()) await this.replaceText(id, updated, original, '').catch(() => {});
      throw error;
    }
    const cards = [];
    for (const [id, , text] of writes) {
      cards.push(await this.vault.describeFile(id, text));
      this.hooks?.remember(id, text);
    }
    return { updated: writes.map(([id, , text]) => ({ id, text })), cards };
  }

  /** Moves a card to the system Trash after checking it still holds `expected`. */
  async trash(id: string, expected: string | null = null): Promise<string> {
    await this.cardPath(id);
    if (expected !== null && await this.vault.read(id).catch(() => null) !== expected) throw stale(id);
    await this.fs.trash(id);
    this.hooks?.forget(id);
    return id;
  }
}
