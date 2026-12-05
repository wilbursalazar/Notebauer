// The desktop interface's backend: the calls it made to Tauri (`invoke`, `listen` and window
// methods), answered by the shared core and the platform layer. Commands not ported yet reject
// with a clear message instead of failing silently.
import { Session } from '@notebauer/core/session.ts';
import { Boards } from '@notebauer/core/boards.ts';
import { externalUrl } from '@notebauer/core/external-links.ts';
import { saveIndexSubject } from '@notebauer/core/subjects.ts';
import { repairDuplicateUids } from '@notebauer/core/uid-repair.ts';
import { electronFileSystem, electronRecovery } from '../platform/electron-fs.ts';
import { buildJob, DEFAULT_LAYOUT, portraitFrom } from '@notebauer/core/typeset.ts';
import { pageImages } from './print-pages.js';
import { stageImages } from '@notebauer/core/assets.ts';
import { canvasGrayscaler } from '../platform/gray-image.ts';
import { saveAs } from '@notebauer/core/save-as.ts';
import { renameAttachment } from '@notebauer/core/attachments.ts';
import { cardNumberEdit, cardTemplate, suggestedCardName, colorEdit, draftKind, InputError, orientationEdit, removeTagEdit, templateDefaults, themeEdit } from '@notebauer/core/drafts.ts';
import { wasmTypesetter } from '../platform/wasm-typesetter.ts';
import typstLayout from '@notebauer/core/typst-layout.typ?raw';
import darkPlot from '@notebauer/core/dark-plot.typ?raw';

const bridge = () => {
  const universal = window.notebauer?.universal;
  if (!universal) throw new Error('This build needs the Notebauer desktop shell.');
  return universal;
};

let session = null;

function active(vaultKey) {
  if (!session) throw new Error('Open a vault first.');
  if (vaultKey !== undefined && vaultKey !== session.key) throw new Error('The active vault has changed.');
  return session;
}

// US Letter in points, the paper Swift falls back to when the printer reports none.
const LETTER = [612, 792];

/** Typesets cards with the shared layout; index subjects resolve against the open vault. */
async function typeset(cards, { portrait, fontSize, color, layout, document, interactive, paper }) {
  const page = document ? { kind: 'document', ...(paper ? { paper: LETTER } : {}) } : { kind: 'card', portrait: Boolean(portrait), fontSize };
  const jobCards = cards.map(({ id, text }) => ({ id, text, links: session ? session.index.indexLinks(id, text) : [] }));
  const images = session ? await stageImages(session.vault.fs, cards, Boolean(color), canvasGrayscaler) : undefined;
  const job = buildJob(jobCards, page, Boolean(color), { ...DEFAULT_LAYOUT, ...layout }, typstLayout, darkPlot, { interactive: Boolean(interactive), images });
  return wasmTypesetter.compile(job);
}

/** Opens the system print dialog for a PDF; false when the person cancels. */
async function print(pdf, dpi) {
  return bridge().print(await pageImages(pdf, dpi));
}

let stopChanges = null;
let changeQueue = Promise.resolve();

// Changes reported by the platform are read in order and sent to the interface as vault-changed.
function report(current, paths, full) {
  changeQueue = changeQueue.then(async () => {
    if (current !== session) return;
    const change = await current.changes(paths, full);
    if (change && current === session) emit('vault-changed', change);
  }).catch(error => console.error(error));
  return changeQueue;
}

async function openVault(opened) {
  if (!opened) return null;
  const current = new Session(electronFileSystem(bridge(), opened), electronRecovery(bridge()));
  session = current;
  stopChanges?.();
  stopChanges = bridge().onChanged(({ token, paths, full }) => {
    if (token === opened.token) void report(current, paths, full);
  });
  const library = await current.library();
  if (opened.watchError && !library.recovery_error) library.recovery_error = opened.watchError;
  return library;
}

const commands = {
  choose_vault: async () => openVault(await bridge().choose()),
  reopen_vault: async () => openVault(await bridge().restore()),
  read_card: ({ id }) => active().vault.read(id),
  async save_card({ id, expected, text }) {
    const current = active();
    const written = await current.vault.save(id, expected, text);
    current.remember(id, written);
    return { card: await current.vault.describeFile(id, written), text: written };
  },
  preview_pdf: ({ id, text, portrait, fontSize, color, layout, document, interactive }) =>
    typeset([{ id, text }], { portrait, fontSize, color, layout, document, interactive }),
  async print_card({ id, text, portrait, fontSize, color, layout, document }) {
    const pdf = await typeset([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) });
    return print(pdf, document ? 300 : 600);
  },
  async print_batch({ ids, fallbackPortrait, fontSize, color, layout }) {
    const current = active();
    const groups = [[], []];
    let skipped = 0;
    for (const id of ids) {
      try {
        const text = await current.vault.read(id);
        groups[Number(portraitFrom(text, Boolean(fallbackPortrait)))].push({ id, text });
      } catch { skipped++; }
    }
    let printed = 0;
    for (const [index, cards] of groups.entries()) {
      if (!cards.length) continue;
      const pdf = await typeset(cards, { portrait: index === 1, fontSize, color, layout });
      if (!(await print(pdf, 600))) return { printed, skipped, cancelled: true };
      printed += cards.length;
    }
    return { printed, skipped, cancelled: false };
  },
  async save_pdf_beside({ id, text, portrait, fontSize, color, layout, document }) {
    const { vault } = active();
    if (!/\.md$/i.test(id ?? '')) throw new Error('Save the card before exporting a PDF beside it.');
    const pdf = await typeset([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) });
    const target = id.replace(/\.md$/i, '.pdf');
    await vault.fs.writeBytes(target, pdf);
    return target.split('/').pop();
  },
  begin_draft({ kind, portrait, parent, continuation, template, timestamp }) {
    const { drafts } = active();
    if (template) return drafts.beginTemplate(cardTemplate(template), Boolean(portrait), timestamp ?? null);
    return drafts.beginDraft(draftKind(kind), Boolean(portrait), parent ?? null, Boolean(continuation), timestamp ?? null);
  },
  change_draft_type: ({ kind, text, parent, timestamp }) =>
    active().drafts.changeCardType(draftKind(kind), text, parent ?? null, timestamp ?? null),
  async create_card({ kind, text, vaultKey, folder, parent, continuation, proposedNumber }) {
    const current = active(vaultKey ?? undefined);
    try {
      const created = await current.drafts.createCard(draftKind(kind), text, folder ?? null,
        { parent: parent ?? null, continuation: Boolean(continuation), proposed: proposedNumber ?? null });
      current.remember(created.card.id, created.text);
      return created;
    } catch (error) {
      if (error instanceof InputError) return null;
      throw error;
    }
  },
  async card_metadata_edit({ id, text, change }) {
    const { field, value } = change;
    if (field === 'color') return colorEdit(text, value ?? null);
    if (field === 'theme') return themeEdit(text, value);
    if (field === 'removeTag') return removeTagEdit(text, value);
    if (field === 'autoNumber') return active().drafts.autoNumberEdit(text, value ?? null);
    if (field === 'number') {
      const edit = cardNumberEdit(text, value);
      if (edit) await active().drafts.checkNumber(value.trim(), id ?? undefined);
      return edit;
    }
    throw new Error('Unknown card metadata change.');
  },
  change_orientation: ({ text, portrait }) => orientationEdit(text, Boolean(portrait)),
  card_template_defaults: () => templateDefaults(),
  async save_manuscript_copy({ id, text }) {
    const current = active();
    const card = await current.drafts.saveManuscriptCopy(id ?? null, text);
    current.remember(card.id, text);
    return { card, text };
  },
  async open_or_create_linked_quick_card({ title }) {
    const current = active();
    const card = await current.drafts.openOrCreateLinkedQuickCard(title);
    current.remember(card.id, await current.vault.read(card.id));
    return card;
  },
  create_folder: ({ parent, name }) => active().drafts.createFolder(parent ?? '', name),
  create_manuscript_folder: ({ parent, name }) => active().drafts.createManuscriptFolder(parent ?? '', name),
  relocate: ({ request, expected, dryRun, preparedIds }) =>
    active().relocator.relocate(request, expected ?? {}, Boolean(dryRun), preparedIds ?? null),
  trash_card: ({ id, expected }) => active().relocator.trash(id, expected ?? null),
  save_manual_order: ({ ids, expected }) => active().relocator.saveManualOrder(ids, expected ?? {}),
  read_manuscript_order: ({ vaultKey, folder }) => active(vaultKey).relocator.manuscriptOrder(folder),
  save_manuscript_order: ({ vaultKey, folder, names, expected }) =>
    active(vaultKey).relocator.saveManuscriptOrder(folder, names, expected ?? null),
  async read_research_texts({ vaultKey, ids }) {
    const { vault } = active(vaultKey);
    const texts = {};
    for (const id of ids) { try { texts[id] = await vault.read(id); } catch { /* skipped, as before */ } }
    return texts;
  },
  checkpoint_draft: ({ key, draft }) => electronRecovery(bridge()).write(key, draft ?? null),
  search_cards: ({ query, manuscripts }) => active().search(query, Boolean(manuscripts)),
  card_links({ vaultKey, id, includeTitles }) {
    const { index } = active(vaultKey);
    const links = index.linksFor(id);
    if (!includeTitles) return links;
    const titles = {};
    for (const target of [...links.incoming.map(([source]) => source), ...links.outgoing]) {
      const title = index.title(target);
      if (title !== null) titles[target] = title;
    }
    return { ...links, titles };
  },
  find_index_subject: ({ vaultKey, title }) => active(vaultKey).index.findIndexSubject(title),
  async card_created_at({ vaultKey, id }) {
    return (await active(vaultKey).vault.fs.stat(id))?.createdAt ?? null;
  },
  read_boards: ({ vaultKey }) => new Boards(active(vaultKey).vault.fs).library(),
  write_boards: ({ vaultKey, revision, boards }) => new Boards(active(vaultKey).vault.fs).write(revision ?? null, boards),
  async refresh_vault({ session: id }) {
    const current = active();
    if (id !== undefined && id !== current.id) throw new Error('The active vault has changed.');
    await report(current, [], true);
    return null;
  },
  can_print: () => typeof bridge().print === 'function',
  // Separate editor windows are not ported yet, so none can hold unsaved writing.
  editor_windows_open: () => false,
  // Board windows are not ported yet; false makes the interface show boards in the main window.
  board_window_open: () => false,
  // Finder drops: the preload reports them; the interface hears 'notebauer-file-drop'.
  enable_file_drops() {
    if (typeof bridge().onDrop !== 'function') return false;
    bridge().onDrop(payload => emit('notebauer-file-drop', payload));
    return true;
  },
  // The paths are the ones the preload recorded for this drop; the page's copy is not trusted.
  async import_dropped({ folder }) {
    const current = active();
    const result = await bridge().importDropped(current.vault.fs.token, folder ?? '');
    if (result.imported.length) await report(current, result.imported.map(item => item.to), result.imported.some(item => item.kind === 'folder'));
    return result;
  },
  // Swift's renameReadable: the file moves, links in cards and its Reader record follow.
  async rename_attachment({ id, name }) {
    const current = active();
    const renamed = await renameAttachment(current.vault, id, name);
    for (const card of renamed.cards) current.remember(card.id, card.text);
    await report(current, [id, renamed.id, ...renamed.cards.map(card => card.id)], false);
    return { id: renamed.id, cards: renamed.cards.map(card => card.id) };
  },
  set_title_drag_regions: () => null,
  set_manuscript_scroll_region: () => null,
  request_quit: () => bridge().quit(),
  async save_card_as({ id, expected, text }) {
    const current = active();
    const { vault } = current;
    const slash = id ? id.lastIndexOf('/') : -1;
    const suggestion = id ? id.slice(slash + 1) : suggestedCardName(text);
    const chosen = await bridge().saveAs(vault.fs.token, slash >= 0 ? id.slice(0, slash) : '', suggestion);
    if (!chosen) return null;
    if ('outside' in chosen) throw new Error('Saving outside the vault is not available yet. Choose a folder in the vault.');
    let same = Boolean(id) && chosen.path === id;
    if (id && !same) {
      const [source, target] = await Promise.all([vault.fs.stat(id), vault.fs.stat(chosen.path)]);
      same = Boolean(source?.identity && source.identity === target?.identity);
    }
    const target = same ? id : chosen.path;
    const output = await saveAs(vault, target, same ? expected : null, text);
    current.remember(target, output);
    return { card: await vault.describeFile(target, output), text: output };
  },
  async save_index_subject({ vaultKey, title, entry, subject, expected }) {
    const current = active(vaultKey);
    const saved = await saveIndexSubject(current.vault, current.drafts, current.index,
      { title, entry: entry ?? null, subject: subject ?? null, expected: expected ?? null });
    current.remember(saved.card.id, saved.text);
    return saved;
  },
  async repair_duplicate_uids({ skip }) {
    const current = active();
    const { fixed, message } = await repairDuplicateUids(current.vault, skip ?? []);
    for (const fix of fixed) current.remember(fix.id, fix.text);
    return { fixed: fixed.map(fix => fix.id), message };
  },
  open_external_card_link: ({ value }) => bridge().openExternal(externalUrl(value)),
  reveal_in_folder: ({ id } = {}) => bridge().reveal(active().vault.fs.token, id),
};

const warned = new Set();

export async function invoke(command, args = {}) {
  const run = commands[command];
  if (!run) {
    if (!warned.has(command)) { warned.add(command); console.warn(`Not ported yet: ${command}`); }
    throw new Error(`${command.replaceAll('_', ' ')} isn't available in this build yet.`);
  }
  return run(args);
}

// ---- events ----

const listeners = new Map();

export function emit(event, payload) {
  for (const handler of listeners.get(event) ?? []) handler({ event, payload });
}

export async function listen(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event)?.delete(handler);
}

// ---- windows ----

const closeHandlers = new Set();
let closeRegistered = false;

const mainWindow = {
  label: 'main',
  listen,
  setZoom: factor => bridge().zoom(factor),
  destroy: () => bridge().closeConfirmed(),
  isFullscreen: () => bridge().fullscreen(),
  setFullscreen: value => bridge().fullscreen(Boolean(value)),
  // The window asks before closing; any handler can keep it open with event.preventDefault().
  async onCloseRequested(handler) {
    closeHandlers.add(handler);
    if (!closeRegistered) {
      closeRegistered = true;
      await bridge().onClose(async () => {
        let prevented = false;
        const event = { preventDefault() { prevented = true; } };
        for (const run of [...closeHandlers]) await run(event);
        if (!prevented) await bridge().closeConfirmed();
      });
    }
    return () => closeHandlers.delete(handler);
  },

};

export const getCurrentWindow = () => mainWindow;
export const getCurrentWebviewWindow = () => mainWindow;
