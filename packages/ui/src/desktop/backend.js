// The desktop interface's backend: the calls it made to Tauri (`invoke`, `listen` and window
// methods), answered by the shared core and the platform layer. Commands not ported yet reject
// with a clear message instead of failing silently.
import { checkedLibraryTheme, decodeCatalog, encodeThemeFile, installTheme, themeFileFor, themeFilename, themeSnippets, themeSnippetStyles } from '@notebauer/core/themes.ts';
import { localThemeStore, readInstalledThemes, INSTALLED_THEMES_KEY } from './theme-store.js';
import { moveInstalledFolders, vaultThemeStore } from '@notebauer/core/installed.ts';
import { disabledThemeSnippets, ensureSnippetsFolder, listSnippets, setSnippetEnabled, setThemeSnippetEnabled, snippetStyles } from '@notebauer/core/snippets.ts';
import { Session } from '@notebauer/core/session.ts';
import { decodeAddonCatalog, installAddon } from '@notebauer/core/addon-catalog.ts';
import { addonPrompt } from './addon-prompt.js';
import { addonRuntime } from '../shared/addon-runtime.js';
import { Boards } from '@notebauer/core/boards.ts';
import { MapNotes } from '@notebauer/core/maps.ts';
import { createDebateCard, debateSnapshot, editDebateCard } from '@notebauer/core/debate-cards.ts';
import { placePicture, createFlashcard, deckContents, editPicture, flashcardSnapshot, importFlashcards, knownCards, makeDeckFolder, moveFlashcards, readFlashcardData, SOUND_FORMATS, trashDeck, trashDeckFolder, trashFlashcards, undoFlashcard, writeFlashcardData, writeQuestion } from '@notebauer/core/flashcard-cards.ts';
import { drawnCovers, itemSides, PICTURE_LINE, reviewItems, studyQueue } from '@notebauer/core/flashcards.ts';
import { readBibliography } from '@notebauer/core/bibliography.ts';
import { externalUrl } from '@notebauer/core/external-links.ts';
import { saveIndexSubject } from '@notebauer/core/subjects.ts';
import { convertRegister, planRegister } from '@notebauer/core/register.ts';
import { repairDuplicateUids } from '@notebauer/core/uid-repair.ts';
import { electronFileSystem, electronRecovery } from '../platform/electron-fs.ts';
import { buildJob, DEFAULT_LAYOUT, portraitFrom } from '@notebauer/core/typeset.ts';
import { reviewPrint } from './print-review.jsx';
import { pdfPageSize, pdfPageCount } from './print-pages.js';
import { mapPrintJob } from './map-print.js';
import { htmlToMarkdown } from './html-markdown.js';
import { IMAGE_FORMATS, locateAsset, stageImages } from '@notebauer/core/assets.ts';
import { canvasGrayscaler } from '../platform/gray-image.ts';
import { saveAs, saveAsOutside } from '@notebauer/core/save-as.ts';
import { Vault } from '@notebauer/core/vault.ts';
import { imageMarkdown, saveReading, renameAttachment, saveImage } from '@notebauer/core/attachments.ts';
import { bibliographyCards, zoteroBibliography, zoteroCollections, zoteroLibraries, zoteroSearch, zoteroSource, zoteroPassages } from '@notebauer/core/zotero.ts';
import { storeWebSource, createSnapshotCard, snapshotJob, snapshotOf, validateClip } from '@notebauer/core/capture.ts';
import webSnapshot from '@notebauer/core/web-snapshot.typ?raw';
import { checkPdf, listMedia, makeReaderCard, makeZoteroReaderCard, readerCardLinks, readNotes, updateReader, zoteroCardLinks, zoteroEntryKey } from '@notebauer/core/reader.ts';
import { readZoteroEvents, zoteroCardIndex } from '@notebauer/core/zotero-link.ts';
import { annotationItem, ZoteroAnnotations, zoteroHighlightFootnote } from '@notebauer/core/zotero-annotations.ts';
import { openBook, suggestedCitation } from '@notebauer/core/epub.ts';
import bookFrame from '../shared/book-frame.js?raw';
import { cardNumberEdit, cardTemplate, suggestedCardName, colorEdit, flashcardEdit, draftKind, InputError, orientationEdit, removeTagEdit, templateDefaults, themeEdit } from '@notebauer/core/drafts.ts';
import { wasmTypesetter } from '../platform/wasm-typesetter.ts';
import typstLayout from '@notebauer/core/typst-layout.typ?raw';
import darkPlot from '@notebauer/core/dark-plot.typ?raw';

import { addonCapabilities, removeAddon } from './addon-access.js';
import editorProviders from './editor-providers.json';
import { BUILTIN_ADDONS } from '../shared/builtin-addons.js';

const bridge = () => {
  const universal = window.notebauer?.universal;
  if (!universal) throw new Error('This build needs the Notebauer desktop shell.');
  return universal;
};

let session = null;

// The external card: a Markdown file outside the vault, opened from a dialog (Swift's and Tauri's
// ExternalCard). Its id is the absolute path; its folder is reached through its own platform token.
let external = null; // { id, name, vault }
const outside = id => (external && id === external.id ? external : null);
function adoptExternal(opened) {
  external = { id: opened.file, name: opened.entry, vault: new Vault(electronFileSystem(bridge(), opened)) };
  return external;
}
async function externalCard(card, text) {
  return { ...(await card.vault.describeFile(card.name, text)), id: card.id, external: true };
}

function active(vaultKey) {
  if (!session) throw new Error('Open a vault first.');
  if (vaultKey !== undefined && vaultKey !== session.key) throw new Error('The active vault has changed.');
  return session;
}

// US Letter in points, the paper Swift falls back to when the printer reports none.
const LETTER = [612, 792];
let printerPaper;
/** The default printer's paper in points (Swift's NSPrintInfo.shared), else Letter. */
async function defaultPaper() {
  printerPaper ??= Promise.resolve(bridge().defaultPaper?.()).catch(() => null).then(paper => paper ?? LETTER);
  return printerPaper;
}

/** Typesets cards with the shared layout; index subjects resolve against the open vault. */
/** Draws a picture flashcard's covers onto its picture, for paper. */
async function coverImages(images, cards) {
  for (const [index, { text, covers }] of cards.entries()) {
    const location = covers && (match => match?.[1] ?? match?.[2])(PICTURE_LINE.exec(text)), name = location && images.names[index].get(location);
    if (!name) continue;
    const url = URL.createObjectURL(new Blob([images.binary[name]], { type: name.endsWith('.svg') ? 'image/svg+xml' : '' }));
    try {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const canvas = globalThis.document.createElement('canvas'), grow = Math.max(1, Math.min(4, 1200 / (picture.naturalWidth || 1200)));
      const width = Math.round((picture.naturalWidth || 1200) * grow), height = canvas.height = Math.round((picture.naturalHeight || 900) * grow);
      // White at its sides keeps a tall picture and its answer on one printed card, so fronts and backs still meet.
      canvas.width = Math.max(width, Math.round(height * 2.5));
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, canvas.width, height);
      pen.translate((canvas.width - width) / 2, 0);
      pen.drawImage(picture, 0, 0, width, height);
      pen.lineWidth = Math.max(2, width / 300);
      for (const { x, y, w, h, oval, kind } of covers) {
        const [left, top, wide, high] = [x / 100 * width, y / 100 * height, w / 100 * width, h / 100 * height];
        pen.beginPath();
        if (oval) pen.ellipse(left + wide / 2, top + high / 2, wide / 2, high / 2, 0, 0, 2 * Math.PI); else pen.rect(left, top, wide, high);
        pen.fillStyle = kind === 'ask' ? '#fff' : '#c8c8c8';
        pen.strokeStyle = '#000';
        if (kind !== 'found') pen.fill();
        if (kind !== 'shut') pen.stroke();
        if (kind === 'ask') { pen.fillStyle = '#000'; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.font = `${Math.min(high * 0.7, width / 20)}px sans-serif`; pen.fillText('?', left + wide / 2, top + high / 2); }
      }
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const made = `${name.replace(/\.[^.]+$/, '')}-covered.png`;
      images.binary[made] = new Uint8Array(await png.arrayBuffer());
      delete images.binary[name];
      images.names[index].set(location, made);
    } finally { URL.revokeObjectURL(url); }
  }
}

async function typeset(cards, { portrait, fontSize, color, layout, document, interactive, paper, snippet, warnings }) {
  const benchStart = performance.now();
  const page = snippet ? { kind: 'snippet', fontSize } : document ? { kind: 'document', ...(paper ? { paper: await defaultPaper() } : {}) } : { kind: 'card', portrait: Boolean(portrait), fontSize };
  const jobCards = cards.map(({ id, text }) => ({ id, text, links: session ? session.index.indexLinks(id, text) : [] }));
  const lone = cards.length === 1 ? outside(cards[0].id) : null;
  const images = lone ? await stageImages(lone.vault.fs, [{ id: lone.name, text: cards[0].text }], Boolean(color), canvasGrayscaler)
    : session ? await stageImages(session.vault.fs, cards, Boolean(color), canvasGrayscaler) : undefined;
  if (images && cards.some(card => card.covers)) await coverImages(images, cards);
  if (warnings) jobCards.forEach((card, index) => {
    card.image = location => {
      const name = images?.names[index]?.get(location);
      if (!name) warnings.push(card.id + ' — image unavailable: ' + location);
      return name ?? null;
    };
  });
  const job = buildJob(jobCards, page, Boolean(color), { ...DEFAULT_LAYOUT, ...layout }, typstLayout, darkPlot, { interactive: Boolean(interactive), images });
  const bench = globalThis.notebauerBench;
  if (!bench?.phases) return wasmTypesetter.compile(job);
  const built = performance.now();
  const pdf = await wasmTypesetter.compile(job);
  bench.phases.push({ kind: page.kind, prep: built - benchStart, compile: performance.now() - built });
  return pdf;
}

async function prepareJob(cards, options, warnings) {
  const pdf = await typeset(cards, { ...options, warnings });
  // Every card starts a page. Only subdivide batches with spillover to locate the extra pages.
  async function counts(part, pages) {
    if (part.length === 1) return [pages];
    if (pages === part.length) return part.map(() => 1);
    if (pages < part.length) throw new Error('Unable to match printed pages to cards. Review the batch individually.');
    const middle = Math.floor(part.length / 2);
    const left = part.slice(0, middle);
    const split = await pdfPageCount(await typeset(left, options));
    return [...await counts(left, split), ...await counts(part.slice(middle), pages - split)];
  }
  const sizes = await counts(cards, await pdfPageCount(pdf));
  const entries = cards.map(({ id }, i) => {
    if (!options.document && sizes[i] > 1) warnings.push(id + ' spans ' + sizes[i] + ' pages');
    return { id, pages: sizes[i] };
  });
  return { pdf, entries };
}

/** Opens the system print dialog for a PDF; false when the person cancels. */
async function print(pdf) {
  return bridge().print({ pdf: new Uint8Array(pdf), ...(await pdfPageSize(pdf)) });
}

let stopChanges = null;

// Installed themes are .notebauer-theme files in the vault's Notebauer/Themes; localStorage keeps a copy
// so the appearance applies before the first paint. Themes installed before 1.0.4 (app storage only)
// are written into the first vault opened after the update.
const THEMES_MOVED_KEY = 'notebauer-installed-themes-moved';
function themeStore() {
  const cache = localThemeStore(localStorage);
  const fs = session?.vault.fs;
  return {
    list: () => (fs ? vaultThemeStore(fs).list() : cache.list()),
    async write(id, text) { if (fs) await vaultThemeStore(fs).write(id, text); await cache.write(id, text); },
    async remove(id) { if (fs) await vaultThemeStore(fs).remove(id); await cache.remove(id); },
  };
}

function themesChanged() {
  emit('themes-changed', null);
  if (bridge().emitTo) void bridge().emitTo('*', 'themes-changed', null).catch(() => {});
}

/** Makes the cached themes match the vault's Notebauer/Themes folder. */
async function syncThemes(current) {
  const store = vaultThemeStore(current.vault.fs);
  const before = localStorage.getItem(INSTALLED_THEMES_KEY) ?? '{}';
  if (!localStorage.getItem(THEMES_MOVED_KEY)) {
    const inVault = new Set((await store.files()).map(entry => entry.file?.id));
    for (const text of await localThemeStore(localStorage).list()) {
      try {
        const id = JSON.parse(text).id;
        if (!inVault.has(id)) await store.write(id, text);
      } catch { /* not a theme; left out */ }
    }
    localStorage.setItem(THEMES_MOVED_KEY, '1');
  }
  if (current !== session) return;
  const map = {};
  for (const entry of await store.files()) if (entry.file) map[entry.file.id] = entry.text;
  const after = JSON.stringify(map);
  if (after !== before) {
    localStorage.setItem(INSTALLED_THEMES_KEY, after);
    themesChanged();
  }
}

// Every window (main, cards, boards, readers) shows the vault's enabled snippets, then the snippets that come
// with themes (each only matches its own theme; the ones switched off are left out).
async function broadcastSnippets(current) {
  const styles = [...snippetStyles(await listSnippets(current.vault.fs)),
    ...themeSnippetStyles(readInstalledThemes(localStorage), await disabledThemeSnippets(current.vault.fs))];
  if (current !== session) return styles;
  emit('snippets-changed', styles);
  if (bridge().emitTo) void bridge().emitTo('*', 'snippets-changed', styles).catch(() => {});
  return styles;
}

// Community add-ons: they reach the vault only through these calls, which go through the open session.
let installingAddon = false;
const addons = addonRuntime({
  editorProviders,
  builtIns: BUILTIN_ADDONS.map(item => ({ ...item, on: () => true })),
  services: fs => {
    const owner = () => {
      if (!session || session.vault.fs !== fs) throw new Error('The vault was closed.');
      return session;
    };
    return {
      fs,
      queryCards: filters => owner().index.queryCards(filters),
      async listCards() { return (await owner().vault.list()).map(card => ({ path: card.id, title: card.title })); },
      readCard: id => owner().vault.read(id),
      async createCard(id, text) {
        const current = owner();
        if (await fs.stat(id)) throw new Error(`“${id}” already exists.`);
        const folder = id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '';
        if (folder && !(await fs.stat(folder))) throw new Error(`There is no folder “${folder}”.`);
        await fs.writeText(id, text, { createOnly: true });
        current.remember(id, text);
        void report(current, [id], false);
        return id;
      },
      async modifyCard(id, text, expected) {
        const current = owner();
        const written = await current.vault.save(id, expected ?? await current.vault.read(id), text);
        current.remember(id, written);
        void report(current, [id], false);
        return id;
      },
      notice: (addon, message) => emit('addon-notice', { addon: addon.name, message }),
      prompt(addon, label, choices, signal) { owner(); return addonPrompt(addon, label, choices, signal); },
      file: bridge().addonTableFile
        ? (addon, action, payload, signal) => bridge().addonTableFile(owner().vault.fs.token, addon.id, action, payload, signal)
        : bridge().addonFile ? (addon, action, payload) => bridge().addonFile(owner().vault.fs.token, addon.id, action, payload) : undefined,
      accountGet: bridge().addonAccountGet ? (addon, url, signal) =>
        bridge().addonAccountGet(owner().vault.fs.token, addon, url, signal) : undefined,
      networkGet: bridge().addonNetworkGet ? (addon, url) => bridge().addonNetworkGet(owner().vault.fs.token, addon.id, url) : undefined,
    };
  },
  changed: contributions => emit('addons-changed', contributions),
});// Switching Flashcards on or off in Settings starts or stops its built-in Anki tools at once.
if (typeof window !== 'undefined') window.addEventListener('notebauer-official-addons', () => { void addons.refreshBuiltIns().catch(error => console.error(error)); });

let changeQueue = Promise.resolve();

// Changes reported by the platform are read in order and sent to the interface as vault-changed.
function report(current, paths, full) {
  if (full || paths.some(path => path.startsWith('Notebauer/Themes'))) void syncThemes(current).catch(() => {});
  if (full || paths.some(path => path.startsWith('Notebauer/Snippets'))) void broadcastSnippets(current).catch(() => {});
  changeQueue = changeQueue.then(async () => {
    if (current !== session) return;
    const change = await current.changes(paths, full);
    if (change && current === session) {
      emit('vault-changed', change);
      if (bridge().emitTo) void bridge().emitTo('*', 'vault-changed', change).catch(() => {});
      if (full && !change.error) awaitArrivals(current, change.waiting);
    }
  }).catch(error => console.error(error));
  return changeQueue;
}

// iPhone and iPad have no file watcher: while iCloud is still bringing cards, look again now and then.
let arrivals = 0;
function awaitArrivals(current, waiting, delay = 1500) {
  clearTimeout(arrivals);
  if (!waiting) return;
  arrivals = setTimeout(async () => {
    if (current !== session) return;
    if (document.visibilityState === 'hidden') { awaitArrivals(current, waiting, delay); return; }
    const change = await current.changes([], true).catch(() => null);
    if (current !== session) return;
    const left = change?.waiting ?? waiting;
    if (change && !change.error && left !== waiting) emit('vault-changed', change);
    awaitArrivals(current, left, left < waiting ? 1500 : Math.min(delay * 1.5, 15000));
  }, delay);
}

// Things that dress the library but mustn't hold it up (a theme file iCloud hasn't brought yet).
const within = (work, limit) => Promise.race([work, new Promise(done => setTimeout(done, limit))]);

async function openVault(opened) {
  if (!opened) return null;
  const current = new Session(electronFileSystem(bridge(), opened), electronRecovery(bridge()));
  session = current;
  stopChanges?.();
  stopChanges = bridge().onChanged(({ token, paths, full }) => {
    if (token === opened.token) void report(current, paths, full);
  });
  const library = await current.library();
  external = null;
  const draft = library.recovery;
  if (draft?.external && draft.id && /^(\/|[A-Za-z]:\\)/.test(draft.id)) {
    const reopened = await bridge().reopenExternal?.(draft.id).catch(() => null);
    if (reopened?.file === draft.id) adoptExternal(reopened);
  }
  if (opened.watchError && !library.recovery_error) library.recovery_error = opened.watchError;
  try {
    const left = await moveInstalledFolders(current.vault.fs);
    if (left.length) library.migration_warning = [library.migration_warning, `These stayed in the hidden .notebauer folder because Notebauer already has items with the same names: ${left.join(', ')}.`].filter(Boolean).join(' ');
  } catch (error) {
    library.migration_warning = [library.migration_warning, `Could not move add-ons and snippets to the Notebauer folder: ${error.message ?? error}`].filter(Boolean).join(' ');
  }
  await within(syncThemes(current).catch(error => console.error(error)), bridge().bulk ? 1000 : 10000);
  awaitArrivals(current, library.waiting);
  void addons.open(current.vault.fs).catch(error => console.error(error));
  void broadcastSnippets(current).catch(() => {});
  return library;
}

const commands = {
  choose_vault: async () => openVault(await bridge().choose()),
  reopen_vault: async () => openVault(await bridge().restore()),
  read_card({ id }) {
    const card = outside(id);
    return card ? card.vault.read(card.name) : active().vault.read(id);
  },
  async open_markdown_file() {
    const current = active();
    const chosen = await bridge().openMarkdown(current.vault.fs.token);
    if (!chosen) return null;
    if ('outside' in chosen) {
      const card = adoptExternal(chosen.outside);
      const text = await card.vault.read(card.name);
      return { card: await externalCard(card, text), text };
    }
    const text = await current.vault.read(chosen.path);
    current.remember(chosen.path, text);
    return { card: await current.vault.describeFile(chosen.path, text), text };
  },
  async save_card({ id, expected, text, metadataOnly }) {
    // Edits from the editor record Swift's filename policy; a library metadata change doesn't.
    const options = { trackFilename: !metadataOnly };
    const card = outside(id);
    if (card) {
      const written = await card.vault.save(card.name, expected, text, options);
      return { card: await externalCard(card, written), text: written };
    }
    const current = active();
    const written = await current.vault.save(id, expected, text, options);
    current.remember(id, written);
    addons.emit('card-saved', { path: id });
    return { card: await current.vault.describeFile(id, written), text: written };
  },
  /** An image picked from the editor's "/" menu: copied into Attachments; returns the card's Markdown for it. */
  async add_image({ id, name, bytes }) {
    const current = active();
    const image = await saveImage(current.vault.fs, String(name ?? ''), bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    await report(current, [image], false);
    return imageMarkdown(image, id || 'Draft.md');
  },
  /** A PDF or book picked on iPhone or iPad: copied into Attachments; returns its path. */
  async add_reading({ vaultKey, name, bytes }) {
    const current = active(vaultKey);
    const path = await saveReading(current.vault.fs, String(name ?? ''), bytes);
    await report(current, [path], false);
    return path;
  },
  /** A picture the interface can't read itself, as JPEG (on a Mac); null when the system can't either. */
  picture_jpeg: async ({ bytes }) => (await bridge().pictureJpeg?.(bytes)) ?? null,
  /** An image a card links to (relative to the card, inside the vault), for the editor's image blocks. */
  async image_data({ id, location }) {
    const card = outside(id);
    const fs = card ? card.vault.fs : active().vault.fs;
    const path = locateAsset(card ? card.name : id, location, fs.location);
    const format = path?.split('.').pop()?.toLowerCase() ?? '';
    if (!path || !IMAGE_FORMATS.has(format) || (await fs.stat(path))?.kind !== 'file') return null;
    const type = format === 'svg' ? 'image/svg+xml' : format === 'jpg' ? 'image/jpeg' : `image/${format}`;
    return { bytes: await fs.readBytes(path), type };
  },
  /** A recording a card links to (Flashcards), or null when it isn't in the vault. */
  async sound_data({ id, location }) {
    const { fs } = active().vault;
    const path = locateAsset(id, location, fs.location);
    if (!path || !((path.split('.').pop() ?? '').toLowerCase() in SOUND_FORMATS) || (await fs.stat(path))?.kind !== 'file') return null;
    return { bytes: await fs.readBytes(path) };
  },
  /** An equation alone on a page cut to fit it, for the editor's math blocks. */
  math_pdf: ({ text, fontSize }) => typeset([{ id: '', text }], { snippet: true, fontSize, color: false }),
  preview_pdf: ({ id, text, portrait, fontSize, color, layout, document, interactive }) =>
    typeset([{ id, text }], { portrait, fontSize, color, layout, document, interactive }),
  // A mind map, drawn as SVG by the map view, on one page of the printer's paper.
  async print_map({ drawing, name, exportPdf }) {
    if (!drawing?.svg) throw new Error('There is nothing on this map to print.');
    const pdf = await wasmTypesetter.compile(mapPrintJob(drawing, name, await defaultPaper()));
    return exportPdf ? bridge().exportPdf(new Uint8Array(pdf), name) : print(pdf);
  },
  async print_card({ id, text, portrait, fontSize, color, layout, document }) {
    const pdf = await typeset([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) });
    return print(pdf);
  },
  async prepare_card({ id, text, portrait, fontSize, color, layout, document }) {
    const warnings = [];
    const job = await prepareJob([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) }, warnings);
    return { jobs: [job], warnings, skipped: 0 };
  },
  async prepare_batch({ ids, fallbackPortrait, fontSize, color, layout }) {
    const current = active();
    const groups = [[], []];
    const warnings = [];
    let skipped = 0;
    for (const id of ids) {
      try {
        const text = await current.vault.read(id);
        groups[Number(portraitFrom(text, Boolean(fallbackPortrait)))].push({ id, text });
      } catch {
        skipped++;
        warnings.push('Skipped unreadable file: ' + id);
      }
    }
    const jobs = [];
    for (const [index, cards] of groups.entries()) {
      if (cards.length) jobs.push(await prepareJob(cards, { portrait: index === 1, fontSize, color, layout }, warnings));
    }
    return { jobs, warnings, skipped };
  },
  async workshop_proof({ chapters, color, layout }) {
    const warnings = [];
    const pdf = await typeset(chapters, { document: true, paper: true, color, layout, warnings });
    return { pdf: new Uint8Array(pdf), warnings };
  },
  async export_publication({ chapters, color, layout, name = 'Publication' }) {
    const pdf = await typeset(chapters, { document: true, paper: true, color, layout });
    return bridge().exportPdf(new Uint8Array(pdf), name);
  },
  async print_publication({ chapters, color, layout }) {
    return print(await typeset(chapters, { document: true, paper: true, color, layout }));
  },
  async export_pdf({ id, text, portrait, fontSize, color, layout, document }) {
    const card = outside(id);
    const pdf = await typeset([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) });
    const leaf = (card ? card.name : id ?? 'Card.md').split('/').pop();
    return bridge().exportPdf(new Uint8Array(pdf), leaf.replace(/\.md$/i, ''));
  },
  async save_pdf_beside({ id, text, portrait, fontSize, color, layout, document }) {
    const card = outside(id);
    const vault = card ? card.vault : active().vault;
    if (!/\.md$/i.test(id ?? '')) throw new Error('Save the card before exporting a PDF beside it.');
    const pdf = await typeset([{ id, text }], { portrait, fontSize, color, layout, document, paper: Boolean(document) });
    const target = (card ? card.name : id).replace(/\.md$/i, '.pdf');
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
      addons.emit('card-created', { path: created.card.id });
      return created;
    } catch (error) {
      if (error instanceof InputError) return null;
      throw error;
    }
  },
  async card_metadata_edit({ id, text, change }) {
    const { field, value } = change;
    if (field === 'color') return colorEdit(text, value ?? null);
    if (field === 'flashcard') return flashcardEdit(text, value);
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
  async keep_copy({ id, text }) {
    const current = active();
    const made = await current.drafts.saveCopy(id, text);
    current.remember(made.card.id, made.text);
    return made;
  },
  async open_or_create_linked_quick_card({ title }) {
    const current = active();
    const card = await current.drafts.openOrCreateLinkedQuickCard(title);
    current.remember(card.id, await current.vault.read(card.id));
    return card;
  },
  create_folder: ({ parent, name }) => active().drafts.createFolder(parent ?? '', name),
  create_manuscript_folder: ({ parent, name }) => active().drafts.createManuscriptFolder(parent ?? '', name),
  async relocate({ request, expected, dryRun, preparedIds }) {
    const result = await active().relocator.relocate(request, expected ?? {}, Boolean(dryRun), preparedIds ?? null);
    if (!dryRun) for (const move of result.moved ?? []) if (/\.md$/i.test(move.to)) addons.emit('card-moved', { from: move.from, to: move.to });
    return result;
  },
  async trash_card({ id, expected }) {
    const trashed = await active().relocator.trash(id, expected ?? null);
    addons.emit('card-deleted', { path: id });
    return trashed;
  },
  /** Undo of Move to Trash: the card is written back where it was (its trashed copy stays in the Trash). Never over another file. */
  async restore_card({ id, text }) {
    const current = active();
    const { fs } = current.vault;
    const folders = id.split('/').slice(0, -1);
    for (let i = 1; i <= folders.length; i++) if (!(await fs.stat(folders.slice(0, i).join('/')))) await fs.mkdir(folders.slice(0, i).join('/'));
    await fs.writeText(id, text, { createOnly: true });
    current.remember(id, text);
    addons.emit('card-created', { path: id });
    return current.vault.describeFile(id, text);
  },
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
  search_cards: ({ query, manuscripts }) => active().search(query, manuscripts === null ? null : Boolean(manuscripts)),
  // Go to Card: Swift's QuickOpen matching and ranking (every word anywhere), in the core index.
  quick_open: ({ query, cardsOnly, limit }) => active().index.quickOpen(query, cardsOnly ? false : null, limit ?? 40),
  /** Quote a Card: the cards a search finds, or those that fit the writing at the cursor, each with its text, and the words looked for. */
  async quotable_cards({ query, near, limit = 24 }) {
    const { index, vault } = active();
    const { ids: found, words } = query ? index.lookUp(query, false, limit * 2) : { ids: index.fitting(near ?? '', 8), words: [] };
    const cards = await Promise.all(found.slice(0, limit * 2).map(async id => {
      try { return { id, text: await vault.read(id) }; } catch { return null; }
    }));
    return { cards: cards.filter(Boolean), words: words.join(' ') };
  },
  zettel_links({ vaultKey, ids }) {
    const { index } = active(vaultKey);
    return Object.fromEntries(ids.map(id => [id, index.outgoingLinks(id)]));
  },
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
  connected_cards: ({ vaultKey }) => active(vaultKey).index.connectedIds(),
  find_index_subject: ({ vaultKey, title }) => active(vaultKey).index.findIndexSubject(title),
  index_subjects: ({ vaultKey, query }) => active(vaultKey).index.indexSubjects(query ?? ''),
  read_bibliography: ({ vaultKey }) => readBibliography(active(vaultKey).vault),
  async card_created_at({ vaultKey, id }) {
    return (await active(vaultKey).vault.fs.stat(id))?.createdAt ?? null;
  },
  read_boards: ({ vaultKey }) => new Boards(active(vaultKey).vault.fs).library(),
  board_list: ({ vaultKey }) => new Boards(active(vaultKey).vault.fs).boards(),
  write_boards: ({ vaultKey, revision, boards }) => new Boards(active(vaultKey).vault.fs).write(revision ?? null, boards),
  read_maps: ({ vaultKey }) => new MapNotes(active(vaultKey).vault.fs).read(),
  // Debate add-on (core/debate-cards.ts): the argument map's cards, new debate cards, edits to their links.
  // Flashcards: the vault's flashcards and review file, answers saved, new cards, printing.
  flashcards_snapshot: ({ vaultKey }) => flashcardSnapshot(active(vaultKey).drafts),
  write_flashcards: ({ vaultKey, revision, data }) => writeFlashcardData(active(vaultKey).drafts, revision ?? null, data),
  /** What's left to study today, from the index and the review file alone. */
  async flashcards_due({ vaultKey }) {
    const current = active(vaultKey);
    return studyQueue(current.index.reviewItems(), (await readFlashcardData(current.drafts)).data, Date.now()).length;
  },
  /** The decks a new flashcard can go in, from the index and the review file alone. */
  async flashcard_decks({ vaultKey }) {
    const current = active(vaultKey);
    const { data } = await readFlashcardData(current.drafts);
    return [...new Set([...current.index.reviewItems().map(item => item.deck), ...data.decks])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  },
  /** What tells a deck's folder from a folder of notes: the decks, empty ones too, and where the PDFs are. */
  async deck_folders({ vaultKey }) {
    const { vault, drafts } = active(vaultKey);
    const [{ data }, media] = await Promise.all([readFlashcardData(drafts), listMedia(vault.fs)]);
    return { decks: data.decks, media: media.map(file => file.path) };
  },
  async create_flashcard({ vaultKey, card: { picture, ...card } }) {
    const current = active(vaultKey);
    const placed = card.type === 'picture' && picture ? await placePicture(current.vault.fs, picture) : null;
    if (placed) card.picture = placed.path;
    const newFolder = card.deck !== 'Default' && !(await current.vault.fs.stat(card.deck));
    const made = await createFlashcard(current.drafts, card).catch(async error => {
      if (placed?.fresh) await current.vault.fs.trash(placed.path).catch(() => {});
      throw error;
    });
    current.remember(made.card.id, made.text);
    addons.emit('card-created', { path: made.card.id });
    await report(current, [made.card.id, ...(placed?.fresh ? [placed.path] : [])], newFolder);
    return placed?.fresh ? { ...made, picture: placed.path } : made;
  },
  async edit_picture({ vaultKey, path, front, covers, back }) {
    const current = active(vaultKey);
    current.remember(path, await editPicture(current.drafts, path, { front, covers, back }));
    await report(current, [path], false);
  },
  async undo_flashcard({ vaultKey, id, text, picture }) {
    const current = active(vaultKey);
    const undone = await undoFlashcard(current.drafts, id, text);
    // The picture came with the card, so it goes with it.
    if (undone && picture) await current.vault.fs.trash(picture).catch(() => {});
    if (undone) { addons.emit('card-deleted', { path: id }); await report(current, [id], false); }
    return undone;
  },
  async write_question({ vaultKey, path, question }) {
    const current = active(vaultKey);
    current.remember(path, await writeQuestion(current.drafts, path, question));
    await report(current, [path], false);
  },
  async trash_flashcards({ vaultKey, paths }) {
    const current = active(vaultKey);
    const result = await trashFlashcards(current.drafts, paths);
    for (const path of result.trashed) addons.emit('card-deleted', { path });
    if (result.trashed.length) await report(current, result.trashed, false);
    return result;
  },
  make_deck: ({ vaultKey, deck }) => makeDeckFolder(active(vaultKey).vault.fs, deck),
  trash_deck: ({ vaultKey, deck }) => trashDeckFolder(active(vaultKey).vault.fs, deck),
  deck_contents: ({ vaultKey, deck }) => deckContents(active(vaultKey).drafts, deck),
  async delete_deck({ vaultKey, deck, cards }) {
    const current = active(vaultKey);
    const result = await trashDeck(current.drafts, deck, cards);
    for (const path of result.trashed) addons.emit('card-deleted', { path });
    await report(current, result.trashed, true);
    return result;
  },
  // Importing: choose a file, see what it holds (flashcard-import.jsx), then write the cards.
  anki_available: () => typeof bridge().ankiOpen === 'function',
  async open_anki_file({ vaultKey }) {
    const current = active(vaultKey);
    const file = await bridge().ankiOpen(current.vault.fs.token);
    return file && { ...file, known: knownCards((await flashcardSnapshot(current.drafts)).cards) };
  },
  close_anki_file: ({ id }) => bridge().ankiClose(id),
  known_flashcards: async ({ vaultKey }) => knownCards((await flashcardSnapshot(active(vaultKey).drafts)).cards),
  async import_flashcards({ vaultKey, id, cards }) {
    const current = active(vaultKey);
    let shown = 0;
    const { created, error } = await importFlashcards(current.drafts, cards, name => id ? bridge().ankiMedia(id, name) : Promise.resolve(null), done => {
      if (done !== cards.length && Date.now() - shown < 100) return;
      shown = Date.now();
      emit('flashcards-import-progress', { done, total: cards.length });
    });
    for (const card of created) current.remember(card.id, card.text);
    if (created.length) await report(current, created.map(card => card.id), true);
    return { created: created.length, error };
  },
  async move_flashcards({ vaultKey, moves }) {
    const current = active(vaultKey);
    const { written, skipped } = await moveFlashcards(current.drafts, moves);
    for (const { id, text } of written) current.remember(id, text);
    if (written.length) await report(current, written.map(item => item.id), true);
    return { moved: written.length, skipped };
  },
  // Each question and its answer on facing sides: print double-sided, flipping on the short edge.
  async print_flashcards({ vaultKey, paths, fontSize, color, layout }) {
    const current = active(vaultKey);
    const { cards } = await flashcardSnapshot(current.drafts);
    const pages = [];
    for (const card of cards.filter(card => paths.includes(card.path))) {
      for (const item of reviewItems(card)) {
        const { question, answer } = itemSides(card, item), picture = item.kind === 'picture';
        pages.push({ id: card.path, text: `${question}\n`, covers: picture && drawnCovers(card, item, false) },
          { id: card.path, text: `${picture ? `${question}\n\n` : ''}${answer}\n`, covers: picture && drawnCovers(card, item, true) });
      }
    }
    if (!pages.length) throw new Error('There are no flashcards to print.');
    const done = await print(await typeset(pages, { portrait: false, fontSize, color, layout }));
    return { printed: done ? pages.length / 2 : 0, cancelled: !done };
  },
  debate_snapshot: async ({ vaultKey }) => { const { cards, unreadable } = await debateSnapshot(active(vaultKey).drafts); return { cards, unreadable }; },
  async create_debate_card({ vaultKey, role, title, parent, stance, project, portrait }) {
    const current = active(vaultKey);
    const created = await createDebateCard(current.drafts, { role: role ?? null, title, parent, stance, project, portrait });
    current.remember(created.card.id, created.text);
    return created;
  },
  async edit_debate_card({ vaultKey, id, edit }) {
    const current = active(vaultKey);
    const text = await editDebateCard(current.drafts, id, edit);
    current.remember(id, text);
    return text;
  },
  /** One step of Debate's undo or redo: a card's text put back (`to`), the card taken away (`to` null) or brought back
   * (`from` null). Only while the card is as that step left it: what was written since is never lost. */
  async step_debate_card({ vaultKey, id, from, to }) {
    const current = active(vaultKey), { vault } = current;
    if (from === null) await commands.restore_card({ id, text: to });
    else {
      if (await vault.read(id).catch(() => null) !== from) throw new Error('That card has changed since, so it was left as it is.');
      if (to === null) { await current.relocator.trash(id, from); addons.emit('card-deleted', { path: id }); }
      else current.remember(id, await vault.save(id, from, to));
    }
    await report(current, [id], false);
    return null;
  },
  write_maps: ({ vaultKey, revision, data }) => new MapNotes(active(vaultKey).vault.fs).write(revision ?? null, data),
  async refresh_vault({ session: id }) {
    const current = active();
    if (id !== undefined && id !== current.id) throw new Error('The active vault has changed.');
    await report(current, [], true);
    return null;
  },
  can_print: () => typeof bridge().print === 'function',
  // Card deep links (notebauer://card/…) waiting in the main process; the window resolves them.
  async take_card_links() {
    return typeof bridge().takeLinks === 'function' ? await bridge().takeLinks() : [];
  },
  // Send to notebauer (Finder): a vault file opens; other Markdown, text and HTML files are copied
  // into the vault's top folder as new cards (HTML turned into Markdown). The originals stay put.
  async take_sent_files() {
    if (typeof bridge().takeSent !== 'function') return { ids: [], message: '' };
    const current = active();
    const items = await bridge().takeSent(current.vault.fs.token);
    const ids = [], added = [], skipped = [];
    for (const item of items) {
      if (item.inside) { ids.push(item.inside); continue; }
      if (item.skipped) { skipped.push(item.skipped); continue; }
      let text = item.text.replace(/^\uFEFF/, '');
      let stem = item.name.replace(/\.[^.]+$/, '');
      if (item.html) {
        const converted = htmlToMarkdown(new DOMParser().parseFromString(text, 'text/html'));
        text = converted.markdown;
        stem = suggestedCardName(text).replace(/\.md$/, '') || stem;
      }
      stem = stem.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Untitled';
      let id = `${stem}.md`;
      for (let n = 2; await current.vault.fs.stat(id); n++) id = `${stem} ${n}.md`;
      await current.vault.fs.writeText(id, text, { createOnly: true });
      ids.push(id); added.push(id);
    }
    if (added.length) await report(current, added, false);
    const count = n => `${n} ${n === 1 ? 'card' : 'cards'}`;
    const message = [added.length ? `Sent ${count(added.length)} to notebauer.` : '',
      skipped.length ? `Not sent (only Markdown, text and HTML files): ${skipped.slice(0, 3).join(', ')}.` : ''].filter(Boolean).join(' ');
    return { ids, message };
  },
  // Finder drops: the preload reports them; the interface hears 'notebauer-file-drop'.
  enable_file_drops() {
    if (typeof bridge().onDrop !== 'function') return false;
    bridge().onDrop(payload => emit('notebauer-file-drop', payload));
    return true;
  },
  // The paths are the ones the preload recorded for this drop; the page's copy is not trusted.
  async import_dropped({ folder, pdfFolder }) {
    const current = active();
    const result = await bridge().importDropped(current.vault.fs.token, folder ?? '', pdfFolder);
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
    const source = outside(id);
    const slash = id && !source ? id.lastIndexOf('/') : -1;
    const suggestion = source ? source.name : id ? id.slice(slash + 1) : suggestedCardName(text);
    const chosen = await bridge().saveAs(vault.fs.token, slash >= 0 ? id.slice(0, slash) : '', suggestion, source?.vault.fs.token);
    if (!chosen) return null;
    if ('outside' in chosen) {
      const same = Boolean(source) && chosen.outside.file === source.id;
      const card = adoptExternal(chosen.outside);
      const output = await saveAsOutside(vault, card.vault, card.name, same ? expected : null, text);
      return { card: await externalCard(card, output), text: output };
    }
    let same = Boolean(id) && !source && chosen.path === id;
    if (id && !source && !same) {
      const [before, target] = await Promise.all([vault.fs.stat(id), vault.fs.stat(chosen.path)]);
      same = Boolean(before?.identity && before.identity === target?.identity);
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
  // The old keyword register (Register.md) as index cards: what would change, then the change (Swift's convertRegister).
  async register_conversion({ vaultKey }) {
    const current = active(vaultKey);
    const plan = await planRegister(current.vault, current.index);
    return plan && { creates: plan.creates.map(item => item.subject), merges: plan.merges.map(({ subject, id }) => ({ subject, id })), register: plan.register };
  },
  async convert_register({ vaultKey, expected }) {
    const current = active(vaultKey);
    const { created, merged } = await convertRegister(current.vault, current.drafts, current.index, expected);
    const all = [...created, ...merged];
    for (const { card, text } of all) current.remember(card.id, text);
    return { cards: all.map(item => item.card), updated: all.map(({ card, text }) => ({ id: card.id, text })) };
  },
  async repair_duplicate_uids({ skip }) {
    const current = active();
    const { fixed, message } = await repairDuplicateUids(current.vault, skip ?? []);
    for (const fix of fixed) current.remember(fix.id, fix.text);
    return { fixed: fixed.map(fix => fix.id), message };
  },
  ...windowCommands(),
  ...readerCommands(),
  ...zoteroCommands(),
  // Web capture (capture.rs): the snapshot is typeset here; the platform runs the clipper endpoint.
  // Vault snapshots live with the main process; Restore is followed by reopening the vault.
  snapshot_markdown: ({ name, id }) => bridge().snapshots('readMarkdown', name, id),
  snapshots_list: () => (bridge().snapshots ? bridge().snapshots('list') : null),
  snapshot_take: () => bridge().snapshots('take'),
  snapshot_reveal: ({ name }) => bridge().snapshots('reveal', name),
  snapshot_restore: ({ name }) => bridge().snapshots('restore', name),
  // Quick capture: the shortcut choice lives with the main process, which registers it.
  capture_shortcut: ({ choice } = {}) => (bridge().captureShortcut ? bridge().captureShortcut(choice) : null),
  updates: ({ op, value } = {}) => (bridge().updates ? bridge().updates(op, value) : null),
  quick_capture: ({ title, thought }) => bridge().quickCapture(String(title ?? ''), String(thought ?? '')),
  browser_clipper_code: ({ enable } = {}) => (bridge().clipperCode ? bridge().clipperCode(enable ?? null) : null),
  show_clipper_extension: () => bridge().clipperExtension(),
  take_capture: () => (bridge().takeCapture ? bridge().takeCapture() : null),
  save_web_source: ({ vaultKey, clip }) => storeWebSource(active(vaultKey).vault.fs, clip),
  async read_web_source({ vaultKey, id }) {
    if (!id.endsWith('.webclip')) throw Error('Choose a web source.');
    const fs = active(vaultKey).vault.fs;
    const data = JSON.parse(await fs.readText(id));
    if (typeof data.title !== 'string' || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)
      || !Array.isArray(data.paragraphs) || !data.paragraphs.every(p => typeof p?.text === 'string' && Number.isInteger(p.heading)))
      throw Error('Invalid web source.');
    return data;
  },
  async save_web_clip({ vaultKey, text, clip }) {
    const current = active(vaultKey);
    const valid = validateClip(clip ?? {});
    const pdf = await wasmTypesetter.compile(snapshotJob(snapshotOf(valid), webSnapshot));
    const created = await createSnapshotCard(current.drafts, valid, String(text ?? ''), pdf);
    current.remember(created.card.id, created.text);
    return created;
  },
  open_external_card_link: ({ value }) => bridge().openExternal(externalUrl(value)),
  open_bluetooth_settings: () => bridge().openBluetoothSettings(),
  // Themes and the notebauer Library (Swift's InstalledThemes and CommunityLibrary).
  library_catalog: async () => decodeCatalog(await bridge().library(null)),
  lookup_source: ({ value }) => bridge().lookupSource(value),
  async library_install_theme({ entry }) {
    const file = checkedLibraryTheme(entry, await bridge().library(entry.file));
    await installTheme(themeStore(), encodeThemeFile(file));
    themesChanged();
    if (session) await broadcastSnippets(session);
    return file;
  },
  // CSS snippets (Obsidian's): .notebauer/snippets/*.css in the vault, switched on in appearance.json.
  snippets_list: () => listSnippets(active().vault.fs),
  snippet_styles: async () => [...snippetStyles(await listSnippets(active().vault.fs)),
    ...themeSnippetStyles(readInstalledThemes(localStorage), await disabledThemeSnippets(active().vault.fs))],
  async theme_snippets_list() {
    const off = new Set(session ? await disabledThemeSnippets(active().vault.fs) : []);
    return themeSnippets(readInstalledThemes(localStorage)).map(({ css, ...entry }) => ({ ...entry, enabled: !off.has(entry.key) }));
  },
  async theme_snippet_enable({ key, on }) {
    await setThemeSnippetEnabled(active().vault.fs, key, Boolean(on));
    await broadcastSnippets(active());
  },
  async snippet_enable({ name, on }) {
    const enabled = await setSnippetEnabled(active().vault.fs, name, Boolean(on));
    await broadcastSnippets(active());
    return enabled;
  },
  snippets_reload: () => broadcastSnippets(active()),
  async themes_open_folder() {
    const { fs } = active().vault;
    for (const part of ['Notebauer', 'Notebauer/Themes']) if (!(await fs.stat(part))) await fs.mkdir(part);
    await bridge().reveal(fs.token, 'Notebauer/Themes');
  },
  async snippets_open_folder() {
    const { fs } = active().vault;
    await bridge().reveal(fs.token, await ensureSnippetsFolder(fs));
  },
  // Community add-ons (Obsidian's model, run in workers): .notebauer/addons/<id>, community-addons.json.
  addons_state: async () => ({ vaultKey: active().key, ...await addons.state(), capabilities: addonCapabilities(bridge()) }),
  addon_catalog: async () => decodeAddonCatalog(await bridge().addonDownload(null)),
  async addon_install({ release, previous, localCode, vaultKey }) {
    if (installingAddon) throw new Error('Another add-on is being installed.');
    const current = active(vaultKey);
    const { id, version } = release.manifest;
    installingAddon = true;
    try {
      const code = localCode ?? await bridge().addonDownload(id, version);
      if (active() !== current) throw new Error('The vault changed. Reopen the catalog.');
      await installAddon(current.vault.fs, release, code, previous);
    } finally { installingAddon = false; }
  },
  addons_contributions: () => addons.contributions(),
  editor_provider: ({ id, method, args }) => addons.request(id, method, args),
  addons_allow: ({ on }) => addons.allow(Boolean(on)),
  addon_enable: ({ id, on }) => addons.enable(id, Boolean(on)),
  addons_reload: () => addons.reload(),
  addon_run: ({ id }) => addons.run(id),
  addon_token: ({ id, value }) => bridge().addonToken(active().vault.fs.token, id, value),
  addon_remove: ({ id }) => removeAddon(addons, bridge(), active().vault.fs.token, id),
  async addons_open_folder() {
    await bridge().reveal(active().vault.fs.token, await addons.openFolder());
  },
  async install_theme_file({ text }) {
    const file = await installTheme(themeStore(), text);
    themesChanged();
    if (session) await broadcastSnippets(session);
    return file;
  },
  async remove_theme({ id }) {
    await themeStore().remove(id);
    themesChanged();
    if (session) await broadcastSnippets(session);
  },
  async export_theme({ appearance }) {
    const file = themeFileFor(appearance, readInstalledThemes(localStorage));
    if (!file) throw new Error('Choose a theme to export.');
    return bridge().exportTheme(encodeThemeFile(file), themeFilename(file));
  },
  reveal_in_folder: ({ path }) => bridge().reveal(active().vault.fs.token, path),
};

const warned = new Set();

function run(command, args, label) {
  const action = commands[command];
  if (!action) {
    if (!warned.has(command)) { warned.add(command); console.warn(`Not ported yet: ${command}`); }
    throw new Error(`${command.replaceAll('_', ' ')} isn't available in this build yet.`);
  }
  return action(args ?? {}, { label });
}

// Commands that belong to the window they run in; everything else in a card, board or reader
// window is answered by the main page's shared core.
const LOCAL = new Set(['quick_capture', 'enable_file_drops', 'set_title_drag_regions', 'set_manuscript_scroll_region']);

export async function invoke(command, args = {}) {
  if (command === 'review_card' || command === 'print_batch') {
    const single = command === 'review_card';
    const { jobs, warnings, skipped } = await invoke(single ? 'prepare_card' : 'prepare_batch', args);
    if (!jobs.length) throw new Error(warnings.join('\n') || 'Nothing to print.');
    let printed = 0;
    if (await reviewPrint(jobs, warnings)) {
      for (const job of jobs) {
        if (!await print(job.pdf)) break;
        printed += job.entries.length;
      }
    }
    return single ? printed > 0 : { printed, skipped, cancelled: printed + skipped < args.ids.length };
  }
  if (windowLabel !== 'main' && !LOCAL.has(command)) return bridge().relay(command, args);
  return run(command, args, windowLabel);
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

const windowLabel = window.notebauer?.universal?.windowLabel ?? 'main';
if (window.notebauer?.universal?.onRelay) {
  if (windowLabel === 'main') {
    bridge().onRelay((command, args, label) => run(command, args, label));
    bridge().onWindowClosed(label => windowClosed(label));
  }
  bridge().onWindowEvent((name, payload) => emit(name, payload));
}
const sendTo = (label, name, payload) => bridge().emitTo(label, name, payload ?? null);

// Detached card windows (editor_windows.rs), kept by the
// main page as Tauri kept them in Rust state.
const editors = new Map(); // label -> { vaultKey, id }
const fileSaves = new Map(); // label -> { request, resolve }
let nextEditor = 1;
function windowClosed(label) {
  readers.delete(label);
  if (editors.delete(label)) emit('editor-window-closed', label);
  fileSaves.get(label)?.resolve(null);
  fileSaves.delete(label);

}

function requireWindow(context, label, message) {
  if (context.label !== label) throw new Error(message);
}
const requireMain = context => requireWindow(context, 'main', 'Use the main workspace to move a tab into a window.');
function editorFor(context) {
  const editor = editors.get(context.label);
  if (!editor) throw new Error('This editor window has closed.');
  return editor;
}
const timeout = (promise, ms, message) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

// The Reader (reader.rs) on the shared core; Add PDFs copies files in through the platform.
const readerDeps = current => ({ vault: current.vault, drafts: current.drafts, search: marker => current.index.containing(marker) });
function readerCommands() {
  return {
    reader_media: ({ vaultKey, all = false }) => listMedia(active(vaultKey).vault.fs, all),
    zotero_reader_target: args => zoteroReaderTarget(args),
    async reader_entry({ vaultKey, id, zotero }) {
      if (zotero) return zoteroRecord(active(vaultKey), zoteroOf(id, zotero), true);
      const { fs } = active(vaultKey).vault;
      await checkPdf(fs, id);
      return (await readNotes(fs)).settings.pdfs[id] ?? null;
    },
    reader_card_links: ({ vaultKey, id, zotero }) => {
      if (!zotero) return readerCardLinks(readerDeps(active(vaultKey)), id);
      const source = zoteroOf(id, zotero);
      return zoteroCardLinks(readerDeps(active(vaultKey)), source.attachment, zoteroState(source).highlights.map(mark => mark.id));
    },
    async reader_pdf({ vaultKey, id, zotero }) {
      if (zotero) return (await zoteroFile(zoteroOf(id, zotero))).bytes;
      const { fs } = active(vaultKey).vault;
      await checkPdf(fs, id);
      return fs.readBytes(id);
    },
    // A vault EPUB (Swift's EPUBBook): its contents and citation from the core, its chapters served by
    // the platform at `base` (Electron: notebauer://book/<token>/).
    async book_open({ vaultKey, id, zotero }) {
      if (zotero) {
        const source = zoteroOf(id, zotero);
        const { name, bytes } = await zoteroFile(source);
        const { book } = await openBook(bytes, name);
        return { book, base: await bridge().zoteroBook(source.attachment, bookFrame), suggested: suggestedCitation(book) };
      }
      const { fs } = active(vaultKey).vault;
      await checkPdf(fs, id);
      if (typeof bridge().openBook !== 'function') throw new Error('Reading books is available on desktop.');
      const { book } = await openBook(await fs.readBytes(id), id.split('/').pop());
      const base = await bridge().openBook(fs.token, id, bookFrame);
      return { book, base, suggested: suggestedCitation(book) };
    },
    async reader_update({ vaultKey, id, change, zotero }) {
      if (zotero) return updateZoteroReader(active(vaultKey), zoteroOf(id, zotero), change);
      const { fs } = active(vaultKey).vault;
      await checkPdf(fs, id);
      return updateReader(fs, id, change);
    },
    async reader_make_card({ vaultKey, id, highlight, kind, parent, figurePng, zotero }) {
      const current = active(vaultKey);
      if (zotero) {
        const source = zoteroOf(id, zotero);
        const mark = zoteroState(source).highlights.find(item => item.id === highlight);
        if (!mark) throw new Error('This highlight is no longer in Zotero.');
        const made = await makeZoteroReaderCard(readerDeps(current), source, mark, zoteroHighlightFootnote(source, mark),
          kind ? draftKind(kind) : null, parent ?? null, figurePng ?? null);
        current.remember(made.card.id, await current.vault.read(made.card.id));
        return { card: made.card, entry: await zoteroRecord(current, source, false) };
      }
      const made = await makeReaderCard(readerDeps(current), id, highlight, kind ? draftKind(kind) : null, parent ?? null, figurePng ?? null);
      current.remember(made.card.id, await current.vault.read(made.card.id));
      return made;
    },
    async reader_import({ vaultKey, folder, pictures = false }) {
      const current = active(vaultKey);
      if (typeof bridge().importPdfs !== 'function') throw new Error('Adding PDFs is available on desktop.');
      return bridge().importPdfs(current.vault.fs.token, folder, pictures);
    },
    async reader_window_open({ vaultKey, target, launch }, context) {
      requireMain(context);
      const label = await readerLabel(vaultKey, target.id);
      if (readers.has(label) && await bridge().windowExists(label)) {
        if (target.page != null || target.highlight != null) {
          readers.get(label).source = target;
          await sendTo(label, 'reader-window-reveal', target);
        }
        await bridge().focusWindow(label);
        return true;
      }
      if (!launch) return false;
      if (target.zotero) zoteroOf(target.id, target.zotero);
      else await checkPdf(active(vaultKey).vault.fs, target.id);
      readers.set(label, { vaultKey, source: target, parentCard: launch.parentCard ?? null });
      const [x, y] = Array.isArray(launch.position) ? launch.position : [];
      try {
        await bridge().openWindow(label, { title: launch.title, width: 1000, height: 760, // Swift's Reader window minWidth: 480, minHeight: 390,
          ...(Number.isFinite(x) && Number.isFinite(y) ? { x, y } : {}) });
      } catch (error) {
        readers.delete(label);
        throw error;
      }
      return true;
    },
    reader_window_context(_args, context) {
      const reader = readers.get(context.label);
      if (!reader) throw new Error('This reader window has closed.');
      return reader;
    },
    async reader_window_action({ action }, context) {
      const reader = readers.get(context.label);
      if (!reader) throw new Error('This reader window has closed.');
      const snapshot = () => ({ ...reader, source: { ...reader.source } });
      if (action.type === 'page') {
        reader.source = { ...reader.source, page: action.page };
        emit('reader-window-page', snapshot());
      } else if (action.type === 'return') {
        reader.source = { ...reader.source, page: action.page, highlight: action.highlight ?? null };
        emit('reader-window-return', snapshot());
        await bridge().destroyWindow(context.label);
        await bridge().focusWindow('main');
      } else if (action.type === 'card') {
        const current = active(reader.vaultKey);
        let card;
        try {
          const text = await current.vault.read(action.id);
          card = await current.vault.describeFile(action.id, text);
          current.remember(action.id, text);
        } catch { throw new Error('This card could not be found.'); }
        emit('reader-window-card', { vaultKey: reader.vaultKey, card, open: Boolean(action.open), made: Boolean(action.made) });
        if (action.open) await bridge().focusWindow('main');
      } else if (action.type === 'close') await bridge().destroyWindow(context.label);
      return null;
    },
  };
}

// Zotero (zotero.rs) on the shared core; the platform only carries the local GET request.
function zoteroTransport() {
  const zotero = bridge().zotero;
  if (typeof zotero !== 'function') throw new Error('Zotero is available on desktop.');
  return (path, params) => zotero(path, params);
}
function zoteroCommands() {
  return {
    zotero_passages: ({ library, attachment }) => {
      if (!addons.contributions().providers?.includes('zotero-highlights')) throw Error('Enable Zotero Highlights first.');
      return zoteroPassages(zoteroTransport(), library, attachment);
    },
    // The live link with the Notebauer plugin in Zotero (core/zotero-link.ts).
    async zotero_link_events() {
      const text = await bridge().zoteroLink?.('events');
      return typeof text === 'string' ? readZoteroEvents(text) : null;
    },
    zotero_link_result: async ({ id, ok, message }) => (await bridge().zoteroLink('result', { id, ok: Boolean(ok), message: String(message ?? '') })) != null,
    async zotero_link_cards({ vaultKey, name }) {
      const { cards, texts } = await active(vaultKey).vault.listWithFolders();
      return (await bridge().zoteroLink('cards', zoteroCardIndex(cards, texts, name ?? null))) != null;
    },
    zotero_plugin_show: () => bridge().zoteroPlugin(),
    /** Cards for highlights chosen in Zotero; one that already has a card keeps it. */
    async zotero_make_cards({ vaultKey, zotero, annotations, images, kind }) {
      const current = active(vaultKey);
      const source = zoteroOf(`zotero:${zotero?.library}/${zotero?.attachment}/`, zotero);
      const { highlights } = await zoteroList(source);
      const before = await zoteroCardLinks(readerDeps(current), source.attachment, annotations);
      const made = [], kept = [];
      for (const mark of highlights.filter(item => annotations.includes(item.id))) {
        const { card } = await makeZoteroReaderCard(readerDeps(current), source, mark, zoteroHighlightFootnote(source, mark), draftKind(kind), null, images?.[mark.id] ?? null);
        current.remember(card.id, await current.vault.read(card.id));
        (before[mark.id] === card.id ? kept : made).push(card);
      }
      if (!made.length && !kept.length) throw new Error('Zotero no longer has this highlight.');
      return { made, kept };
    },
    zotero_libraries: () => zoteroLibraries(zoteroTransport()),
    zotero_collections: ({ library }) => zoteroCollections(zoteroTransport(), library),
    zotero_search: ({ library, collection, query, fullText, start }) =>
      zoteroSearch(zoteroTransport(), library, collection ?? null, String(query ?? ''), Boolean(fullText), Number(start) || 0),
    zotero_source: ({ library, key, style, attachmentOnly }) => zoteroSource(zoteroTransport(), library, key, style, Boolean(attachmentOnly)),
    zotero_bibliography: ({ sources, style }) => zoteroBibliography(zoteroTransport(), sources ?? [], style),
    async print_bibliography({ entries, portrait, fontSize, color, layout }) {
      if (!entries?.length) return false;
      const cards = bibliographyCards(entries).map(text => ({ id: 'Bibliography.md', text }));
      return print(await typeset(cards, { portrait, fontSize, color, layout }));
    },
  };
}

// The Reader on a Zotero attachment (Swift's ReaderModel with a Zotero source): the file comes from
// Zotero's storage folder, highlights are Zotero annotations, and the cards made from them are
// remembered in .kaster-reader.json under zotero:<attachment>. Reader ids look like
// zotero:<library>/<attachment>/<file name>.
const zoteroStates = new Map(); // `${library}/${attachment}` -> { serverId, highlights }
const ZOTERO_KEY = /^[A-Za-z0-9]{1,32}$/;
function zoteroOf(id, zotero) {
  const { key, library, attachment, cite, title } = zotero ?? {};
  if (typeof key !== 'string' || !ZOTERO_KEY.test(key) || typeof attachment !== 'string' || !ZOTERO_KEY.test(attachment)
    || (library !== 'personal' && !/^\d+$/.test(library ?? '')) || typeof id !== 'string' || !id.startsWith(`zotero:${library}/${attachment}/`)) {
    throw new Error('Invalid Zotero attachment.');
  }
  return { key, library, attachment, cite: String(cite ?? '') || `Zotero item ${key}`, title: String(title ?? '') || String(cite ?? '') || `Zotero item ${key}` };
}
function zoteroAnnotations() {
  const { zoteroRequest, zoteroKey } = bridge();
  if (typeof zoteroRequest !== 'function') throw new Error('Zotero is available on desktop.');
  return new ZoteroAnnotations(request => zoteroRequest(request), { get: () => zoteroKey('get'), set: value => zoteroKey('set', value) });
}
const zoteroState = source => zoteroStates.get(`${source.library}/${source.attachment}`) ?? { serverId: null, highlights: [] };
async function zoteroFile(source) {
  if (typeof bridge().zoteroFile !== 'function') throw new Error('Zotero is available on desktop.');
  return bridge().zoteroFile(source.attachment);
}
async function zoteroList(source) {
  const listed = await zoteroAnnotations().list(source.attachment, source.library);
  zoteroStates.set(`${source.library}/${source.attachment}`, listed.serverId ? listed : { ...listed, serverId: zoteroState(source).serverId });
  return listed;
}
/** The Reader's record for a Zotero attachment; `refresh` lists the annotations again. */
async function zoteroRecord(current, source, refresh) {
  let notice = null;
  if (refresh) {
    try { await zoteroList(source); } catch (error) { notice = error.message ?? String(error); }
  }
  const entry = (await readNotes(current.vault.fs)).settings.pdfs[zoteroEntryKey(source.attachment)] ?? {};
  return { citation: { author: '', title: source.title, year: '' }, highlights: zoteroState(source).highlights,
    cards: entry.cards ?? {}, zettelParent: entry.zettelParent, zotero: true, notice };
}
async function zoteroServer(source) {
  const known = zoteroState(source).serverId;
  if (known) return known;
  const { serverId } = await zoteroList(source);
  if (!serverId) throw new Error("Zotero didn't say which library it is. Update Zotero to save highlights there.");
  return serverId;
}
async function updateZoteroReader(current, source, change) {
  const service = zoteroAnnotations();
  const serverId = await zoteroServer(source);
  let added = null;
  if (change?.action === 'add') {
    const highlight = change.highlight;
    const height = Number(change.pageHeight) || 792;
    added = await service.create(annotationItem(highlight, source.attachment, height, Math.max(0, Math.round(Number(change.offset) || 0))), source.library, serverId);
  } else if (change?.action === 'edit') {
    if (typeof change.id !== 'string') throw new Error('Invalid highlight.');
    await service.update(change.id, { annotationColor: String(change.color ?? ''), annotationComment: String(change.note ?? '') }, source.library, serverId);
  } else if (change?.action === 'remove') {
    if (typeof change.id !== 'string') throw new Error('Invalid highlight.');
    await service.remove(change.id, null, source.library, serverId);
  } else throw new Error('A Zotero source keeps its citation in Zotero.');
  await zoteroList(source).catch(() => {});
  return { ...(await zoteroRecord(current, source, false)), added };
}

/** The Reader target for a Zotero attachment (Swift's openZoteroReader): its file must be in Zotero's storage. */
async function zoteroReaderTarget({ zotero, page, highlight }) {
  if (typeof bridge().zoteroFile !== 'function') throw new Error('Zotero is available on desktop.');
  const { name } = await bridge().zoteroFile(String(zotero?.attachment ?? ''), true);
  const id = `zotero:${zotero.library}/${zotero.attachment}/${name}`;
  return { id, zotero: zoteroOf(id, zotero), page: page ?? null, highlight: highlight ?? null };
}

const readers = new Map(); // label -> { vaultKey, source, parentCard }
/** reader-<base64url(sha256(vault key, PDF))>, as reader_windows.rs names them. */
async function readerLabel(vaultKey, id) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${vaultKey}\n${id}`)));
  return `reader-${btoa(String.fromCharCode(...digest)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

function windowCommands() {
  return {
    editor_windows_open: () => editors.size > 0,
    async editor_window_open({ vaultKey, id, position }, context) {
      requireMain(context);
      const current = active(vaultKey);
      const { title } = await current.vault.describeFile(id, await current.vault.read(id));
      for (const [label, editor] of editors) {
        if (editor.id === id && editor.vaultKey === vaultKey) { await bridge().focusWindow(label); return label; }
      }
      const label = `editor-${nextEditor++}`;
      editors.set(label, { vaultKey, id });
      const [x, y] = Array.isArray(position) ? position : [];
      try {
        await bridge().openWindow(label, { title, width: 620, height: 640, minWidth: 420, minHeight: 360, // Swift's torn-off card size
          ...(Number.isFinite(x) && Number.isFinite(y) ? { x: x - 32, y: y - 18 } : {}) });
      } catch (error) {
        editors.delete(label);
        throw error;
      }
      return label;
    },
    editor_window_focus({ label }, context) {
      requireMain(context);
      return typeof label === 'string' && label.startsWith('editor-') ? bridge().focusWindow(label) : false;
    },
    async editor_window_context(_args, context) {
      const { vaultKey, id } = editorFor(context);
      const current = active(vaultKey);
      const text = await current.vault.read(id);
      const card = await current.vault.describeFile(id, text);
      const vaultCards = card.manuscript ? (await current.vault.listWithFolders()).cards : null;
      return { card, text, vaultKey, vaultCards };
    },
    async editor_window_prepare_file({ label, request }, context) {
      requireMain(context);
      if (!editors.has(label)) throw new Error('The detached editor has closed.');
      const answer = new Promise(resolve => fileSaves.set(label, { request, resolve }));
      try {
        await sendTo(label, 'editor-window-prepare-file', request);
        return await timeout(answer, 5000, 'The detached editor did not respond.');
      } finally {
        if (fileSaves.get(label)?.request === request) fileSaves.delete(label);
      }
    },
    editor_window_file_prepared({ request, expected }, context) {
      const pending = fileSaves.get(context.label);
      if (pending?.request === request) { fileSaves.delete(context.label); pending.resolve(expected ?? null); }
      return null;
    },
    async editor_window_finish_file({ label, request, update, removed }, context) {
      requireMain(context);
      const editor = editors.get(label);
      if (!editor) return null;
      if (removed) { await bridge().destroyWindow(label); return null; }
      if (update) {
        if (typeof update.card?.id !== 'string') throw new Error('The new card path is missing.');
        editor.id = update.card.id;
        if (typeof update.card.title === 'string') await bridge().setWindowTitle(label, update.card.title);
      }
      await sendTo(label, 'editor-window-finish-file', { request, update: update ?? null });
      return null;
    },
    async editor_window_link({ value, wiki }, context) {
      const editor = editorFor(context);
      await bridge().focusWindow('main');
      emit('editor-window-link', { id: editor.id, vaultKey: editor.vaultKey, value, wiki });
      return null;
    },
    editor_window_return(_args, context) {
      const editor = editorFor(context);
      emit('editor-window-return', { label: context.label, id: editor.id, vaultKey: editor.vaultKey });
      return null;
    },
    async editor_window_request_return({ label }, context) {
      requireMain(context);
      if (!editors.has(label)) throw new Error('The detached editor has closed.');
      await sendTo(label, 'editor-window-request-return');
      return null;
    },
    editor_window_saved({ text }, context) {
      const { vaultKey, id } = editorFor(context);
      emit('editor-window-saved', { vaultKey, id, text });
      return null;
    },
    editor_window_printed(_args, context) {
      const { vaultKey, id } = editorFor(context);
      emit('editor-window-printed', { vaultKey, id });
      return null;
    },
    async editor_window_show_board({ boardId }, context) {
      const editor = editorFor(context);
      active(editor.vaultKey);
      emit('open-research-map', boardId);
      await bridge().focusWindow('main');
      return null;
    },
    async editor_window_returned({ label, opened }, context) {
      requireMain(context);
      if (typeof label !== 'string' || !label.startsWith('editor-')) throw new Error('This editor window does not exist.');
      if (!editors.has(label)) return null;
      if (opened) { await bridge().destroyWindow(label); await bridge().focusWindow('main'); }
      else await sendTo(label, 'editor-window-return-blocked');
      return null;
    },
  };
}

const closeHandlers = new Set();
let closeRegistered = false;

const mainWindow = {
  label: windowLabel,
  listen,
  setZoom: factor => bridge().zoom(factor),
  destroy: () => (windowLabel === 'main' ? bridge().closeConfirmed() : bridge().destroyWindow(null)),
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
        await bridge().closeConfirmed(!prevented);
      });
    }
    return () => closeHandlers.delete(handler);
  },

};

export const getCurrentWindow = () => mainWindow;
export const getCurrentWebviewWindow = () => mainWindow;
