import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { create as createEditor } from '../../electron/live-editor.mjs';
import CardPreview, { cardFontSizes, initialPortrait } from './preview.jsx';
import Boards from './boards.jsx';
import PdfReader, { MediaLibrary } from './reader.jsx';
import ReaderWindow from './reader-window.jsx';
import EditorWindow from './editor-window.jsx';
import '../../electron/styles.css';
import './shell.css';
import WorkspaceSplit, { arrangements } from './workspace-split.jsx';
import FolderBrowser from './folder-browser.jsx';
import EditorTabs from './editor-tabs.jsx';
import SideEditor, { sideDocument } from './side-editor.jsx';
import WritingPanes from './writing-panes.jsx';
import { headingLine, matchWikiPdf, pdfLink, resolveCardLink } from './card-links.js';
import QuickOpen from './quick-open.jsx';
import CardFormatting, { OutputStyle, savedCardLayout } from './card-formatting.jsx';
import { inFolder } from './board-folders.js';
import { CardList, LibraryWidthHandle, REVEAL_LABEL, SortMenu, useBoardStacks, useLibraryLists } from './card-library.jsx';
import { smartCounts, smartListCards, smartListInfo, sortCards, validSort } from './card-library.js';
// Window layout (Claude, this pass): Swift's title bar, icon rail, list header, ribbon and status bar.
import { CardTypeBar, ChromeMenu, ColorDot, IconRail, LibraryHeader, ManuscriptOutline, SectionStack, SettingsDialog, StatusBar, TagBox, TitleBar } from './app-layout.jsx';
import { attachCards, detachCard, moveSection, pileCards, placeCards, syncManuscriptBoard } from './exposition-stacks.js';
import { LEAVE_SEARCH, manuscriptOutline, newCardKind, nextSidebars, railItems, readPreferences, searchView, sectionAtLine } from './app-layout.js';
import { dropLinks, parentOf, relocateWithDrafts } from './library-file-ops.js';

const printOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function Notebauer() {
  const editorParent = useRef(null);
  const searchField = useRef(null);
  const focusSearchOnMount = useRef(false);
  const newCardDialog = useRef(null);
  const promoteDialog = useRef(null);
  const printDialog = useRef(null);
  const draftSerial = useRef(0);
  const paneSerial = useRef(0);
  const editor = useRef(null);
  const saved = useRef(null);
  const activeCard = useRef(null);
  const sideEditors = useRef(new Map());
  const detachedEditors = useRef(new Map());
  const fileRequestSerial = useRef(0);
  const besideMenuRef = useRef(null);
  const autosave = useRef({ timer: null, pending: null, failed: null, copying: false });
  const recovery = useRef({ key: null, timer: null, pending: Promise.resolve(), recorded: false });
  const watching = useRef({ session: 0, queued: [], reload: null, reading: false });
  const actions = useRef({});
  const working = useRef(false);
  const previewSchedule = useRef(null);
  const readerPages = useRef(new Map());
  const readerSerial = useRef(0);
  const links = useRef({ follow: () => {}, candidates: () => [] });
  const [vault, setVault] = useState(null);
  const [boardChanges, setBoardChanges] = useState(0);
  const [card, setCard] = useState(null);
  const [openTabs, setOpenTabs] = useState([]);
  const [sideGroups, setSideGroups] = useState([]);
  const [focusedPane, setFocusedPane] = useState('primary');
  const [sidePreview, setSidePreview] = useState(false);
  const [besideMenu, setBesideMenu] = useState(null);
  const [quickOpen, setQuickOpen] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [source, setSource] = useState(() => localStorage.getItem('editor-source-mode') === 'source');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [writing, setWriting] = useState(false);
  const [media, setMedia] = useState(false);
  const [folder, setFolder] = useState(null);
  const [librarySort, setLibrarySort] = useState(() => validSort(localStorage.getItem('library-sort')));
  const [smartList, setSmartList] = useState(null);
  // Layout: which sidebars show (Swift's three-step button) and the visited-card history (⌘[ / ⌘]).
  const [sidebars, setSidebars] = useState(() => {
    try { return { library: true, list: true, ...JSON.parse(localStorage.getItem('chrome-sidebars') ?? '{}') }; } catch { return { library: true, list: true }; }
  });
  // Layout: Swift shows the search field only while searching (rail Search, ⌥⌘F, or a query).
  const [searching, setSearching] = useState(false);
  // Layout: Settings (theme, text size, New Card type) and the Exposition outline's chosen section.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferences, setPreferences] = useState(() => readPreferences(localStorage));
  const [outlineCurrent, setOutlineCurrent] = useState(null);
  const [manuscriptStacks, setManuscriptStacks] = useState(null);
  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = preferences.appearance;
    document.documentElement.dataset.editorSize = preferences.editorSize;
  }, [preferences.appearance, preferences.editorSize]);
  // Layout: the ribbon's colour, shown at once after a change until the saved card catches up.
  const [ribbonColor, setRibbonColor] = useState(null);
  const [visited, setVisited] = useState({ ids: [], index: -1 });
  const visiting = useRef(null);
  const boardsHost = useRef(null);
  const chrome = useRef({});
  const [mediaRevision, setMediaRevision] = useState(0);
  const [reading, setReading] = useState(null);
  const [readerExpanded, setReaderExpanded] = useState(false);
  const [arrangement, setArrangement] = useState(() => {
    const stored = localStorage.getItem('workspace-arrangement');
    return arrangements.some(([value]) => value === stored) ? stored : 'editor-left';
  });
  const [status, setStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [saveProblem, setSaveProblem] = useState(false);
  const [printSupported, setPrintSupported] = useState(false);
  const [printScope, setPrintScope] = useState('current');
  const [printFolder, setPrintFolder] = useState('');
  const [color, setColor] = useState(() => localStorage.getItem('print-ink') === 'color');
  const [lastPrint, setLastPrint] = useState(() => Number(localStorage.getItem('last-print')) || 0);
  const [portrait, setPortrait] = useState(() => localStorage.getItem('card-orientation') === 'portrait');
  const [cardType, setCardType] = useState('zettel');
  const [fontSize, setFontSize] = useState(() => {
    const savedSize = Number(localStorage.getItem('card-font-size'));
    return cardFontSizes.includes(savedSize) ? savedSize : 9;
  });
  const [cardLayout, setCardLayout] = useState(savedCardLayout);
  const [documentOutput, setDocumentOutput] = useState(() => localStorage.getItem('card-output-mode') === 'document');

  useLayoutEffect(() => {
    if (focusSearchOnMount.current && searchField.current && !readerExpanded) {
      focusSearchOnMount.current = false;
      searchField.current.focus();
    }
  }, [sidebars.list, readerExpanded, searching]);

  const focusedGroup = sideGroups.find(group => group.id === focusedPane);
  const focusedSide = focusedGroup?.tabs.find(tab => tab.id === focusedGroup.selected);
  const outputEntry = focusedSide ?? card;
  const documentOnly = Boolean(outputEntry?.manuscript || outputEntry?.draftKind === 'manuscript');
  const outputDocument = documentOnly || documentOutput;
  const outputPortrait = focusedSide ? focusedSide.previewPortrait : portrait;
  const getOutputText = useCallback(() => focusedSide
    ? (sideEditors.current.get(focusedSide.id)?.text() ?? focusedSide.raw)
    : editor.current.text(), [focusedSide]);

  useEffect(() => {
    if (!besideMenu) return;
    const dismiss = event => {
      if (!besideMenuRef.current?.contains(event.target)) setBesideMenu(null);
    };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setBesideMenu(null);
      besideMenu.trigger.focus();
    };
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape);
    };
  }, [besideMenu]);

  useLayoutEffect(() => {
    editor.current = createEditor(editorParent.current, {
      nonce: '',
      changed: (changes, snapshot) => {
        sideEditors.current.get(activeCard.current?.id)?.change('primary', changes, snapshot);
        actions.current.primaryChanged();
      },
      follow: (...args) => links.current.follow(...args),
      candidates: () => links.current.candidates(),
    });
  }, []);

  useLayoutEffect(() => { editor.current.setSource(source); }, [source]);

  useLayoutEffect(() => {
    if (!card?.draftKey) return;
    const line = card.raw.split('\n').findIndex(line => line.startsWith('# '));
    editor.current.revealLine(Math.max(1, line + 1));
  }, [card?.draftKey]);

  useEffect(() => {
    invoke('can_print').then(setPrintSupported, error => setStatus(String(error)));
    let disposed = false;
    let unlisten;
    let unwatch;
    const stopWindowEvents = [];
    const window = getCurrentWebviewWindow();
    for (const [event, handle] of [
      ['reader-window-page', payload => readerPages.current.set(payload.source.id, payload.source.page)],
      ['reader-window-return', payload => actions.current.returnReader(payload.source)],
      ['reader-window-card', payload => actions.current.showReaderCard(payload.card, payload.open)],
    ]) {
      window.listen(event, ({ payload }) => {
        if (!disposed && payload.vaultKey === recovery.current.key) handle(payload);
      }).then(stop => {
        if (disposed) stop();
        else stopWindowEvents.push(stop);
      }).catch(error => setStatus(String(error)));
    }
    for (const [event, handle] of [
      ['editor-window-return', payload => actions.current.returnDetachedEditor(payload)],
      ['editor-window-link', ({ id, vaultKey, value, wiki }) => {
        if (vaultKey === recovery.current.key) links.current.follow(value, wiki, id);
      }],
      ['editor-window-printed', ({ vaultKey }) => {
        if (vaultKey === recovery.current.key) actions.current.rememberCardPrint();
      }],
      ['editor-window-closed', label => {
        for (const [id, open] of detachedEditors.current) {
          if (open === label) detachedEditors.current.delete(id);
        }
      }],
    ]) {
      window.listen(event, ({ payload }) => { if (!disposed) void handle(payload); }).then(stop => {
        if (disposed) stop();
        else stopWindowEvents.push(stop);
      }).catch(error => setStatus(String(error)));
    }
    listen('vault-changed', ({ payload }) => actions.current.applyVaultChanges(payload)).then(stop => {
      if (disposed) stop();
      else unwatch = stop;
    }).catch(error => setStatus(String(error))).finally(() => {
      if (!disposed) void actions.current.reopenVault();
    });
    getCurrentWindow().onCloseRequested(async event => {
      if (!(await actions.current.prepareClose())) event.preventDefault();
    }).then(stop => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(error => setStatus(String(error)));
    return () => {
      disposed = true;
      unlisten?.();
      unwatch?.();
      stopWindowEvents.forEach(stop => stop());
      clearTimeout(autosave.current.timer);
      clearTimeout(recovery.current.timer);
      for (const document of sideEditors.current.values()) document.dispose();
      sideEditors.current.clear();
    };
  }, []);

  useEffect(() => {
    function shortcut(event) {
      if (busy || quickOpen || newCardDialog.current.open || printDialog.current.open || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'q' && document.querySelector('.boards-dialog[open]')) return;
      // Layout: ⌘[ / ⌘] back and forward through visited cards; ⌃⌘1 cycles the sidebars (Swift).
      if ((event.key === '[' || event.key === ']') && !event.shiftKey && !event.altKey && !event.target.closest?.('.cm-editor, input, textarea')) {
        event.preventDefault();
        chrome.current.navigate?.(event.key === '[' ? -1 : 1);
        return;
      }
      if (key === '1' && event.ctrlKey && event.metaKey) {
        event.preventDefault();
        chrome.current.cycleSidebars?.();
        return;
      }
      if ((key === 'f' || event.code === 'KeyF') && event.altKey && !event.shiftKey && vault) {
        event.preventDefault();
        chrome.current.search();
      } else if (key === 'q') {
        event.preventDefault();
        void invoke('request_quit').catch(error => setStatus(String(error)));
      } else if (key === 'p' && vault && printSupported) {
        event.preventDefault();
        showPrintDialog();
      } else if (key === 'e' && event.shiftKey && outputEntry) {
        event.preventDefault();
        void savePdfBeside();
      } else if (key === ',' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setSettingsOpen(true);
      } else if (key === 'n' && vault) {
        event.preventDefault();
        if (event.shiftKey && !window.dispatchEvent(new CustomEvent('notebauer-new-folder', { cancelable: true }))) return;
        newCard();
      } else if ((key === 'o' || key === 'k') && vault && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setQuickOpen({ pane: focusedPane, append: false });
      } else if (key === 's' && outputEntry) {
        event.preventDefault();
        if (focusedSide) {
          if (!event.shiftKey) void sideEditors.current.get(focusedSide.id)?.save(true);
        } else if (event.shiftKey && !card.manuscript && card.draftKind !== 'manuscript') saveCardAs();
        else saveCard();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [printSupported, card, busy, portrait, fontSize, cardLayout, vault, writing, dirty, color, lastPrint, focusedSide, outputEntry, getOutputText, outputPortrait, outputDocument, focusedPane, quickOpen]);

  const searchQuery = query.trim();
  useEffect(() => {
    if (!vault || !searchQuery || media) return;
    let current = true;
    const timer = setTimeout(() => {
      invoke('search_cards', { query: searchQuery, manuscripts: writing }).then(ids => {
        if (current) setSearchResults(new Set(ids));
      }, error => {
        if (current) setStatus(String(error));
      });
    }, 120);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [searchQuery, vault, writing, media]);

  const rememberReaderPage = useCallback((id, page) => readerPages.current.set(id, page), []);

  async function openPdf(target) {
    const vaultKey = recovery.current.key;
    const key = ++readerSerial.current;
    try {
      if (await invoke('reader_window_open', { vaultKey, target })) return;
      if (vaultKey !== recovery.current.key || key !== readerSerial.current) return;
      setReading({ ...target, page: target.page ?? readerPages.current.get(target.id) ?? 1, key });
    } catch (error) {
      if (key === readerSerial.current) setStatus(String(error));
    }
  }

  async function openWikiPdf(target) {
    const vaultKey = recovery.current.key;
    const request = ++readerSerial.current;
    try {
      const files = await invoke('reader_media', { vaultKey });
      if (vaultKey === recovery.current.key && request === readerSerial.current) {
        await openPdf({ ...target, id: matchWikiPdf(target.id, files) });
      }
    } catch (error) {
      if (vaultKey === recovery.current.key && request === readerSerial.current) setStatus(String(error));
    }
  }

  function closeReader() {
    readerSerial.current++;
    setReading(null);
    setReaderExpanded(false);
  }

  function detachReader(target, title, position) {
    return perform(async () => {
      await invoke('reader_window_open', {
        vaultKey: recovery.current.key, target, launch: { title, position, parentCard: card?.number },
      });
      closeReader();
      return true;
    });
  }

  function showReaderCard(entry, open) {
    setVault(previous => previous && ({
      ...previous,
      cards: [...previous.cards.filter(item => item.id !== entry.id), entry].sort((a, b) => a.id.localeCompare(b.id)),
    }));
    if (open) {
      setReaderExpanded(false);
      setMedia(false);
      setWriting(false);
      void openCard(entry);
    }
  }

  async function perform(action) {
    if (working.current) return false;
    working.current = true;
    clearTimeout(autosave.current.timer);
    setBusy(true);
    editor.current.setDisabled(true);
    try { return await action(); }
    catch (error) { setStatus(String(error)); return false; }
    finally {
      editor.current.setDisabled(false);
      setBusy(false);
      working.current = false;
      scheduleAutosave();
      refreshOpenCard();
    }
  }

  function showCard(next, trackVisit = true) {
    const oldId = activeCard.current?.id;
    if (oldId !== next?.id) sideEditors.current.get(oldId)?.detachPrimary();
    if (trackVisit && next?.id && !next.external && oldId !== next.id) {
      const target = visiting.current;
      setVisited(previous => {
        if (target?.entry.id === next.id) return { ...previous, index: target.index };
        if (previous.ids[previous.index] === next.id) return previous;
        const ids = [...previous.ids.slice(0, previous.index + 1), next.id].slice(-100);
        return { ids, index: ids.length - 1 };
      });
    }
    activeCard.current = next;
    if (next?.id) bindPrimaryMirror(next.id, next.raw);
    autosave.current.failed = null;
    autosave.current.copying = false;
    setCard(next);
    setSaveProblem(false);
    if (next?.id) {
      const { id, title, manuscript, external, number } = next;
      setOpenTabs(previous => {
        const available = external ? previous.filter(tab => !tab.external || tab.id === id) : previous;
        const old = available.find(tab => tab.id === id);
        if (!old) return [...available, { id, title, manuscript, external, number }];
        if (old.title === title && old.manuscript === manuscript && old.external === external && old.number === number) return previous;
        return available.map(tab => tab.id === id ? { id, title, manuscript, external, number } : tab);
      });
    }
  }

  function primaryChanged() {
    setDirty(Boolean(needsSave()));
    actions.current.schedulePreviewFor(activeCard.current?.id);
    scheduleAutosave();
    scheduleRecovery();
    refreshOpenCard();
  }

  function bindPrimaryMirror(id, raw) {
    const document = sideEditors.current.get(id);
    if (!document) return;
    document.bindPrimary(editor.current, raw, saved.current, editor.current.snapshot());
    setSidePortrait(id, initialPortrait({ raw: editor.current.text() }, localStorage.getItem('card-orientation') === 'portrait'));
  }

  function needsSave() {
    return activeCard.current && saved.current && !editor.current.snapshot().eq(saved.current);
  }

  function applyVaultChanges(change) {
    const watch = watching.current;
    if (change.session > watch.session) {
      watch.queued.push(change);
      return;
    }
    if (change.session !== watch.session) return;
    if (change.boards_changed) setBoardChanges(count => count + 1);
    if (change.media_changed || change.full) setMediaRevision(revision => revision + 1);
    if (change.error) setStatus(`Could not refresh the vault: ${change.error}`);
    setVault(previous => {
      if (!previous || previous.session !== change.session) return previous;
      if (change.full) return { ...previous, cards: change.full, folders: change.folders ?? previous.folders };
      if (!change.updated.length && !change.removed.length) return previous;
      const cards = new Map(previous.cards.map(entry => [entry.id, entry]));
      for (const id of change.removed) cards.delete(id);
      for (const entry of change.updated) cards.set(entry.id, entry);
      return { ...previous, cards: [...cards.values()].sort((a, b) => a.id.localeCompare(b.id)) };
    });
    if (change.full || change.updated.length || change.removed.length) {
      const refreshed = new Set((change.full ?? change.updated).map(entry => entry.id));
      for (const [id, controller] of sideEditors.current) {
        if (id === activeCard.current?.id) continue;
        if (change.full || refreshed.has(id) || change.removed.includes(id)) void controller.refresh(refreshed.has(id));
      }
    }
    const selected = activeCard.current;
    if (!selected?.id || selected.external) return;
    const entry = (change.full ?? change.updated).find(item => item.id === selected.id);
    if (entry || change.full || change.removed.includes(selected.id)) {
      watch.reload = { id: selected.id, entry };
      refreshOpenCard();
    }
  }

  function refreshOpenCard() {
    const watch = watching.current;
    if (!watch.reload || watch.reading || working.current || autosave.current.pending || needsSave()) return;
    const selected = activeCard.current;
    const { id, entry } = watch.reload;
    watch.reload = null;
    if (selected?.id !== id) return;
    if (!entry) {
      setStatus('This file was removed from the vault. The open text is still available.');
      return;
    }
    const session = watch.session;
    watch.reading = true;
    invoke('read_card', { id }).then(raw => {
      if (watch.session !== session || activeCard.current !== selected || raw === selected.raw) return;
      if (working.current || autosave.current.pending || needsSave()) {
        watch.reload ??= { id, entry };
        return;
      }
      saved.current = editor.current.load(raw.replace(/^\uFEFF/, ''));
      showCard({ ...entry, raw });
      setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
      previewSchedule.current?.();
      setStatus('Updated from disk');
      sideEditors.current.get(selected.id)?.primaryStatus('Updated from disk');
    }).catch(error => {
      if (watch.session === session && activeCard.current === selected) setStatus(String(error));
    }).finally(() => {
      watch.reading = false;
      refreshOpenCard();
    });
  }

  async function refreshNotes() {
    if (!vault || busy || refreshing) return;
    const { session } = vault;
    setRefreshing(true);
    try {
      const warning = await invoke('refresh_vault', { session });
      if (warning && watching.current.session === session) setStatus(warning);
    } catch (error) {
      if (watching.current.session === session) setStatus(`Could not refresh the vault: ${error}`);
    } finally {
      setRefreshing(false);
    }
  }

  async function canSwitch() {
    if (autosave.current.pending) await autosave.current.pending;
    if (!needsSave() || (!autosave.current.copying && !autosave.current.failed?.eq(editor.current.snapshot()) && await persistCard())) return true;
    await checkpoint();
    return window.confirm('The current changes are unsaved. Discard them?');
  }

  function scheduleRecovery() {
    const journal = recovery.current;
    if (journal.timer === null) journal.timer = setTimeout(() => void checkpoint(), 300);
  }

  function checkpoint(discard = false) {
    const journal = recovery.current;
    clearTimeout(journal.timer);
    journal.timer = null;
    const key = journal.key;
    const current = activeCard.current;
    const draft = !discard && needsSave()
      ? { id: current.id, kind: current.draftKind ?? null, folder: current.draftFolder ?? null, parent: current.draftParent ?? null, external: Boolean(current.external), copying: autosave.current.copying, baseline: current.raw, text: editor.current.text() }
      : null;
    if (!key || (!journal.recorded && !draft)) return journal.pending;
    journal.recorded = Boolean(draft);
    journal.pending = journal.pending.then(() => invoke('checkpoint_draft', { key, draft })).catch(error => {
      if (journal.key === key) journal.recorded = true;
      setStatus(`Could not update draft recovery: ${error}`);
    });
    return journal.pending;
  }

  async function restoreDraft(draft, entries) {
    if (!draft) return;
    const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let entry;
    let changedOnDisk = false;
    if (draft.id) {
      entry = entries.find(item => item.id === draft.id);
      const disk = await invoke('read_card', { id: draft.id }).catch(() => null);
      if (disk !== null && normalize(disk) === normalize(draft.text)) {
        await checkpoint(true);
        return;
      }
      changedOnDisk = disk !== draft.baseline;
      entry ??= { id: draft.id, title: draft.id.split(/[/\\]/).at(-1), external: draft.external, manuscript: draft.id.toLowerCase().startsWith('workspaces/exposition/') };
    } else if (['quick', 'zettel', 'research', 'manuscript'].includes(draft.kind)) {
      entry = { id: null, title: draft.kind === 'manuscript' ? 'Untitled Manuscript' : 'Untitled Card', draftKind: draft.kind, draftFolder: draft.folder, draftParent: draft.parent, draftKey: ++draftSerial.current };
    } else {
      setStatus('Could not restore this draft.');
      return;
    }
    const snapshot = editor.current.load(normalize(draft.text));
    saved.current = Text.of(normalize(draft.baseline).split('\n'));
    showCard({ ...entry, raw: draft.baseline });
    autosave.current.failed = snapshot;
    autosave.current.copying = Boolean(draft.copying);
    setDirty(needsSave());
    setWriting(entry.manuscript || entry.draftKind === 'manuscript');
    setPortrait(initialPortrait({ raw: draft.text }, localStorage.getItem('card-orientation') === 'portrait'));
    setSaveProblem(true);
    setStatus(changedOnDisk ? 'Recovered unsaved writing. The original changed on disk.' : 'Recovered unsaved writing.');
  }

  async function loadVault(next) {
    if (!next) return;
    const sameVault = recovery.current.key === next.recovery_key;
    await checkpoint(true);
    recovery.current.key = next.recovery_key;
    recovery.current.recorded = !sameVault && Boolean(next.recovery);
    setStatus(next.recovery_error ?? '');
    const watch = watching.current;
    watch.session = next.session;
    watch.reload = null;
    setVault({ name: next.name, cards: next.cards, folders: next.folders, session: next.session });
    setVisited({ ids: [], index: -1 });
    setOpenTabs([]);
    for (const document of sideEditors.current.values()) document.dispose();
    sideEditors.current.clear();
    setSideGroups([]);
    setFocusedPane('primary');
    setSidePreview(false);
    setBesideMenu(null);
    setQuickOpen(null);
    showCard(null);
    setDirty(false);
    setQuery('');
    setSearchResults(null);
    setWriting(false);
    setMedia(false);
    setFolder(null);
    setSmartList(null);
    closeReader();
    readerPages.current.clear();
    saved.current = null;
    if (!sameVault) await restoreDraft(next.recovery, next.cards);
    const queued = watch.queued;
    watch.queued = queued.filter(change => change.session > next.session);
    queued.filter(change => change.session === next.session).forEach(applyVaultChanges);
  }

  function chooseVault() {
    return perform(async () => {
      if (!(await canLeaveWorkspace())) return;
      if (!(await canSwitch()) || !(await flushBeside())) return;
      await recovery.current.pending;
      await loadVault(await invoke('choose_vault'));
    });
  }

  async function canLeaveWorkspace() {
    if (!(await invoke('editor_windows_open'))) return true;
    setStatus('Close or return detached card windows before leaving this workspace.');
    return false;
  }

  async function loadCard(entry, heading) {
    if (entry.id !== activeCard.current?.id && sideEditors.current.has(entry.id) && !(await allowBesideChange(entry.id))) return false;
    const raw = await invoke('read_card', { id: entry.id });
    const line = headingLine(raw, heading);
    await checkpoint(true);
    setStatus('');
    saved.current = editor.current.load(raw.replace(/^\uFEFF/, ''));
    showCard({ ...entry, raw });
    setFocusedPane('primary');
    setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
    setDirty(false);
    if (line) focusPrimary(line);
    return true;
  }

  function openCard(entry, heading, keepFocus = false) {
    if (detachedEditors.current.has(entry.id)) return focusDetachedEditor(entry.id);
    if (!entry.id || activeCard.current?.id === entry.id) return false;
    const sideGroup = sideGroupFor(entry.id);
    if (sideGroup && !openTabs.some(tab => tab.id === entry.id)) return selectBeside(entry, undefined, sideGroup, keepFocus);
    return perform(async () => await canSwitch() && loadCard(entry, heading));
  }

  function openMissingWikiCard(title) {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && (autosave.current.copying || !(await persistCard()))) return false;
      const entry = await invoke('open_or_create_linked_quick_card', { title });
      setVault(previous => ({
        ...previous,
        cards: [...previous.cards.filter(card => card.id !== entry.id), entry].sort((a, b) => a.id.localeCompare(b.id)),
      }));
      if (sideEditors.current.has(entry.id)) {
        focusBeside(entry.id);
        return true;
      }
      await loadCard(entry);
      setWriting(false);
      setMedia(false);
      focusPrimary();
      return true;
    });
  }

  async function allowBesideChange(id) {
    const controller = sideEditors.current.get(id);
    return !controller || await controller.flush() ||
      window.confirm('A card in the beside editor has unsaved changes. Discard them?');
  }

  async function flushBeside() {
    for (const id of sideEditors.current.keys()) {
      if (id === activeCard.current?.id) continue;
      if (!(await allowBesideChange(id))) return false;
    }
    return true;
  }

  function focusPrimary(line) {
    setFocusedPane('primary');
    requestAnimationFrame(() => line ? editor.current.revealLine(line) : editor.current.focus());
  }

  function sideGroupFor(id) {
    return sideGroups.find(group => group.tabs.some(tab => tab.id === id));
  }

  function focusBeside(id, line, groupId = sideGroupFor(id)?.id, keepFocus = false) {
    if (!groupId) return;
    setSideGroups(groups => groups.some(group => group.id === groupId && group.selected !== id)
      ? groups.map(group => group.id === groupId ? { ...group, selected: id } : group) : groups);
    setFocusedPane(groupId);
    if (!keepFocus) requestAnimationFrame(() => {
      const target = sideEditors.current.get(id)?.view(groupId);
      if (line) target?.revealLine(line);
      else target?.focus();
    });
  }

  function selectBeside(tab, line, group = sideGroupFor(tab.id), keepFocus = false) {
    if (!group) return false;
    if (tab.id === group.selected) {
      focusBeside(tab.id, line, group.id, keepFocus);
      return true;
    }
    return perform(async () => {
      // Changing tabs leaves the old document mounted and its unsaved text available.
      await sideEditors.current.get(group.selected)?.save();
      focusBeside(tab.id, line, group.id, keepFocus);
      return true;
    });
  }

  function openBeside(entry, heading, sourceGroup, mode, keepFocus = false) {
    if (detachedEditors.current.has(entry.id)) return focusDetachedEditor(entry.id);
    const primary = activeCard.current?.id === entry.id;
    if (primary && !mode) {
      focusPrimary(headingLine(editor.current.text(), heading));
      return true;
    }
    if (entry.manuscript || entry.external) return openCard(entry, heading, keepFocus);
    const existing = sideEditors.current.get(entry.id);
    const inSource = sourceGroup?.tabs.some(tab => tab.id === entry.id);
    const currentGroup = inSource ? sourceGroup : sideGroupFor(entry.id);
    const newPane = mode === 'move' || mode === 'mirror';
    if (existing && (!mode || (inSource && !newPane))) {
      return selectBeside(entry, headingLine(existing.text(), heading), currentGroup, keepFocus);
    }
    return perform(async () => {
      if (existing && !primary && mode === 'move' && !(await existing.flush())) return false;
      const replaced = mode === 'replace' ? sourceGroup?.selected : null;
      const lastView = replaced && activeCard.current?.id !== replaced &&
        !sideGroups.some(group => group !== sourceGroup && group.tabs.some(tab => tab.id === replaced));
      if (lastView && !(await sideEditors.current.get(replaced)?.flush())) return false;
      const raw = primary ? editor.current.text() : existing ? existing.text() : await invoke('read_card', { id: entry.id });
      const line = headingLine(raw, heading);
      const previewPortrait = initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait');
      const tab = currentGroup?.tabs.find(tab => tab.id === entry.id) ?? { ...entry, raw, previewPortrait };
      if (!existing) sideEditors.current.set(entry.id, sideDocument(entry.id, raw, actions));
      if (primary) bindPrimaryMirror(entry.id, activeCard.current.raw);
      const target = sourceGroup ?? sideGroups[0];
      const groupId = newPane || !target ? `beside-${++paneSerial.current}` : target.id;
      setSideGroups(groups => {
        if (!newPane && target) return groups.map(group => group.id === groupId ? {
          ...group, tabs: replaced ? group.tabs.map(item => item.id === replaced ? tab : item) : [...group.tabs, tab], selected: tab.id,
        } : group);
        const added = { id: groupId, tabs: [tab], selected: tab.id };
        const index = sourceGroup ? groups.findIndex(group => group.id === sourceGroup.id) + 1 : 0;
        const next = [...groups.slice(0, index), added, ...groups.slice(index)];
        return existing && mode === 'move' ? next.map(group => group.id === currentGroup?.id ? withoutTab(group, tab.id) : group)
          .filter(group => group.tabs.length) : next;
      });
      if (lastView) {
        sideEditors.current.get(replaced)?.dispose();
        sideEditors.current.delete(replaced);
      }
      if (!primary) setOpenTabs(previous => previous.filter(tab => tab.id !== entry.id));
      focusBeside(entry.id, line, groupId, keepFocus);
      return true;
    });
  }

  function withoutTab(group, id) {
    const index = group.tabs.findIndex(tab => tab.id === id);
    if (index < 0) return group;
    const tabs = group.tabs.filter(tab => tab.id !== id);
    const selected = group.selected === id ? tabs[Math.min(index, tabs.length - 1)]?.id : group.selected;
    return { ...group, tabs, selected };
  }

  function removeBeside(id, groupId) {
    const remaining = sideGroups.map(group => !groupId || group.id === groupId ? withoutTab(group, id) : group)
      .filter(group => group.tabs.length);
    if (!remaining.some(group => group.tabs.some(tab => tab.id === id))) {
      sideEditors.current.get(id)?.dispose();
      sideEditors.current.delete(id);
    }
    setSideGroups(remaining);
    if (focusedPane !== 'primary' && !remaining.some(group => group.id === focusedPane)) {
      const index = sideGroups.findIndex(group => group.id === focusedPane);
      const previous = sideGroups.slice(0, index).findLast(group => remaining.some(item => item.id === group.id));
      setFocusedPane(previous?.id ?? 'primary');
    }
    if (!remaining.length) setSidePreview(false);
  }

  function closeBeside(tab, groupId) {
    return perform(async () => {
      const mirrored = activeCard.current?.id === tab.id || sideGroups.some(group => group.id !== groupId && group.tabs.some(item => item.id === tab.id));
      if (!mirrored && !(await allowBesideChange(tab.id))) return false;
      removeBeside(tab.id, groupId);
      return true;
    });
  }

  function makeMain(tab, groupId) {
    return perform(async () => {
      if (tab.id !== activeCard.current?.id) {
        if (!(await canSwitch()) || !(await loadCard(tab))) return false;
      }
      removeBeside(tab.id, groupId);
      focusPrimary();
      return true;
    });
  }

  async function focusDetachedEditor(id) {
    try {
      const found = await invoke('editor_window_focus', { label: detachedEditors.current.get(id) });
      if (!found) detachedEditors.current.delete(id);
      return found;
    } catch (error) {
      setStatus(String(error));
      return false;
    }
  }

  function detachEditor(tab) {
    return perform(async () => {
      const id = tab.id;
      if (activeCard.current?.id === id) {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !(await persistCard(true))) return false;
      } else {
        const document = sideEditors.current.get(id);
        if (document && !(await document.flush(true))) return false;
      }
      const label = await invoke('editor_window_open', { id, vaultKey: recovery.current.key });
      detachedEditors.current.set(id, label);
      if (activeCard.current?.id === id) {
        const neighbor = editorTabs.find(entry => entry.id && entry.id !== id);
        if (neighbor) await loadCard(neighbor).catch(error => setStatus(String(error)));
        if (activeCard.current?.id === id) {
          await checkpoint(true);
          showCard(null);
          setDirty(false);
          saved.current = null;
          setFocusedPane('primary');
        }
      }
      removeBeside(id);
      setOpenTabs(previous => previous.filter(entry => entry.id !== id));
      return true;
    });
  }

  async function returnDetachedEditor({ label, id, vaultKey }) {
    const opened = vaultKey === recovery.current.key && await perform(async () => {
      const entry = cardsById.get(id);
      if (!entry || !(await canSwitch()) || !(await loadCard(entry))) return false;
      setWriting(entry.manuscript);
      setMedia(false);
      focusPrimary();
      return true;
    });
    try {
      await invoke('editor_window_returned', { label, opened: Boolean(opened) });
    } catch (error) {
      setStatus(String(error));
    }
  }

  function newCard(manuscript = writing) {
    if (manuscript) return beginDraft('manuscript');
    // Settings ▸ Cards ▸ New card type (Swift): Last used, a fixed type, or ask with the dialog.
    const kind = newCardKind(readPreferences(localStorage));
    if (kind) return beginDraft(kind);
    newCardDialog.current.showModal();
  }

  async function loadDraft(kind) {
    const paper = localStorage.getItem('card-orientation') === 'portrait';
    const raw = await invoke('begin_draft', { kind, portrait: paper });
    if (kind !== 'manuscript') localStorage.setItem('last-card-type', kind); // Settings: "Last used"
    await checkpoint(true);
    setStatus('');
    saved.current = editor.current.load(raw);
    setFocusedPane('primary');
    showCard({ id: null, draftFolder: kind === 'manuscript' || media || !folders?.includes(folder) ? null : folder, title: kind === 'manuscript' ? 'Untitled Manuscript' : 'Untitled Card', raw, draftKind: kind, draftKey: ++draftSerial.current });
    setPortrait(paper);
    setDirty(false);
    setQuery('');
    return true;
  }

  function beginDraft(kind) {
    return perform(async () => await canSwitch() && loadDraft(kind));
  }

  function changeRibbonType(kind, parent = null) {
    if (!vault || busy || (!writing && kind === ribbonType)) return;
    if (writing) return perform(async () => {
      if (!(await canSwitch())) return false;
      const previous = openTabs.findLast(tab => !tab.manuscript && !tab.external);
      if (previous && !(await loadCard(previous))) return false;
      if (!previous) {
        await checkpoint(true);
        saved.current = editor.current.load('');
        showCard(null);
        setDirty(false);
      }
      setWriting(false);
      return true;
    });
    if (!ribbonEntry) return !outputEntry && beginDraft(kind);

    return perform(async () => {
      if (!focusedSide && autosave.current.pending) await autosave.current.pending;
      const current = focusedSide ?? activeCard.current;
      const label = kind[0].toUpperCase() + kind.slice(1);
      if (current.id) {
        // Prepare the source first so the confirmation uses the title and links just saved.
        if (!(await saveFileActionDrafts([current.id]))) return false;
        return relocateFile({ kind: 'changeCardType', id: current.id, cardType: kind, parent }, destination =>
          window.confirm(`Make this a ${label} card?\n\nIt moves to ${destination}. Links to it are updated.`));
      }
      const text = editor.current.text();
      const untouched = !needsSave();
      const updated = await invoke('change_draft_type', { kind, text, parent });
      showCard({ ...current, draftKind: kind, draftFolder: null, draftParent: parent });
      editor.current.replaceText(updated);
      setDirty(Boolean(needsSave()));
      setStatus(`Now a ${label} draft.`);
      await checkpoint();
      const titleLine = untouched ? updated.split('\n').findIndex(line => /^#(?: |$)/.test(line)) + 1 : 0;
      focusPrimary(titleLine || undefined);
      return true;
    });
  }

  function closeTab(tab) {
    if (activeCard.current?.id !== tab.id) {
      setOpenTabs(previous => previous.filter(open => open.id !== tab.id));
      return;
    }
    const index = editorTabs.findIndex(open => open.id === tab.id);
    const next = editorTabs[index - 1] ?? editorTabs[index + 1];
    return perform(async () => {
      if (!(await canSwitch())) return false;
      const closed = activeCard.current?.id;
      const opened = next?.id ? await loadCard(next) : await loadDraft(manuscriptTabs ? 'manuscript' : cardType);
      if (opened && closed) setOpenTabs(previous => previous.filter(open => open.id !== closed));
      return opened;
    });
  }

  async function saveFileActionDrafts(ids) {
    const current = activeCard.current;
    if (current?.id && ids.includes(current.id)) {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !(await persistCard(true))) {
        await checkpoint();
        return false;
      }
    }
    for (const id of ids) {
      if (id === activeCard.current?.id) continue;
      const document = sideEditors.current.get(id);
      if (document && !(await document.flush(true))) {
        setStatus(`Save ${id} in its editor before changing its file.`);
        return false;
      }
    }
    return true;
  }

  async function editLibraryFiles(operation) {
    const held = new Map();
    const saveDrafts = async ids => {
      if (!(await saveFileActionDrafts(ids))) return false;
      for (const id of ids) {
        const label = detachedEditors.current.get(id);
        if (!label || held.has(id)) continue;
        const request = ++fileRequestSerial.current;
        const lock = { label, request, expected: null };
        held.set(id, lock);
        lock.expected = await invoke('editor_window_prepare_file', { label, request });
        if (lock.expected == null) {
          setStatus(`Save ${id} in its detached editor before changing its file.`);
          return false;
        }
      }
      return true;
    };
    const savedTexts = ids => {
      const expected = fileActionBaselines(ids);
      for (const [id, lock] of held) {
        if (lock.expected != null) expected[id] = lock.expected;
      }
      return expected;
    };
    let result;
    try {
      result = await operation(saveDrafts, savedTexts);
      if (result) await applyFileAction(result, result.deletedId);
      return result;
    } finally {
      const responses = await Promise.allSettled([...held].map(([id, { label, request, expected }]) => {
        const destination = result?.moved?.find(item => item.from === id)?.to;
        const edited = result?.updated?.find(item => item.id === (destination ?? id));
        const entry = result?.cards?.find(item => item.id === (destination ?? id));
        const update = (destination || edited) && entry ? { card: entry, text: edited?.text ?? expected } : null;
        const removed = result?.deletedId === id;
        if (detachedEditors.current.get(id) === label && (destination || removed)) {
          detachedEditors.current.delete(id);
          if (destination) detachedEditors.current.set(destination, label);
        }
        return invoke('editor_window_finish_file', { label, request, update, removed });
      }));
      const failed = responses.find(response => response.status === 'rejected');
      if (failed) setStatus(String(failed.reason));
    }
  }

  function fileActionBaselines(ids) {
    const expected = Object.create(null);
    const current = activeCard.current;
    for (const id of ids) {
      if (id === current?.id) expected[id] = current.raw;
      else if (sideEditors.current.has(id)) expected[id] = sideEditors.current.get(id).savedText();
    }
    return expected;
  }

  async function applyFileAction({ moved = [], updated = [], cards = [], folder: movedFolder }, deletedId) {
    const moves = new Map(moved.map(({ from, to }) => [from, to]));
    const removed = new Set(deletedId == null ? [] : [deletedId]);
    const texts = new Map(updated.map(({ id, text }) => [id, text]));
    const details = new Map(cards.map(entry => [entry.id, entry]));
    const retarget = id => moves.get(id) ?? id;
    const folderPath = path => movedFolder && path != null && (path === movedFolder.from || inFolder(path, movedFolder.from))
      ? movedFolder.to + path.slice(movedFolder.from.length) : path;
    const updateTab = tab => {
      const id = retarget(tab.id);
      const entry = details.get(id);
      return entry ? { ...tab, ...entry } : id !== tab.id ? { ...tab, id } : tab;
    };
    for (const [id, document] of [...sideEditors.current]) {
      if (removed.has(id)) {
        document.dispose();
        sideEditors.current.delete(id);
      } else if (moves.has(id)) {
        const next = retarget(id);
        const raw = texts.get(next) ?? document.savedText();
        document.dispose();
        sideEditors.current.delete(id);
        sideEditors.current.set(next, sideDocument(next, raw, actions));
      } else if (texts.has(id) && activeCard.current?.id !== id) {
        document.replaceSaved(texts.get(id));
      }
    }
    setOpenTabs(previous => previous.filter(tab => !removed.has(tab.id)).map(updateTab));
    setSideGroups(previous => previous.map(group => {
      const remaining = deletedId == null ? group : withoutTab(group, deletedId);
      return { ...remaining, selected: retarget(remaining.selected), tabs: remaining.tabs.map(updateTab) };
    }).filter(group => group.tabs.length));
    if (deletedId != null) {
      const group = sideGroups.find(group => group.id === focusedPane);
      if (group?.tabs.length === 1 && group.tabs[0].id === deletedId) setFocusedPane('primary');
      if (!sideGroups.some(group => group.tabs.some(tab => tab.id !== deletedId))) setSidePreview(false);
    }
    setVault(previous => {
      const library = new Map(previous.cards.filter(entry => !moves.has(entry.id) && !removed.has(entry.id)).map(entry => [entry.id, entry]));
      for (const entry of cards) library.set(entry.id, entry);
      return { ...previous, cards: [...library.values()].sort((a, b) => a.id.localeCompare(b.id)),
        folders: movedFolder ? [...new Set(previous.folders.map(folderPath))] : previous.folders };
    });
    if (moves.size || removed.size) {
      remapLibraryLists(moves, removed);
      if (moves.size) setVisited(previous => ({ ...previous, ids: previous.ids.map(retarget) }));
    }
    if (movedFolder) {
      setFolder(folderPath);
      const pages = readerPages.current;
      readerPages.current = new Map([...pages].map(([id, page]) => [folderPath(id), page]));
      if (reading && folderPath(reading.id) !== reading.id) {
        setReading({ ...reading, id: folderPath(reading.id), page: pages.get(reading.id) ?? reading.page, key: ++readerSerial.current });
      }
      setMediaRevision(revision => revision + 1);
    }
    const current = activeCard.current;
    if (current?.id && removed.has(current.id)) {
      showCard(null);
      saved.current = null;
      setDirty(false);
      setFocusedPane('primary');
      await checkpoint(true);
    } else if (current?.id && (moves.has(current.id) || texts.has(current.id))) {
      const id = retarget(current.id);
      const raw = texts.get(id) ?? current.raw;
      if (raw !== current.raw) saved.current = editor.current.load(raw.replace(/^\uFEFF/, ''));
      showCard({ ...updateTab(current), raw }, false);
      setDirty(false);
      await checkpoint(true);
    } else if (current?.draftFolder && folderPath(current.draftFolder) !== current.draftFolder) {
      showCard({ ...current, draftFolder: folderPath(current.draftFolder) });
      await checkpoint();
    }
    if (texts.has(outputEntry?.id)) previewSchedule.current?.();
  }

  async function relocateFile(request, confirmDestination) {
    const result = await editLibraryFiles((saveDrafts, savedTexts) =>
      relocateWithDrafts({ invoke, request, saveDrafts, savedTexts, confirmDestination }));
    if (!result) return false;
    setBoardChanges(count => count + 1);
    window.dispatchEvent(new Event('notebauer-boards-changed'));
    setStatus(result.boardsWarning ?? 'Updated the library.');
    return result;
  }

  function trashLibraryCard(id) {
    return perform(async () => {
      const result = await editLibraryFiles(async (saveDrafts, savedTexts) => {
        if (!(await saveDrafts([id]))) return null;
        const expected = savedTexts([id])[id] ?? await invoke('read_card', { id });
        await invoke('trash_card', { id, expected });
        return { deletedId: id };
      });
      if (!result) return false;
      setStatus('Moved the card to the Trash.');
      return true;
    });
  }

  function reorderLibraryCards(ids) {
    return perform(async () => {
      const result = await editLibraryFiles(async (saveDrafts, savedTexts) => {
        if (!(await saveDrafts(ids))) return null;
        return invoke('save_manual_order', { ids, expected: savedTexts(ids) });
      });
      if (!result) return false;
      setLibrarySort('manual');
      localStorage.setItem('library-sort', 'manual');
      return true;
    });
  }

  function outputCard(command) {
    if (!outputEntry || busy) return;
    return perform(async () => {
      const completed = await invoke(command, {
        id: outputEntry.id ?? 'Draft.md', text: getOutputText(), portrait: outputPortrait, fontSize, color, layout: cardLayout, document: outputDocument,
      });
      if (completed) {
        if (command === 'print_card') rememberPrint();
        setStatus(command === 'print_card' ? 'Print job completed' : 'PDF exported');
      }
    });
  }

  function rememberPrint(batch = false) {
    if (!batch && !focusedSide && (writing || card?.manuscript || card?.draftKind === 'manuscript')) return;
    const now = Date.now();
    localStorage.setItem('last-print', String(now));
    setLastPrint(now);
  }

  function savePdfBeside() {
    return perform(async () => {
      if (focusedSide) {
        if (!(await sideEditors.current.get(focusedSide.id)?.flush(true))) return;
      } else {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !await persistCard(true)) return;
      }
      const current = focusedSide ?? activeCard.current;
      if (!current?.id) {
        setStatus('Write some text before saving a PDF.');
        return;
      }
      const name = await invoke('save_pdf_beside', {
        id: current.id, text: getOutputText(), portrait: outputPortrait, fontSize, color, layout: cardLayout, document: outputDocument,
      });
      setStatus(`Saved ${name}.`);
    });
  }

  function printBatch(entries) {
    if (!entries.length) return;
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !await persistCard()) return;
      for (const { id } of entries) {
        const controller = sideEditors.current.get(id);
        if (controller && !(await controller.flush())) {
          setStatus('Save the beside card before printing this list.');
          return;
        }
      }
      const result = await invoke('print_batch', {
        ids: entries.map(entry => entry.id),
        fallbackPortrait: localStorage.getItem('card-orientation') === 'portrait',
        fontSize,
        color,
        layout: cardLayout,
      });
      const count = result.printed;
      if (count) rememberPrint(true);
      const printed = count ? `Printed ${count} ${count === 1 ? 'card' : 'cards'}.` : '';
      const skipped = result.skipped ? `Skipped ${result.skipped} unreadable.` : '';
      setStatus([printed, skipped, result.cancelled ? 'Batch print cancelled.' : ''].filter(Boolean).join(' '));
    });
  }

  function scheduleAutosave() {
    const job = autosave.current;
    clearTimeout(job.timer);
    if (working.current || job.pending || job.copying || !needsSave() || job.failed?.eq(editor.current.snapshot())) return;
    const current = activeCard.current;
    const delay = current.manuscript || current.draftKind === 'manuscript' ? 650 : current.draftKind ? 900 : 800;
    job.timer = setTimeout(() => void persistCard(), delay);
  }

  function persistCard(manual = false) {
    const job = autosave.current;
    if (job.pending) return job.pending;
    if (!needsSave()) return Promise.resolve(true);
    const current = activeCard.current;
    const snapshot = editor.current.snapshot();
    const text = snapshot.toString();
    const request = current.draftKind
      ? invoke('create_card', { kind: current.draftKind, text, folder: current.draftFolder ?? null, parent: current.draftParent ?? null })
      : invoke('save_card', { id: current.id, expected: current.raw, text });
    job.pending = request.then(result => {
      if (!result) {
        job.failed = snapshot;
        if (manual) setStatus('Enter a title or some text before saving.');
        return false;
      }
      const baseline = result.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      saved.current = baseline === text ? snapshot : Text.of(baseline.split('\n'));
      if (current.draftKind && baseline !== text) reconcileDraftNumber(text, baseline);
      showCard({ ...result.card, raw: result.text });
      setVault(previous => ({ ...previous, cards: current.draftKind
        ? [...previous.cards.filter(item => item.id !== result.card.id), result.card].sort((a, b) => a.id.localeCompare(b.id))
        : previous.cards.map(item => item.id === current.id ? result.card : item) }));
      setDirty(needsSave());
      setStatus(manual ? 'Saved' : 'Autosaved');
      sideEditors.current.get(result.card.id)?.primaryStatus(manual ? 'Saved' : 'Autosaved');
      void checkpoint();
      return true;
    }).catch(error => {
      job.failed = snapshot;
      setSaveProblem(true);
      setStatus(String(error));
      sideEditors.current.get(current.id)?.primaryStatus(String(error));
      return false;
    }).finally(() => {
      job.pending = null;
      scheduleAutosave();
      refreshOpenCard();
    });
    return job.pending;
  }

  function reconcileDraftNumber(before, after) {
    const field = text => {
      const header = /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0];
      return /^card_id:[^\n]*/m.exec(header ?? '');
    };
    const original = field(before);
    const updated = field(after);
    if (!updated) return;
    const from = original?.index ?? updated.index;
    const to = from + (original?.[0].length ?? 0);
    if (editor.current.text().slice(0, to) === before.slice(0, to)) {
      editor.current.changeMetadata({ from, to, insert: updated[0] + (original ? '' : '\n') });
    }
  }

  function saveCard() {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      return persistCard(true);
    });
  }

  function saveCardAs() {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      const current = activeCard.current;
      if (!current || current.manuscript || current.draftKind === 'manuscript') return;
      const result = await invoke('save_card_as', { id: current.id, expected: current.raw, text: editor.current.text() }).catch(error => {
        autosave.current.copying = true;
        void checkpoint();
        throw error;
      });
      if (!result) return;
      saved.current = editor.current.load(result.text.replace(/^\uFEFF/, ''));
      showCard({ ...result.card, raw: result.text });
      if (!result.card.external) setVault(previous => ({
        ...previous,
        cards: [...previous.cards.filter(item => item.id !== result.card.id), result.card].sort((a, b) => a.id.localeCompare(b.id)),
      }));
      setWriting(result.card.manuscript);
      setDirty(false);
      setStatus('Saved');
      await checkpoint();
    });
  }

  function saveManuscriptCopy() {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      const current = activeCard.current;
      if (!current?.manuscript && current?.draftKind !== 'manuscript') return;
      const snapshot = editor.current.snapshot();
      const result = await invoke('save_manuscript_copy', { id: current.id, text: snapshot.toString() });
      saved.current = snapshot;
      showCard({ ...result.card, raw: result.text });
      setVault(previous => ({ ...previous, cards: [...previous.cards.filter(item => item.id !== result.card.id), result.card].sort((a, b) => a.id.localeCompare(b.id)) }));
      setDirty(false);
      setStatus('Saved a copy');
      await checkpoint();
    });
  }

  function editFocusedCard(transform, didEdit) {
    if (!outputEntry || busy) return;
    return perform(async () => {
      const target = focusedSide
        ? sideEditors.current.get(focusedSide.id)?.view(focusedGroup.id)
        : editor.current;
      if (!target) return false;
      const snapshot = target.snapshot();
      const edit = await transform(snapshot.toString());
      if (!edit) return false;
      if (!target.snapshot().eq(snapshot)) throw new Error('The card changed while preparing the edit. Try again.');
      target.changeMetadata(edit);
      didEdit?.();
      return true;
    });
  }

  function changeCardMetadata(field, value) {
    return editFocusedCard(text => invoke('card_metadata_edit', { text, change: { field, value } }));
  }

  function changePortrait(value) {
    if (!outputEntry || busy || outputPortrait === value || documentOnly) return;
    return editFocusedCard(text => invoke('change_orientation', { text, portrait: value }), () => {
      if (focusedSide) {
        setSidePortrait(focusedSide.id, value);
        if (focusedSide.id === card?.id) setPortrait(value);
      } else {
        setPortrait(value);
        if (sideEditors.current.has(card.id)) setSidePortrait(card.id, value);
      }
      localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape');
    });
  }

  function setSidePortrait(id, portrait) {
    setSideGroups(groups => groups.map(group => group.tabs.some(tab => tab.id === id && tab.previewPortrait !== portrait) ? {
      ...group, tabs: group.tabs.map(tab => tab.id === id ? { ...tab, previewPortrait: portrait } : tab),
    } : group));
  }

  function showWorkspaceMenu(event, items) {
    if (busy) return;
    event.preventDefault();
    const trigger = event.currentTarget;
    const bounds = trigger.getBoundingClientRect();
    setBesideMenu({ items, trigger,
      x: Math.max(0, Math.min(event.clientX || bounds.left, window.innerWidth - 165)),
      y: Math.max(0, Math.min(event.clientY || bounds.bottom, window.innerHeight - (items.length * 25 + 8))),
    });
  }

  actions.current = {
    primaryChanged,
    changeCardMetadata,
    savePrimaryFromMirror: async manual => {
      if (autosave.current.pending && !(await autosave.current.pending)) return false;
      if (autosave.current.copying) return false;
      return persistCard(manual);
    },
    applyVaultChanges,
    openCard,
    openBeside,
    openInNewPane: sideGroups.length ? entry => openBeside(entry, null, focusedGroup, 'move') : null,
    schedulePreviewFor: id => {
      if (id === (focusedSide?.id ?? activeCard.current?.id)) previewSchedule.current?.();
    },
    openFromLibrary: (entry, keepFocus) => focusedGroup
      ? openBeside(entry, null, focusedGroup, 'replace', keepFocus) : openCard(entry, undefined, keepFocus),
    focusLibraryEditor: () => {
      if (focusedSide) sideEditors.current.get(focusedSide.id)?.view(focusedGroup.id)?.focus();
      else editor.current.focus();
    },
    printBatch,
    rememberCardPrint: () => rememberPrint(true),
    showReaderCard,
    linkCandidates: () => links.current.candidates(),
    followLink: (...args) => links.current.follow(...args),
    sideSaved: entry => setVault(previous => previous && ({
      ...previous,
      cards: previous.cards.map(card => card.id === entry.id ? entry : card),
    })),
    sideRefreshed: (id, raw) => setSidePortrait(id, initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait')),
    returnReader: source => {
      readerPages.current.set(source.id, source.page);
      setReaderExpanded(false);
      setReading({ ...source, key: ++readerSerial.current });
    },
    reopenVault: () => perform(async () => loadVault(await invoke('reopen_vault'))),
    returnDetachedEditor,
    prepareClose: () => perform(async () => {
      if (!(await canLeaveWorkspace())) return false;
      if (!(await canSwitch()) || !(await flushBeside())) return false;
      await checkpoint(true);
      return true;
    }),
  };

  const manuscriptTabs = Boolean(card?.manuscript || card?.draftKind === 'manuscript');
  const cardsById = useMemo(() => new Map(vault?.cards.map(entry => [entry.id, entry])), [vault?.cards]);
  const editorTabs = openTabs
    .filter(tab => Boolean(tab.manuscript) === manuscriptTabs && (tab.external || card?.id === tab.id || cardsById.has(tab.id)))
    .map(tab => tab.id === card?.id ? tab : cardsById.get(tab.id) ?? tab);
  if (card && !card.id) editorTabs.push(card);

  const folders = vault?.folders;
  const shownFolder = !media && !writing && !searchQuery && folders?.includes(folder) ? folder : null;
  const chooseFolder = useCallback(path => {
    setFolder(path);
    setSmartList(null);
    setSearching(false);
    setSearchResults(null);
    setQuery('');
    setMedia(false);
    setWriting(false);
  }, []);
  const chooseSmart = useCallback(key => {
    chooseFolder(null);
    setSmartList(key);
  }, [chooseFolder]);
  const historyTarget = step => {
    for (let index = visited.index + step; index >= 0 && index < visited.ids.length; index += step) {
      const entry = cardsById.get(visited.ids[index]);
      if (entry) return { entry, index };
    }
    return null;
  };
  chrome.current = {
    async navigate(step) {
      const target = historyTarget(step);
      if (!target || busy) return;
      visiting.current = target;
      try {
        await openCard(target.entry);
      } finally {
        if (visiting.current === target) visiting.current = null;
      }
    },
    cycleSidebars() {
      setSidebars(previous => {
        const next = nextSidebars(previous);
        try { localStorage.setItem('chrome-sidebars', JSON.stringify(next)); } catch { /* storage unavailable */ }
        return next;
      });
    },
    // Leaving card search (Media, Exposition): end it and clear the query, so it can't carry over.
    leaveSearch() {
      setSearching(LEAVE_SEARCH.searching);
      setQuery(LEAVE_SEARCH.query);
      setSearchResults(null);
    },
    search() {
      setMedia(false);
      setWriting(false);
      setReaderExpanded(false);
      setSearching(true);
      if (searchField.current && !readerExpanded) searchField.current.focus();
      else focusSearchOnMount.current = true;
      setSidebars(previous => previous.list ? previous : { ...previous, list: true });
    },
  };
  useEffect(() => {
    if (!busy && folder && folders && !folders.includes(folder)) setFolder(null);
  }, [busy, folder, folders]);

  const matches = searchQuery ? searchResults : null;
  const filtered = useMemo(() => vault?.cards.filter(entry => entry.manuscript === writing &&
    (!shownFolder || inFolder(entry.id, shownFolder)) && (!matches || matches.has(entry.id))) ?? [],
  [vault, writing, shownFolder, matches]);
  const vaultKey = vault ? recovery.current.key ?? vault.name : '';
  const shownSmart = vault && !media && !writing && !searchQuery ? smartList : null;
  const { recents, favorites, toggleFavorite, remapLibraryLists } = useLibraryLists(vaultKey,
    outputEntry?.id && !outputEntry.manuscript && !outputEntry.external ? outputEntry.id : null);
  const boards = useBoardStacks(vault && recovery.current.key, boardChanges);
  const smartInfo = smartListInfo(shownSmart, boards);
  const libraryLists = useMemo(() => ({ recents, favorites, lastPrint, boards }), [recents, favorites, lastPrint, boards]);
  const counts = useMemo(() => smartCounts(vault?.cards ?? [], libraryLists), [vault?.cards, libraryLists]);
  const listed = useMemo(() => {
    if (shownSmart) {
      const { entries, sorted } = smartListCards(shownSmart, vault?.cards ?? [], libraryLists);
      return sorted ? sortCards(entries, librarySort) : entries;
    }
    return writing ? filtered : sortCards(filtered, librarySort);
  }, [shownSmart, vault?.cards, libraryLists, writing, filtered, librarySort]);
  const libraryDraft = card && !card.id && !media && (card.draftKind === 'manuscript') === writing ? card : null;
  const search = searchView({ media, writing, searching, query });
  // Layout: the Exposition outline of the manuscript in the main editor (Swift's ExpositionOutline).
  const manuscriptOpen = Boolean(card?.manuscript || card?.draftKind === 'manuscript');
  const outline = useMemo(() => manuscriptOpen && editor.current ? manuscriptOutline(editor.current.text()) : [],
    // Re-read after edits are saved or the card changes (the editor text is not React state).
    [manuscriptOpen, card?.id, card?.draftKey, dirty, status]); // eslint-disable-line react-hooks/exhaustive-deps
  // Layout: section stacks (Swift's ExpositionStacks): the saved manuscript's board in .kaster-boards.json.
  const manuscriptPath = manuscriptOpen && card?.id && !card.external ? card.id : null;
  const outlineKeys = outline.map(section => section.key).join('\n');
  async function updateManuscriptStacks(change) {
    if (!vault || !manuscriptPath) return null;
    const vaultKey = recovery.current.key;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const snapshot = await invoke('read_boards', { vaultKey });
        const synced = syncManuscriptBoard(snapshot.boards, manuscriptPath, card.title, outline);
        const { boards, result } = change ? change(synced) : { boards: synced.boards, result: null };
        if (JSON.stringify(boards) !== JSON.stringify(snapshot.boards)) {
          await invoke('write_boards', { vaultKey, boards, revision: snapshot.revision });
          window.dispatchEvent(new Event('notebauer-boards-changed'));
        }
        setManuscriptStacks({ path: manuscriptPath, boards, boardId: synced.boardId, piles: synced.piles });
        return result;
      } catch (error) {
        if (attempt) setStatus(`Couldn't update this manuscript's stacks: ${error}`);
      }
    }
    return null;
  }
  useEffect(() => {
    if (!manuscriptPath) { setManuscriptStacks(null); return undefined; }
    const timer = setTimeout(() => { void updateManuscriptStacks(); }, 700);
    return () => clearTimeout(timer);
  }, [manuscriptPath, outlineKeys, vault?.session]); // eslint-disable-line react-hooks/exhaustive-deps
  // Layout: files dropped in from Finder (Swift's importDroppedFiles). Tauri delivers OS file drops
  // with paths and a position; the element under it picks the folder (a folder row, the Folders
  // heading, the editor's card folder, or the folder shown). On the editor they are also linked.
  chrome.current.dropFiles = async (paths, position) => {
    if (!vault || busy || !paths.length) return;
    const scale = window.devicePixelRatio || 1;
    const x = (position?.x ?? 0) / scale, y = (position?.y ?? 0) / scale;
    const element = document.elementFromPoint(x, y);
    const row = element?.closest?.('.library-folders [data-path]');
    const inEditor = Boolean(element?.closest?.('#live-editor')) && card && !card.external;
    const cardFolder = card?.id && !card.external ? parentOf(card.id) : null;
    const folder = row && !row.dataset.path.startsWith(':') ? row.dataset.path
      : element?.closest?.('.library-section-heading') ? ''
      : inEditor ? cardFolder ?? shownFolder ?? '' : shownFolder ?? cardFolder ?? '';
    try {
      const result = await invoke('import_dropped', { paths, folder });
      const links = inEditor ? dropLinks(result, card.id ?? `${folder ? `${folder}/` : ''}Draft.md`) : [];
      if (links.length) {
        const at = editor.current.positionAt(x, y) ?? editor.current.text().length;
        editor.current.insertText(links.join(' '), at);
      }
      setStatus(result.message || (links.length ? (links.length === 1 ? 'Link inserted.' : `${links.length} links inserted.`) : 'Nothing to move in.'));
      if (result.imported.length) void refreshNotes();
    } catch (error) {
      setStatus(`Could not move the files in: ${error}`);
    }
  };
  useEffect(() => {
    if (!vault) return undefined;
    let live = true, stop = null;
    const window = getCurrentWebviewWindow();
    Promise.resolve(window.onDragDropEvent?.(event => {
      if (event.payload?.type === 'drop') void chrome.current.dropFiles?.(event.payload.paths ?? [], event.payload.position);
    })).then(unlisten => { if (live) stop = unlisten; else unlisten?.(); }, () => {});
    return () => { live = false; stop?.(); };
  }, [vault?.session]);
  // Layout: the outline's current section follows the cursor in the manuscript (Swift), which also
  // picks the stack shown. The cursor line comes from CodeMirror's own state (EditorView.findFromDOM).
  useEffect(() => {
    if (!manuscriptOpen || !outline.length) return undefined;
    let timer = null;
    const follow = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const dom = editorParent.current?.querySelector('.cm-editor');
        const view = dom && EditorView.findFromDOM(dom);
        if (!view || !dom.contains(document.activeElement)) return;
        const line = view.state.doc.lineAt(view.state.selection.main.head).number;
        const section = sectionAtLine(outline, line);
        if (section) setOutlineCurrent(previous => previous === section.key ? previous : section.key);
      }, 120);
    };
    document.addEventListener('selectionchange', follow);
    window.addEventListener('keyup', follow);
    window.addEventListener('mouseup', follow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', follow);
      window.removeEventListener('keyup', follow);
      window.removeEventListener('mouseup', follow);
    };
  }, [manuscriptOpen, outline]);
  const stacks = manuscriptStacks?.path === manuscriptPath ? manuscriptStacks : null;
  const stackCounts = useMemo(() => {
    const board = stacks?.boards.find(item => item.id === stacks.boardId);
    return Object.fromEntries(Object.entries(stacks?.piles ?? {}).map(([key, pile]) => [key, board?.pins.filter(pin => pin.pileID === pile).length ?? 0]));
  }, [stacks]);
  const currentStack = stacks && outlineCurrent && stacks.piles[outlineCurrent]
    ? pileCards(stacks.boards, stacks.boardId, stacks.piles[outlineCurrent], vault?.cards ?? []) : null;
  // Layout: the ribbon follows the focused card (primary or beside), as Swift's ribbonEditor does.
  const ribbonEntry = outputEntry && !documentOnly && !outputEntry.external ? outputEntry : null;
  const ribbonKey = ribbonEntry ? ribbonEntry.id ?? `draft:${ribbonEntry.draftKey}` : null;
  const ribbonType = ribbonEntry?.draftKind && ribbonEntry.draftKind !== 'manuscript' ? ribbonEntry.draftKind
    : ribbonEntry && (['research', 'zettel', 'quick'].find(kind => ribbonEntry.id?.toLowerCase().startsWith(kind + '/'))
      ?? (ribbonEntry.zettel ? 'zettel' : 'quick'));
  const promotionParents = useMemo(() => (vault?.cards ?? []).filter(entry => entry.zettel)
    .sort((a, b) => printOrder.compare(a.number, b.number)).slice(0, 200), [vault?.cards]);
  const savedRibbonColor = ribbonEntry?.id ? cardsById.get(ribbonEntry.id)?.color ?? ribbonEntry.color ?? null : null;
  const ribbonColorShown = ribbonColor?.key === ribbonKey ? ribbonColor.value : savedRibbonColor;
  useEffect(() => {
    if (ribbonColor && (ribbonColor.key !== ribbonKey || ribbonColor.value === savedRibbonColor)) setRibbonColor(null);
  }, [ribbonColor, ribbonKey, savedRibbonColor]);
  const vaultThemes = useMemo(() => [...new Set((vault?.cards ?? []).map(entry => entry.theme).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b)), [vault?.cards]);
  const printable = useMemo(() => (vault?.cards ?? []).filter(entry => !entry.manuscript)
    .sort((a, b) => printOrder.compare(a.number ?? `~${a.title}`, b.number ?? `~${b.title}`)), [vault]);
  const printFolders = useMemo(() => [...new Set(printable.flatMap(entry => {
    const slash = entry.id.lastIndexOf('/');
    return slash > 0 ? [entry.id.slice(0, slash)] : [];
  }))].sort(printOrder.compare), [printable]);
  const changedCards = useMemo(() => printable.filter(entry => (entry.modified_at ?? 0) > lastPrint), [printable, lastPrint]);
  const printLibraryCards = useCallback(entries => actions.current.printBatch(entries), []);
  const revealLibraryItem = useCallback(path => invoke('reveal_in_folder', { path }).catch(error => setStatus(String(error))), []);
  const libraryActions = {
    async createFolder(parent, name) {
      try {
        const path = await invoke('create_folder', { parent, name });
        if (watching.current.session !== vault.session) return null;
        setVault(previous => previous?.session === vault.session && !previous.folders.includes(path)
          ? { ...previous, folders: [...previous.folders, path] } : previous);
        setStatus(`Created folder ${path.split('/').at(-1)}.`);
        return path;
      } catch (error) {
        setStatus(String(error));
        return null;
      }
    },
    reveal: revealLibraryItem,
    printFolder: printSupported ? path => printBatch(sortCards(printable.filter(entry => inFolder(entry.id, path)), librarySort)) : null,
    countIn: path => printable.filter(entry => inFolder(entry.id, path)).length,
    newCardIn: path => { chooseFolder(path); newCard(false); },
    renameCard: (id, title) => perform(() => relocateFile({ kind: 'renameCard', id, title })),
    moveCards: (ids, folder) => perform(async () => {
      const warnings = [];
      for (const id of ids) {
        const result = await relocateFile({ kind: 'moveCard', id, folder });
        if (!result) return false;
        if (result.boardsWarning) warnings.push(result.boardsWarning);
      }
      if (warnings.length) setStatus([...new Set(warnings)].join(' '));
      return true;
    }),
    renameFolder: (path, name) => perform(() => relocateFile({ kind: 'renameFolder', path, name })),
    moveFolder: (path, into) => perform(() => relocateFile({ kind: 'moveFolder', path, into })),
    trashCard: trashLibraryCard,
    reorderCards: reorderLibraryCards,
  };

  function showPrintDialog() {
    setPrintScope(outputEntry ? 'current' : 'changed');
    setPrintFolder(printFolders[0] ?? '');
    printDialog.current.showModal();
  }

  function toggleEditorSource() {
    setSource(!source);
    localStorage.setItem('editor-source-mode', source ? 'live' : 'source');
  }

  function changeFontSize(size) {
    setFontSize(size);
    localStorage.setItem('card-font-size', String(size));
  }

  function changeCardLayout(next) {
    setCardLayout(next);
    localStorage.setItem('card-layout', JSON.stringify(next));
  }

  function changeDocumentOutput(next) {
    setDocumentOutput(next);
    localStorage.setItem('card-output-mode', next ? 'document' : 'card');
  }

  function submitPrint(event) {
    event.preventDefault();
    printDialog.current.close();
    if (printScope === 'current') outputCard('print_card');
    else if (printScope === 'changed') printBatch(changedCards);
    else if (printFolder) printBatch(printable.filter(entry => entry.id.startsWith(printFolder + '/')));
  }
  links.current = {
    candidates: () => (vault?.cards ?? []).flatMap(entry => {
      const destination = entry.id.replace(/\.md$/i, '');
      return /[\[\]|#]/.test(destination) ? [] : [{ label: destination, search: destination.toLowerCase(), destination }];
    }),
    follow(value, wiki, sourceSide, sourcePane) {
      if (busy) return;
      const source = sourceSide ?? (activeCard.current?.external ? null : activeCard.current?.id);
      try {
        if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) {
          void invoke('open_external_card_link', { value }).then(() => setStatus('Opened link.'), error => setStatus(String(error)));
          return;
        }
        const pdf = vault && pdfLink(value, wiki, source);
        if (pdf) {
          void (wiki ? openWikiPdf(pdf) : openPdf(pdf));
          return;
        }
        const { entry, heading, newTitle } = resolveCardLink(value, wiki, source, vault?.cards ?? []);
        setStatus('');
        if (newTitle) {
          if (sourceSide) throw new Error('The linked note was not found.');
          if (!vault) throw new Error('Open a vault before creating a linked card.');
          void openMissingWikiCard(newTitle);
        } else if (entry) openBeside(entry, heading, sideGroups.find(group => group.id === sourcePane));
        else if (sourceSide) focusBeside(sourceSide, headingLine(sideEditors.current.get(sourceSide).text(), heading), sourcePane);
        else focusPrimary(headingLine(editor.current.text(), heading));
      } catch (error) {
        setStatus(error.message);
      }
    },
  };

  function renderBesideGroup(group) {
    const { id, selected, tabs } = group;
    const active = tabs.find(tab => tab.id === selected);
    const title = cardsById.get(selected)?.title ?? active.title;
    return { id, title, content: <section className="beside-editor" aria-label="Beside workspace" data-pane={id}
      onKeyDown={event => {
        if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) void sideEditors.current.get(selected)?.save(true);
        }
      }}>
      <EditorTabs tabs={tabs.map(tab => cardsById.get(tab.id) ?? tab)} active={selected} busy={busy}
        label="Beside tabs" newLabel="Open card beside" panel={`${id}-panel`} onSelect={tab => selectBeside(tab, null, group)}
        onClose={tab => closeBeside(tab, id)} onMenu={(tab, event) => showWorkspaceMenu(event, [
          ['Open Beside', () => openBeside(tab, null, group, 'mirror')],
          ...(tabs.length > 1 ? [['Move to New Pane', () => openBeside(tab, null, group, 'move')]] : []),
          ['Move to Main Editor', () => makeMain(tab, id)],
          ['Move to New Window', () => detachEditor(tab)],
          ['Close Tab', () => closeBeside(tab, id)],
        ])} onNew={() => setQuickOpen({ pane: id, append: true })} />
      <div className="beside-toolbar">
        <button disabled={busy} onClick={() => makeMain(active, id)}>Make Main</button>
        <button disabled={busy} onClick={toggleEditorSource}>{source ? 'Live' : 'Source'}</button>
        <button hidden={Boolean(reading)} aria-pressed={sidePreview} onClick={() => setSidePreview(value => !value)}>
          {sidePreview ? 'Hide Preview' : 'Show Preview'}
        </button>
      </div>
      {tabs.map(tab => <SideEditor key={tab.id} tab={tab} group={id} active={tab.id === selected}
        busy={busy} source={source} document={sideEditors.current.get(tab.id)} actions={actions} />)}
    </section> };
  }

  return <>
    <TitleBar sidebars={sidebars} onCycleSidebars={() => chrome.current.cycleSidebars()}
      canBack={Boolean(historyTarget(-1))} canForward={Boolean(historyTarget(1))}
      onBack={() => chrome.current.navigate(-1)} onForward={() => chrome.current.navigate(1)}
      onSearch={vault ? () => setQuickOpen({ pane: focusedPane, append: false }) : null}
      arrangement={arrangement} arrangements={arrangements} onArrangement={readerExpanded ? null : value => {
        setArrangement(value);
        localStorage.setItem('workspace-arrangement', value);
      }}
      cardActions={[
        { label: 'Save PDF', disabled: !outputEntry?.id || busy, run: () => void savePdfBeside() },
        { label: 'Export PDF…', disabled: !outputEntry || busy, run: () => outputCard('export_pdf') },
      ]}
      onPrint={printSupported ? showPrintDialog : null} printDisabled={!vault || busy}
      inset={/Mac/i.test(navigator.platform) ? 84 : 12}
      onDragRegion={/Mac/i.test(navigator.platform) ? region => { void invoke('set_title_drag_region', region).catch(() => {}); } : null} />
    <span className="chrome-boards-host" ref={boardsHost}>
      <Boards key={vault?.session ?? 0} vaultKey={vault && recovery.current.key}
        cards={vault?.cards ?? []} boardChanges={boardChanges} busy={busy}
        openCard={openCard} color={color} fontSize={fontSize} portrait={portrait} layout={cardLayout} />
    </span>
    <main className={`workspace tauri-workspace chrome-layout${reading ? ' reading-workspace' : ''}${readerExpanded ? ' reading-expanded' : ''}${sidebars.library ? '' : ' rail-hidden'}${sidebars.list ? '' : ' list-hidden'}${sidebars.library || sidebars.list ? '' : ' sidebars-hidden'}`}>
      <aside className="library chrome-library" aria-label="Card library" hidden={readerExpanded || (!sidebars.library && !sidebars.list)}>
        {sidebars.library && <IconRail items={railItems({ counts })}
          current={media ? 'media' : shownSmart ?? (!writing && !shownFolder && !searchQuery ? 'all' : null)}
          onRefresh={refreshNotes} refreshDisabled={!vault || busy || refreshing}
          onSelect={key => {
            if (!vault || busy) return;
            if (key === 'all') chooseFolder(null);
            else if (key === 'media') { chrome.current.leaveSearch(); setMedia(true); }
            else if (key === 'search') chrome.current.search();
            else if (key === 'boards') boardsHost.current?.querySelector('button')?.click();
            else chooseSmart(key);
          }}
          onSettings={() => setSettingsOpen(true)} />}
        {sidebars.list && <div className="chrome-list-column">
        <LibraryWidthHandle />
        <LibraryHeader
          icon={media ? 'media' : search.cardSearch ? 'search' : writing ? 'exposition' : shownFolder ? 'folder' : smartInfo?.icon === 'clock' || smartInfo?.icon === 'star' || smartInfo?.icon === 'printer' ? smartInfo.icon : 'cards'}
          title={media ? 'Media' : search.cardSearch ? 'Search' : writing ? 'Exposition' : smartInfo?.title ?? shownFolder?.split('/').at(-1) ?? (vault ? 'All Cards' : 'Card Library')}
          newLabel={writing ? 'New Manuscript' : 'New Card'} onNew={!media && vault && !busy ? () => newCard() : null}
          onPrint={printSupported && !writing && !media ? () => printBatch(listed) : null} printDisabled={busy || !listed.length}
          sort={!writing && !media ? <SortMenu sort={librarySort} disabled={!vault} onSort={value => {
            setLibrarySort(value);
            localStorage.setItem('library-sort', value);
          }} /> : null} />
        {search.field && <div className="chrome-search-row">
          <input id="search" className="chrome-search" ref={searchField} type="search" placeholder={media ? 'Find a PDF' : 'Search titles, IDs, text, or #tags'}
            aria-label={media ? 'Find a PDF' : 'Search cards'} value={query} disabled={!vault} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); setSearching(false); event.currentTarget.blur(); } }} />
          {!media && <button type="button" className="chrome-icon-button chrome-search-end" title="End search" aria-label="End search"
            onClick={() => { setQuery(''); setSearching(false); }}>×</button>}
        </div>}
        {vault && <FolderBrowser key={vault.session} folders={folders} cards={vault.cards}
          storageKey={vaultKey} smart={shownSmart} chooseSmart={chooseSmart} counts={counts} boards={boards} actions={libraryActions} lists={false}
          selected={shownFolder} choose={chooseFolder} busy={busy} hidden={readerExpanded || media || writing || search.cardSearch} />}
        {media ? <MediaLibrary key={vault?.session} vaultKey={vault && recovery.current.key}
          revision={mediaRevision} query={searchQuery} active={reading?.id} open={openPdf} busy={busy} /> :
          <div className="library-results">
            <CardList entries={search.waiting ? [] : listed} draft={libraryDraft} selected={outputEntry?.id} primary={card?.id} busy={busy} actions={actions}
              emptyMessage={vault && search.cardSearch ? (search.typed ? 'No matching cards.' : 'Type to search every card.')
                : vault && !searchQuery && !shownFolder ? smartInfo?.empty ?? (writing ? 'No manuscripts here yet.' : 'No Markdown cards here yet.') : null}
              scope={`${vault?.session}|${writing}|${shownFolder ?? ''}|${shownSmart ?? ''}|${searchQuery}`}
              favorites={favorites} onToggleFavorite={toggleFavorite} onReveal={libraryActions.reveal} fileActions={libraryActions} folders={folders}
              onPrint={printSupported && !writing ? printLibraryCards : null} />
            {shownFolder && <MediaLibrary key={vault.session} vaultKey={recovery.current.key} revision={mediaRevision}
              folder={shownFolder} showHeading={filtered.length > 0} active={reading?.id} open={openPdf} busy={busy} />}
          </div>}
        {!media && manuscriptOpen && <ManuscriptOutline sections={outline} current={outlineCurrent} counts={stackCounts}
          select={section => {
            setOutlineCurrent(section.key);
            setFocusedPane('primary');
            requestAnimationFrame(() => editor.current.revealLine(section.line));
          }}
          onDropCards={manuscriptPath ? async (key, ids) => {
            const cards = ids.map(id => cardsById.get(id)).filter(entry => entry && !entry.manuscript);
            const added = await updateManuscriptStacks(synced => {
              const result = attachCards(synced.boards, synced.boardId, synced.piles[key], cards);
              return { boards: result.boards, result: result.added };
            });
            setOutlineCurrent(key);
            if (added != null) setStatus(added ? `${added === 1 ? 'Card' : `${added} cards`} added to “${key}”.` : `Already in “${key}”.`);
          } : null}
          onMoveSection={(key, before) => {
            if (busy || !editor.current) return;
            const text = editor.current.text();
            const next = moveSection(text, key, before);
            if (!next) return;
            editor.current.changeMetadata({ from: 0, to: text.length, insert: next });
            setStatus(before ? `Moved “${key}” before “${before}”.` : `Moved “${key}” to the end.`);
          }} />}
        {!media && currentStack && <SectionStack title={outlineCurrent} cards={currentStack}
          open={entry => { if (!busy) void openBeside(entry); }}
          remove={entry => void updateManuscriptStacks(synced => ({ boards: detachCard(synced.boards, synced.boardId, synced.piles[outlineCurrent], entry.id), result: null }))}
          place={(ids, beforeId) => {
            const cards = ids.map(id => cardsById.get(id)).filter(entry => entry && !entry.manuscript);
            void updateManuscriptStacks(synced => ({ boards: placeCards(synced.boards, synced.boardId, synced.piles[outlineCurrent], cards, beforeId), result: null }));
          }} />}
        </div>}
      </aside>
      <div className="chrome-editor-column">
      {!readerExpanded && <CardTypeBar current={ribbonType} exposition={writing && !media}
        onType={changeRibbonType}
        onExposition={() => { if (vault && !busy) { chrome.current.leaveSearch(); setMedia(false); setWriting(true); } }}>
        {ribbonEntry && <ColorDot color={ribbonColorShown} onChange={async value => {
          if (await actions.current.changeCardMetadata('color', value)) {
            setRibbonColor({ key: ribbonKey, value });
            setStatus(value ? `Colour label: ${value}.` : 'Colour label removed.');
          }
        }} />}
        {ribbonEntry && ribbonType === 'quick' && <TagBox tags={vaultThemes} cardTags={ribbonEntry.theme ? [ribbonEntry.theme] : []}
          onTag={async tag => {
            if (await actions.current.changeCardMetadata('theme', tag)) setStatus(`Tagged #${tag}.`);
          }} />}
        {!writing && ribbonType === 'quick' && <ChromeMenu label="Promote" icon="promote" items={[
          { label: 'Promote to Zettel (new top-level)', disabled: busy, run: () => changeRibbonType('zettel') },
          ...(promotionParents.length ? [{ label: 'Promote to Zettel, Branching From…', disabled: busy,
            run: () => promoteDialog.current.showModal() }] : []),
          { label: 'Promote to Research', disabled: busy, run: () => changeRibbonType('research') },
        ]} />}
      </CardTypeBar>}
      <WorkspaceSplit arrangement={arrangement} reader={Boolean(reading)} expanded={readerExpanded}
        writingOnly={Boolean(sideGroups.length && !sidePreview && !reading)}>
      <WritingPanes hidden={readerExpanded} focused={focusedPane} focus={setFocusedPane}
        panes={[{ id: 'primary', title: card?.title ?? 'Writing', content:
      <section id="writing-pane" className="work-area" aria-label="Card workspace" hidden={readerExpanded}>
        {vault && <EditorTabs tabs={editorTabs} active={card?.id} busy={busy} manuscript={manuscriptTabs}
          onSelect={openCard} onClose={closeTab} onNew={() => newCard(manuscriptTabs)}
          onMenu={(tab, event) => showWorkspaceMenu(event, [
            ...(tab.id && !tab.manuscript && !tab.external ? [['Open Beside', () => openBeside(tab, null, null, tab.id === card?.id ? 'mirror' : undefined)]] : []),
            ...(tab.id && !tab.external ? [['Move to New Window', () => detachEditor(tab)]] : []),
            ['Close Tab', () => closeTab(tab)],
          ])} />}
        <div className="empty" hidden={!!card}>
          <div className="blank-card" aria-hidden="true"><span /><span /><span /></div>
          <h1>{vault ? 'Select a card' : 'Open a vault'}</h1>
          {!vault && <button className="primary" onClick={chooseVault} disabled={busy}>Choose Folder</button>}
        </div>
        <div className="editor" hidden={!card}>
          <header className="card-header">
            <div className="card-heading"><p id="card-path">{card?.id}</p><h1 id="card-title">{card?.title}</h1></div>
            <div className="actions">
              <button onClick={toggleEditorSource} disabled={busy}>{source ? 'Live' : 'Source'}</button>
              <button onClick={saveCard} disabled={!dirty || busy}>Save</button>
              {card && !card.manuscript && card.draftKind !== 'manuscript' &&
                <button onClick={saveCardAs} disabled={busy}>Save As…</button>}
              {dirty && saveProblem && (card?.manuscript || card?.draftKind === 'manuscript') &&
                <button onClick={saveManuscriptCopy} disabled={busy}>Save a Copy</button>}
            </div>
          </header>
          <div id="live-editor" ref={editorParent} />
        </div>
      </section> }, ...sideGroups.map(renderBesideGroup)]} />
      {reading ? <PdfReader key={reading.key} source={reading} vaultKey={recovery.current.key} expanded={readerExpanded}
        toggleExpanded={() => setReaderExpanded(value => !value)} close={closeReader} rememberPage={rememberReaderPage}
        detach={detachReader} libraryCards={vault?.cards}
        parentCard={card?.number} showReaderCard={showReaderCard} /> :
        <CardPreview key={outputEntry?.id ?? outputEntry?.draftKey ?? ''} card={outputEntry} getText={getOutputText}
          enabled={!sideGroups.length || sidePreview} schedule={previewSchedule} portrait={outputPortrait} setPortrait={changePortrait}
          fontSize={fontSize} setFontSize={changeFontSize} color={color} busy={busy} vaultKey={vault && recovery.current.key}
          layout={cardLayout} changeLayout={changeCardLayout} document={outputDocument} documentOnly={documentOnly}
          changeDocument={changeDocumentOutput} cards={cardsById} openCard={actions.current.openFromLibrary}
          followLink={(value, wiki) => links.current.follow(value, wiki, focusedSide?.id, focusedGroup?.id)} />}
      </WorkspaceSplit>
      </div>
    </main>
    <StatusBar location={vault?.name ?? 'No vault'} locationItems={[
      { label: 'Choose Another Folder…', disabled: busy, run: chooseVault },
      ...(vault ? [{ label: REVEAL_LABEL, run: () => libraryActions.reveal('') }] : []),
    ]} status={status === 'Autosaved' || status === 'Saved' || status === 'Draft' ? '' : status}
      liveStatus={dirty && (!status || status === 'Autosaved' || status === 'Saved') ? 'Draft' : status}
      getText={() => outputEntry ? getOutputText() : ''} version={`${outputEntry?.id ?? outputEntry?.draftKey ?? ''}|${dirty}|${status}`}
      saved={!dirty} />
    <SettingsDialog open={settingsOpen} close={() => setSettingsOpen(false)} arrangements={arrangements}
      values={{ ...preferences, output: documentOutput ? 'document' : 'card', arrangement }}
      change={(key, value) => {
        if (key === 'output') return changeDocumentOutput(value === 'document');
        if (key === 'arrangement') {
          setArrangement(value);
          localStorage.setItem('workspace-arrangement', value);
          return;
        }
        localStorage.setItem({ appearance: 'appearance', editorSize: 'editorSize', newCardType: 'new-card-type' }[key], value);
        setPreferences(readPreferences(localStorage));
      }}
      vaultName={vault?.name ?? ''} onChooseFolder={() => { setSettingsOpen(false); chooseVault(); }}
      onShowFolder={vault ? () => libraryActions.reveal('') : null} />
    {besideMenu && <div className="card-context-menu" role="menu" aria-label="Card actions" ref={besideMenuRef}
      style={{ left: besideMenu.x, top: besideMenu.y }} onKeyDown={event => {
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const index = buttons.indexOf(document.activeElement);
        let next;
        if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
        else if (event.key === 'ArrowUp') next = (index + buttons.length - 1) % buttons.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = buttons.length - 1;
        else return;
        event.preventDefault();
        buttons[next].focus();
      }}>
      {besideMenu.items.map(([label, action], index) => <button key={label} autoFocus={index === 0} role="menuitem"
        onClick={() => { setBesideMenu(null); void action(); }}>{label}</button>)}
    </div>}
    {quickOpen && <QuickOpen cards={cardsById} close={() => setQuickOpen(null)} choose={entry => {
      const group = sideGroups.find(item => item.id === quickOpen.pane);
      setQuickOpen(null);
      if (group) void openBeside(entry, null, group, quickOpen.append ? 'choose' : 'replace');
      else void openCard(entry);
    }} />}
    <dialog ref={newCardDialog}>
      <form method="dialog" onSubmit={event => {
        if (event.nativeEvent.submitter?.value === 'cancel') return;
        event.preventDefault();
        newCardDialog.current.close();
        void beginDraft(cardType);
      }}>
        <h2>New Card</h2>
        <label htmlFor="card-type">Card type</label>
        <select id="card-type" value={cardType} onChange={event => setCardType(event.target.value)}>
          <option value="research">Research</option>
          <option value="zettel">Zettel</option>
          <option value="quick">Quick</option>
        </select>
        <div className="actions"><button value="cancel">Cancel</button><button className="primary">Create Draft</button></div>
      </form>
    </dialog>
    <dialog ref={promoteDialog} aria-labelledby="promote-heading">
      <form method="dialog" onSubmit={event => {
        if (event.nativeEvent.submitter?.value === 'cancel') return;
        event.preventDefault();
        const parent = new FormData(event.currentTarget).get('parent');
        promoteDialog.current.close();
        if (parent) void changeRibbonType('zettel', parent);
      }}>
        <h2 id="promote-heading">Promote to Zettel</h2>
        <label htmlFor="promotion-parent">Branching from</label>
        <select id="promotion-parent" name="parent" required>
          {promotionParents.map(entry => <option key={entry.id} value={entry.number}>{entry.number} {entry.title}</option>)}
        </select>
        <div className="actions"><button value="cancel">Cancel</button><button className="primary">Promote</button></div>
      </form>
    </dialog>
    <dialog ref={printDialog} className="print-dialog" aria-labelledby="print-heading">
      <form method="dialog" onSubmit={submitPrint}>
        <h2 id="print-heading">Print</h2>
        <fieldset>
          <legend>What to print</legend>
          <label><input type="radio" name="print-scope" checked={printScope === 'current'} disabled={!outputEntry}
            onChange={() => setPrintScope('current')} /> This card{outputEntry ? `: ${outputEntry.title}` : ''}</label>
          <label><input type="radio" name="print-scope" checked={printScope === 'changed'}
            onChange={() => setPrintScope('changed')} /> Cards changed since your last print ({changedCards.length})</label>
          <label><input type="radio" name="print-scope" checked={printScope === 'folder'} disabled={!printFolders.length}
            onChange={() => setPrintScope('folder')} /> All cards in a folder</label>
        </fieldset>
        {printScope === 'folder' && <label className="print-folder">Folder
          <select value={printFolder} onChange={event => setPrintFolder(event.target.value)}>
            {printFolders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
          </select>
        </label>}
        <fieldset>
          <legend>Ink</legend>
          <div className="segments">
            <button type="button" aria-pressed={!color} onClick={() => { setColor(false); localStorage.setItem('print-ink', 'black'); }}>Black only</button>
            <button type="button" aria-pressed={color} onClick={() => { setColor(true); localStorage.setItem('print-ink', 'color'); }}>Color</button>
          </div>
        </fieldset>
      {printScope === 'current' && <label className="print-folder">Output
        <OutputStyle document={outputDocument} change={changeDocumentOutput} disabled={!outputEntry || documentOnly || busy} />
      </label>}
      <CardFormatting layout={cardLayout} change={changeCardLayout} disabled={busy} document={printScope === 'current' && outputDocument} />
        <div className="actions">
          <button type="button" onClick={() => printDialog.current.close()}>Cancel</button>
          {printScope === 'current' && outputEntry && <button type="button" onClick={() => { printDialog.current.close(); void savePdfBeside(); }}>Save PDF</button>}
          <button className="primary" disabled={printScope === 'current' ? !outputEntry : printScope === 'changed' ? !changedCards.length : !printFolder}>Print…</button>
        </div>
      </form>
    </dialog>
  </>;
}

const windowLabel = getCurrentWindow().label;
createRoot(document.getElementById('root')).render(
  windowLabel.startsWith('reader-') ? <ReaderWindow /> : windowLabel.startsWith('editor-') ? <EditorWindow /> : <Notebauer />,
);
