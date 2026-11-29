import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { Text } from '@codemirror/state';
import { create as createEditor } from '../../electron/live-editor.mjs';
import CardPreview, { initialPortrait } from './preview.jsx';
import Boards from './boards.jsx';
import PdfReader, { MediaLibrary, pdfLink } from './reader.jsx';
import ReaderWindow from './reader-window.jsx';
import '../../electron/styles.css';
import './shell.css';
import WorkspaceSplit, { arrangements } from './workspace-split.jsx';
import FolderBrowser from './folder-browser.jsx';
import EditorTabs from './editor-tabs.jsx';
import SideEditor from './side-editor.jsx';
import WritingPanes from './writing-panes.jsx';
import { inFolder } from './board-folders.js';
import { CardList, LibraryWidthHandle, SortMenu, useLibraryLists } from './card-library.jsx';
import { smartListCards, smartListInfo, sortCards, validSort } from './card-library.js';

const printOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function Notebauer() {
  const editorParent = useRef(null);
  const searchField = useRef(null);
  const newCardDialog = useRef(null);
  const printDialog = useRef(null);
  const draftSerial = useRef(0);
  const editor = useRef(null);
  const saved = useRef(null);
  const activeCard = useRef(null);
  const sideEditors = useRef(new Map());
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
  const [sideTabs, setSideTabs] = useState([]);
  const [sideID, setSideID] = useState(null);
  const [sideFocused, setSideFocused] = useState(false);
  const [sidePreview, setSidePreview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [source, setSource] = useState(false);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [writing, setWriting] = useState(false);
  const [media, setMedia] = useState(false);
  const [folder, setFolder] = useState(null);
  const [smartList, setSmartList] = useState(null);
  const [mediaRevision, setMediaRevision] = useState(0);
  const [reading, setReading] = useState(null);
  const [readerExpanded, setReaderExpanded] = useState(false);
  const [arrangement, setArrangement] = useState(() => {
    const stored = localStorage.getItem('workspace-arrangement');
    return arrangements.some(([value]) => value === stored) ? stored : 'editor-left';
  });
  const [status, setStatus] = useState('');
  const [saveProblem, setSaveProblem] = useState(false);
  const [printSupported, setPrintSupported] = useState(false);
  const [printScope, setPrintScope] = useState('current');
  const [printFolder, setPrintFolder] = useState('');
  const [color, setColor] = useState(() => localStorage.getItem('print-ink') === 'color');
  const [lastPrint, setLastPrint] = useState(() => Number(localStorage.getItem('last-print')) || 0);
  const [portrait, setPortrait] = useState(() => localStorage.getItem('card-orientation') === 'portrait');
  const [cardType, setCardType] = useState('zettel');
  const [fontSize, setFontSize] = useState(9);
  const [librarySort, setLibrarySort] = useState(() => validSort(localStorage.getItem('library-sort')));

  useLayoutEffect(() => {
    editor.current = createEditor(editorParent.current, {
      nonce: '',
      changed: () => {
        setDirty(Boolean(saved.current && !editor.current.snapshot().eq(saved.current)));
        previewSchedule.current?.();
        actions.current.scheduleAutosave();
        actions.current.scheduleRecovery();
        actions.current.refreshOpenCard();
      },
      follow: (...args) => links.current.follow(...args),
      candidates: () => links.current.candidates(),
    });
  }, []);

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
    const stopReaderEvents = [];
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
        else stopReaderEvents.push(stop);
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
      stopReaderEvents.forEach(stop => stop());
      clearTimeout(autosave.current.timer);
      clearTimeout(recovery.current.timer);
    };
  }, []);

  useEffect(() => {
    function shortcut(event) {
      if (busy || newCardDialog.current.open || printDialog.current.open || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'q' && document.querySelector('.boards-dialog[open]')) return;
      if ((key === 'f' || event.code === 'KeyF') && event.altKey && !event.shiftKey && vault) {
        event.preventDefault();
        setWriting(false);
        setMedia(false);
        searchField.current.focus();
      } else if (key === 'q') {
        event.preventDefault();
        void invoke('request_quit').catch(error => setStatus(String(error)));
      } else if (key === 'p' && vault && printSupported) {
        event.preventDefault();
        showPrintDialog();
      } else if (key === 'e' && event.shiftKey && card) {
        event.preventDefault();
        void savePdfBeside();
      } else if (key === 'n' && vault) {
        event.preventDefault();
        // Sidebar integration: ⇧⌘N makes a folder in the folder shown (Swift); otherwise a new card.
        if (event.shiftKey && !window.dispatchEvent(new CustomEvent('notebauer-new-folder', { cancelable: true }))) return;
        newCard();
      } else if (key === 's' && card) {
        event.preventDefault();
        if (event.shiftKey && !card.manuscript && card.draftKind !== 'manuscript') saveCardAs();
        else saveCard();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [printSupported, card, busy, portrait, fontSize, vault, writing, dirty, color, lastPrint]);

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

  function showCard(next) {
    activeCard.current = next;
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
    }).catch(error => {
      if (watch.session === session && activeCard.current === selected) setStatus(String(error));
    }).finally(() => {
      watch.reading = false;
      refreshOpenCard();
    });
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
      ? { id: current.id, kind: current.draftKind ?? null, folder: current.draftFolder ?? null, external: Boolean(current.external), copying: autosave.current.copying, baseline: current.raw, text: editor.current.text() }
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
      entry = { id: null, title: draft.kind === 'manuscript' ? 'Untitled Manuscript' : 'Untitled Card', draftKind: draft.kind, draftFolder: draft.folder, draftKey: ++draftSerial.current };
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
    setFontSize(9);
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
    setOpenTabs([]);
    setSideTabs([]);
    setSideID(null);
    setSideFocused(false);
    setSidePreview(false);
    showCard(null);
    setDirty(false);
    setQuery('');
    setSearchResults(null);
    setWriting(false);
    setMedia(false);
    setFolder(null);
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
      if (!(await canSwitch()) || !(await flushBeside())) return;
      await recovery.current.pending;
      await loadVault(await invoke('choose_vault'));
    });
  }

  async function loadCard(entry) {
    const raw = await invoke('read_card', { id: entry.id });
    await checkpoint(true);
    setStatus('');
    saved.current = editor.current.load(raw.replace(/^\uFEFF/, ''));
    showCard({ ...entry, raw });
    setSideFocused(false);
    setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
    setFontSize(9);
    setDirty(false);
    return true;
  }

  function openCard(entry) {
    if (sideTabs.some(tab => tab.id === entry.id)) return selectBeside(entry);
    if (!entry.id || activeCard.current?.id === entry.id) return false;
    return perform(async () => await canSwitch() && loadCard(entry));
  }

  async function allowBesideChange(id) {
    const controller = sideEditors.current.get(id);
    return !controller || await controller.save() ||
      window.confirm('A card in the beside editor has unsaved changes. Discard them?');
  }

  async function flushBeside() {
    for (const id of sideEditors.current.keys()) {
      if (!(await allowBesideChange(id))) return false;
    }
    return true;
  }

  function focusBeside(id) {
    setSideID(id);
    setSideFocused(true);
    requestAnimationFrame(() => sideEditors.current.get(id)?.focus());
  }

  function selectBeside(tab) {
    if (tab.id === sideID) {
      focusBeside(tab.id);
      return true;
    }
    return perform(async () => {
      // Changing tabs leaves the old document mounted and its unsaved text available.
      await sideEditors.current.get(sideID)?.save();
      focusBeside(tab.id);
      return true;
    });
  }

  function openBeside(entry) {
    if (entry.manuscript || entry.external) return openCard(entry);
    if (activeCard.current?.id === entry.id) {
      setSideFocused(false);
      editor.current.focus();
      return true;
    }
    if (sideTabs.some(tab => tab.id === entry.id)) return selectBeside(entry);
    return perform(async () => {
      const raw = await invoke('read_card', { id: entry.id });
      setSideTabs(previous => [...previous, { ...entry, raw }]);
      setOpenTabs(previous => previous.filter(tab => tab.id !== entry.id));
      focusBeside(entry.id);
      return true;
    });
  }

  function removeBeside(id) {
    const index = sideTabs.findIndex(tab => tab.id === id);
    const remaining = sideTabs.filter(tab => tab.id !== id);
    setSideTabs(remaining);
    if (sideID === id) setSideID((remaining[Math.max(0, index - 1)] ?? remaining[0])?.id ?? null);
    if (!remaining.length) {
      setSideFocused(false);
      setSidePreview(false);
    }
  }

  function closeBeside(tab) {
    return perform(async () => {
      if (!(await allowBesideChange(tab.id))) return false;
      removeBeside(tab.id);
      return true;
    });
  }

  function makeMain(tab) {
    return perform(async () => {
      if (!(await allowBesideChange(tab.id)) || !(await canSwitch())) return false;
      await loadCard(tab);
      removeBeside(tab.id);
      return true;
    });
  }

  function newCard(manuscript = writing) {
    if (manuscript) beginDraft('manuscript');
    else newCardDialog.current.showModal();
  }

  async function loadDraft(kind) {
    const paper = localStorage.getItem('card-orientation') === 'portrait';
    const raw = await invoke('begin_draft', { kind, portrait: paper });
    await checkpoint(true);
    setStatus('');
    saved.current = editor.current.load(raw);
    setSideFocused(false);
    showCard({ id: null, draftFolder: kind === 'manuscript' || media || !folders?.includes(folder) ? null : folder, title: kind === 'manuscript' ? 'Untitled Manuscript' : 'Untitled Card', raw, draftKind: kind, draftKey: ++draftSerial.current });
    setPortrait(paper);
    setFontSize(9);
    setDirty(false);
    setQuery('');
    return true;
  }

  function beginDraft(kind) {
    return perform(async () => await canSwitch() && loadDraft(kind));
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

  function outputCard(command) {
    if (!card || busy) return;
    return perform(async () => {
      const completed = await invoke(command, { id: card.id ?? 'Draft.md', text: editor.current.text(), portrait, fontSize, color });
      if (completed) {
        if (command === 'print_card') rememberPrint();
        setStatus(command === 'print_card' ? 'Print job completed' : 'PDF exported');
      }
    });
  }

  function rememberPrint() {
    if (writing || card?.manuscript || card?.draftKind === 'manuscript') return;
    const now = Date.now();
    localStorage.setItem('last-print', String(now));
    setLastPrint(now);
  }

  function savePdfBeside() {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !await persistCard(true)) return;
      const current = activeCard.current;
      if (!current?.id) {
        setStatus('Write some text before saving a PDF.');
        return;
      }
      const name = await invoke('save_pdf_beside', {
        id: current.id, text: editor.current.text(), portrait, fontSize, color,
      });
      setStatus(`Saved ${name}.`);
    });
  }

  function printBatch(entries) {
    if (!entries.length) return;
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !await persistCard()) return;
      const result = await invoke('print_batch', {
        ids: entries.map(entry => entry.id),
        fallbackPortrait: localStorage.getItem('card-orientation') === 'portrait',
        fontSize,
        color,
      });
      const count = result.printed;
      if (count) rememberPrint();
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
      ? invoke('create_card', { kind: current.draftKind, text, folder: current.draftFolder ?? null })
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
      void checkpoint();
      return true;
    }).catch(error => {
      job.failed = snapshot;
      setSaveProblem(true);
      setStatus(String(error));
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

  function changePortrait(value) {
    if (!card || busy || portrait === value) return;
    return perform(async () => {
      if (!card.manuscript && card.draftKind !== 'manuscript') {
        const edit = await invoke('change_orientation', { text: editor.current.text(), portrait: value });
        editor.current.changeMetadata(edit);
      }
      setPortrait(value);
      localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape');
    });
  }

  actions.current = {
    scheduleAutosave,
    scheduleRecovery,
    applyVaultChanges,
    refreshOpenCard,
    openCard,
    openBeside,
    openFromLibrary: entry => sideFocused ? openBeside(entry) : openCard(entry),
    showReaderCard,
    linkCandidates: () => links.current.candidates(),
    followLink: (...args) => links.current.follow(...args),
    sideSaved: entry => setVault(previous => previous && ({
      ...previous,
      cards: previous.cards.map(card => card.id === entry.id ? entry : card),
    })),
    returnReader: source => {
      readerPages.current.set(source.id, source.page);
      setReaderExpanded(false);
      setReading({ ...source, key: ++readerSerial.current });
    },
    reopenVault: () => perform(async () => loadVault(await invoke('reopen_vault'))),
    prepareClose: () => perform(async () => {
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
    setSearchResults(null);
    setQuery('');
    setMedia(false);
    setWriting(false);
  }, []);
  useEffect(() => {
    if (folder && folders && !folders.includes(folder)) setFolder(null);
  }, [folder, folders]);
  // Sidebar integration: Recent, Favorites and Unprinted (Swift's library rail).
  const chooseSmart = useCallback(key => {
    setSmartList(key);
    setFolder(null);
    setSearchResults(null);
    setQuery('');
    setMedia(false);
    setWriting(false);
  }, []);
  const shownSmart = !media && !writing && !searchQuery ? smartList : null;
  const { recents, favorites, toggleFavorite } = useLibraryLists(vault ? recovery.current.key ?? vault.name : '',
    card?.id && !card.manuscript && !card.external ? card.id : null);
  const smartCounts = useMemo(() => Object.fromEntries(['recent', 'favorites', 'unprinted'].map(key =>
    [key, smartListCards(key, vault?.cards ?? [], { recents, favorites, lastPrint }).entries.length])), [vault, recents, favorites, lastPrint]);

  const matches = searchQuery ? searchResults : null;
  const filtered = useMemo(() => vault?.cards.filter(entry => entry.manuscript === writing &&
    (!shownFolder || inFolder(entry.id, shownFolder)) && (!matches || matches.has(entry.id))) ?? [],
  [vault, writing, shownFolder, matches]);
  // Sidebar integration: cards follow the chosen sort, manuscripts keep their own order (as in Swift).
  const listed = useMemo(() => {
    if (shownSmart) {
      const { entries, sorted } = smartListCards(shownSmart, vault?.cards ?? [], { recents, favorites, lastPrint });
      return sorted ? sortCards(entries, librarySort) : entries;
    }
    return writing ? filtered : sortCards(filtered, librarySort);
  }, [filtered, writing, librarySort, shownSmart, vault, recents, favorites, lastPrint]);
  const libraryDraft = card && !card.id && !media && (card.draftKind === 'manuscript') === writing ? card : null;
  const printable = useMemo(() => (vault?.cards ?? []).filter(entry => !entry.manuscript)
    .sort((a, b) => printOrder.compare(a.number ?? `~${a.title}`, b.number ?? `~${b.title}`)), [vault]);
  const printFolders = useMemo(() => [...new Set(printable.flatMap(entry => {
    const slash = entry.id.lastIndexOf('/');
    return slash > 0 ? [entry.id.slice(0, slash)] : [];
  }))].sort(printOrder.compare), [printable]);
  const changedCards = useMemo(() => printable.filter(entry => (entry.modified_at ?? 0) > lastPrint), [printable, lastPrint]);

  function showPrintDialog() {
    setPrintScope(card ? 'current' : 'changed');
    setPrintFolder(printFolders[0] ?? '');
    printDialog.current.showModal();
  }

  function submitPrint(event) {
    event.preventDefault();
    printDialog.current.close();
    if (printScope === 'current') outputCard('print_card');
    else if (printScope === 'changed') printBatch(changedCards);
    else if (printFolder) printBatch(printable.filter(entry => entry.id.startsWith(printFolder + '/')));
  }
  // Sidebar integration: folder actions for the card library (Swift's library and card menus).
  const libraryActions = {
    async createFolder(parent, name) {
      try {
        const path = await invoke('create_folder', { parent, name });
        setVault(previous => previous && !previous.folders.includes(path) ? { ...previous, folders: [...previous.folders, path] } : previous);
        setStatus(`Created folder ${path.split('/').at(-1)}.`);
        return path;
      } catch (error) {
        setStatus(String(error));
        return null;
      }
    },
    reveal: path => invoke('reveal_in_folder', { path }).catch(error => setStatus(String(error))),
    printFolder: printSupported ? path => printBatch(printable.filter(entry => inFolder(entry.id, path))) : null,
    countIn: path => printable.filter(entry => inFolder(entry.id, path)).length,
    newCardIn: path => { chooseFolder(path); newCard(); },
  };
  links.current = {
    candidates: () => (vault?.cards ?? []).flatMap(entry => {
      const destination = entry.id.replace(/\.md$/i, '');
      return /[\[\]|#]/.test(destination) ? [] : [{ label: destination, search: destination.toLowerCase(), destination }];
    }),
    follow(value, wiki) {
      if (busy) return;
      const pdf = vault && pdfLink(value);
      if (pdf) {
        openPdf(pdf);
        return;
      }
      if (!wiki) return;
      const target = value.split('#', 1)[0].trim().replace(/^\//, '').replace(/\.md$/i, '').toLowerCase();
      const matches = (vault?.cards ?? []).filter(entry => {
        const id = entry.id.replace(/\.md$/i, '').toLowerCase();
        return id === target || (!target.includes('/') && id.split('/').at(-1) === target);
      });
      if (matches.length === 1) openBeside(matches[0]);
      else setStatus('This link does not identify a unique card.');
    },
  };

  return <>
    <header className="toolbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true" />Notebauer</div>
      <div className="actions">
        <select aria-label="Workspace layout" hidden={readerExpanded} value={arrangement} onChange={event => {
          setArrangement(event.target.value);
          localStorage.setItem('workspace-arrangement', event.target.value);
        }}>
          {arrangements.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button onClick={chooseVault} disabled={busy}>Open Vault</button>
        <Boards key={vault?.session ?? 0} vaultKey={vault && recovery.current.key}
          cards={vault?.cards ?? []} boardChanges={boardChanges} busy={busy}
          openCard={openCard} color={color} fontSize={fontSize} portrait={portrait} />
        <button onClick={() => outputCard('export_pdf')} disabled={!card || busy}>Export PDF</button>
        {printSupported && <button className="primary" onClick={showPrintDialog} disabled={!vault || busy}>Print</button>}
      </div>
    </header>
    <main className={`workspace tauri-workspace${reading ? ' reading-workspace' : ''}${readerExpanded ? ' reading-expanded' : ''}`}>
      <aside className="library" aria-label="Card library" hidden={readerExpanded}>
        <LibraryWidthHandle />
        <div className="library-header">
          <div className="library-heading"><h2 title={vault?.name}>{smartListInfo(shownSmart)?.title ?? shownFolder?.split('/').at(-1) ?? (searchQuery && !media ? 'Search' : vault?.name ?? 'Card Library')}</h2>
            {printSupported && !writing && !media && <button onClick={() => printBatch(listed)} disabled={busy || !listed.length}>Print List</button>}
            {!media && <button onClick={() => newCard()} disabled={!vault || busy}>{writing ? 'New Manuscript' : 'New Card'}</button>}
            {!writing && !media && <SortMenu sort={librarySort} disabled={!vault} onSort={value => {
              setLibrarySort(value);
              localStorage.setItem('library-sort', value);
            }} />}
          </div>
          <div className="segments" aria-label="Workspace">
            <button disabled={!vault || busy} aria-pressed={!media && !writing && !shownFolder && !shownSmart && !searchQuery} onClick={() => chooseFolder(null)}>Cards</button>
            <button disabled={!vault || busy} aria-pressed={!media && writing} onClick={() => { setMedia(false); setWriting(true); }}>Exposition</button>
            <button disabled={!vault || busy} aria-pressed={media} onClick={() => setMedia(true)}>Media</button>
          </div>
          <input id="search" ref={searchField} type="search" placeholder={media ? 'Find a PDF' : 'Search titles, IDs, text, or #tags'}
            aria-label={media ? 'Find a PDF' : 'Search cards'} value={query} disabled={!vault} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur(); } }} />
        </div>
        {vault && <FolderBrowser key={vault.session} folders={folders} cards={vault.cards} storageKey={recovery.current.key ?? vault.name}
          smart={shownSmart} chooseSmart={chooseSmart} counts={smartCounts} actions={libraryActions}
          selected={shownFolder} choose={chooseFolder} busy={busy} hidden={media || writing || Boolean(searchQuery)} />}
        {media ? <MediaLibrary key={vault?.session} vaultKey={vault && recovery.current.key}
          revision={mediaRevision} query={searchQuery} active={reading?.id} open={openPdf} busy={busy} /> :
          <div className="library-results">
            <CardList entries={listed} draft={libraryDraft} selected={sideFocused ? sideID : card?.id} primary={card?.id}
              busy={busy} actions={actions} onEnter={() => editor.current.focus()}
              emptyMessage={vault && !searchQuery && !shownFolder ? smartListInfo(shownSmart)?.empty ?? (writing ? 'No manuscripts here yet.' : 'No Markdown cards here yet.') : null}
              scope={`${vault?.session}|${writing}|${shownFolder ?? ''}|${shownSmart ?? ''}|${searchQuery}`}
              favorites={favorites} onToggleFavorite={toggleFavorite} onReveal={libraryActions.reveal}
              onPrint={printSupported && !writing ? printBatch : null} />
            {shownFolder && <MediaLibrary key={vault.session} vaultKey={recovery.current.key} revision={mediaRevision}
              folder={shownFolder} showHeading={filtered.length > 0} active={reading?.id} open={openPdf} busy={busy} />}
          </div>}
      </aside>
      <WorkspaceSplit arrangement={arrangement} reader={Boolean(reading)} expanded={readerExpanded}
        writingOnly={Boolean(sideID && !sidePreview && !reading)}>
      <WritingPanes hidden={readerExpanded} focused={sideFocused} focus={setSideFocused}
        title={card?.title ?? 'Writing'} sideTitle={cardsById.get(sideID)?.title ?? 'Beside editor'}
        side={sideID && <section className="beside-editor" aria-label="Beside workspace"
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
              event.preventDefault();
              event.stopPropagation();
              if (!busy) void sideEditors.current.get(sideID)?.save(true);
            }
          }}>
          <EditorTabs tabs={sideTabs.map(tab => cardsById.get(tab.id) ?? tab)} active={sideID} busy={busy}
            label="Beside tabs" newLabel="Open card beside" onSelect={selectBeside} onClose={closeBeside} onNew={() => {
              setWriting(false);
              setMedia(false);
              searchField.current.focus();
            }} />
          <div className="beside-toolbar">
            <button disabled={busy} onClick={() => makeMain(cardsById.get(sideID) ?? sideTabs.find(tab => tab.id === sideID))}>Make Main</button>
            <button hidden={Boolean(reading)} aria-pressed={sidePreview} onClick={() => setSidePreview(value => !value)}>
              {sidePreview ? 'Hide Preview' : 'Show Preview'}
            </button>
          </div>
          {sideTabs.map(tab => <SideEditor key={tab.id} tab={tab} active={tab.id === sideID}
            busy={busy} editors={sideEditors} actions={actions} />)}
        </section>} main={
      <section id="writing-pane" className="work-area" aria-label="Card workspace" hidden={readerExpanded}>
        {vault && <EditorTabs tabs={editorTabs} active={card?.id} busy={busy} manuscript={manuscriptTabs}
          onSelect={openCard} onClose={closeTab} onNew={() => newCard(manuscriptTabs)} />}
        <div className="empty" hidden={!!card}>
          <div className="blank-card" aria-hidden="true"><span /><span /><span /></div>
          <h1>{vault ? 'Select a card' : 'Open a vault'}</h1>
          {!vault && <button className="primary" onClick={chooseVault} disabled={busy}>Choose Folder</button>}
        </div>
        <div className="editor" hidden={!card}>
          <header className="card-header">
            <div className="card-heading"><p id="card-path">{card?.id}</p><h1 id="card-title">{card?.title}</h1></div>
            <div className="actions">
              <button onClick={() => { editor.current.setSource(!source); setSource(!source); }} disabled={busy}>{source ? 'Live' : 'Source'}</button>
              <button onClick={saveCard} disabled={!dirty || busy}>Save</button>
              {card && !card.manuscript && card.draftKind !== 'manuscript' &&
                <button onClick={saveCardAs} disabled={busy}>Save As…</button>}
              {dirty && saveProblem && (card?.manuscript || card?.draftKind === 'manuscript') &&
                <button onClick={saveManuscriptCopy} disabled={busy}>Save a Copy</button>}
            </div>
          </header>
          <div id="live-editor" ref={editorParent} />
        </div>
        <footer className="workspace-status"><span id="status" role="status">{dirty && (!status || status === 'Autosaved' || status === 'Saved') ? 'Draft' : status}</span></footer>
      </section>} />
      {reading ? <PdfReader key={reading.key} source={reading} vaultKey={recovery.current.key} expanded={readerExpanded}
        toggleExpanded={() => setReaderExpanded(value => !value)} close={closeReader} rememberPage={rememberReaderPage}
        detach={detachReader} libraryCards={vault?.cards}
        parentCard={card?.number} showReaderCard={showReaderCard} /> :
        <CardPreview key={card?.id ?? card?.draftKey ?? ''} card={card} editor={editor} schedule={previewSchedule}
          portrait={portrait} setPortrait={changePortrait} fontSize={fontSize} setFontSize={setFontSize} color={color} busy={busy} />}
      </WorkspaceSplit>
    </main>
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
    <dialog ref={printDialog} className="print-dialog" aria-labelledby="print-heading">
      <form method="dialog" onSubmit={submitPrint}>
        <h2 id="print-heading">Print</h2>
        <fieldset>
          <legend>What to print</legend>
          <label><input type="radio" name="print-scope" checked={printScope === 'current'} disabled={!card}
            onChange={() => setPrintScope('current')} /> This card{card ? `: ${card.title}` : ''}</label>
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
        <div className="actions">
          <button type="button" onClick={() => printDialog.current.close()}>Cancel</button>
          {printScope === 'current' && card && <button type="button" onClick={() => { printDialog.current.close(); void savePdfBeside(); }}>Save PDF</button>}
          <button className="primary" disabled={printScope === 'current' ? !card : printScope === 'changed' ? !changedCards.length : !printFolder}>Print…</button>
        </div>
      </form>
    </dialog>
  </>;
}

createRoot(document.getElementById('root')).render(
  getCurrentWindow().label.startsWith('reader-') ? <ReaderWindow /> : <Notebauer />,
);
