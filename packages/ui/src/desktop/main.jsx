import FileHistory from './file-history.jsx';
import { entryAt, restoreWorkspace } from './workspace-session.js';
import { recordSession } from './writing-history.js';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AddonPalette } from './addon-palette.jsx';
import DiagramEditor from './diagram-editor.jsx';
import { diagramAt, diagramInsertion, newDiagram } from '@notebauer/core/diagram.ts';
import { titleFollowingName } from '@notebauer/core/filename-policy.ts';
import { thoughtPlace, thoughtTitleEdit } from '@notebauer/core/passage-card.ts';
import { cardDeepLink, missedCardLinkMessage, parseCardDeepLink, resolveCardDeepLink } from '@notebauer/core/deep-links.ts';
import { headerOf, savedHeaderEdit } from './saved-header.js';
import { applySnippets } from './snippet-styles.js';
import { createRoot } from 'react-dom/client';
import { invoke } from './backend.js';
import { listen } from './backend.js';
import { getCurrentWindow } from './backend.js';
import { getCurrentWebviewWindow } from './backend.js';
import { replayMenuKey } from './menu-keys.js';
import { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { create as createEditor } from '../shared/live-editor.mjs';
import { SOURCE_FOLDER, typedSource } from '../shared/same-source.mjs';
import { saveSourceCard } from './save-source.js';
import { imageUrl, mathImage, pickImage } from './math-image.js';
import PictureView, { isPicturePath } from './picture-view.jsx';
import { insertLinks, takePictures } from '../shared/pictures.js';
import { FOLDERS } from '@notebauer/core/drafts.ts';
import { selectionGlyph } from './icons.jsx';
import CardPreview, { cardFontSizes, initialPortrait } from './preview.jsx';
import WebStudy from './web-study.jsx';
import PdfReader, { MediaLibrary } from './reader.jsx';
import ReaderWindow from './reader-window.jsx';
import EditorWindow from './editor-window.jsx';
import QuickCaptureWindow from './quick-capture-window.jsx';
import '../shared/styles.css';
import './shell.css';
import WorkspaceSplit, { arrangements } from './workspace-split.jsx';
import FolderBrowser from './folder-browser.jsx';
import EditorTabs from './editor-tabs.jsx';
import SideEditor, { sideCardAt, sideDocument } from './side-editor.jsx';
import WritingPanes from './writing-panes.jsx';
import { passageCard } from './passage-card.js';
import { cardLink, fileLink, passageLink, headingLine, linkPickerItems, linkTitleLookup, matchWikiPdf, pdfLink, resolveCardLink, zoteroReaderLink } from './card-links.js';
import QuickOpen from './quick-open.jsx';
import ResearchPicker from './research-picker.jsx';
import QuoteCard from './quote-card.jsx';
import { writingNear } from './quote-card.js';
import ManuscriptLibrary, { arrangeManuscripts, entryName, useManuscriptOrder, useManuscriptSwipe } from './manuscript-library.jsx';
import CaptureDialog, { captureMarkdown, flashcardFromClip } from './capture.jsx';
import SourceDialog from './source-dialog.jsx';
import GoalDialog from './goal-dialog.jsx';
import WebLinkDialog from './web-link-dialog.jsx';
import { researchProject } from './desk-project.js';
import { goalEdit, manuscriptWords, readGoals, sectionWordCounts, trackToday, withManuscriptGoal, withSectionGoal } from './word-goals.js';
import CardFormatting, { OutputStyle, savedCardLayout } from './card-formatting.jsx';
import { inFolder, linkFolder, unlinkFolder } from './board-folders.js';
import { insertCitation, manuscriptInsertion, researchSectionInsertion } from './manuscript-insertion.js';
import { citedWorks } from '../shared/cited-works.js';
import { autoBibliography, bibliographyEdit, formatZoteroCitation, researchCitations, zoteroMarkdown } from './zotero-citations.js';
import ZoteroPicker, { CitationChoice, zoteroStyles } from './zotero-dialog.jsx';
import { CardList, ConfirmDialog, LibraryWidthHandle, PopupMenu, REVEAL_LABEL, useBoardStacks, useLibraryLists } from './card-library.jsx';
import { noteFolders, withoutAttachments, cardKind, isExposition, manuscriptName, smartCounts, smartListCards, smartListInfo, sortCards, SORTS, validSort } from './card-library.js';
import { cardInfo } from './card-info.js';
// Swift's title bar, icon rail, list header, ribbon and status bar.
import { CARD_COLORS, CardTypeBar, ChromeIcon, ChromeMenu, ColorDot, IconRail, LibraryHeader, StatusBar, TagBox, TitleBar, ZettelControls } from './app-layout.jsx';
import { ManuscriptChapterTabs, ManuscriptEditorRow, ManuscriptResearch, saveResearchBoard, updateManuscriptResearch } from './exposition-panes.jsx';
import SettingsDialog from './settings.jsx';
import LinkPeek from './link-peek.jsx';
import { IndexSubjectSheet, ReferenceSheet } from './references.jsx';
import { attachCards, changeStackMembership, detachCard, isEditableMap, manuscriptSections, moveCardsBetweenPiles, pileCards, pileCardsById, placeCards, planSectionMove, resolveManuscriptSection } from './exposition-stacks.js';
import { accentColor, changeStoredZoom, draftFields, interfacePreferences, LEAVE_SEARCH, manuscriptOutline, newCardKind, RAIL_DEFAULT, railItems, readPreferences, searchView, sectionAtLine, zettelTimestamp, zettelTreeTarget } from './app-layout.js';
import { dropLinks, folderLabel, manuscriptParentShortcut, parentOf, readResearchDrag, relocateWithDrafts, relocationSummary, researchDragEffect, writeManuscriptDrag } from './library-file-ops.js';
import { applyAppearance, importedThemeId, readThemePacks, THEME_PACKS_KEY } from './appearance.js';
import { addonTemplates, CARD_ADDONS_KEY, readCardAddons, readTemplateEdits, replaceDraftBody } from './card-addons.js';
import './polish.css';
import './map-view.css';
import MapView from './map-view.jsx';
import DebateView from './debate-view.jsx';
import './debate-view.css';
import FlashcardsView from './flashcards-view.jsx';
import './flashcards-view.css';
import { canMakeFlashcards, FlashcardBoxHost, flashcardFromEditor, newFlashcard, pictureFromCard } from './flashcard-box.jsx';
import { notesFromCard } from '@notebauer/core/anki-import.ts';
import { parseTable } from '@notebauer/core/blocks.ts';
import { parseFlashcard } from '@notebauer/core/flashcards.ts';
import DeskView from './desk-view.jsx';
import { colorItems, readFolderLabels, writeFolderLabels } from '../shared/label-colors.js';
import ExpositionList, { chapterOrder, saveChapterOrder } from './exposition-list.jsx';
import './desk-view.css';
import { useAddonOn } from './official-addons.js';

// While anything scrolls, hover effects pause (html.nb-scrolling): rows sliding under a still pointer
// would otherwise restyle on every frame. Passive and capturing, so it never holds up the scroll itself.
if (typeof document !== 'undefined') {
  let scrollIdle = 0;
  const root = document.documentElement;
  document.addEventListener('scroll', () => {
    if (!root.classList.contains('nb-scrolling')) root.classList.add('nb-scrolling');
    clearTimeout(scrollIdle);
    scrollIdle = setTimeout(() => root.classList.remove('nb-scrolling'), 140);
  }, { capture: true, passive: true });
}

/** Where a card is, or will be once a new one is saved: links to pictures are written from there. */
const cardPlace = card => card?.id ?? (card?.draftKind ? `${card.draftFolder ?? FOLDERS[card.draftKind] ?? 'Quick'}/Draft.md`.replace(/^\//, '') : undefined);
const printOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const SKIP_EXPOSITION_CONVERSION_WARNING = 'kasterSkipExpositionConversionWarning';
const lastManuscriptKey = vaultKey => `last-manuscript:${vaultKey}`;
// Swift's kasterOpenFiles: the card open when the app last closed, reopened at launch.
const lastCardKey = vaultKey => `last-card:${vaultKey}`;
/** The rail keys with the Inbox placed after Cards (or first). */
const withInbox = keys => keys.includes('inbox') ? keys : [...keys.slice(0, keys.indexOf('all') + 1), 'inbox', ...keys.slice(keys.indexOf('all') + 1)];
const builtInTemplates = [
  { key: 'idea', kind: 'zettel', title: 'Idea' },
  { key: 'reading', kind: 'research', title: 'Reading' },
  { key: 'index', kind: 'quick', title: 'Index' },
];
// Flashcards: a card whose title is the question and whose answer follows %% back %% (an Anki "Basic" note).
const flashcardTemplate = { key: 'flashcard', kind: 'quick', title: 'Flashcard', markdown: '# \n\n%% back %%\n\n' };

const writer = (method, ...args) => invoke('editor_provider', { id: 'writers-workshop', method, args });
const highlightProvider = (method, ...args) => invoke('editor_provider', { id: 'zotero-highlights', method, args });
const researcher = (method, ...args) => invoke('editor_provider', { id: 'researchers-workshop', method, args });
const Workshop = React.lazy(() => import('../../../workshops/src/Workshop.jsx'));
const AuthorDialog = React.lazy(() => import('./author-dialog.jsx'));

function Notebauer() {
  const editorParent = useRef(null);
  const manuscriptResults = useRef(null);
  const searchField = useRef(null);
  const focusSearchOnMount = useRef(false);
  const newCardDialog = useRef(null);
  const promoteDialog = useRef(null);
  const groupDialog = useRef(null);
  const labelDialog = useRef(null);
  const printDialog = useRef(null);
  const draftSerial = useRef(0);
  const paneSerial = useRef(0);
  const editor = useRef(null);
  const saved = useRef(null);
  const activeCard = useRef(null);
  const sideEditors = useRef(new Map());
  const detachedEditors = useRef(new Map());
  const fileRequestSerial = useRef(0);
  const followingTitles = useRef(new Map());
  const renaming = useRef(null); // the last save's rename: a new card that links to this one waits for its name
  const autosave = useRef({ timer: null, pending: null, failed: null, copying: false });
  const recovery = useRef({ key: null, timer: null, pending: Promise.resolve(), recorded: false });
  const watching = useRef({ session: 0, queued: [], reload: null, reading: false });
  const actions = useRef({});
  const working = useRef(false);
  const previewSchedule = useRef(null);
  const readerPages = useRef(new Map());
  const readerSerial = useRef(0);
  const links = useRef({ follow: () => {}, candidates: () => [], title: () => null });
  const linkTitle = useMemo(linkTitleLookup, []);
  // Maps (map-view.jsx) open in the writing area; the last map chosen is remembered.
  // Maps, Debate and Flashcards share the writing area: opening one closes the others.
  const [canvas, setCanvas] = useState(null); // 'map' | 'debate' | 'flashcards' | null
  const [historyFile, setHistoryFile] = useState(null);
  const [authorTool, setAuthorTool] = useState(null);
  const historyOn = useAddonOn('writing-history');
  const debateOn = useAddonOn('debate');
  const saveMap = useRef(null);
  const canvasSetter = key => async next => {
    if (saveMap.current && !(key === 'map' && next === true) && await saveMap.current() === false) return;
    setCanvas(open => {
      const value = typeof next === 'function' ? next(open === key) : next;
      return value ? key : open === key ? null : open;
    });
  };
  const setMapOpen = useCallback(canvasSetter('map'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const setDebateOpen = useCallback(canvasSetter('debate'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const setFlashcardsOpen = useCallback(canvasSetter('flashcards'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const setDeskOpen = useCallback(canvasSetter('desk'), []); // eslint-disable-line react-hooks/exhaustive-deps
  /** A card opened from the sidebar, a tab or a search shows itself: whatever covers the writing area gives way. */
  const leaveCanvas = async () => {
    if (saveMap.current && await saveMap.current() === false) return;
    setCanvas(null);
  };
  const [cardOffer, setCardOffer] = useState(null); // questions found in a card, on their way to Flashcards
  const [flashcardsDue, setFlashcardsDue] = useState(0);
  const [deckSide, setDeckSide] = useState(null); // where the decks go: the side pane, while it is open
  // A book opened while a map, debate or the flashcards are up is read beside them.
  const [sourceBeside, setSourceBeside] = useState(false);
  const mapOpen = canvas === 'map', debateOpen = canvas === 'debate', flashcardsOpen = canvas === 'flashcards', deskOpen = canvas === 'desk';
  const [mapBoard, setMapBoard] = useState(() => localStorage.getItem('map-board'));
  const chooseMap = useCallback(id => { setMapBoard(id); if (id) localStorage.setItem('map-board', id); else localStorage.removeItem('map-board'); }, []);
  const [vault, setVault] = useState(null);
  const [boardChanges, setBoardChanges] = useState(0);
  const [card, setCard] = useState(null);
  const closedTabs = useRef([]);
  const caretWrite = useRef(null);
  function saveCaret() {
    const pending = caretWrite.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    caretWrite.current = null;
    try { localStorage.setItem(pending.key, String(pending.head)); } catch { /* Position is optional. */ }
  }
  useEffect(() => {
    window.addEventListener('pagehide', saveCaret);
    return () => window.removeEventListener('pagehide', saveCaret);
  }, []);
  const [openTabs, setOpenTabs] = useState([]);
  const [sideGroups, setSideGroups] = useState([]);
  const [focusedPane, setFocusedPane] = useState('primary');
  const [sidePreview, setSidePreview] = useState(false);
  // Printed cards the open card fills (from the preview's typesetting), for the card-size setting.
  const [cardPages, setCardPages] = useState(0);
  // The preview beside a lone card can be hidden like the sidebars (button or drag); remembered.
  const [previewHidden, setPreviewHidden] = useState(() => localStorage.getItem('preview-hidden') === 'true');
  const hideMainPreview = hidden => {
    localStorage.setItem('preview-hidden', String(hidden));
    setPreviewHidden(hidden);
  };
  const [besideMenu, setBesideMenu] = useState(null);
  const [quickOpen, setQuickOpen] = useState(null);
  const [manuscriptLibrary, setManuscriptLibrary] = useState(null);
  const [conversionPrompt, setConversionPrompt] = useState(null);
  const [orderRevision, setOrderRevision] = useState(0);
  const [findMode, setFindMode] = useState(null);
  const [findQuery, setFindQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const findInput = useRef(null);
  const [cardListVisible, setCardListVisible] = useState(true);
  // Which icons sit at the top of the sidebar, in order (right-click them to change; drag to reorder).
  const [railKeys, setRailKeys] = useState(() => {
    let keys = null;
    try { keys = JSON.parse(localStorage.getItem('rail-icons')); } catch { keys = null; }
    // Maps became a main section (10 Dec): add it once to layouts saved before then; removing it later sticks.
    if (Array.isArray(keys) && !keys.includes('boards') && !localStorage.getItem('rail-maps-added')) {
      const at = keys.includes('favorites') ? keys.indexOf('favorites') + 1 : Math.min(2, keys.length);
      keys = [...keys.slice(0, at), 'boards', ...keys.slice(at)];
      localStorage.setItem('rail-icons', JSON.stringify(keys));
    }
    localStorage.setItem('rail-maps-added', '1');
    // The Inbox (1.0.19) joins the rail once, after Cards; it can be removed there or turned off in Settings.
    if (!localStorage.getItem('rail-inbox-added')) {
      keys = withInbox(Array.isArray(keys) ? keys : RAIL_DEFAULT);
      localStorage.setItem('rail-icons', JSON.stringify(keys));
      localStorage.setItem('rail-inbox-added', '1');
    }
    // Flashcards left the sidebar (22 Dec): the top bar has it, with the number due. Take it out once; adding it back sticks.
    if (!localStorage.getItem('rail-flashcards-removed')) {
      if (Array.isArray(keys) && keys.includes('flashcards')) {
        keys = keys.filter(key => key !== 'flashcards');
        localStorage.setItem('rail-icons', JSON.stringify(keys));
      }
      localStorage.setItem('rail-flashcards-removed', '1');
    }
    return keys;
  });
  const changeRailKeys = keys => { setRailKeys(keys); localStorage.setItem('rail-icons', JSON.stringify(keys)); };
  // Switching an official add-on on puts its icon in the sidebar once; switching it off takes it away.
  const showAddonIcon = (id, on) => {
    if (!on) { localStorage.removeItem(`rail-${id}-added`); return; }
    if (localStorage.getItem(`rail-${id}-added`)) return;
    localStorage.setItem(`rail-${id}-added`, '1');
    setRailKeys(keys => {
      const base = Array.isArray(keys) ? keys : RAIL_DEFAULT;
      if (base.includes(id)) return keys;
      const after = ['flashcards', 'debate', 'boards'].find(key => key !== id && base.includes(key));
      const at = after ? base.indexOf(after) + 1 : base.length;
      const next = [...base.slice(0, at), id, ...base.slice(at)];
      localStorage.setItem('rail-icons', JSON.stringify(next));
      return next;
    });
  };
  useEffect(() => showAddonIcon('debate', debateOn), [debateOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sourceForm, setSourceForm] = useState(null);
  const [capture, setCapture] = useState(null);
  const [captureSignal, signalCapture] = useState(1);
  const [sentSignal, signalSent] = useState(1);
  const [linkSignal, signalLink] = useState(1);
  const [clipperCode, setClipperCode] = useState(null);
  const takingCapture = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [source, setSource] = useState(() => localStorage.getItem('editor-source-mode') === 'source');
  const [query, setQuery] = useState('');
  const [entireVault, setEntireVault] = useState(false);
  const [searchResults, setSearchResults] = useState(null); // { ids: Map of id to place, ranked }
  const [writing, setWriting] = useState(false);
  const [media, setMedia] = useState(false);
  const [folder, setFolder] = useState(null);
  const [defaultSort, setDefaultSort] = useState(() => validSort(localStorage.getItem('library-sort')));
  const [smartList, setSmartList] = useState(null);
  const [libraryVisible, setLibraryVisible] = useState(() => {
    const stored = localStorage.getItem('library-visible');
    if (stored !== null) return stored !== 'false';
    try {
      const previous = JSON.parse(localStorage.getItem('chrome-sidebars') ?? '{}');
      return previous?.library !== false || previous?.list !== false;
    } catch { return true; }
  });
  // Layout: Swift shows the search field only while searching (rail Search, ⌥⌘F, or a query).
  const [searching, setSearching] = useState(false);
  // Layout: Settings (theme, text size, New Card type) and the Exposition outline's chosen section.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reference, setReference] = useState(null);
  const [citationRequest, setCitationRequest] = useState(null);
  const [zoteroStyle, setZoteroStyle] = useState(() => {
    const stored = localStorage.getItem('zotero-style');
    return zoteroStyles.some(([id]) => id === stored) ? stored : zoteroStyles[0][0];
  });
  const [indexRequest, setIndexRequest] = useState(null);
  const [groupAssignment, setGroupAssignment] = useState(null);
  const [labelRequest, setLabelRequest] = useState(null);
  const [folderLabelState, setFolderLabelState] = useState({ key: '', labels: {} });
  const [preferences, setPreferences] = useState(() => readPreferences(localStorage));
  const [themePacks, setThemePacks] = useState(() => readThemePacks(localStorage));
  const [cardAddons, setCardAddons] = useState(() => readCardAddons(localStorage));
  const [community, setCommunity] = useState({ commands: [], templates: [] });
  const writerOn = community.providers?.includes('writers-workshop');
  const highlightsOn = community.providers?.includes('zotero-highlights');
  const zoteroEvent = useRef(null);
  const [zoteroLink, setZoteroLink] = useState(null); // null, or the Notebauer plugin in Zotero answers: 'new' has no cards from here yet
  const highlightRequest = useRef(null);
  highlightRequest.current = highlightsOn ? citationRequest : null;
  const researcherOn = community.providers?.includes('researchers-workshop');
  const [addonPicker, setAddonPicker] = useState(false);
  const cardTemplates = useMemo(() => {
    const all = [...builtInTemplates, flashcardTemplate, ...addonTemplates(cardAddons),
      ...community.templates.map(template => ({ key: template.key, kind: template.kind, title: template.name, markdown: template.markdown }))];
    return all.filter((template, index) => all.findIndex(other => other.key === template.key) === index);
  }, [cardAddons, community]);
  // Community add-ons tell the window what they add (commands, card templates) and what to show.
  useEffect(() => {
    let disposed = false;
    const stops = [];
    void invoke('addons_contributions').then(value => { if (!disposed) setCommunity(value); }, () => {});
    for (const [event, handle] of [['addons-changed', setCommunity], ['addon-notice', ({ addon, message }) => setStatus(`${addon}: ${message}`)]]) {
      listen(event, ({ payload }) => { if (!disposed) handle(payload); }).then(stop => { if (disposed) stop(); else stops.push(stop); }, () => {});
    }
    return () => { disposed = true; stops.forEach(stop => stop()); };
  }, []);
  const [interfaceSettings, setInterfaceSettings] = useState(() => interfacePreferences(localStorage));
  const [highlightCard, setHighlightCard] = useState(() => localStorage.getItem('reader-card-mode') ?? 'quick');
  const [hasMetadata, setHasMetadata] = useState(false);
  const diagramOpener = useRef(null); // "/" then Diagram opens the diagram sheet
  const [showMetadata, setShowMetadata] = useState(() => localStorage.getItem('show-card-metadata') === 'true');
  const [manuscriptRevision, setManuscriptRevision] = useState(0);
  const [folds, setFolds] = useState([]);
  const [outlineCurrent, setOutlineCurrent] = useState(null);
  const cursorSection = useRef(null);
  const [manuscriptStacks, setManuscriptStacks] = useState(null);
  const [foldedStacks, setFoldedStacks] = useState(() => new Set());
  const [stackReveal, setStackReveal] = useState(null);
  const [rightMode, setRightMode] = useState('stack');
  const lastRightMode = useRef('stack');
  const [focusWriting, setFocusWriting] = useState(false);
  const [researchPeek, setResearchPeek] = useState(false);
  // Focus writing can keep the research and outline docked beside the text (pinned) instead of peeking on hover.
  const [focusPinned, setFocusPinned] = useState(() => localStorage.getItem('focus-research-pinned') === 'true');
  const toggleFocusPinned = () => setFocusPinned(previous => {
    localStorage.setItem('focus-research-pinned', String(!previous));
    return !previous;
  });
  const peekTimer = useRef(null);
  useLayoutEffect(() => {
    applyAppearance(document.documentElement, preferences.appearance, interfaceSettings.accent, themePacks);
  }, [preferences.appearance, interfaceSettings.accent, themePacks]);
  useEffect(() => {
    void getCurrentWebviewWindow().setZoom(interfaceSettings.zoom).catch(error => setStatus(String(error)));
  }, [interfaceSettings.zoom]);
  useEffect(() => {
    const update = event => {
      if (event.storageArea === localStorage && event.key === 'exposition-text-size') {
        setInterfaceSettings(interfacePreferences(localStorage));
      }
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  const [visited, setVisited] = useState({ ids: [], index: -1 });
  const visiting = useRef(null);
  const chrome = useRef({});
  const [mediaRevision, setMediaRevision] = useState(0);
  const [reading, setReading] = useState(null);
  const [readerExpanded, setReaderExpanded] = useState(false);
  const [bookAside, setBookAside] = useState(false); // writing with a book open: Research shows in its place
  const [arrangement, setArrangement] = useState(() => {
    const stored = localStorage.getItem('workspace-arrangement');
    return arrangements.some(([value]) => value === stored) ? stored : 'editor-left';
  });
  const [status, setStatus] = useState('');
  // The last move's Undo, shown beside its message in the status line while that message is showing.
  const [statusUndo, setStatusUndo] = useState(null);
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
  }, [libraryVisible, readerExpanded, searching]);

  const focusedGroup = sideGroups.find(group => group.id === focusedPane);
  const focusedSide = focusedGroup?.tabs.find(tab => tab.id === focusedGroup.selected);
  const outputEntry = focusedSide ?? card;
  const documentOnly = Boolean(outputEntry?.manuscript || outputEntry?.draftKind === 'manuscript');
  const outputDocument = documentOnly || documentOutput;
  const outputPortrait = focusedSide ? focusedSide.previewPortrait : portrait;
  const getOutputText = useCallback(() => focusedSide
    ? (sideEditors.current.get(focusedSide.id)?.text() ?? focusedSide.raw)
    : editor.current.text(), [focusedSide]);

  useLayoutEffect(() => {
    editor.current = createEditor(editorParent.current, {
      onFolds: setFolds,
      nonce: '',
      onCaret(head) {
        const entry = activeCard.current;
        if (!entry?.id || entry.external || working.current) return;
        const key = 'caret:' + JSON.stringify([recovery.current.key, entry.id]);
        if (caretWrite.current?.key !== key) saveCaret();
        clearTimeout(caretWrite.current?.timer);
        caretWrite.current = { key, head, timer: setTimeout(saveCaret, 400) };
      },
      changed: (changes, snapshot, before) => {
        setHasMetadata(editor.current.hasMetadata());
        sideEditors.current.get(activeCard.current?.id)?.change('primary', changes, snapshot);
        actions.current.primaryChanged(before, snapshot);
      },
      follow: (...args) => links.current.follow(...args),
      candidates: () => links.current.candidates(),
      linkTitle: target => links.current.title(target),
      customizeSelectionToolbar: true,
      selectionIcon: selectionGlyph,
      renderMath: mathImage,
      // A card's text is drawn a moment before it becomes the open card: its pictures are looked up from its own folder.
      loadImage: async location => { await null; return imageUrl(cardPlace(activeCard.current), location); },
      // "/" then Image: choose a picture; it is copied into Attachments and shown in the card.
      pickImage: () => {
        if (activeCard.current?.external) { setStatus('Images can be added to cards inside the vault.'); return Promise.resolve(null); }
        return pickImage(cardPlace(activeCard.current), setStatus);
      },
      openDiagram: () => diagramOpener.current?.(),
      quoteCard: { available: () => Boolean(chrome.current.quoteCard), open: () => chrome.current.quoteCard?.() },
      searchCards: query => invoke('quick_open', { query, cardsOnly: true, limit: 20 }),
      researchTools: () => chrome.current.researchTools,
      blockMenu: (event, items) => setBesideMenu({ x: event.clientX, y: event.clientY, items, trigger: event.currentTarget }),
      blockCard: { available: () => Boolean(actions.current.canMakeCard?.()), run: (...args) => actions.current.cardFromChunk(...args) },
      onCloze: view => flashcardFromEditor(view, 'cloze', () => activeCard.current),
      selectionActions: selection => [
        ...(actions.current.canMakeCard?.() ? [{ title: 'Card', run: view => actions.current.cardFromPassage(view) }] : []),
        ...(canMakeFlashcards() ? [{ title: 'Flashcard', run: view => flashcardFromEditor(view, 'basic', () => activeCard.current) }] : []),
        ...(actions.current.passageActions?.(selection) ?? []),
        { title: 'Zotero source', run: () => actions.current.selectionZotero() },
      ],
      selectionContext: (...args) => actions.current.passageContext?.(...args),
    });
  }, []);

  useLayoutEffect(() => { editor.current.setSource(source); }, [source]);
  useLayoutEffect(() => { editor.current.setMetadataVisible(showMetadata); }, [showMetadata]);
  useEffect(() => {
    if (!interfaceSettings.manuscriptOutlineBar && folds.length) editor.current?.expandSections();
  }, [interfaceSettings.manuscriptOutlineBar, folds]);
  useLayoutEffect(() => { editor.current.setTypewriter(interfaceSettings.typewriter); }, [interfaceSettings.typewriter]);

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
      ['reader-window-card', payload => actions.current.showReaderCard(payload.card, payload.open, { made: payload.made })],
    ]) {
      window.listen(event, ({ payload }) => {
        if (!disposed && payload.vaultKey === recovery.current.key) handle(payload);
      }).then(stop => {
        if (disposed) stop();
        else stopWindowEvents.push(stop);
      }).catch(error => setStatus(String(error)));
    }
    for (const [event, handle] of [
      ['notebauer-settings', () => setSettingsOpen(true)],
      ['notebauer-capture-ready', () => signalCapture(value => value + 1)],
      ['notebauer-files-sent', () => signalSent(value => value + 1)],
      ['notebauer-card-link', () => signalLink(value => value + 1)],
      ['open-research-map', id => { chooseMap(id); setMapOpen(true); }],
      ['editor-window-return', payload => actions.current.returnDetachedEditor(payload)],
      ['editor-window-link', ({ id, vaultKey, value, wiki }) => {
        if (vaultKey === recovery.current.key) links.current.follow(value, wiki, id);
      }],
      ['editor-window-saved', ({ vaultKey, id, text }) => {
        if (vaultKey === recovery.current.key) actions.current.followTitle(id, text);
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
    function mouseHistory(event) {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'mousedown' && !document.querySelector('dialog[open]')) {
        chrome.current.navigate?.(event.button === 3 ? -1 : 1);
      }
    }
    const events = ['mousedown', 'mouseup', 'auxclick'];
    events.forEach(type => window.addEventListener(type, mouseHistory, true));
    return () => events.forEach(type => window.removeEventListener(type, mouseHistory, true));
  }, []);

  useEffect(() => {
    function shortcut(event) {
      if (busy || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey && event.code === 'Space') {
        event.preventDefault();
        setCapture({ clip: {} });
        return;
      }
      if (key !== 'q' && document.querySelector('.reference-sheet[open], .reference-subject-dialog[open], .chrome-settings[open]')) return;
      if (key === 'escape' && chrome.current.exitWritingFocus?.()) { event.preventDefault(); return; }
      if (key === 'escape' && findMode) { event.preventDefault(); setFindMode(null); findEditor()?.focus(); return; }
      if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && key.startsWith('arrow') &&
          chrome.current.navigateZettel?.(key)) { event.preventDefault(); return; }
      if (!(event.metaKey || event.ctrlKey)) return;
      if (key === 'enter' && event.shiftKey && !event.altKey && chrome.current.toggleWritingFocus?.()) { event.preventDefault(); return; }
      if (key === 'a' && event.shiftKey && !event.altKey && event.target.closest?.('.cm-editor') && chrome.current.cardFlashcard?.()) { event.preventDefault(); return; }
      if (key === 't' && event.shiftKey && !event.altKey) {
        event.preventDefault();
        void chrome.current.reopenTab();
        return;
      }
      const pressedF = key === 'f' || event.code === 'KeyF';
      if (pressedF && !event.altKey && event.shiftKey && outputEntry) { event.preventDefault(); chrome.current.citeZotero(); return; }
      if (outputEntry && pressedF && (event.altKey === event.shiftKey)) {
        event.preventDefault();
        setFindMode(event.altKey ? 'replace' : 'find');
        requestAnimationFrame(() => { findInput.current?.focus(); findInput.current?.select(); });
        return;
      }
      if (outputEntry && key === 'g' && !event.altKey) { event.preventDefault(); findMatch(event.shiftKey ? -1 : 1); return; }
      if (outputEntry && key === 'e' && !event.altKey && !event.shiftKey) {
        const picked = findEditor()?.selectedText();
        if (picked) { event.preventDefault(); setFindQuery(picked); }
        return;
      }
      if (key === 'k' && !event.altKey && !event.shiftKey && event.target.closest?.('.cm-editor')) {
        event.preventDefault();
        chrome.current.webLink();
        return;
      }
      if ((key === 'b' || event.code === 'KeyB') && event.altKey && !event.shiftKey && vault) {
        event.preventDefault();
        void chrome.current.openMaps();
        return;
      }
      if ((key === 'r' || event.code === 'KeyR') && event.altKey && !event.shiftKey && vault) {
        event.preventDefault();
        setCitationRequest({ read: true });
        return;
      }
      if (key === '2' && event.ctrlKey && event.metaKey) {
        event.preventDefault();
        chrome.current.toggleCardList();
        return;
      }
      if (event.altKey && !event.shiftKey && ['arrowdown', 'arrowright'].includes(key) &&
          chrome.current.tryRelatedZettel?.(key === 'arrowdown')) { event.preventDefault(); return; }
      if (['=', '+', '-', '0'].includes(key) && !event.altKey && (card?.manuscript || card?.draftKind === 'manuscript')
        && event.target.closest?.('#live-editor')) {
        event.preventDefault();
        changeZoom('exposition-text-size', key);
        return;
      }
      if (['=', '+', '-', '0'].includes(key) && !event.altKey) {
        event.preventDefault();
        changeZoom('interface-zoom', key);
        return;
      }
      // ⌘[ / ⌘] step through visited cards and ⌃⌘1 toggles the whole library.
      if ((event.key === '[' || event.key === ']') && !event.shiftKey && !event.altKey && !event.target.closest?.('.cm-editor, input, textarea')) {
        event.preventDefault();
        chrome.current.navigate?.(event.key === '[' ? -1 : 1);
        return;
      }
      if (key === '1' && event.ctrlKey && event.metaKey) {
        event.preventDefault();
        chrome.current.toggleLibrary?.();
        return;
      }
      if ((key === 'k' || event.code === 'KeyK') && event.shiftKey && !event.altKey && !event.defaultPrevented && chrome.current.quoteCard) {
        event.preventDefault();
        chrome.current.quoteCard();
      } else if ((key === 'f' || event.code === 'KeyF') && event.altKey && !event.shiftKey && vault) {
        event.preventDefault();
        chrome.current.search();
      } else if (key === 'q') {
        event.preventDefault();
        void invoke('request_quit').catch(error => setStatus(String(error)));
      } else if (key === 'p' && event.shiftKey && !event.altKey && vault) {
        event.preventDefault();
        setAddonPicker(true);
      } else if (key === 'p' && vault && printSupported) {
        event.preventDefault();
        showPrintDialog();
      } else if (key === 'e' && event.shiftKey && outputEntry) {
        event.preventDefault();
        void savePdfBeside();
      } else if (key === ',' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setSettingsOpen(true);
      } else if ((key === 'u' || event.code === 'KeyU') && event.altKey && !event.shiftKey && outputEntry) {
        event.preventDefault();
        toggleEditorSource();
      } else if ((key === 'b' || event.code === 'KeyB') && event.shiftKey && !event.altKey && vault) {
        event.preventDefault();
        chrome.current.openNewSource?.();
      } else if ((key === 'd' || event.code === 'KeyD') && event.shiftKey && !event.altKey && vault) {
        event.preventDefault();
        void chrome.current.sameBook?.();
      } else if ((key === 'n' || event.code === 'KeyN') && vault) {
        event.preventDefault();
        // Through chrome.current (set every render): this listener isn't re-made when the folder changes,
        // so a captured newCard would put the card in whichever folder was chosen when it was last made.
        if (event.altKey) { void chrome.current.newCard(true); return; }
        // ⇧⌘N makes what the screen holds: a flashcard in Flashcards, a folder beside the notes.
        if (event.shiftKey && ['notebauer-new-flashcard', 'notebauer-new-folder'].some(name => !window.dispatchEvent(new CustomEvent(name, { cancelable: true })))) return;
        chrome.current.newCard();
      } else if (key === 'o' && event.shiftKey && !event.altKey && vault) {
        event.preventDefault();
        void openMarkdownFile();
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
  }, [printSupported, card, busy, portrait, fontSize, cardLayout, vault, writing, dirty, color, lastPrint, focusedSide, outputEntry, getOutputText, outputPortrait, outputDocument, focusedPane, quickOpen, source, findMode, findQuery, replacement]);

  // Swift's Insert or Edit Diagram…: edit the diagram block at the cursor, or insert a new one there.
  const [diagramRequest, setDiagramRequest] = useState(null);
  diagramOpener.current = editDiagram;
  function editDiagram() {
    const target = findEditor();
    if (!outputEntry || busy || !target?.selectionRange) return;
    const text = target.text();
    const selection = target.selectionRange();
    const block = diagramAt(selection.from, text);
    setDiagramRequest({ target, original: text, initial: block?.diagram ?? newDiagram('Flowchart'), range: block ? { from: block.from, to: block.to } : selection });
  }
  function applyDiagram(diagram) {
    const { target, original, range } = diagramRequest;
    setDiagramRequest(null);
    if (target.text() !== original) { setStatus('The card changed. Reopen the diagram to apply your edits.'); return; }
    const change = diagramInsertion(original, range, diagram);
    target.replaceRange(change.from, change.to, change.insert);
    // The sheet closing hands focus back to whatever had it when it opened (often the page): the
    // caret belongs in the card, after the diagram, as in Swift.
    requestAnimationFrame(() => target.focus?.());
  }

  function findEditor() {
    return focusedSide ? sideEditors.current.get(focusedSide.id)?.view(focusedGroup.id) : editor.current;
  }

  function findMatch(direction, replace = false) {
    if (findQuery && !findEditor()?.findText(findQuery, direction, replace ? replacement : undefined)) setStatus('No matching text.');
  }

  function navigateZettelTree(direction) {
    if (!vault || !outputEntry?.number) return false;
    const target = zettelTreeTarget(vault.cards, outputEntry, direction);
    if (!target) return false;
    void openResearchCard(target, false, focusedGroup);
    return true;
  }

  // Electron has no window.prompt, so the address is asked for in a dialog. The chosen words stay chosen behind it.
  const [webLinkFor, setWebLinkFor] = useState(null);
  function insertWebLink() {
    const target = findEditor();
    if (target) setWebLinkFor({ target, label: target.selectedText() });
  }

  useEffect(() => {
    void invoke('browser_clipper_code').then(setClipperCode, error => setStatus(String(error)));
  }, []);

  useEffect(() => {
    if (capture || !captureSignal || takingCapture.current) return;
    takingCapture.current = true;
    void (async () => {
      // Clips reviewed in the browser save themselves, one after another; anything else opens the form.
      for (let clip = await invoke('take_capture'); clip; clip = await invoke('take_capture')) {
        if (!clip.direct || !recovery.current.key) { setCapture({ clip }); return; }
        try {
          const text = captureMarkdown({ title: clip.title || clip.source, text: clip.text, clip });
          const card = await saveCapture('research', text, false, clip.pdf ? clip : null);
          if (card && clip.make && canMakeFlashcards()) flashcardFromClip(clip.make, clip.text.trim(), card);
          else if (clip.make) setStatus(`Saved “${card.title}”. Open it to make a flashcard from it.`);
        } catch (error) { setStatus(String(error)); setCapture({ clip }); return; }
      }
    })().catch(error => setStatus(String(error))).finally(() => { takingCapture.current = false; });
  }, [captureSignal, capture, vault === null]);

  async function changeClipper(enable) {
    try { setClipperCode(await invoke('browser_clipper_code', { enable })); }
    catch (error) { setStatus(String(error)); }
  }

  function rememberZotero(source) {
    if (!recovery.current.key) return;
    localStorage.setItem(`last-zotero-source:${recovery.current.key}`, JSON.stringify(source));
  }

  function sameBook() {
    if (busy || !vault) return;
    return perform(async () => {
      const raw = getOutputText();
      const sources = raw ? researchCitations(raw).filter(source => source.action === 'select') : [];
      const keys = [...new Map(sources.map(source => [`${source.library}/${source.key}`, source])).values()];
      if (keys.length === 1) {
        const [source] = keys;
        try {
          const book = await invoke('zotero_source', { library: source.library, key: source.key, style: zoteroStyle, attachmentOnly: false });
          setCapture({ source: book });
          rememberZotero(book);
          return true;
        } catch {
          setCapture({ source: { ...source, citation: source.title } });
          return true;
        }
      }
      // No Zotero item on this card: a typed source ("Source:" line or citation footnote) keeps its author and title.
      const typed = !keys.length && raw ? typedSource(raw) : null;
      if (typed) {
        const entry = activeCard.current;
        const own = entry?.id && entry.kind === 'bibliography' ? entry.id : null;
        const linked = own ?? librarySources.find(item => typed.link && cardLink(item.id, allCards) === typed.link)?.id ?? null;
        setCapture({ source: own ? { ...typed, link: cardLink(own, allCards) } : typed, sourceId: linked });
        if (linked) localStorage.setItem(`last-library-source:${recovery.current.key}`, linked);
        return true;
      }
      // The source library: the source used last, or the first; the dialog can switch to any other.
      if (!keys.length && librarySources.length) {
        const last = localStorage.getItem(`last-library-source:${recovery.current.key}`);
        const id = librarySources.some(item => item.id === last) ? last : librarySources[0].id;
        setCapture({ source: await chooseLibrarySource(id), sourceId: id });
        return true;
      }
      if (!keys.length) {
        const stored = localStorage.getItem(`last-zotero-source:${recovery.current.key}`);
        if (stored) {
          const book = JSON.parse(stored);
          if (book?.key && book.library) { setCapture({ source: book }); return true; }
        }
      }
      setCitationRequest({ book: true });
      return true;
    });
  }

  /** A source card from the library, as Same Book's source; quotes link back to it. */
  async function chooseLibrarySource(id) {
    const typed = typedSource(await invoke('read_card', { id }));
    if (!typed || typed.form !== 'line') throw new Error('That source card has no “Source:” line. Open it and add one.');
    localStorage.setItem(`last-library-source:${recovery.current.key}`, id);
    return { ...typed, link: cardLink(id, allCards) };
  }

  /** Bibliography ▸ Add Quote…: Same Book on that source (its source card if it has one, its Zotero item, or the citation). */
  function quoteFromBibliography(row) {
    return perform(async () => {
      const own = row.cards.find(id => cardsById.get(id)?.kind === 'bibliography');
      if (own) { setCapture({ source: await chooseLibrarySource(own), sourceId: own }); return true; }
      const item = /^zotero:\/\/select\/(?:library|groups\/(\d+))\/items\/([A-Za-z0-9]+)/.exec(row.zotero ?? '');
      if (item) {
        const book = await invoke('zotero_source', { library: item[1] ?? 'personal', key: item[2], style: zoteroStyle, attachmentOnly: false })
          .catch(() => null);
        if (book) { setCapture({ source: book }); rememberZotero(book); return true; }
      }
      const typed = typedSource(`Source: ${row.text}`);
      if (typed) setCapture({ source: typed });
      return Boolean(typed);
    });
  }

  /** New Source…, filled in from the open card's typed Source line when it has one (and isn't a source card itself). */
  function openNewSource(initial = null) {
    if (!vault || busy) return;
    if (!initial) {
      const entry = activeCard.current;
      const typed = entry && entry.kind !== 'bibliography' && !entry.manuscript ? typedSource(getOutputText() ?? '') : null;
      if (typed) initial = { pasted: typed.base };
    }
    setCapture(null);
    setSourceForm({ initial });
  }

  async function saveSource(fields, citation, addQuotes, anyway = false) {
    const key = recovery.current.key;
    const result = await saveSourceCard({ vaultKey: key, fields, citation, anyway, sources: librarySources, folders });
    if (result.duplicate) return result;
    const { folder } = result;
    if (result.newFolder) await refreshNotes?.();
    if (key === recovery.current.key) setVault(previous => previous && ({
      ...previous, cards: [...previous.cards.filter(card => card.id !== result.card.id), result.card],
    }));
    localStorage.setItem(`last-library-source:${key}`, result.card.id);
    setSourceForm(null);
    setStatus(`Saved the source “${result.card.title}” in ${folder}.`);
    if (addQuotes) {
      const typed = typedSource(result.text);
      setCapture({ source: { ...typed, link: cardLink(result.card.id, [...allCards, result.card]) }, sourceId: result.card.id });
    }
  }

  async function saveCapture(kind, text, another, clip) {
    const key = recovery.current.key;
    if (kind === 'web-source') {
      const id = await invoke('save_web_source', { vaultKey: key, clip });
      if (key !== recovery.current.key) return;
      setCapture(null);
      setMediaRevision(value => value + 1);
      setStatus('Saved web source in Attachments/Web Clips.');
      void refreshNotes();
      await openPdf({ id }, true);
      return;
    }
    const result = clip ? await invoke('save_web_clip', { vaultKey: key, text, clip })
      : await invoke('create_card', { kind, text, folder: null });
    if (!result) throw new Error('Give the card a title or write some text first.');
    if (key === recovery.current.key) setVault(previous => previous && ({
      ...previous, cards: [...previous.cards.filter(card => card.id !== result.card.id), result.card],
    }));
    if (clip) setMediaRevision(value => value + 1);
    setStatus(clip ? `Saved “${result.card.title}” and its PDF snapshot.` : `Saved “${result.card.title}”.`);
    if (!another) setCapture(null);
    return result.card;
  }

  const searchQuery = query.trim();
  useEffect(() => {
    if (!vault || !searchQuery || media) return;
    let current = true;
    const timer = setTimeout(() => {
      invoke('search_cards', { query: searchQuery, manuscripts: null }).then(({ ids, ranked }) => {
        if (current) setSearchResults({ ids: new Map(ids.map((id, at) => [id, at])), ranked });
      }, error => {
        if (current) setStatus(String(error));
      });
    }, 55);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [searchQuery, vault, writing, media]);

  const rememberReaderPage = useCallback((id, page) => readerPages.current.set(id, page), []);

  async function openPdf(target, restoreExpanded = false, beside = true) {
    const vaultKey = recovery.current.key;
    const key = ++readerSerial.current;
    try {
      if (!target.id.endsWith('.webclip') && !isPicturePath(target.id) && await invoke('reader_window_open', { vaultKey, target })) return;
      if (vaultKey !== recovery.current.key || key !== readerSerial.current) return;
      if (restoreExpanded === true) setReaderExpanded(true);
      setBookAside(false);
      if (beside) setSourceBeside(true);
      setReading({ ...target, page: target.page ?? readerPages.current.get(target.id) ??
        (Number(localStorage.getItem('reading-page:' + JSON.stringify([vaultKey, target.id]))) || 1), key });
    } catch (error) {
      if (key === readerSerial.current) setStatus(String(error));
    }
  }

  /** The + above Attachments: chosen PDFs, books and pictures are copied in, and the first one opens. */
  async function addAttachments() {
    try {
      const paths = await invoke('reader_import', { vaultKey: recovery.current.key, folder: undefined, pictures: true });
      if (!paths.length) return;
      setMediaRevision(value => value + 1);
      await openPdf({ id: paths[0] });
    } catch (error) { setStatus(String(error)); }
  }

  /** Swift's openZoteroReader: the attachment opens in the Reader, its highlights saved in Zotero.
   * Without the file in Zotero's storage folder, the item opens in Zotero instead. `printed`: the page
   * is a printed page label (as Zotero links give it), matched to the PDF's own page labels. */
  async function openZoteroReader(source, attachment, page = null, highlight = null, printed = false) {
    const path = source.library === 'personal' ? 'library' : `groups/${source.library}`;
    const zotero = { key: source.key, library: source.library, attachment, title: source.title,
      cite: (zoteroMarkdown(source.citation) || source.title || `Zotero item ${source.key}`).trim().replace(/\.$/, '') };
    let target;
    try { target = await invoke('zotero_reader_target', { zotero, page, highlight }); } catch (error) {
      await invoke('open_external_card_link', { value: `zotero://select/${path}/items/${source.key}` }).catch(() => {});
      setStatus(String(error.message ?? error));
      return;
    }
    await openPdf({ ...target, printed });
    setStatus(`Reading ${zotero.cite}.`);
  }

  async function openZoteroLink(link, raw) {
    setStatus('Opening in the Reader…');
    let source;
    try { source = await invoke('zotero_source', { library: link.library, key: link.attachment, style: zoteroStyle, attachmentOnly: true }); } catch {
      await invoke('open_external_card_link', { value: raw }).then(() => setStatus('Opened in Zotero.'), error => setStatus(String(error)));
      return;
    }
    await openZoteroReader(source, link.attachment, link.page, link.highlight, true);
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

  // Swift's renameReadable: the PDF or EPUB moves and links, highlights and its citation follow.
  async function renameAttachment(id, name) {
    if (dirty && !(await saveCard())) return;
    try {
      const result = await invoke('rename_attachment', { id, name });
      if (reading?.id === id) closeReader();
      setMediaRevision(value => value + 1);
      if (result.cards.length) void refreshNotes();
      setStatus(`Renamed to ${result.id.split('/').at(-1)}${result.cards.length ? `; updated links in ${result.cards.length} card${result.cards.length === 1 ? '' : 's'}.` : '.'}`);
    } catch (error) {
      setStatus(`Couldn't rename the file: ${error}`);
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

  /** Cards just made from a passage, with the title the passage gave them, until their thought names them. */
  const passageTitles = useRef(new Map());

  function nameFromThought(leaving = false) {
    const id = activeCard.current?.id;
    const given = id && passageTitles.current.get(id);
    if (!given) return;
    const edit = thoughtTitleEdit(editor.current.text(), given, leaving ? null : editor.current.selectionRange().to);
    if (!edit) return;
    passageTitles.current.delete(id);
    editor.current.changeMetadata(edit);
  }

  function showReaderCard(entry, open, { made = false } = {}) {
    if (made) passageTitles.current.set(entry.id, entry.title);
    setVault(previous => previous && ({
      ...previous,
      cards: [...previous.cards.filter(item => item.id !== entry.id), entry].sort((a, b) => a.id.localeCompare(b.id)),
    }));
    if (open) {
      setReaderExpanded(false);
      setMedia(false);
      setWriting(false);
      void Promise.resolve(openCard(entry, undefined, made && !canvas)).then(opened => {
        if (!opened || !made || activeCard.current?.id !== entry.id) return;
        const place = thoughtPlace(editor.current.text());
        setFocusedPane('primary');
        whenEditorShows(() => {
          if (activeCard.current?.id !== entry.id) return;
          if (place == null) editor.current.focus();
          else editor.current.placeCaret(place);
        });
      });
    }
  }

  async function perform(action, onError = error => setStatus(String(error))) {
    // Another file action is still running: say so, rather than doing nothing without a word.
    if (working.current) { setStatus('Still finishing the last change. Try again in a moment.'); return false; }
    working.current = true;
    clearTimeout(autosave.current.timer);
    setBusy(true);
    editor.current.setDisabled(true);
    try { return await action(); }
    catch (error) { onError(error); return false; }
    finally {
      editor.current.setDisabled(false);
      setBusy(false);
      working.current = false;
      scheduleAutosave();
      refreshOpenCard();
    }
  }

  function showCard(next, trackVisit = true) {
    setHasMetadata(Boolean(next && editor.current.hasMetadata()));
    const oldId = activeCard.current?.id;
    if (next?.id && next.manuscript && !next.external && oldId !== next.id && recovery.current.key) {
      localStorage.setItem(lastManuscriptKey(recovery.current.key), next.id);
    }
    if (next?.id && !next.external && recovery.current.key) localStorage.setItem(lastCardKey(recovery.current.key), next.id);
    if (!next?.manuscript && next?.draftKind !== 'manuscript') setFocusWriting(false);
    if (oldId !== next?.id || activeCard.current?.draftKey !== next?.draftKey) {
      setOutlineCurrent(null);
      cursorSection.current = null;
      setFoldedStacks(new Set());
      setStackReveal(null);
      if ((next?.manuscript || next?.draftKind === 'manuscript') &&
          !(activeCard.current?.manuscript || activeCard.current?.draftKind === 'manuscript')) setRightMode('stack');
    }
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

  const writingBatch = useRef(null);
  function flushWriting() {
    const batch = writingBatch.current;
    if (!batch) return;
    writingBatch.current = null;
    clearTimeout(batch.timer);
    const count = doc => manuscriptWords(doc.toString().replace(/<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/g, ''));
    const delta = count(batch.after) - count(batch.before);
    try {
      const rows = JSON.parse(localStorage.getItem(batch.key) ?? '[]');
      recordSession(rows, batch.time, delta);
      localStorage.setItem(batch.key, JSON.stringify(rows));
    } catch { setStatus('Could not store writing history on this device.'); }
  }
  useEffect(() => {
    window.addEventListener('pagehide', flushWriting);
    return () => window.removeEventListener('pagehide', flushWriting);
  }, []);
  function primaryChanged(before, after) {
    if (activeCard.current?.manuscript || activeCard.current?.draftKind === 'manuscript') {
      if (historyOn && before && recovery.current.key) {
        const key = 'writing-history:' + recovery.current.key;
        if (writingBatch.current?.after !== before) flushWriting();
        const batch = writingBatch.current ??= { key, before };
        clearTimeout(batch.timer);
        batch.after = after;
        batch.time = Date.now();
        batch.timer = setTimeout(flushWriting, 600);
      }
      setManuscriptRevision(revision => revision + 1);
    }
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
    // Typed input the editor hasn't read yet (it waits for a frame) counts as unsaved writing.
    if (activeCard.current) editor.current?.flushInput?.();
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
    if (change.manuscript_order_changed) setOrderRevision(revision => revision + 1);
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
    nameFromThought(true);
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
      ? { id: current.id, kind: current.draftKind ?? null, folder: current.draftFolder ?? null, parent: current.draftParent ?? null,
        continuation: Boolean(current.continuation), proposedNumber: current.proposedNumber ?? null,
        external: Boolean(current.external), copying: autosave.current.copying, baseline: current.raw, text: editor.current.text() }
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
      entry ??= { id: draft.id, title: draft.id.split(/[/\\]/).at(-1), external: draft.external, manuscript: draft.id.toLowerCase().startsWith('manuscripts/') };
    } else if (['quick', 'zettel', 'research', 'manuscript'].includes(draft.kind)) {
      entry = { id: null, title: draft.kind === 'manuscript' ? 'Untitled' : 'Untitled Card',
        draftKind: draft.kind, draftFolder: draft.folder, draftParent: draft.parent, continuation: draft.continuation,
        proposedNumber: draft.proposedNumber ?? draftFields(draft.baseline).number, draftKey: ++draftSerial.current };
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
    setWriting(false);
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
    setStatus(next.recovery_error ?? next.migration_warning ?? '');
    const watch = watching.current;
    watch.session = next.session;
    watch.reload = null;
    setVault({ name: next.name, path: next.path, cards: next.cards, folders: next.folders, session: next.session });
    setVisited({ ids: [], index: -1 });
    closedTabs.current = [];
    const workspace = restoreWorkspace(localStorage.getItem('workspace:' + next.recovery_key), next.cards, next.folders);
    setOpenTabs(workspace.tabs);
    for (const document of sideEditors.current.values()) document.dispose();
    sideEditors.current.clear();
    setSideGroups([]);
    setFocusedPane('primary');
    setSidePreview(false);
    setBesideMenu(null);
    setQuickOpen(null);
    setManuscriptLibrary(null);
    showCard(null);
    setDirty(false);
    setQuery('');
    setSearchResults(null);
    setWriting(false);
    setMedia(false);
    setFolder(null);
    setEntireVault(false);
    setSmartList(null);
    closeReader();
    readerPages.current.clear();
    saved.current = null;
    if (!sameVault) await restoreDraft(next.recovery, next.cards);
    // As Swift does: with no recovered draft taking its place, the last card opens again.
    // The app opens where it was left: Cards, Exposition or Flashcards (Wilbur, 24 Dec).
    const lastEntry = !sameVault && !activeCard.current && entryAt(workspace.place, next.cards,
      localStorage.getItem(lastCardKey(next.recovery_key)), localStorage.getItem(lastManuscriptKey(next.recovery_key)));
    if (lastEntry && await loadCard(lastEntry).catch(() => false)) setStatus(`Reopened ${lastEntry.id.split('/').at(-1)}.`);
    if (!next.recovery) {
      if (!sameVault && workspace.place === 'flashcards') setCanvas('flashcards');
      setFolder(workspace.folder);
      if (workspace.reader) {
        const files = await invoke('reader_media', { vaultKey: next.recovery_key }).catch(() => []);
        if (files.some(file => file.path === workspace.reader)) {
          await openPdf({ id: workspace.reader }, workspace.expanded, false);
        }
      }
    }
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
    if (await saveMap.current?.() === false) return false;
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
    saveCaret();
    const caret = !line && !entry.external ? localStorage.getItem('caret:' + JSON.stringify([recovery.current.key, entry.id])) : null;
    saved.current = editor.current.load(raw.replace(/^\uFEFF/, ''), caret === null ? undefined : Number(caret));
    showCard({ ...entry, raw });
    setFocusedPane('primary');
    setPortrait(initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait'));
    setDirty(false);
    if (line) focusPrimary(line);
    return true;
  }

  function openCard(entry, heading, keepFocus = false) {
    if (detachedEditors.current.has(entry.id)) return focusDetachedEditor(entry.id);
    if (canvas && canvas !== 'flashcards' && canvasOpen && entry.id && !entry.manuscript && !entry.external) {
      // Beside a map, a debate or the desk, which stay open: the same as opening a card from one of them.
      return openBeside(entry, heading, undefined, activeCard.current?.id === entry.id ? 'mirror' : undefined, keepFocus);
    }
    if (!entry.id || activeCard.current?.id === entry.id) {
      if (canvas && entry.id) void leaveCanvas().then(() => { if (!keepFocus) focusPrimary(); });
      return false;
    }
    return perform(async () => {
      if (!(await canSwitch()) || !(await loadCard(entry, heading))) return false;
      if (canvas) await leaveCanvas();
      setFocusWriting(false);
      setWriting(false);
      setMedia(false);
      if (!keepFocus && !heading) focusPrimary();
      return true;
    });
  }

  function openMarkdownFile() {
    return perform(async () => {
      if (!(await canSwitch())) return false;
      const result = await invoke('open_markdown_file');
      if (!result) return false;
      if (result.card.external) setOpenTabs(previous => previous.filter(tab => !tab.external));
      else setVault(previous => previous && ({ ...previous, cards: [...previous.cards.filter(card => card.id !== result.card.id), result.card] }));
      await loadCard(result.card);
      setWriting(false);
      setMedia(false);
      setFocusWriting(false);
      focusPrimary();
      return true;
    });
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

  function focusPrimary(line, selectTitle = false) {
    setFocusedPane('primary');
    whenEditorShows(() => line ? editor.current.revealLine(line, false, selectTitle) : editor.current.focus());
  }

  /** The first card in an empty window: the writing is hidden until React shows it, and can't take the keyboard before. */
  function whenEditorShows(run, frames = 30) {
    requestAnimationFrame(() => {
      if (frames > 0 && editor.current && !editor.current.shown?.()) whenEditorShows(run, frames - 1);
      else if (editor.current) run();
    });
  }

  function sideGroupFor(id) {
    return sideGroups.find(group => group.tabs.some(tab => tab.id === id));
  }

  function focusBeside(id, line, groupId = sideGroupFor(id)?.id, keepFocus = false) {
    if (!groupId) return;
    setSideGroups(groups => groups.some(group => group.id === groupId && group.selected !== id)
      ? groups.map(group => group.id === groupId ? { ...group, selected: id } : group) : groups);
    setFocusedPane(groupId);
    if (activeCard.current?.manuscript || activeCard.current?.draftKind === 'manuscript') setRightMode('cards');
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

  function openResearchCard(entry, keepFocus, group = focusedGroup, mode = 'replace') {
    if (entry.manuscript || entry.external || !group) return openCard(entry, undefined, keepFocus);
    return openBeside(entry, null, group, group ? mode : undefined, keepFocus);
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

  function detachEditor(tab, position) {
    return perform(async () => {
      const id = tab.id;
      if (activeCard.current?.id === id) {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !(await persistCard(true))) return false;
      } else {
        const document = sideEditors.current.get(id);
        if (document && !(await document.flush(true))) return false;
      }
      const label = await invoke('editor_window_open', { id, vaultKey: recovery.current.key, position });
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
      setWriting(false);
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

  function newCard(manuscript = writing || isExposition(folder), destination = folder) {
    if (manuscript) return beginDraft('manuscript', destination);
    // Settings ▸ Cards ▸ New card type (Swift): Last used, a fixed type, or ask with the dialog.
    const kind = newCardKind(readPreferences(localStorage));
    if (kind) return beginDraft(kind, destination);
    newCardDialog.current.dataset.folder = destination ?? '';
    newCardDialog.current.showModal();
  }

  async function loadDraft(kind, related = null, destination = folder, template = null) {
    const paper = localStorage.getItem('card-orientation') === 'portrait';
    const parent = related?.number ?? null;
    const continuation = related?.continuation ?? false;
    const timestamp = kind === 'zettel' && !parent ? zettelTimestamp(interfaceSettings.zettelIdStyle) : null;
    let raw = await invoke('begin_draft', { kind, portrait: paper, parent, continuation, timestamp,
      template: template?.markdown == null ? template?.key : null });
    const edits = readTemplateEdits(localStorage);
    const body = Object.hasOwn(edits, template?.key ?? kind) ? edits[template?.key ?? kind] : template?.markdown;
    if (body != null) raw = replaceDraftBody(raw, body);
    if (related) {
      const link = cardLink(related.id, allCards);
      if (!raw.endsWith('\n')) raw += '\n';
      raw += `Related: ${link} — ${continuation ? 'continues' : 'branches from'} this card.\n`;
    }
    // An exposition goes in Manuscripts, not in whichever card folder is showing.
    const selectedFolder = folders?.includes(destination) && !media && (kind !== 'manuscript' || isExposition(destination)) ? destination : null;
    const draftFolder = related ? parentOf(related.id) : template?.folder ?? selectedFolder;
    if (kind !== 'manuscript') localStorage.setItem('last-card-type', kind); // Settings: "Last used"
    await checkpoint(true);
    setStatus('');
    saved.current = editor.current.load(raw);
    setFocusedPane('primary');
    showCard({ id: null, draftFolder, draftParent: parent, continuation, proposedNumber: draftFields(raw).number,
      title: kind === 'manuscript' ? 'Untitled' : 'Untitled Card', raw, draftKind: kind, draftKey: ++draftSerial.current });
    setPortrait(paper);
    setDirty(false);
    setQuery('');
    if (canvas) await leaveCanvas();
    if (kind === 'manuscript') {
      focusPrimary();
    } else {
      const line = raw.split('\n').findIndex(text => text.startsWith('# ')) + 1;
      focusPrimary(line || undefined, Boolean(template));
    }
    return true;
  }

  function beginDraft(kind, destination = folder, template = null) {
    return perform(async () => await canSwitch() && loadDraft(kind, null, destination, template));
  }

  function leaveExposition() {
    return perform(async () => {
      if (!(await canSwitch())) return false;
      const candidates = [focusedSide, ...openTabs.slice().reverse(),
        sideGroups[0]?.tabs.find(tab => tab.id === sideGroups[0].selected)];
      let previous;
      for (const tab of candidates) {
        const entry = tab && !tab.external && cardsById.get(tab.id);
        if (!entry || entry.manuscript) continue;
        try {
          if (!(await loadCard(entry))) return false;
          previous = entry;
          break;
        } catch (error) {
          if (!/\bENOENT\b/.test(String(error))) throw error;
        }
      }
      if (isExposition(folder ?? '')) leaveWritingSidebar(previous?.id ? parentOf(previous.id) || null : null);
      if (!previous) {
        saveCaret();
        await checkpoint(true);
        saved.current = editor.current.load('');
        showCard(null);
        setDirty(false);
      }
      setWriting(false);
      return true;
    });
  }

  function changeRibbonType(kind, parent = null) {
    const exposition = writing || (manuscriptTabs && !focusedSide);
    if (!vault || busy || (!exposition && kind === ribbonType)) return;
    if (exposition) return leaveExposition();
    if (!ribbonEntry) return !outputEntry && beginDraft(kind);

    return perform(async () => {
      if (!focusedSide && autosave.current.pending) await autosave.current.pending;
      const current = focusedSide ?? activeCard.current;
      const label = kind[0].toUpperCase() + kind.slice(1);
      const timestamp = kind === 'zettel' && !parent ? zettelTimestamp(interfaceSettings.zettelIdStyle) : null;
      if (current.id) {
        // Prepare the source first so the confirmation uses the title and links just saved.
        if (!(await saveFileActionDrafts([current.id]))) return false;
        const result = await relocateFile({ kind: 'changeCardType', id: current.id, cardType: kind, parent, timestamp }, destination =>
          new Promise(resolve => setConversionPrompt({
            title: `Make this a ${label} card?`,
            message: `The card moves to ${destination}. Links to the card are updated.`,
            confirm: 'Move',
            resolve,
          })));
        // The list goes with the card when it was showing the folder the card left.
        const to = result && result.moved?.find(entry => entry.from === current.id)?.to;
        if (to && shownFolder && parentOf(current.id) === shownFolder && parentOf(to) !== shownFolder) chooseFolder(parentOf(to));
        return result;
      }
      const text = editor.current.text();
      const untouched = !needsSave();
      const updated = await invoke('change_draft_type', { kind, text, parent, timestamp });
      showCard({ ...current, draftKind: kind, draftParent: parent, continuation: false,
        raw: untouched ? updated : current.raw, proposedNumber: draftFields(updated).number });
      if (untouched) saved.current = editor.current.load(updated);
      else editor.current.changeMetadata({ from: 0, to: text.length, insert: updated });
      setDirty(Boolean(needsSave()));
      setStatus(`Now a ${label} draft.`);
      await checkpoint();
      const titleLine = untouched ? updated.split('\n').findIndex(line => /^#(?: |$)/.test(line)) + 1 : 0;
      focusPrimary(titleLine || undefined);
      return true;
    });
  }

  function createRelatedZettel(continuation) {
    if (ribbonType !== 'zettel' || busy) return;
    return perform(async () => {
      if (!(await canSwitch())) return false;
      await renaming.current;
      const entry = focusedSide ?? activeCard.current;
      if (!entry?.id) throw new Error('Give the Zettel a title and save it before creating a related card.');
      if (focusedSide && !(await saveFileActionDrafts([entry.id]))) return false;
      const target = focusedSide ? sideEditors.current.get(entry.id)?.view(focusedGroup.id) : editor.current;
      let number = draftFields(target?.text()).number ?? entry.number;
      if (!number && target) {
        const raw = target.text();
        const edit = await invoke('card_metadata_edit', { id: entry.id, text: raw,
          change: { field: 'autoNumber', value: zettelTimestamp(interfaceSettings.zettelIdStyle) } });
        if (!edit || target.text() !== raw) return false;
        target.changeMetadata(edit);
        if (focusedSide ? !(await saveFileActionDrafts([entry.id])) : !(await persistCard(true))) return false;
        number = draftFields(target.text()).number;
      }
      if (!number) throw new Error('The parent needs a Zettel ID.');
      return loadDraft('zettel', { id: entry.id, number, continuation });
    });
  }

  // New Linked Idea from Current…: a new card whose Related cards section links back to the saved current
  // card. From a source (a Research or Bibliography card) it is a numbered Zettel, so an idea never lands
  // among the quotations; from any other card, or to carry on a full one, it keeps the folder and type.
  function newLinkedIdea(numbered = ['research', 'bibliography'].includes(ribbonType)) {
    if (busy) return;
    return perform(async () => {
      let entry = activeCard.current;
      if (!entry?.id || entry.external || entry.manuscript) {
        setStatus('Save this card before creating an idea; the new idea links to the saved card.');
        return false;
      }
      if (!(await canSwitch())) return false;
      await renaming.current;
      entry = activeCard.current;
      const kind = numbered ? 'zettel' : ['research', 'zettel', 'quick', 'bibliography'].includes(entry.kind) ? entry.kind : 'quick';
      const body = `# Idea\n\n\n\n## Related cards\n\n- ${cardLink(entry.id, allCards)} — develops this card.\n`;
      const opened = await loadDraft(kind, null, numbered ? null : parentOf(entry.id), { key: 'linked-idea', markdown: body });
      if (opened) setStatus(`New idea, linked to “${entry.title}”.`);
      return opened;
    });
  }

  function rememberClosed(tab) {
    if (tab.id && !tab.external) closedTabs.current = [...closedTabs.current.filter(id => id !== tab.id), tab.id].slice(-20);
  }

  function showFileHistory() {
    const current = activeCard.current;
    if (current?.id && !current.external) setHistoryFile({ id: current.id, snapshot: editor.current.snapshot() });
  }

  async function restoreFileText(text) {
    const ok = await perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      const current = activeCard.current;
      if (current?.id !== historyFile.id || editor.current.snapshot() !== historyFile.snapshot ||
          current.raw !== await invoke('read_card', { id: current.id })) return false;
      const from = headerOf(editor.current.text()).length;
      editor.current.restoreBody(from, text);
      return persistCard(true);
    });
    if (!ok) throw new Error('Could not save the restored version. Close history and check the current file before retrying.');
  }

  function closeTab(tab) {
    if (activeCard.current?.id !== tab.id) {
      rememberClosed(tab);
      setOpenTabs(previous => previous.filter(open => open.id !== tab.id));
      return;
    }
    const index = editorTabs.findIndex(open => open.id === tab.id);
    const next = editorTabs[index - 1] ?? editorTabs[index + 1];
    return perform(async () => {
      if (!(await canSwitch())) return false;
      const closed = activeCard.current?.id;
      const opened = next?.id ? await loadCard(next) : await loadDraft(manuscriptTabs ? 'manuscript'
        : cardTemplates.find(template => template.key === cardType)?.kind ?? cardType);
      if (opened && closed) rememberClosed(tab);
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
        const converted = Boolean(destination && entry?.manuscript && !cardsById.get(id)?.manuscript);
        const removed = result?.deletedId === id || converted;
        if (detachedEditors.current.get(id) === label && (destination || removed)) {
          detachedEditors.current.delete(id);
          if (destination && !converted) detachedEditors.current.set(destination, label);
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
    const convertedEditors = new Map(moved.flatMap(({ from, to }) => {
      const entry = details.get(to);
      return entry?.manuscript && !cardsById.get(from)?.manuscript &&
        (sideEditors.current.has(from) || detachedEditors.current.has(from)) ? [[from, entry]] : [];
    }));
    const retarget = id => moves.get(id) ?? id;
    const folderPath = path => movedFolder && path != null && (path === movedFolder.from || inFolder(path, movedFolder.from))
      ? movedFolder.to + path.slice(movedFolder.from.length) : path;
    const updateTab = tab => {
      const id = retarget(tab.id);
      const entry = details.get(id);
      return entry ? { ...tab, ...entry } : id !== tab.id ? { ...tab, id } : tab;
    };
    for (const [id, document] of [...sideEditors.current]) {
      if (removed.has(id) || convertedEditors.has(id)) {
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
    setOpenTabs(previous => {
      const tabs = new Map(previous.filter(tab => !removed.has(tab.id)).map(updateTab).map(tab => [tab.id, tab]));
      for (const entry of convertedEditors.values()) if (!tabs.has(entry.id)) tabs.set(entry.id, entry);
      return [...tabs.values()];
    });
    setSideGroups(previous => previous.map(group => {
      let remaining = deletedId == null ? group : withoutTab(group, deletedId);
      for (const id of convertedEditors.keys()) remaining = withoutTab(remaining, id);
      return { ...remaining, selected: retarget(remaining.selected), tabs: remaining.tabs.map(updateTab) };
    }).filter(group => group.tabs.length));
    if (deletedId != null || convertedEditors.size) {
      const remains = tab => !removed.has(tab.id) && !convertedEditors.has(tab.id);
      const group = sideGroups.find(group => group.id === focusedPane);
      if (group && !group.tabs.some(remains)) setFocusedPane('primary');
      if (!sideGroups.some(group => group.tabs.some(remains))) setSidePreview(false);
    }
    setVault(previous => {
      const library = new Map(previous.cards.filter(entry => !moves.has(entry.id) && !removed.has(entry.id)).map(entry => [entry.id, entry]));
      for (const entry of cards) library.set(entry.id, entry);
      const createsExposition = moved.some(entry => isExposition(entry.to)) || movedFolder && isExposition(movedFolder.to);
      const folders = movedFolder ? previous.folders.map(folderPath) : previous.folders;
      return { ...previous, cards: [...library.values()].sort((a, b) => a.id.localeCompare(b.id)),
        folders: createsExposition ? [...new Set([...folders, parentOf(expositionFolder), expositionFolder])] : folders };
    });
    if (moves.size || removed.size) {
      remapLibraryLists(moves, removed);
      if (moves.size) setVisited(previous => ({ ...previous, ids: previous.ids.map(retarget) }));
      const key = lastManuscriptKey(recovery.current.key);
      const remembered = localStorage.getItem(key);
      if (removed.has(remembered) || (moves.has(remembered) && !details.get(retarget(remembered))?.manuscript)) localStorage.removeItem(key);
      else if (moves.has(remembered)) localStorage.setItem(key, retarget(remembered));
    }
    if (movedFolder) {
      setFolder(folderPath);
      const labels = readFolderLabels(vaultKey);
      const entries = Object.entries(labels);
      if (entries.some(([path]) => folderPath(path) !== path)) {
        saveFolderLabels(Object.fromEntries(entries.map(([path, label]) => [folderPath(path), label])));
      }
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

  async function relocateFile(request, confirmDestination, undoing = false) {
    const result = await editLibraryFiles((saveDrafts, savedTexts) =>
      relocateWithDrafts({ invoke, request, saveDrafts, savedTexts, confirmDestination }));
    if (!result) return false;
    setBoardChanges(count => count + 1);
    if (result.moved.some(entry => isExposition(entry.from) || isExposition(entry.to)) ||
      result.folder && (isExposition(result.folder.from) || isExposition(result.folder.to))) setOrderRevision(revision => revision + 1);
    window.dispatchEvent(new Event('notebauer-boards-changed'));
    const summary = relocationSummary(request, result);
    setStatus(summary && undoing ? `Undone: ${summary.message[0].toLowerCase()}${summary.message.slice(1)}` : summary?.message ?? result.boardsWarning ?? 'Updated the library.');
    setStatusUndo(summary?.undo && !undoing ? { message: summary.message, requests: [summary.undo].flat() } : null);
    return result;
  }

  function undoMove() {
    const undo = statusUndo;
    if (!undo || busy) return;
    setStatusUndo(null);
    void perform(async () => {
      for (const request of undo.requests) if (!(await relocateFile(request, undefined, true))) return false;
      return true;
    });
  }

  async function trashLibraryCard(id) {
    // Confirmed in a dialog, so wait for a running action (an iCloud open or save can take a while)
    // instead of dropping the request.
    for (let i = 0; working.current && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 100));
    return perform(async () => {
      const result = await editLibraryFiles(async (saveDrafts, savedTexts) => {
        if (!(await saveDrafts([id]))) return null;
        const expected = savedTexts([id])[id] ?? await invoke('read_card', { id });
        await invoke('trash_card', { id, expected });
        return { deletedId: id };
      });
      if (!result) return false;
      setStatus(`Moved ${isExposition(id) ? 'the manuscript' : 'the card'} “${id.split('/').pop().replace(/\.md$/i, '')}” to the Trash.`);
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
      chooseSort('manual');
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
        if (command === 'review_card') rememberPrint();
        setStatus(command === 'review_card' ? 'Print job completed' : 'PDF exported');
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
      if (count && !result.skipped && !result.cancelled) rememberPrint(true);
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
    nameFromThought();
    if (!needsSave()) return Promise.resolve(true);
    const current = activeCard.current;
    const snapshot = editor.current.snapshot();
    const text = snapshot.toString();
    const request = current.draftKind
      ? invoke('create_card', { kind: current.draftKind, text, folder: current.draftFolder ?? null, parent: current.draftParent ?? null,
        continuation: Boolean(current.continuation), proposedNumber: current.proposedNumber ?? null })
      : invoke('save_card', { id: current.id, expected: current.raw, text });
    job.pending = request.then(result => {
      if (!result) {
        job.failed = snapshot;
        if (manual) setStatus('Enter a title or some text before saving.');
        return false;
      }
      const baseline = result.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      saved.current = baseline === text ? snapshot : Text.of(baseline.split('\n'));
      const header = savedHeaderEdit(text, baseline, editor.current.text());
      if (header) editor.current.changeMetadata(header);
      else if (current.draftKind && baseline !== text) reconcileDraftNumber(text, baseline);
      showCard({ ...result.card, raw: result.text });
      setVault(previous => ({ ...previous, cards: current.draftKind
        ? [...previous.cards.filter(item => item.id !== result.card.id), result.card].sort((a, b) => a.id.localeCompare(b.id))
        : previous.cards.map(item => item.id === current.id ? result.card : item) }));
      setDirty(needsSave());
      setStatus(manual ? 'Saved' : 'Autosaved');
      sideEditors.current.get(result.card.id)?.primaryStatus(manual ? 'Saved' : 'Autosaved');
      void checkpoint();
      if (!result.card.external) renaming.current = followSavedTitle(result.card.id, result.text);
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

  /**
   * Swift's followSavedTitle: after a save, a card whose filename follows its title
   * ("kaster_filename: automatic") is renamed to match; links follow. One rename per card at a
   * time; a title changed meanwhile is followed when it's done.
   */
  async function followSavedTitle(id, text) {
    if (!titleFollowingName(id, text)) return;
    const inFlight = followingTitles.current;
    if (inFlight.has(id)) { inFlight.set(id, true); return; }
    inFlight.set(id, false);
    let target = id;
    try {
      const result = await relocateFile({ kind: 'followTitle', id });
      target = result?.moved?.find(entry => entry.from === id)?.to ?? id;
      if (target !== id) setStatus(`Saved ${target.split('/').pop()}.`);
    } catch (error) {
      setStatus(`Card saved. Couldn't rename its file: ${String(error).replace(/^Error: /, '')}`);
      return;
    } finally {
      const again = inFlight.get(id);
      inFlight.delete(id);
      if (again) void invoke('read_card', { id: target }).then(latest => followSavedTitle(target, latest), () => {});
    }
  }

  function reconcileDraftNumber(before, after) {
    const header = text => /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0] ?? '';
    const priorHeader = header(before);
    const original = /^card_id:[^\n]*/m.exec(priorHeader);
    const nextHeader = header(after);
    const updated = /^card_id:[^\n]*/m.exec(nextHeader);
    if (!updated) return;
    if (!priorHeader) {
      if (!header(editor.current.text())) editor.current.changeMetadata({ from: 0, to: 0, insert: nextHeader });
      return;
    }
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
      return (await didEdit?.()) !== false;
    });
  }

  function changeCardMetadata(field, value) {
    return editFocusedCard(text => invoke('card_metadata_edit', { id: outputEntry?.id ?? null, text, change: { field, value } }),
      () => focusedSide ? sideEditors.current.get(focusedSide.id)?.save(true)
        : activeCard.current?.id ? persistCard(true) : true);
  }

  // ---- Flashcards: any card can become one ----
  function focusedEditor() {
    return focusedSide ? sideEditors.current.get(focusedSide.id)?.view(focusedGroup.id) : editor.current;
  }
  /** A flashcard from the card being written: the chosen passage, or the whole card with its title as the question to reword. */
  function cardFlashcard() {
    const target = focusedEditor(), entry = outputEntry;
    if (!target || !entry || !canMakeFlashcards()) return false;
    const now = () => focusedSide ? entry : activeCard.current;
    if (target.flashcard?.(view => !view.state.selection.main.empty && flashcardFromEditor(view, 'basic', now))) return true;
    const text = target.snapshot().toString().replace(/^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
    const bounds = document.activeElement?.closest?.('.cm-editor')?.getBoundingClientRect();
    return newFlashcard({ type: 'basic', front: entry.title ?? '', back: text.replace(/^\s*# [^\n]*\n?/, '').replace(/^\[\^[^\]]+\]:.*$/gm, '').trim(), place: entry.id, label: entry.title,
      source: () => { const card = now(); return card?.id && !card.external ? { card: card.id, title: card.title ?? '' } : null; },
      anchor: bounds ? { left: bounds.left, right: bounds.right, top: bounds.top + 40, bottom: bounds.top + 60 } : null, returnTo: () => target.focus?.() });
  }
  // The flashcards made from the card on show, for the quiet count beside the Flashcard button.
  const flashcardCount = useMemo(() => vault?.cards.filter(entry => entry.flashcard).length ?? 0, [vault?.cards]);
  const [cardFlashcards, setCardFlashcards] = useState({ id: null, list: [] });
  useEffect(() => {
    const id = outputEntry?.id;
    if (!id || outputEntry.external || !flashcardCount) { setCardFlashcards({ id: null, list: [] }); return undefined; }
    let current = true;
    invoke('card_links', { vaultKey: recovery.current.key, id }).then(({ incoming }) => {
      if (current) setCardFlashcards({ id, list: incoming.map(([source]) => source).filter(source => cardsById.get(source)?.flashcard) });
    }, () => {});
    return () => { current = false; };
  }, [outputEntry?.id, flashcardCount]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Questions already written in this card (tables, Q: and A: lines, {{hide:answer}}) as flashcards of their own. */
  function flashcardsFromCard() {
    const target = focusedEditor(), entry = outputEntry;
    if (!target || !entry) return;
    const text = target.snapshot().toString().replace(/^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '');
    const tables = text.split(/\n{2,}/).map(block => parseTable(block.trim())).filter(table => table?.rows.length && table.header.length > 1);
    const notes = notesFromCard(text, tables);
    if (!notes.length) { setStatus('No questions found. Use a table (question, answer), lines starting Q: and A:, or {{hide:answer}} blanks.'); return; }
    setCardOffer({ name: entry.title, title: `Flashcards from “${entry.title}”`, notes, deck: entry.id && parentOf(entry.id) || 'Flashcards' });
    void setFlashcardsOpen(true);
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

  function showWorkspaceMenu(event, items, trigger = event.currentTarget) {
    if (busy) return;
    event.preventDefault();
    const bounds = trigger.getBoundingClientRect();
    setBesideMenu({ items: items.map(item => Array.isArray(item) ? { label: item[0], run: item[1] } : item), trigger,
      x: event.clientX || bounds.left, y: event.clientY || bounds.bottom,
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
    openFromLibrary: (entry, keepFocus) => openCard(entry, undefined, keepFocus),
    focusLibraryEditor: () => {
      if (focusedSide) sideEditors.current.get(focusedSide.id)?.view(focusedGroup.id)?.focus();
      else editor.current.focus();
    },
    printBatch,
    rememberCardPrint: () => rememberPrint(true),
    showReaderCard,
    linkCandidates: () => links.current.candidates(),
    linkTitle: target => links.current.title(target),
    followLink: (...args) => links.current.follow(...args),
    passageActions,
    canMakeCard: () => Boolean(activeCard.current && !activeCard.current.external && !activeCard.current.manuscript),
    cardFromPassage,
    cardFromChunk,
    selectionZotero(id, groupId) {
      if (busy) return;
      const group = sideGroups.find(group => group.id === groupId);
      const entry = id ? group?.tabs.find(tab => tab.id === id) : activeCard.current;
      if (!entry || entry.external) return;
      setCitationRequest(citationTarget(id ? entry : null, group));
    },
    passageContext(event, selection, trigger, clipboard, spelling = []) {
      if (selection.picture) {
        if (busy || !canMakeFlashcards()) return false;
        const location = /[\s()]/.test(selection.picture) ? `<${selection.picture}>` : selection.picture;
        showWorkspaceMenu(event, [['Flashcard…', () => pictureFromCard(`![](${location})`, () => activeCard.current, () => editor.current?.focus?.())]], trigger);
        return true;
      }
      const items = passageActions(selection);
      if (spelling.length && !selection.text) { showWorkspaceMenu(event, spelling, trigger); return !busy; }
      if (busy || (!spelling.length && !items.length && !activeCard.current?.id)) return false;
      showWorkspaceMenu(event, [
        ...(spelling.length ? [...spelling, '-'] : []),
        ...clipboard.map(([label, run]) => [label, () => run().catch(error => setStatus(String(error)))]),
        ...(!manuscriptOpen && activeCard.current && !activeCard.current.external && selection.text.trim()
          ? [['New Card from Selection', () => editor.current.flashcard(view => cardFromPassage(view))]] : []),
        ...(canMakeFlashcards() ? [['Flashcard…', 'basic'], ['Cloze…', 'cloze']].map(([label, type]) => [label, () => editor.current.flashcard(view =>
          flashcardFromEditor(view, type, () => activeCard.current) || view.state.selection.main.empty || editor.current.format('cloze'))]) : []),
        ...(activeCard.current?.id && !activeCard.current.external
          ? [['Copy Passage Link', () => copyPassageLink(selection)]] : []),
        ...items.slice(0, 3).map(item => [item.title, item.run]),
      ], trigger);
      return true;
    },
    followTitle: (id, text) => void followSavedTitle(id, text),
    sideSaved: (entry, text) => {
      setVault(previous => previous && ({
        ...previous,
        cards: previous.cards.map(card => card.id === entry.id ? entry : card),
      }));
      if (text != null && !entry.external) void followSavedTitle(entry.id, text);
    },
    sideRefreshed: (id, raw) => setSidePortrait(id, initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait')),
    returnReader: source => {
      readerPages.current.set(source.id, source.page);
      setReaderExpanded(false);
      setReading({ ...source, key: ++readerSerial.current });
    },
    reopenVault: () => perform(async () => loadVault(await invoke('reopen_vault'))),
    returnDetachedEditor,
    prepareClose: () => perform(async () => {
      saveCaret();
      if (!(await canLeaveWorkspace())) return false;
      if (!(await canSwitch()) || !(await flushBeside())) return false;
      await checkpoint(true);
      return true;
    }),
  };

  const manuscriptTabs = Boolean(card?.manuscript || card?.draftKind === 'manuscript');
  const cardsById = useMemo(() => new Map(vault?.cards.map(entry => [entry.id, entry])), [vault?.cards]);
  const allCards = vault?.cards ?? [];
  const notesById = useMemo(() => new Map([...cardsById].filter(([, entry]) => !entry.flashcard)), [cardsById]);
  const manuscripts = useMemo(() => (vault?.cards ?? []).filter(entry => entry.manuscript), [vault?.cards]);
  const researchCards = useMemo(() => (vault?.cards ?? []).filter(entry => !entry.manuscript), [vault?.cards]);
  const editorTabs = openTabs
    .filter(tab => tab.external || card?.id === tab.id || cardsById.has(tab.id))
    .map(tab => tab.id === card?.id ? tab : cardsById.get(tab.id) ?? tab)
    .filter(tab => Boolean(tab.manuscript) === manuscriptTabs);
  if (card && !card.id) editorTabs.push(card);

  // Decks are folders too, but they belong to Flashcards: here only the folders with notes are listed.
  const [deckFolders, setDeckFolders] = useState(null);
  const folders = useMemo(() => vault?.folders && withoutAttachments(noteFolders(vault.folders, vault.cards, deckFolders ?? {}), vault.cards), [vault?.folders, vault?.cards, deckFolders]);
  useEffect(() => {
    if (!vault) { setDeckFolders(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => invoke('deck_folders', { vaultKey: recovery.current.key }).then(found => { if (live) setDeckFolders(found); }, () => {}), 150);
    return () => { live = false; clearTimeout(timer); };
  }, [vault?.session, vault?.folders, mediaRevision, flashcardsOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // The source library: cards in the Bibliography folder, A–Z.
  const librarySources = useMemo(() => allCards.filter(card => card.kind === 'bibliography' && !card.manuscript)
    .map(card => ({ id: card.id, title: card.title })).sort((a, b) => a.title.localeCompare(b.title)), [allCards]);
  const expositionFolder = folders?.find(path => path.toLowerCase() === 'manuscripts') ?? 'Manuscripts';
  const expositionCardsFolder = folders?.find(path => path.toLowerCase() === 'exposition') ?? 'Exposition';
  const shownManuscriptFolder = !media && !searching && !searchQuery && isExposition(folder) ? folder : null;
  const manuscriptList = Boolean(shownManuscriptFolder) || writing;
  const manuscriptOpen = Boolean(card?.manuscript || card?.draftKind === 'manuscript');
  const readerShown = Boolean(reading) && !(manuscriptOpen && bookAside && !readerExpanded);
  const locationEntry = (readerShown ? reading : null) ?? focusedSide ?? card;
  const locationPath = locationEntry?.external ? null : locationEntry?.id
    ? parentOf(locationEntry.id) : locationEntry?.draftFolder ?? folder;
  const crumbs = locationPath?.split('/').filter(Boolean) ?? [];
  function visitFolder(path) {
    setLibraryVisible(true);
    setCardListVisible(true);
    setReaderExpanded(false);
    if (/^Attachments(\/|$)/i.test(path ?? '') && !folders?.includes(path)) { chrome.current.leaveSearch(); setMedia(true); return; }
    chooseFolder(path);
  }
  const shownFolder = !media && !writing && !searchQuery && !isExposition(folder) && folders?.includes(folder) ? folder : null;
  const inSources = !manuscriptList && shownFolder?.toLowerCase() === SOURCE_FOLDER.toLowerCase(); // there, New makes a source
  const chooseFolder = useCallback(path => {
    setFolder(path);
    setEntireVault(false);
    setSmartList(null);
    setSearching(false);
    setSearchResults(null);
    setQuery('');
    setMedia(false);
    setWriting(false);
  }, []);
  function revealInLibrary(entry) {
    if (entry.flashcard) { void setFlashcardsOpen(true); return; }
    if (flashcardsOpen) void setFlashcardsOpen(false);
    setLibraryVisible(true);
    setCardListVisible(true);
    setFocusWriting(false);
    setReaderExpanded(false);
    localStorage.setItem('library-visible', 'true');
    chooseFolder(parentOf(entry.id) || null);
    // The list may not have drawn the row yet (long lists are drawn a page at a time); it reveals it when it can.
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('notebauer-reveal-card', { detail: { id: entry.id } })));
  }
  const manuscriptParent = shownManuscriptFolder && shownManuscriptFolder !== expositionFolder
    ? parentOf(shownManuscriptFolder) : null;
  const openParentManuscriptFolder = useCallback(() => {
    if (!manuscriptParent || busy || document.querySelector('dialog[open], [role="menu"]')) return false;
    manuscriptResults.current?.focus({ preventScroll: true });
    chooseFolder(manuscriptParent);
    return true;
  }, [busy, manuscriptParent, chooseFolder]);
  useManuscriptSwipe(manuscriptResults,
    Boolean(manuscriptParent && libraryVisible && cardListVisible && !focusWriting && !readerExpanded && !busy),
    interfaceSettings.zoom, openParentManuscriptFolder);

  // ⌘↑ (Ctrl+↑ elsewhere) in a library folder goes to the enclosing folder, then to Unfiled, as in Finder.
  function browseParentLibraryFolder(event) {
    if (!shownFolder || busy || event.target.closest?.('dialog, [role="menu"], input, textarea, [contenteditable="true"]')) return;
    const mac = /Mac/i.test(navigator.platform);
    const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (event.key !== 'ArrowUp' || !modifier || event.shiftKey || event.altKey || event.repeat) return;
    event.preventDefault();
    chooseFolder(parentOf(shownFolder) || null);
  }
  function browseParentManuscriptFolder(event) {
    if (event.target.closest?.('dialog, [role="menu"], input, textarea, [contenteditable="true"]')) return;
    if (manuscriptParentShortcut(event, shownManuscriptFolder, expositionFolder, /Mac/i.test(navigator.platform)) &&
        openParentManuscriptFolder()) event.preventDefault();
  }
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
  // Quote a Card: for the exposition being written, at its cursor.
  const quoteCard = vault && manuscriptOpen && !busy && !source && !quickOpen ? () => {
    const writing = editor.current.text();
    setFocusedPane('primary');
    setQuickOpen({ quote: true, writing, near: writingNear(writing, editor.current.selectionRange().from) });
  } : null;
  chrome.current = {
    cardFlashcard, quoteCard,
    async reopenTab() {
      while (closedTabs.current.length) {
        const id = closedTabs.current.pop();
        const entry = cardsById.get(id);
        if (!entry || openTabs.some(tab => tab.id === id)) continue;
        if (!await openCard(entry)) closedTabs.current.push(id);
        return;
      }
      setStatus('No recently closed tabs.');
    },
    citeZotero: showZoteroPicker,
    sameBook,
    newCard,
    openNewSource,
    researchTools: {
      openNewSource: () => chrome.current.openNewSource?.(),
      ...(researcherOn && { items: librarySources,
        choose: (item, from, to) => setAuthorTool({ kind: 'Cite Source', item, from, to, target: citationTarget() }) }),
    },
    openReference,
    webLink: insertWebLink,
    navigateZettel: navigateZettelTree,
    openMaps,
    toggleCardList() {
      if (!libraryVisible) { setLibraryVisible(true); localStorage.setItem('library-visible', 'true'); }
      setCardListVisible(!libraryVisible || !cardListVisible);
    },
    tryRelatedZettel(continuation) {
      if (ribbonType !== 'zettel') return false;
      void createRelatedZettel(continuation);
      return true;
    },
    toggleWritingFocus() {
      if (!manuscriptTabs) return false;
      updateWritingFocus(!focusWriting);
      return true;
    },
    exitWritingFocus() {
      if (!focusWriting) return false;
      updateWritingFocus(false);
      return true;
    },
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
    toggleLibrary() {
      const show = !libraryVisible;
      localStorage.setItem('library-visible', String(show));
      setLibraryVisible(show);
      setCardListVisible(show);
    },
    // Leaving card search (Media, Exposition): end it and clear the query, so it can't carry over.
    leaveSearch() {
      setSearching(LEAVE_SEARCH.searching);
      setQuery(LEAVE_SEARCH.query);
      setSearchResults(null);
    },
    search() {
      if (flashcardsOpen) void setFlashcardsOpen(false); // the decks have the side pane; its search is for notes
      setMedia(false);
      setWriting(false);
      setReaderExpanded(false);
      if (!searching) setEntireVault(false);
      setSearching(true);
      if (searchField.current && !readerExpanded && libraryVisible) searchField.current.focus();
      else focusSearchOnMount.current = true;
      if (!cardListVisible) setCardListVisible(true);
      if (!libraryVisible) {
        localStorage.setItem('library-visible', 'true');
        setLibraryVisible(true);
      }
    },
  };
  useEffect(() => {
    if (!busy && folder && folder !== expositionFolder && folders && !folders.includes(folder)) setFolder(null);
  }, [busy, folder, folders, expositionFolder]);

  const matches = searchQuery ? searchResults?.ids : null;
  const bestFirst = Boolean(matches && searchResults.ranked); // words were searched for; filters alone keep the chosen sort
  const searchFolder = !entireVault && folder && !media ? folder : null;
  const filtered = useMemo(() => vault?.cards.filter(entry => {
    if (entry.flashcard) return false; // found in Flashcards ▸ Browse
    if (searchQuery) return matches?.has(entry.id) && (!searchFolder || entry.id.startsWith(searchFolder + '/'));
    if (shownFolder) return parentOf(entry.id) === shownFolder;
    if (shownManuscriptFolder) return parentOf(entry.id) === shownManuscriptFolder;
    return entry.manuscript === manuscriptList;
  }) ?? [], [vault, manuscriptList, shownManuscriptFolder, shownFolder, matches, searchFolder, searchQuery]);
  const vaultKey = vault ? recovery.current.key ?? vault.name : '';
  useEffect(() => {
    if (!vaultKey || busy) return;
    const tabs = openTabs.filter(tab => !tab.external).map(tab => tab.id);
    const reader = reading && !reading.zotero ? reading.id : null;
    try {
      localStorage.setItem('workspace:' + vaultKey, JSON.stringify({ tabs, folder, reader, expanded: readerExpanded,
        place: flashcardsOpen ? 'flashcards' : card?.manuscript || card?.draftKind === 'manuscript' ? 'exposition' : 'cards' }));
    } catch { setStatus('Could not remember this workspace.'); }
  }, [busy, vaultKey, openTabs, folder, reading, readerExpanded, flashcardsOpen, card]);
  const folderSortKey = shownFolder && 'folder-sort:' + JSON.stringify([vaultKey, shownFolder]);
  const [sortChoice, setSortChoice] = useState(null);
  const librarySort = useMemo(() => {
    if (!folderSortKey) return defaultSort;
    if (sortChoice?.key === folderSortKey) return sortChoice.value;
    return validSort(localStorage.getItem(folderSortKey) ?? defaultSort);
  }, [defaultSort, folderSortKey, sortChoice]);
  function chooseSort(value) {
    if (folderSortKey) setSortChoice({ key: folderSortKey, value });
    else setDefaultSort(value);
    localStorage.setItem(folderSortKey || 'library-sort', value);
  }

  const shownOrder = useManuscriptOrder(vaultKey, shownManuscriptFolder, orderRevision, setStatus);
  const manuscriptSubfolders = useMemo(() => shownManuscriptFolder
    ? arrangeManuscripts(folders.filter(path => parentOf(path) === shownManuscriptFolder), shownOrder?.order) : [],
  [shownManuscriptFolder, folders, shownOrder]);
  const [firstChapter, setFirstChapter] = useState(null);
  useEffect(() => {
    if (!firstChapter || !folders?.includes(firstChapter) || busy) return;
    setFirstChapter(null);
    newCard(true, firstChapter);
  }, [firstChapter, folders, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every folder directly inside the writing folder is a manuscript (its files are the chapters). There is no
  // separate "use as manuscript" switch any more (Wilbur, 18 Dec: "simplify simplify simplify").
  const books = useMemo(() => new Set((folders ?? []).filter(path => parentOf(path) === expositionFolder)), [folders, expositionFolder]);
  const folderLabels = useMemo(() => folderLabelState.key === vaultKey ? folderLabelState.labels : readFolderLabels(vaultKey),
    [folderLabelState, vaultKey]);
  const shownSmart = vault && !media && !writing && !searchQuery ? smartList ?? (shownFolder || manuscriptList ? null : 'all') : null;
  const { recents, favorites, toggleFavorite, remapLibraryLists } = useLibraryLists(vaultKey,
    outputEntry?.id && !outputEntry.manuscript && !outputEntry.external ? outputEntry.id : null);
  const boards = useBoardStacks(vault && recovery.current.key, boardChanges);
  useEffect(() => {
    if (groupAssignment && groupDialog.current && !groupDialog.current.open) groupDialog.current.showModal();
  }, [groupAssignment]);
  useEffect(() => {
    if (labelRequest && labelDialog.current && !labelDialog.current.open) labelDialog.current.showModal();
  }, [labelRequest]);
  const smartInfo = smartListInfo(shownSmart, boards);
  // The Inbox needs to know which cards are linked; the index answers after the library changes.
  const [connected, setConnected] = useState(() => new Set());
  useEffect(() => {
    if (!interfaceSettings.inbox || !vault) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      invoke('connected_cards', { vaultKey }).then(ids => { if (current) setConnected(new Set(ids)); }).catch(() => {});
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [interfaceSettings.inbox, vault?.cards, vault?.session]); // eslint-disable-line react-hooks/exhaustive-deps
  const libraryLists = useMemo(() => ({ recents, favorites, lastPrint, boards, connected }), [recents, favorites, lastPrint, boards, connected]);
  const counts = useMemo(() => smartCounts(vault?.cards ?? [], libraryLists), [vault?.cards, libraryLists]);
  const listed = useMemo(() => {
    if (bestFirst) return [...filtered].sort((a, b) => matches.get(a.id) - matches.get(b.id));
    if (shownSmart) {
      const { entries, sorted } = smartListCards(shownSmart, vault?.cards ?? [], libraryLists);
      return sorted ? sortCards(entries, librarySort) : entries;
    }
    if (manuscriptList) {
      const byId = new Map(filtered.map(entry => [entry.id, entry]));
      return arrangeManuscripts([...byId.keys()], shownOrder?.order).map(id => byId.get(id));
    }
    return sortCards(filtered, librarySort);
  }, [shownSmart, vault?.cards, libraryLists, manuscriptList, filtered, librarySort, shownOrder, bestFirst, matches]);
  const libraryDraft = card && !card.id && !media && (card.draftKind === 'manuscript') === manuscriptList &&
    (!shownManuscriptFolder || (card.draftFolder ?? expositionFolder) === shownManuscriptFolder) ? card : null;
  const search = searchView({ media, writing, searching, query });
  // Layout: the Exposition outline of the manuscript in the main editor (Swift's ExpositionOutline).
  // Where you were in the card library before Exposition took over the sidebar; Cards brings you back there.
  const libraryPlace = useRef(null);
  function enterWritingSidebar() {
    if (!isExposition(folder ?? '')) libraryPlace.current = { folder, smartList };
    chooseFolder(expositionFolder);
  }
  function leaveWritingSidebar(fallback) {
    const place = libraryPlace.current;
    libraryPlace.current = null;
    chooseFolder(place ? place.folder : fallback);
    if (place?.smartList) setSmartList(place.smartList);
  }
  // The sidebar follows the open file: writing shows your writing, a card shows the card library. This only acts when
  // the kind of open file changes, so choosing a folder by hand is never undone.
  const shownKind = card ? (manuscriptOpen ? 'writing' : card.external ? null : 'card') : null;
  const lastShownKind = useRef(shownKind);
  useEffect(() => {
    const previous = lastShownKind.current;
    lastShownKind.current = shownKind;
    if (!shownKind || shownKind === previous || !vault || media) return;
    if (shownKind === 'writing' && !isExposition(folder ?? '') && !searchQuery) enterWritingSidebar();
    if (shownKind === 'card' && (isExposition(folder ?? '') || writing)) leaveWritingSidebar(card?.id ? parentOf(card.id) || null : card?.draftFolder ?? null);
  }, [shownKind]); // eslint-disable-line react-hooks/exhaustive-deps
  const watchCardSize = interfaceSettings.cardOverflow !== 'off' && !manuscriptOpen && !focusedSide && Boolean(card) && !card.external;
  const cardOverflowing = watchCardSize && cardPages > 1;
  const overflowNote = <div className="card-overflow-note" role="status" title="The text runs past one printed card">{cardPages} cards</div>;
  useLayoutEffect(() => { editor.current.setGrowthBlocked(cardOverflowing && interfaceSettings.cardOverflow === 'stop'); },
    [cardOverflowing, interfaceSettings.cardOverflow]);
  const outline = useMemo(() => manuscriptOpen && editor.current ? manuscriptOutline(editor.current.text()) : [],
    [manuscriptOpen, card, manuscriptRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  const manuscriptPath = card?.manuscript && !card.external && cardsById.has(card.id) ? card.id : null;
  // Writing goals: section and manuscript counts, re-read after a pause in typing (not on every keystroke),
  // and today's words across manuscripts (a per-vault baseline taken the first time each is seen today).
  const [writingStats, setWritingStats] = useState(null);
  useEffect(() => {
    if (!manuscriptOpen || !editor.current) { setWritingStats(null); return undefined; }
    const timer = setTimeout(() => {
      const text = editor.current.text();
      const words = manuscriptWords(text);
      let today = null;
      const key = recovery.current.key;
      if (manuscriptPath && key) {
        const day = new Date().toLocaleDateString('en-CA');
        let stored = null;
        try { stored = JSON.parse(localStorage.getItem(`words-today:${key}`) ?? 'null'); } catch { /* start over */ }
        const tracked = trackToday(stored, day, manuscriptPath, words);
        localStorage.setItem(`words-today:${key}`, JSON.stringify(tracked.store));
        today = tracked.today;
      }
      setWritingStats({ counts: sectionWordCounts(text, outline), goals: readGoals(text), today, words, text });
    }, writingStats ? 400 : 0);
    return () => clearTimeout(timer);
  }, [outline, manuscriptOpen, manuscriptPath]); // eslint-disable-line react-hooks/exhaustive-deps
  const [goalRequest, setGoalRequest] = useState(null);
  const dailyGoalKey = () => `daily-word-goal:${recovery.current.key}`;
  function changeGoals(change) {
    const before = editor.current.text();
    const after = change(before);
    if (after !== before) editor.current.changeMetadata(goalEdit(before, after));
  }
  function setSectionGoal(section) {
    const goal = writingStats?.goals.sections[section.title] ?? null;
    setGoalRequest({ title: 'Section Word Goal', message: `“${section.title}”, its subsections included.`,
      fields: [{ label: 'Words', value: goal }],
      save: ([value]) => changeGoals(text => withSectionGoal(text, section.title, value)) });
  }
  function setManuscriptGoals() {
    setGoalRequest({ title: 'Writing Goals', message: 'The exposition goal is saved in the exposition; the daily target counts words added today across all expositions on this computer.',
      fields: [{ label: 'Exposition word goal', value: writingStats?.goals.manuscript }, { label: 'Daily target', value: Number(localStorage.getItem(dailyGoalKey())) || null }],
      save: ([manuscript, daily]) => {
        changeGoals(text => withManuscriptGoal(text, manuscript));
        if (daily > 0) localStorage.setItem(dailyGoalKey(), String(daily)); else localStorage.removeItem(dailyGoalKey());
        setWritingStats(stats => stats && { ...stats });
      } });
  }
  const canEditStacks = Boolean(manuscriptPath || card?.draftKind === 'manuscript');
  const vaultSession = vault?.session;

  async function updateSavedManuscript(manuscript, isCurrent, change, { createEmpty = false } = {}) {
    const updated = await updateManuscriptResearch({ vaultKey: recovery.current.key, manuscript, cards: researchCards,
      isCurrent, change, createEmpty });
    return updated && { ...updated, session: vaultSession, path: manuscript.id };
  }

  async function syncSavedManuscript(manuscript, change) {
    const isCurrent = () => watching.current.session === vaultSession && activeCard.current === manuscript;
    try {
      const stacks = await updateSavedManuscript(manuscript, isCurrent, change);
      if (isCurrent()) setManuscriptStacks(stacks);
      return Boolean(stacks);
    } catch (error) {
      if (isCurrent()) setStatus(`Couldn't update this exposition's stacks: ${error}`);
      return false;
    }
  }

  async function loadDesk() {
    const vaultKey = recovery.current.key;
    const entry = activeCard.current;
    if (!entry?.id || !entry.manuscript) throw new Error('Save the exposition first.');
    const folder = bookFor(entry.id);
    const { boards } = await invoke('read_boards', { vaultKey });
    const titleOf = id => cardsById.get(id)?.title ?? entryName(id).replace(/\.md$/i, '');
    const { project, notes } = await researchProject({
      title: folder ? entryName(folder) : (cardsById.get(entry.id)?.title ?? entry.title), inBook: Boolean(folder), titleOf, boards,
      members: folder ? (await chapterOrder(vaultKey, folder, manuscripts)).ids : [entry.id],
      sources: librarySources.map(source => source.id), cards: vault?.cards ?? [],
      texts: ids => invoke('read_research_texts', { vaultKey, ids }),
      live: id => (id === entry.id && !focusedSide ? getOutputText() : null),
    });
    return { overview: await researcher('deskOverview', project), notes };
  }

  function openMaps() {
    if (vault) setMapOpen(true);
  }

  function makeResearchBoard(groups, folderName) {
    const manuscript = activeCard.current;
    if (!vault || (!folderName && !manuscript?.manuscript)) return;
    return perform(async () => {
      const vaultKey = recovery.current.key;
      const board = await saveResearchBoard(vaultKey, folderName ? { title: folderName } : manuscript, groups);
      if (!board) return;
      window.dispatchEvent(new Event('notebauer-boards-changed'));
      setStatus(`Made “${board.name}” with ${board.pins.length} ${board.pins.length === 1 ? 'card' : 'cards'}.`);
      chooseMap(board.id);
      setMapOpen(true);
    });
  }

  async function sendMapResearch(cards, destination, selected) {
    const result = await perform(async () => {
      const isCurrent = () => watching.current.session === vaultSession;
      if (activeCard.current?.id === destination.id) {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !(await persistCard(true))) throw new Error('Save the exposition before adding research.');
      }
      const raw = await invoke('read_card', { id: destination.id });
      const section = resolveManuscriptSection(manuscriptSections(raw), selected);
      if (!section) throw new Error('The section changed. Choose the exposition and section again.');
      let added = 0;
      const updated = await updateSavedManuscript({ ...destination, raw }, isCurrent, synced => {
        const destinationPile = synced.piles[section.key];
        const attached = attachCards(synced.boards, synced.boardId, destinationPile, cards);
        added = attached.added;
        return attached.boards;
      });
      if (!updated) return false;
      if (activeCard.current?.id === destination.id) setManuscriptStacks(updated);
      return added
        ? `${added} ${added === 1 ? 'card' : 'cards'} added to “${section.title}” in ${destination.title}.`
        : `Those cards are already in “${section.title}”.`;
    }, error => { throw error; });
    if (!result) throw new Error('The vault changed or is busy. Try again.');
    return result;
  }
  useEffect(() => {
    if (!manuscriptPath) { setManuscriptStacks(null); return undefined; }
    const timer = setTimeout(() => { void syncSavedManuscript(card); }, 200);
    return () => clearTimeout(timer);
  }, [manuscriptPath, card?.raw, card?.title, vaultSession, boards, researchCards]); // eslint-disable-line react-hooks/exhaustive-deps

  function updateManuscriptStack(key, change, onSaved) {
    if (!canEditStacks) return;
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && (autosave.current.copying || !(await persistCard()))) return;
      const manuscript = activeCard.current;
      if (!manuscript?.manuscript || manuscript.external || (manuscriptPath && manuscript.id !== manuscriptPath)) return;
      const saved = await syncSavedManuscript(manuscript, synced => {
        if (!Object.hasOwn(synced.piles, key)) throw new Error('The section has changed. Select it in Research and try again.');
        const pile = synced.piles[key];
        return change(synced, pile);
      });
      if (saved) onSaved?.();
    });
  }
  // Layout: files dropped in from Finder (Swift's importDroppedFiles). The native shim
  // (file_drop_macos.m) sends the paths and the drop point in CSS pixels; the element under it picks
  // the folder (a folder row, the Folders heading, the editor's card folder, or the folder shown).
  // On the editor they are also linked.
  chrome.current.cardAt = element => {
    const beside = sideCardAt(element);
    if (beside) return beside;
    const preview = element?.closest?.('.print-preview');
    if (preview && focusedSide) {
      const view = sideEditors.current.get(focusedSide.id)?.view(focusedGroup?.id);
      return view ? { id: focusedSide.id, external: Boolean(focusedSide.external), editor: view, end: true, current: () => true } : null;
    }
    const open = activeCard.current;
    if (!open || !(preview || element?.closest?.('#live-editor'))) return null;
    const place = cardPlace(open);
    // A new card may be saved, and so get its name, meanwhile: it is still the same card.
    return { id: place, external: Boolean(open.external), editor: editor.current, end: Boolean(preview),
      current: () => activeCard.current === open || cardPlace(activeCard.current) === place || Boolean(open.draftKind && !activeCard.current?.draftKey && parentOf(cardPlace(activeCard.current)) === parentOf(place)) };
  };
  chrome.current.dropFiles = async (paths, x, y, folderPath) => {
    if (!vault || busy || !paths.length) return;
    const element = document.elementFromPoint(x, y);
    const rowPath = folderPath ?? element?.closest?.('.library-folders [data-path]')?.dataset.path;
    const target = chrome.current.cardAt(element);
    const inEditor = Boolean(target) && !target.external;
    const cardFolder = inEditor ? parentOf(target.id) : card?.id && !card.external ? parentOf(card.id) : null;
    const folder = rowPath && !rowPath.startsWith(':') ? rowPath
      : element?.closest?.('.library-section-heading') ? ''
      : inEditor ? cardFolder ?? shownFolder ?? '' : shownFolder ?? cardFolder ?? '';
    try {
      const row = rowPath === ':exposition' ? expositionFolder : rowPath;
      const pdfFolder = row ?? (element?.closest('.library-results') ? shownFolder ?? shownManuscriptFolder : null);
      const session = watching.current.session;
      const result = await invoke('import_dropped', { paths, folder, pdfFolder: folders?.includes(pdfFolder) ? pdfFolder : undefined });
      if (session !== watching.current.session) return;
      if (inEditor && !target.current()) {
        if (result.imported.length) void refreshNotes();
        setStatus([result.message, inEditor && 'Document changed. No links inserted.'].filter(Boolean).join(' '));
        return;
      }
      const links = inEditor ? dropLinks(result, target.id) : [];
      if (links.length) {
        insertLinks(target.editor, links, target.end ? null : target.editor.positionAt(x, y));
      }
      setStatus(result.message || (links.length ? (links.length === 1 ? 'Link inserted.' : `${links.length} links inserted.`) : 'Nothing to move in.'));
      // A moved note keeps its old date, so it can sit far down a list sorted by date: open it.
      const note = !links.length && result.imported.find(item => item.kind === 'note' && /\.md$/i.test(item.to));
      if (note) pendingImport.current = note.to;
      if (result.imported.length) void refreshNotes();
    } catch (error) {
      setStatus(`Could not move the files in: ${error}`);
    }
  };
  useEffect(() => {
    const act = event => {
      if (event.detail === 'action:link-card' && outputEntry) findEditor()?.startLink?.();
      if (event.detail === 'action:linked-idea') void newLinkedIdea();
      if (event.detail === 'action:new-source') chrome.current.openNewSource?.();
      if (event.detail === 'action:source-library') chrome.current.openReference?.('bibliography');
      if (event.detail === 'action:diagram') editDiagram();
      if (event.detail === 'action:quote-card') chrome.current.quoteCard?.();
      if (event.detail === 'action:new-manuscript' && vault && !busy && expositionFolder) libraryActions.newManuscriptIn(folder ?? expositionFolder);
      if (event.detail === 'action:choose-vault' && !busy) chooseVault();
      if (event.detail === 'action:reveal-vault' && vault) libraryActions.reveal('');
      if (event.detail === 'action:copy-deep-link') copyDeepLink(outputEntry);
      if (event.detail === 'action:reveal-card' && vault && outputEntry?.id && cardsById.has(outputEntry.id)) revealLibraryItem(outputEntry.id);
      // Swift's Open PDF or EPUB in Reader…: choose one (from Attachments, or copied in) and read it.
      if (event.detail === 'action:read-pdf' && vault && !busy) {
        invoke('reader_import', { vaultKey: recovery.current.key, folder: undefined })
          .then(paths => { if (paths.length) void openPdf({ id: paths[0] }); }, error => setStatus(String(error)));
      }
    };
    window.addEventListener('notebauer-menu-action', act);
    return () => window.removeEventListener('notebauer-menu-action', act);
  });
  // Swift's repairDuplicateUIDs: when the library changes and two cards share a permanent uid (a
  // copy made in Finder or Obsidian), the copy gets its own. Open cards with unsaved edits, beside
  // panes and detached editors wait.
  const repairingUids = useRef(false);
  useEffect(() => {
    if (!vault || busy || repairingUids.current) return;
    const seen = new Set();
    if (!vault.cards.some(entry => entry.uid && (seen.has(entry.uid) || !seen.add(entry.uid)))) return;
    const skip = [...sideEditors.current.keys(), ...detachedEditors.current.keys(), ...(dirty && card?.id ? [card.id] : [])];
    repairingUids.current = true;
    invoke('repair_duplicate_uids', { skip })
      .then(result => { if (result.fixed.length) { setStatus(result.message); void refreshNotes(); } })
      .catch(error => setStatus(`Could not give copied cards their own ID: ${error}`))
      .finally(() => { repairingUids.current = false; });
  }, [vault?.cards]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingImport = useRef(null);
  // Deep links (notebauer://card/…, from other apps or a link in a card): the card opens here, found
  // by its uid even after a rename or move, else by its path.
  const copyDeepLink = entry => {
    const known = entry?.id ? cardsById.get(entry.id) ?? entry : null; // the library entry carries the uid
    const link = known && cardDeepLink(known, vault?.name);
    if (!link) { setStatus('Only cards in the vault have deep links.'); return; }
    void navigator.clipboard?.writeText(link).then(() => setStatus('Deep link copied. It opens this card from any app.'),
      () => setStatus('Could not copy the deep link.'));
  };
  const takingLinks = useRef(false);
  useEffect(() => {
    if (!vault || takingLinks.current) return;
    takingLinks.current = true;
    void invoke('take_card_links').then(values => {
      const targets = (values ?? []).map(parseCardDeepLink).filter(Boolean);
      const target = targets.at(-1);
      if (!target) { if (values?.length) setStatus('That link isn’t a notebauer card link.'); return; }
      const entry = resolveCardDeepLink(target, vault.cards, vault.name);
      if (entry) openCard(entry);
      else setStatus(missedCardLinkMessage(target, vault.name));
    }, error => setStatus(`Could not open the link: ${error}`)).finally(() => { takingLinks.current = false; });
  }, [linkSignal, Boolean(vault)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Send to notebauer (Finder): files handed to the app come in once a vault is open; the first opens.
  const takingSent = useRef(false);
  useEffect(() => {
    if (!vault || takingSent.current) return;
    takingSent.current = true;
    void invoke('take_sent_files').then(result => {
      if (!result?.ids.length && !result?.message) return;
      if (result.message) setStatus(result.message);
      if (result.ids.length) { pendingImport.current = result.ids[0]; void refreshNotes(); }
    }, error => setStatus(`Could not bring the file in: ${error}`)).finally(() => { takingSent.current = false; });
  }, [sentSignal, Boolean(vault)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const entry = pendingImport.current && cardsById.get(pendingImport.current);
    if (!entry) return;
    pendingImport.current = null;
    openCard(entry);
  }, [cardsById]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!vault) return undefined;
    let live = true, stop = null;
    getCurrentWebviewWindow().listen('notebauer-file-drop', ({ payload }) => {
      const scale = payload?.width ? window.innerWidth / payload.width : 1;
      void chrome.current.dropFiles?.(payload?.paths ?? [], (payload?.x ?? 0) * scale, (payload?.y ?? 0) * scale, payload?.folderPath);
    }).then(unlisten => { if (live) stop = unlisten; else unlisten(); }, () => {});
    void invoke('enable_file_drops').catch(() => {});
    const pictures = takePictures({ cardAt: element => chrome.current.cardAt?.(element) ?? null, say: setStatus });
    return () => { live = false; stop?.(); pictures(); };
  }, [vault?.session]);
  // Layout: the outline's current section follows the cursor in the manuscript (Swift), which also
  // picks the stack shown. The cursor line comes from CodeMirror's own state (EditorView.findFromDOM).
  useEffect(() => {
    if (!manuscriptOpen || !outline.length) return undefined;
    let timer = null;
    let clicked = false;
    const follow = event => {
      if (event.type === 'mouseup' && event.button === 0 && event.target instanceof Node &&
          editorParent.current?.contains(event.target)) clicked = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const jumped = clicked;
        clicked = false;
        const dom = editorParent.current?.querySelector('.cm-editor');
        const view = dom && EditorView.findFromDOM(dom);
        if (!view || !dom.contains(document.activeElement)) return;
        const line = view.state.doc.lineAt(view.state.selection.main.head).number;
        const section = sectionAtLine(outline, line) ?? outline[0];
        if (!jumped && cursorSection.current === section.key) return;
        cursorSection.current = section.key;
        setOutlineCurrent(section.key);
        revealStack(section.key);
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
  const stacks = manuscriptStacks?.path === manuscriptPath && manuscriptStacks.session === vaultSession ? manuscriptStacks : null;
  const researchBoard = stacks?.boards.find(board => board.id === stacks.boardId);
  const researchByPile = useMemo(() => pileCardsById(researchBoard, researchCards), [researchBoard, researchCards]);
  const cardsInStack = useCallback(key => researchByPile.get(stacks?.piles[key]) ?? [], [researchByPile, stacks]);
  const currentSection = outline.find(section => section.key === outlineCurrent) ?? outline[0];
  const expositionPane = rightMode === 'cards' && !sideGroups.length ? 'stack' : rightMode;
  const researchVisible = manuscriptOpen && !readerShown && (focusWriting || expositionPane === 'stack');

  function openResearchPicker(key) {
    const snapshot = editor.current.snapshot();
    const sections = manuscriptSections(snapshot.toString());
    const section = sections.find(item => item.key === key);
    if (!section) return;
    const repeated = sections.some(item => item !== section && item.title === section.title && item.level === section.level);
    setQuickOpen({ section: { ...section, repeated }, snapshot, session: vaultSession,
      id: activeCard.current?.id, draftKey: activeCard.current?.draftKey });
  }

  async function saveResearchPicker(request, add, remove) {
    const result = await perform(async () => {
      const active = activeCard.current;
      const sameManuscript = request.id ? active?.id === request.id
        : active?.draftKey === request.draftKey || (active?.manuscript && request.snapshot.eq(editor.current.snapshot()));
      if (!sameManuscript || watching.current.session !== request.session) {
        throw new Error('The active exposition changed. Reopen its research picker.');
      }
      if (autosave.current.pending && !(await autosave.current.pending) || needsSave() && !(await persistCard(true))) {
        throw new Error('Save the exposition before changing its research stack.');
      }
      const manuscript = activeCard.current;
      if (!manuscript?.manuscript || manuscript.external) throw new Error('Save the exposition in the vault first.');
      const raw = await invoke('read_card', { id: manuscript.id });
      const section = resolveManuscriptSection(manuscriptSections(raw), request.section);
      if (!section) throw new Error('The section changed. Reopen its research picker.');
      const inventory = ids => ids.map(id => cardsById.get(id)).filter(entry => entry && !entry.manuscript);
      const additions = inventory(add);
      if (additions.length !== add.length) throw new Error('A selected card is no longer available. Reopen the picker.');
      const isCurrent = () => watching.current.session === request.session && activeCard.current === manuscript;
      const updated = await updateSavedManuscript({ ...manuscript, raw }, isCurrent, ({ boards, boardId, piles }) =>
        changeStackMembership(boards, boardId, piles[section.key], additions, inventory(remove)));
      if (!updated) throw new Error('The exposition changed before the stack could be saved.');
      setManuscriptStacks(updated);
      revealStack(section.key);
      setStatus(`Updated research for “${section.title}”.`);
      return true;
    }, error => { throw error; });
    if (!result) throw new Error('The editor is busy. Try again.');
  }

  function revealStack(key, focusHeading = false) {
    setStackReveal({ key, focusHeading });
    setFoldedStacks(previous => {
      if (!previous.has(key)) return previous;
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
  }

  function selectSection(section) {
    cursorSection.current = section.key;
    setOutlineCurrent(section.key);
    revealStack(section.key);
    showManuscriptPane('stack');
    editor.current.revealLine(section.line, true);
  }

  function moveManuscriptSection(key, before) {
    if (busy || !editor.current) return;
    const raw = editor.current.text();
    const next = planSectionMove(raw, key, before);
    if (!next) return;
    editor.current.changeMetadata({ from: 0, to: raw.length, insert: next.text });
    const section = manuscriptOutline(next.text).find(section => section.line === next.line);
    if (section) selectSection(section);
    setStatus(before ? `Moved “${key}” before “${before}”.` : `Moved “${key}” to the end.`);
  }

  function showManuscriptPane(mode) {
    if (mode !== 'cards') setFocusedPane('primary');
    if (mode === 'hidden') lastRightMode.current = expositionPane;
    setBookAside(true);
    setRightMode(mode);
  }

  function showBook() {
    setReading(open => open && { ...open, page: readerPages.current.get(open.id) ?? open.page, highlight: undefined });
    setBookAside(false);
  }

  function updateWritingFocus(value) {
    clearTimeout(peekTimer.current);
    setResearchPeek(false);
    setFocusWriting(value);
    if (value && reading) closeReader();
    focusPrimary();
  }

  function peekResearch(visible) {
    clearTimeout(peekTimer.current);
    if (visible) setResearchPeek(true);
    else peekTimer.current = setTimeout(() => setResearchPeek(false), 230);
  }

  async function toggleFullscreen() {
    try {
      const window = getCurrentWindow();
      await window.setFullscreen(!(await window.isFullscreen()));
    } catch (error) { setStatus(String(error)); }
  }

  function placeResearchCards(key, { ids, section, folder, manuscript: source }, beforeId, move, onSaved) {
    const entries = ids.map(id => cardsById.get(id)).filter(entry => entry && !entry.manuscript);
    const linkedFolder = folder && !isExposition(folder) && folders?.includes(folder) ? folder : null;
    if (!entries.length && !linkedFolder) return;
    void updateManuscriptStack(key, ({ boards, boardId, piles }, pile) => {
      if (linkedFolder) {
        const board = boards.find(item => item.id === boardId);
        linkFolder(board, board.piles.find(item => item.id === pile), linkedFolder, researchCards);
        return boards;
      }
      const before = cardsById.get(beforeId);
      return move && source === manuscriptPath && section !== key && Object.hasOwn(piles, section)
        ? moveCardsBetweenPiles(boards, boardId, piles[section], pile, entries, before)
        : placeCards(boards, boardId, pile, entries, before);
    }, onSaved);
  }

  async function moveResearchCard(entry, from, to) {
    const source = stacks?.piles[from];
    const target = stacks?.piles[to.key];
    if (!source || !target || source === target || watching.current.session !== vaultSession ||
        activeCard.current?.id !== manuscriptPath) return;
    await updateManuscriptStack(to.key, ({ boards, boardId, piles }, pile) => {
      if (boardId !== stacks.boardId || source !== piles[from] || target !== pile ||
          !pileCards(boards, boardId, source, researchCards).some(card => card.id === entry.id)) {
        throw new Error('The research stacks have changed. Open Move to Section again.');
      }
      return moveCardsBetweenPiles(boards, boardId, source, target, [entry]);
    }, () => {
      revealStack(to.key, true);
      setStatus(`Moved “${entry.title}” to “${to.key}”.`);
    });
  }

  function linkResearchGroup(key, board, id) {
    return updateManuscriptStack(key, (snapshot, pileId) => addGroupReference(snapshot, pileId, board, id));
  }

  function addGroupReference({ boards, boardId }, pileId, board, id) {
    const source = boards.find(item => item.id === board && !item.manuscript);
    const group = source?.groups?.find(item => item.id === id);
    if (!group) throw new Error('That map group is no longer available.');
    const pile = boards.find(item => item.id === boardId).piles.find(item => item.id === pileId);
    if (!pile.boardGroups?.some(item => item.board === board && item.id === id)) {
      pile.boardGroups = [...(pile.boardGroups ?? []), { board, id, title: group.title }];
    }
    return boards;
  }

  function removeResearchGroup(key, reference) {
    return updateManuscriptStack(key, ({ boards, boardId }, pileId) => {
      const pile = boards.find(item => item.id === boardId).piles.find(item => item.id === pileId);
      pile.boardGroups = (pile.boardGroups ?? []).filter(item => item.board !== reference.board || item.id !== reference.id);
      return boards;
    });
  }

  function insertResearchLinks(entries, position) {
    if (working.current || !entries.length) return;
    setFocusedPane('primary');
    editor.current.insertText(entries.map(entry => cardLink(entry.id, allCards)).join(' '), position);
    editor.current.focus();
  }

  function useResearchCard(entry, cite = false) {
    return perform(async () => {
      const request = citationTarget();
      const raw = sideEditors.current.get(entry.id)?.text() ?? await invoke('read_card', { id: entry.id });
      if (cite) {
        const sources = researchCitations(raw);
        if (sources.length > 1) {
          setCitationRequest({ ...request, title: entry.title, sources });
          return true;
        }
        const citation = sources.length ? await citationText(sources[0]) : cardLink(entry.id, allCards);
        return writeCitation(request, citation);
      }
      if (!editor.current.editAtCursor((text, at) => manuscriptInsertion(raw, text, at))) return false;
      focusPrimary();
      setStatus(`Inserted “${entry.title}”.`);
      return true;
    });
  }

  function citationTarget(side = null, group = null) {
    const target = side ? sideEditors.current.get(side.id)?.view(group.id) : editor.current;
    const entry = side ?? activeCard.current;
    return target && entry && {
      target, snapshot: target.snapshot(), side, group,
      id: entry.id, draftKey: entry.draftKey, session: watching.current.session,
    };
  }

  function writeCitation(request, text) {
    if (!request) return false;
    const current = request.side ? sideEditors.current.get(request.id)?.view(request.group.id) : editor.current;
    const entry = activeCard.current;
    if (watching.current.session !== request.session || current !== request.target ||
      (!request.side && (entry?.id !== request.id || entry?.draftKey !== request.draftKey)) ||
      !current.snapshot().eq(request.snapshot)) {
      throw new Error('The editor changed. Place the cursor again and retry the citation.');
    }
    setCitationRequest(null);
    current.editAtCursor((raw, at) => {
      if (!request.highlights) return insertCitation(raw, at, text);
      const before = raw.slice(0, at), after = raw.slice(at);
      const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
      const insert = prefix + text + suffix;
      return { changes: [{ from: at, insert }], caret: at + insert.length };
    });
    if (request.side) requestAnimationFrame(() => current.focus());
    else focusPrimary();
    setStatus(request.highlights ? 'Inserted Zotero highlights.' : 'Inserted citation.');
    return true;
  }

  async function citationText(source) {
    if (source.action !== 'open-pdf') return source.text;
    try {
      const parent = await invoke('zotero_source', { library: source.library, key: source.key, style: zoteroStyle, attachmentOnly: true });
      return `${formatZoteroCitation(parent)} ${source.text}`;
    } catch { return source.text; }
  }

  // The live link with Zotero (its Notebauer plugin): make cards and cite from there, and list each source's
  // cards beside it. Each event stays in Zotero's queue until it is answered.
  zoteroEvent.current = async event => {
    if (event.type === 'card') {
      const source = await invoke('zotero_source', { library: event.library, key: event.attachment, style: zoteroStyle, attachmentOnly: true });
      const { made, kept } = await invoke('zotero_make_cards', { vaultKey: recovery.current.key, annotations: event.annotations, images: event.images,
        kind: highlightCard === 'ask' ? 'quick' : highlightCard, zotero: { key: source.key, library: source.library, attachment: event.attachment, title: source.title,
          cite: (zoteroMarkdown(source.citation) || source.title || `Zotero item ${source.key}`).trim().replace(/\.$/, '') } });
      if (made.length) void refreshNotes();
      if (made.length > 1) return `Made ${made.length} cards.`;
      return made.length ? `Made “${made[0].title}”.` : `Already a card: “${kept[0].title}”.`;
    }
    const source = await invoke('zotero_source', { library: event.library, key: event.item, style: zoteroStyle, attachmentOnly: false });
    if (!outputEntry || outputEntry.external) throw Error('Open the card you’re writing in Notebauer first.');
    const request = citationTarget(focusedSide, focusedGroup);
    if (!request || citationRequest) throw Error('Notebauer is busy. Try again in a moment.');
    if (!await perform(() => writeCitation(request, formatZoteroCitation(source)), error => { throw error; })) throw Error('Notebauer is busy. Try again in a moment.');
    rememberZotero(source);
    return `Cited in “${outputEntry.title}”.`;
  };
  useEffect(() => {
    if (!highlightsOn || !vault) return undefined;
    let live = true, wake = null;
    const done = new Set();
    const pause = ms => new Promise(resolve => { wake = resolve; setTimeout(resolve, ms); });
    void (async () => {
      while (live) {
        const answer = await invoke('zotero_link_events').catch(() => null);
        if (!live) return;
        setZoteroLink(answer ? (answer.hasCards ? 'ready' : 'new') : null);
        if (!answer) { await pause(8000); continue; } // Zotero is closed, or without the plugin
        if (!answer.hasCards && !answer.events.length) await pause(2000); // the cards are on their way
        for (const event of answer.events) {
          const key = `${answer.session}:${event.id}`;
          let ok = true, message = '';
          if (!done.has(key)) {
            done.add(key);
            try { message = await zoteroEvent.current(event); } catch (error) { ok = false; message = error?.message ?? String(error); }
            if (message) setStatus(message);
          }
          if (!await invoke('zotero_link_result', { id: event.id, ok, message }).catch(() => false)) { await pause(2000); break; }
        }
      }
    })();
    return () => { live = false; wake?.(); setZoteroLink(null); };
  }, [highlightsOn, vault?.session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!zoteroLink || !vault) return undefined;
    const timer = setTimeout(() => void invoke('zotero_link_cards', { vaultKey: recovery.current.key, name: vault.name }).catch(() => {}), zoteroLink === 'new' ? 0 : 1500);
    return () => clearTimeout(timer);
  }, [zoteroLink, vault?.cards]); // eslint-disable-line react-hooks/exhaustive-deps

  function showZoteroHighlights() {
    if (!highlightsOn || busy || !outputEntry || outputEntry.external) return;
    const request = citationTarget(focusedSide, focusedGroup);
    if (request) setCitationRequest({ ...request, highlights: true, at: request.target.selectionRange().to });
  }

  function showZoteroPicker() {
    if (busy || !outputEntry || outputEntry.external) return;
    setCitationRequest(citationTarget(focusedSide, focusedGroup));
  }

  useEffect(() => {
    if (!writerOn || !manuscriptOpen) return;
    const timer = setTimeout(() => {
      const raw = editor.current.text();
      if (!raw.includes('<!--nb-ref:')) return;
      const target = citationTarget();
      void writer('refreshReferences', raw).then(changes => {
        if (changes.length && target && editor.current?.snapshot() === target.snapshot) editor.current.updateGenerated(changes);
      }).catch(error => setStatus(error.message));
    }, 300);
    return () => clearTimeout(timer);
  }, [writerOn, manuscriptOpen, manuscriptRevision, card]);

  function openAuthorTool(kind) {
    const target = citationTarget();
    const tool = { kind, target, current: target?.id };
    if (kind === 'Cross-reference') {
      void writer('targets', target.snapshot.toString()).then(targets => {
        if (editor.current?.snapshot() === target.snapshot) setAuthorTool({ ...tool, targets });
      }).catch(error => setStatus(error.message));
      return;
    }
    if (kind === 'Writing History') {
      flushWriting();
      tool.rows = JSON.parse(localStorage.getItem('writing-history:' + recovery.current.key) ?? '[]');
    }
    setAuthorTool(tool);
  }

  async function submitAuthorTool({ selected, order, front, back, page }) {
    const { kind, target, item, from, to } = authorTool;
    function check() {
      const current = citationTarget();
      if (authorTool.chapters && !target && !current && authorTool.session === watching.current.session) return;
      if (!target || !current || current.session !== target.session || current.id !== target.id ||
        current.draftKey !== target.draftKey || !current.snapshot.eq(target.snapshot)) {
        throw new Error('The document changed. Reopen this command.');
      }
    }
    check();
    const read = id => id === target?.id ? target.snapshot.toString()
      : sideEditors.current.get(id)?.text() ?? invoke('read_card', { id });
    if (kind === 'Compare Expositions') {
      const right = await read(selected);
      check();
      return writer('compare', { title: target.id ?? 'Current draft', text: target.snapshot.toString() }, { title: selected, text: right });
    }
    if (kind === 'Compile Expositions') {
      const chapters = await Promise.all(order.map(async id => ({ id, text: await read(id) })));
      check();
      const pages = await writer('compileBook', chapters, front, back);
      check();
      const ok = await invoke('export_publication', { chapters: pages, color, layout: cardLayout });
      if (ok) setStatus('Publication exported.');
      return ok;
    }
    if (kind === 'Cite Source') {
      const source = await chooseLibrarySource(item.id);
      check();
      const edit = await researcher('cite', target.snapshot.toString(), from, to, source, page);
      check();
      target.target.editAtCursor(() => edit);
    } else if (kind === 'Cross-reference') {
      const ref = authorTool.targets.find(t => t.start === selected);
      const edit = await writer('referenceEdit', ref, target.target.selectionRange().to);
      check();
      target.target.editAtCursor(() => edit);
    }
    requestAnimationFrame(() => editor.current.focus());
    return true;
  }

  // Once generated, keep the marked section current without blocking typing or polling Zotero.
  const bibliographyCache = useRef(null);
  useEffect(() => {
    if (!manuscriptOpen || busy || authorTool) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const target = citationTarget();
      if (!target) return;
      const text = target.snapshot.toString();
      if (!autoBibliography(text)) return;
      try {
        const { sources, manual } = citedWorks(text);
        if (cancelled) return;
        const key = JSON.stringify([target.session, zoteroStyle, sources]);
        let entries = [];
        if (sources.length) {
          entries = bibliographyCache.current?.key === key ? bibliographyCache.current.entries
            : await invoke('zotero_bibliography', { sources, style: zoteroStyle });
        }
        if (cancelled || editor.current !== target.target || target.target.snapshot() !== target.snapshot || watching.current.session !== target.session) return;
        bibliographyCache.current = { key, entries };
        const edit = bibliographyEdit(text, entries, manual);
        if (text.slice(edit.from, edit.to) !== edit.insert) target.target.updateGenerated([edit]);
      } catch (error) { if (!cancelled) setStatus('Bibliography unchanged. ' + (error.message ?? error)); }
    }, 900);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [manuscriptOpen, manuscriptRevision, card, busy, authorTool, zoteroStyle]);

  function updateBibliography() {
    return perform(async () => {
      const target = citationTarget();
      if (!target) return false;
      const { snapshot } = target;
      const manuscript = snapshot.toString();
      const { sources, manual } = citedWorks(manuscript);
      if (!sources.length && !manual.length) {
        throw new Error('No sources cited yet. Insert or cite a card, and its source goes in the bibliography.');
      }
      const entries = sources.length ? await invoke('zotero_bibliography', { sources, style: zoteroStyle }) : [];
      const current = citationTarget();
      if (!current || current.session !== target.session || current.id !== target.id ||
        current.draftKey !== target.draftKey || !current.snapshot.eq(snapshot)) {
        throw new Error('The exposition changed. Try again.');
      }
      bibliographyCache.current = { key: JSON.stringify([target.session, zoteroStyle, sources]), entries };
      current.target.changeMetadata(bibliographyEdit(manuscript, entries, manual));
      setStatus('Updated the bibliography.');
      return true;
    });
  }

  function createResearchSection({ entry, group, title, level }) {
    if (!manuscriptOpen) return;
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      const raw = entry ? sideEditors.current.get(entry.id)?.text() ?? await invoke('read_card', { id: entry.id }) : '';
      let section = null;
      editor.current.editAtCursor((text, at) => {
        const edit = researchSectionInsertion({ card: raw, text, at, title, level, source: entry ? cardLink(entry.id, allCards) : null });
        section = edit.section;
        return edit;
      });
      if (!section || !(await persistCard(true))) return false;
      await syncSavedManuscript(activeCard.current, snapshot => {
        const { boards, boardId, piles } = snapshot;
        const pile = piles[section.key];
        if (!pile) throw new Error('The new section changed before its research could be attached.');
        return group ? addGroupReference(snapshot, pile, group.board, group.id)
          : placeCards(boards, boardId, pile, [entry]);
      });
      selectSection(section);
      setStatus(`Created “${section.title}”.`);
      return true;
    });
  }

  function makeSection(entry, level) {
    return createResearchSection({ entry, title: entry.title, level });
  }

  function copyPassageLink(selection) {
    const entry = activeCard.current;
    const snapshot = editor.current.snapshot();
    const line = snapshot.line(selection.line);
    if (!selection.text.trim() || !line.text.trim() || /^(?: {4}|\t|\s*(?:#{1,6}\s|\||```|~~~|\$\$|---))/.test(line.text)) {
      setStatus('Select text in a paragraph to link to it.');
      return;
    }
    const { link, insert, anchor } = passageLink(entry.id, allCards, line.text, 'nb-' + crypto.randomUUID().slice(0, 12));
    const text = snapshot.toString();
    try {
      const proposed = text.slice(0, line.to) + insert + text.slice(line.to);
      if (headingLine(proposed, anchor) !== selection.line || line.from < headerOf(text).length) throw new Error('Select a paragraph in the document body.');
    } catch (error) { setStatus(error.message); return; }
    void perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (editor.current.snapshot() !== snapshot || activeCard.current?.id !== entry.id) throw new Error('The document changed. Select the passage again.');
      if (insert) editor.current.replaceRange(line.to, line.to, insert);
      if (!await persistCard(true)) return false;
      await navigator.clipboard.writeText(link);
      setStatus('Passage link copied.');
      return true;
    });
  }

  function passageActions(selection) {
    if (!manuscriptOpen || !selection.text.trim()) return [];
    return [
      { title: 'Make Research Card from Selection', label: 'New card', run: () => collectPassage(selection, 'research') },
      { title: 'Make Quick Card from Selection', run: () => collectPassage(selection, 'quick') },
      { title: 'Make Zettel from Selection', run: () => collectPassage(selection, 'zettel') },
      { title: 'Copy selected Markdown', run: () => navigator.clipboard.writeText(selection.text).catch(error => setStatus(String(error))) },
    ];
  }

  /** A research card quoting the words chosen in a card, opened beside it to be written in. */
  function cardFromPassage(view, tab = null, group = null) {
    const { from, to } = view.state.selection.main;
    const text = view.state.sliceDoc(from, to), note = view.state.doc.toString();
    if (!text.trim()) return false;
    void perform(async () => {
      if (!tab) {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !(await persistCard(true))) return false;
      }
      const origin = tab ?? activeCard.current;
      if (!origin?.id) { setStatus('Give this card a title first, then make a card from it.'); return false; }
      const result = await invoke('create_card', { vaultKey: recovery.current.key, kind: 'research', text: passageCard(text, note, cardLink(origin.id, allCards)), folder: null });
      if (!result) return false;
      setVault(previous => previous && ({ ...previous, cards: [...previous.cards.filter(entry => entry.id !== result.card.id), result.card] }));
      return result.card;
    }).then(made => {
      if (!made) return;
      void openBeside(made, null, sideGroups.find(item => item.id === group));
      setStatus(`Created “${made.title}” in ${folderLabel(parentOf(made.id))}.`);
    });
    return true;
  }

  /** Turn Into ▸ Card: the chunk's words move to a card of their own; `leave` puts the link to it where they were. */
  function cardFromChunk(chunk, note, leave, tab = null) {
    void perform(async () => {
      if (!tab) {
        if (autosave.current.pending) await autosave.current.pending;
        if (needsSave() && !(await persistCard(true))) return null;
      }
      const origin = tab ?? activeCard.current;
      if (!origin?.id) { setStatus('Give this card a title first, then make a card from it.'); return null; }
      const result = await invoke('create_card', { vaultKey: recovery.current.key, kind: chunk.quoted ? 'research' : 'quick',
        text: passageCard(chunk.words, note, cardLink(origin.id, allCards), !chunk.quoted), folder: null });
      if (!result) return null;
      setVault(previous => previous && ({ ...previous, cards: [...previous.cards.filter(entry => entry.id !== result.card.id), result.card] }));
      return result.card;
    }).then(made => {
      if (!made) return;
      const left = leave(cardLink(made.id, [...allCards, made]));
      setStatus(left ? `Moved to “${made.title}” in ${folderLabel(parentOf(made.id))}.` : `Created “${made.title}”. The note changed meanwhile, so its words were left in it too.`);
    });
  }

  function collectPassage({ text, line }, kind) {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !(await persistCard(true))) return false;
      const manuscript = activeCard.current;
      if (!manuscript?.id || !manuscript.manuscript) throw new Error('Save the exposition before collecting a passage.');
      const section = sectionAtLine(manuscriptOutline(editor.current.text()), line);
      const words = text.replace(/[#>*_`\[\]]/g, '').trim().split(/[.!?;:]/)[0].trim().split(/\s+/).filter(Boolean);
      const title = words.length ? words.slice(0, 8).join(' ') + (words.length > 8 ? '…' : '') : 'Passage';
      const source = cardLink(manuscript.id, allCards);
      const link = section && source.startsWith('[[') && !/[\[\]|#]/.test(section.title)
        ? `${source.slice(0, -2)}#${section.title}]]` : source;
      const template = await invoke('begin_draft', { kind, portrait, timestamp: zettelTimestamp(interfaceSettings.zettelIdStyle) });
      const header = template.slice(0, template.indexOf('# '));
      const content = kind === 'research'
        ? `## Quotation\n\n${text.trim().split('\n').map(part => `> ${part}`).join('\n')}\n\n## Response\n\n`
        : text.trim() + '\n\n';
      const result = await invoke('create_card', { kind, proposedNumber: draftFields(template).number,
        text: `${header}# ${title}\n\n${content}From ${link}\n` });
      if (!result) return false;
      setVault(previous => ({ ...previous, cards: [...previous.cards.filter(entry => entry.id !== result.card.id), result.card] }));
      if (section) {
        await syncSavedManuscript(manuscript, ({ boards, boardId, piles }) =>
          placeCards(boards, boardId, piles[section.key], [result.card]));
        revealStack(section.key);
      }
      if (focusWriting) peekResearch(true);
      setStatus(`Created “${result.card.title}” in ${folderLabel(parentOf(result.card.id))}.`);
      return true;
    });
  }
  // Layout: the ribbon follows the focused card (primary or beside), as Swift's ribbonEditor does.
  const ribbonEntry = outputEntry && !documentOnly && !outputEntry.external ? cardsById.get(outputEntry.id) ?? outputEntry : null;
  const ribbonKey = ribbonEntry ? ribbonEntry.id ?? `draft:${ribbonEntry.draftKey}` : null;
  const ribbonType = ribbonEntry?.draftKind && ribbonEntry.draftKind !== 'manuscript' ? ribbonEntry.draftKind
    : ribbonEntry && (cardKind(ribbonEntry) ?? (ribbonEntry.zettel ? 'zettel' : 'quick'));
  const ribbonDraftText = ribbonEntry && !ribbonEntry.id ? editor.current?.text() : null;
  const ribbonDraftFields = ribbonDraftText != null ? draftFields(ribbonDraftText) : {};
  // How the focused card is asked, if it is a flashcard; read as its menu opens, so typing costs nothing.
  const ribbonFlashcard = () => ribbonEntry ? parseFlashcard(ribbonEntry.id ?? 'Draft.md', getOutputText() ?? '')?.type ?? null : null;
  // In the ⋯ menu: the top bar's Flashcards button opens the decks, so this card's own flashcard commands sit with
  // the rest of what can be done to it.
  const cardFlashcardActions = () => {
    if (!ribbonEntry || manuscriptOpen) return [];
    const asked = ribbonFlashcard();
    return [
      { label: 'New Flashcard… (⇧⌘A)', disabled: busy, run: cardFlashcard },
      { label: 'Find Questions in This Card…', disabled: busy, run: flashcardsFromCard },
      ...(asked && asked !== 'picture' ? [{ label: 'Hide Selection (⇧⌘C)', disabled: busy, run: () => focusedEditor()?.format('cloze') }] : []),
      ...(asked && asked !== 'cloze' && asked !== 'picture' ? ['-',
        ...[['basic', 'Front and Back'], ['reverse', 'Asked Both Ways'], ['typed', 'Type the Answer']].map(([type, label]) => ({
          label, checked: asked === type, disabled: busy, run: () => changeCardMetadata('flashcard', type) })),
      ] : []),
      '-',
    ];
  };
  useEffect(() => {
    if (!vault || flashcardsOpen) return undefined;
    let timer = null, stop = null, gone = false;
    const count = () => invoke('flashcards_due', { vaultKey: recovery.current.key }).then(due => { if (!gone) setFlashcardsDue(due); }, () => {});
    const later = () => { clearTimeout(timer); timer = setTimeout(count, 1500); };
    timer = setTimeout(count, 300);
    const hourly = setInterval(count, 600_000);
    listen('vault-changed', later).then(off => { if (gone) off(); else stop = off; }, () => {});
    window.addEventListener('focus', later);
    return () => { gone = true; clearTimeout(timer); clearInterval(hourly); stop?.(); window.removeEventListener('focus', later); };
  }, [flashcardsOpen, vaultSession, Boolean(vault)]); // eslint-disable-line react-hooks/exhaustive-deps
  const railList = railItems({ counts, index: Boolean(vault), bibliography: Boolean(vault), debate: debateOn, flashcards: true, flashcardsDue, inbox: interfaceSettings.inbox });
  // A flashcard's source opens beside the study card, and the pane closes again with either of them.
  useEffect(() => setSourceBeside(false), [canvas]);
  const canvasOpen = Boolean(vault) && (mapOpen || (debateOpen && debateOn) || flashcardsOpen || (deskOpen && researcherOn && manuscriptOpen));
  const mainColor = card?.id ? cardsById.get(card.id)?.color ?? card.color ?? null
    : ribbonEntry && !ribbonEntry.id && outputEntry === card ? ribbonDraftFields.color ?? null : card?.color ?? null;
  const ribbonTags = ribbonDraftText != null ? cardInfo(ribbonDraftText).tags : ribbonEntry?.tags ?? [];
  const promotionParents = useMemo(() => (vault?.cards ?? []).filter(entry => entry.zettel)
    .sort((a, b) => printOrder.compare(a.number, b.number)), [vault?.cards]);
  const vaultThemes = useMemo(() => [...new Map((vault?.cards ?? []).flatMap(entry => entry.flashcard ? [] : (entry.tags ?? []).map(tag => [tag.toLowerCase(), tag]))).values()]
    .sort((a, b) => a.localeCompare(b)), [vault?.cards]);
  const printable = useMemo(() => (vault?.cards ?? []).filter(entry => !entry.manuscript && !entry.flashcard)
    .sort((a, b) => printOrder.compare(a.number ?? `~${a.title}`, b.number ?? `~${b.title}`)), [vault]);
  const printFolders = useMemo(() => [...new Set(printable.flatMap(entry => {
    const slash = entry.id.lastIndexOf('/');
    return slash > 0 ? [entry.id.slice(0, slash)] : [];
  }))].sort(printOrder.compare), [printable]);
  const changedCards = useMemo(() => printable.filter(entry => (entry.modified_at ?? 0) > lastPrint), [printable, lastPrint]);
  const printLibraryCards = useCallback(entries => actions.current.printBatch(entries), []);
  const revealLibraryItem = useCallback(path => invoke('reveal_in_folder', { path }).catch(error => setStatus(String(error))), []);
  function bookFor(id) {
    return id && [...books].find(book => id.startsWith(book + '/'));
  }

  async function openBook(folder) {
    try {
      const { ids } = await chapterOrder(vaultKey, folder, manuscripts);
      if (watching.current.session === vaultSession && ids.length) void openCard(cardsById.get(ids[0]));
    } catch (error) { setStatus(String(error)); }
  }

  async function compileBook(folder) {
    try {
      const { ids } = await chapterOrder(vaultKey, folder, manuscripts);
      if (watching.current.session !== vaultSession) return;
      setAuthorTool({ kind: 'Compile Expositions', target: citationTarget(), session: vaultSession,
        chapters: ids });
    } catch (error) { setStatus(String(error)); }
  }
  const libraryActions = {
    newBook: folder => setManuscriptLibrary({ mode: 'newBook', folder }),
    // A stack in the folder list can be removed; its cards stay where they are (Wilbur, 17 Dec: stacks were undeletable).
    async removeStack(key, name) {
      const [, boardId, pileId] = key.split(':');
      try {
        const snapshot = await invoke('read_boards', { vaultKey });
        const next = snapshot.boards.map(board => board.id !== boardId ? board : { ...board,
          piles: (board.piles ?? []).filter(pile => pile.id !== pileId),
          pins: (board.pins ?? []).map(pin => { if (pin.pileID !== pileId) return pin; const { pileID, ...loose } = pin; return loose; }) });
        await invoke('write_boards', { vaultKey, boards: next, revision: snapshot.revision });
        setBoardChanges(count => count + 1);
        window.dispatchEvent(new Event('notebauer-boards-changed'));
        if (shownSmart === key) chooseFolder(null);
        setStatus(`Removed the stack ${name}. Its cards are unchanged.`);
      } catch (error) { setStatus(`Couldn't remove the stack: ${error}`); }
    },
    async createFolder(parent, name) {
      try {
        if (isExposition(parent)) return await newManuscriptFolder(parent, name);
        const path = await invoke('create_folder', { parent, name });
        if (watching.current.session !== vault.session) return null;
        setVault(previous => previous?.session === vault.session && !previous.folders.includes(path)
          ? { ...previous, folders: [...previous.folders, path] } : previous);
        setStatus(`Created the folder ${path.split('/').at(-1)} in ${folderLabel(parent ?? '')}.`);
        return path;
      } catch (error) {
        setStatus(String(error));
        return null;
      }
    },
    async ensureExpositionCards() {
      if (folders?.includes(expositionCardsFolder)) return true;
      const created = await libraryActions.createFolder('', expositionCardsFolder);
      return Boolean(created);
    },
    reveal: revealLibraryItem,
    labelCard: setLabelRequest,
    labelFolder: (path, title) => setLabelRequest({
      path, title, color: Object.hasOwn(folderLabels, path) ? folderLabels[path] : null, folder: true,
    }),
    makeSection: manuscriptOpen ? makeSection : null,
    openBoard: path => {
      const cards = researchCards.filter(c => !path || c.id.startsWith(path + '/'));
      if (cards.length) makeResearchBoard([{ title: folderLabel(path), cards }], folderLabel(path));
      else setStatus('No cards in this folder.');
    },
    printFolder: printSupported ? path => printBatch(sortCards(printable.filter(entry => inFolder(entry.id, path)), librarySort)) : null,
    countIn: path => printable.filter(entry => inFolder(entry.id, path)).length,
    newCardIn: path => { chooseFolder(path); newCard(false, path); },
    newManuscriptIn: path => { chooseFolder(path); newCard(true, path); },
    organizeManuscript: (mode, id) => setManuscriptLibrary({ mode, id }),
    reorderManuscripts: shownOrder ? ids => saveExpositionOrder(manuscriptSubfolders, ids) : null,
    moveManuscripts: shownOrder ? ({ folder, moved, order }) => {
      if (folder !== shownOrder.folder) return false;
      return perform(async () => {
        try {
          const entries = [...manuscriptSubfolders, ...order].map(entryName);
          return Boolean(await relocateFile({ kind: 'moveManuscripts', ids: moved, folder, entries, expectedOrder: shownOrder.order }));
        } catch (error) {
          setOrderRevision(revision => revision + 1);
          throw error;
        }
      });
    } : null,
    addToIndex: entry => { setStatus(''); setIndexRequest({ entry }); },
    renameCard: (id, title) => perform(() => relocateFile({ kind: 'renameCard', id, title })),
    moveCards: (ids, folder, asCard = false) => perform(async () => Boolean(await relocateFile({ kind: 'moveCards', ids, folder, preserveKind: !asCard, asCard }))),
    convertCards: (ids, destination = expositionFolder, dragged = false) => perform(async () => {
      if (dragged && !(await confirmExpositionConversion(ids))) return false;
      if (!(await canSwitch())) return false;
      const result = await relocateFile({ kind: 'moveCards', ids, folder: destination });
      if (!result || !result.moved.length) return false;
      const first = result.cards.find(entry => entry.id === result.moved[0].to);
      chooseFolder(destination);
      if (first && activeCard.current?.id !== first.id) await loadCard(first);
      if (first) focusPrimary();
      setStatus(result.moved.length === 1 ? 'Converted to an exposition.' : `Converted ${result.moved.length} cards to expositions.`);
      return true;
    }),
    convertFolder: (path, destination = expositionFolder, dragged = false) => perform(async () => {
      if (dragged && !(await confirmExpositionConversion([path]))) return false;
      const result = await relocateFile({ kind: 'moveFolder', path, into: destination });
      if (!result?.folder) return false;
      chooseFolder(result.folder.to);
      setStatus('Moved the folder into Manuscripts. Its Markdown files are now expositions.');
      return true;
    }),
    renameFolder: (path, name) => perform(() => relocateFile({ kind: 'renameFolder', path, name, preserveKind: true })),
    moveFolder: (path, into) => perform(() => relocateFile({ kind: 'moveFolder', path, into, preserveKind: true })),
    trashCard: trashLibraryCard,
    reorderCards: reorderLibraryCards,
  };

  function setLibraryColour(entry, value) {
    return perform(() => editLibraryFiles(async (saveDrafts, savedTexts) => {
      if (!(await saveDrafts([entry.id]))) return null;
      const expected = savedTexts([entry.id])[entry.id] ?? await invoke('read_card', { id: entry.id });
      const edit = await invoke('card_metadata_edit', { id: entry.id, text: expected, change: { field: 'color', value } });
      if (!edit) return null;
      const text = expected.slice(0, edit.from) + edit.insert + expected.slice(edit.to);
      const result = await invoke('save_card', { id: entry.id, text, expected, metadataOnly: true });
      setStatus(value ? `Colour label: ${value}.` : 'Colour label removed.');
      return { cards: [result.card], updated: [{ id: entry.id, text: result.text }] };
    }));
  }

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

  function updateThemePacks(packs, selected) {
    localStorage.setItem(THEME_PACKS_KEY, JSON.stringify(packs));
    localStorage.setItem('appearance', selected);
    setThemePacks(packs);
    setPreferences(readPreferences(localStorage));
  }

  function saveFolderLabels(labels) {
    writeFolderLabels(vaultKey, labels);
    setFolderLabelState({ key: vaultKey, labels });
  }

  function setFolderColour(path, value) {
    const labels = readFolderLabels(vaultKey);
    if (value) saveFolderLabels({ ...labels, [path]: value });
    else {
      delete labels[path];
      saveFolderLabels(labels);
    }
  }

  function updateCardAddons(addons) {
    localStorage.setItem(CARD_ADDONS_KEY, JSON.stringify(addons));
    if (cardType.startsWith('addon:') && !addonTemplates(addons).some(template => template.key === cardType)) setCardType('zettel');
    setCardAddons(addons);
  }

  function changeDocumentOutput(next) {
    setDocumentOutput(next);
    localStorage.setItem('card-output-mode', next ? 'document' : 'card');
  }

  // Right-click menus of the Exposition sidebar: only what each kind of row needs.
  function expositionMenu(event, kind, id, extra) {
    event.stopPropagation();
    const name = kind === 'manuscript' ? entryName(id) : manuscriptName(id);
    const trash = { label: 'Move to Trash…', run: () => {
      if (window.confirm(`Move “${name}” to the Trash?`)) void trashLibraryCard(id);
    } };
    if (kind === 'manuscript') return showWorkspaceMenu(event, [
      ['New Chapter', () => newCard(true, id)],
      ['Rename Manuscript…', () => setManuscriptLibrary({ mode: 'renameFolder', id })],
      { label: 'Colour', children: colorItems(folderLabels[id] ?? null, value => setFolderColour(id, value)) },
      ...(writerOn ? [{ label: 'Compile Manuscript…', disabled: !extra.chapters, run: () => compileBook(id) }] : []),
      '-',
      [REVEAL_LABEL, () => revealLibraryItem(id)],
    ]);
    const others = [...books].filter(book => book !== bookFor(id)).sort();
    return showWorkspaceMenu(event, [
      ['Open', () => { const entry = cardsById.get(id); if (entry) void openCard(entry); }],
      [kind === 'chapter' ? 'Rename Chapter…' : 'Rename Document…', () => setManuscriptLibrary({ mode: 'rename', id })],
      { label: 'Colour', children: colorItems(cardsById.get(id)?.color ?? null, value => void setLibraryColour({ id }, value)) },
      ...(kind === 'chapter' ? [
        { label: 'Move Up', disabled: extra.first, run: extra.earlier },
        { label: 'Move Down', disabled: extra.last, run: extra.later },
        ['Make It a Separate Document', () => libraryActions.moveCards([id], expositionFolder)],
      ] : []),
      ...(others.length ? [{ label: kind === 'chapter' ? 'Move to Another Manuscript' : 'Add to a Manuscript as a Chapter',
        children: others.map(book => ({ label: entryName(book), run: () => libraryActions.moveCards([id], book) })) }] : []),
      '-',
      [REVEAL_LABEL, () => revealLibraryItem(id)],
      trash,
    ]);
  }

  function showExposition() {
    if (!vault || busy) return;
    chrome.current.leaveSearch();
    setMedia(false);
    setWriting(false);
    if (!libraryVisible) chrome.current.toggleLibrary();
    if (manuscriptOpen) { void leaveExposition(); return; }
    enterWritingSidebar();
    const remembered = localStorage.getItem(lastManuscriptKey(recovery.current.key));
    const entry = manuscripts.find(manuscript => manuscript.id === remembered) ?? manuscripts[0];
    if (entry) void openCard(entry);
    else void newCard(true);
  }

  function confirmExpositionConversion(paths) {
    if (localStorage.getItem(SKIP_EXPOSITION_CONVERSION_WARNING) === 'true') return true;
    const subject = paths.length === 1 ? `“${entryName(paths[0]).replace(/\.md$/i, '')}”` : `${paths.length} items`;
    return new Promise(resolve => setConversionPrompt({
      title: `Convert ${subject} to Expositions?`,
      message: 'The Markdown becomes exposition text and leaves the card library. Moving it to a project folder later keeps it an exposition.',
      confirm: 'Convert',
      suppression: "Don't remind me again",
      resolve,
    }));
  }

  function finishExpositionConversion(confirmed, remember) {
    if (!conversionPrompt) return;
    setConversionPrompt(null);
    if (confirmed && remember && conversionPrompt.suppression) {
      try { localStorage.setItem(SKIP_EXPOSITION_CONVERSION_WARNING, 'true'); } catch { /* storage unavailable */ }
    }
    conversionPrompt.resolve(confirmed);
  }

  async function organizeManuscript(request) {
    const result = await perform(() => relocateFile(request), error => { throw error; });
    if (!result) throw new Error('The file change could not be saved. Check for unsaved edits and try again.');
    return result;
  }

  async function newManuscriptFolder(parent, name) {
    const session = vault.session;
    const path = await invoke('create_manuscript_folder', { parent, name });
    setVault(previous => previous?.session === session
      ? { ...previous, folders: [...new Set([...previous.folders, parentOf(expositionFolder), expositionFolder, path])] }
      : previous);
    setStatus(`Created the folder ${path.split('/').at(-1)} in ${folderLabel(parentOf(path))}.`);
    return path;
  }

  function saveExpositionOrder(subfolders, ids) {
    if (!shownOrder) return false;
    const { folder, order } = shownOrder;
    return perform(async () => {
      try {
        await invoke('save_manuscript_order', { vaultKey, folder, names: [...subfolders, ...ids].map(entryName), expected: order });
        setStatus('Saved exposition order.');
        return true;
      } finally {
        setOrderRevision(revision => revision + 1);
      }
    });
  }

  function openReference(kind) {
    return perform(async () => {
      if (autosave.current.pending) await autosave.current.pending;
      if (needsSave() && !(await persistCard())) return;
      setReference(kind);
    });
  }

  function saveIndexSubject(title, entry) {
    return perform(async () => {
      if (!entry && !(await canSwitch())) return false;
      const vaultKey = recovery.current.key;
      const subject = await invoke('find_index_subject', { vaultKey, title });
      if (subject && subject === entry) throw new Error('Choose a different subject for this card.');
      const result = await editLibraryFiles(async (saveDrafts, savedTexts) => {
        if (subject && !(await saveDrafts([subject]))) return null;
        const expected = subject ? savedTexts([subject])[subject] ?? await invoke('read_card', { id: subject }) : null;
        const { card, text } = await invoke('save_index_subject', { vaultKey, title, entry, subject, expected });
        return { cards: [card], updated: [{ id: card.id, text }] };
      });
      if (!result) return false;
      if (!entry) {
        await loadCard(result.cards[0]);
        setWriting(false);
        setMedia(false);
        focusPrimary();
      }
      setStatus(entry ? `Added to the Index under “${title}”.` : `Created “${title}” in the Index.`);
      return true;
    });
  }

  /** Swift's convertRegister: shows what turning Register.md into index cards would do, then does it. */
  function convertRegister(plan) {
    const lines = [...plan.creates.map(subject => `• New: ${subject}`), ...plan.merges.map(merge => `• Added to existing: ${merge.subject}`)];
    const list = lines.slice(0, 30).join('\n') + (lines.length > 30 ? '\n…' : '');
    if (!window.confirm(`Turn the register into index cards?\n\n${list}\n\nNew index cards go in the Index folder. Register.md then moves to the Trash (restore it from there if needed).`)) return Promise.resolve(false);
    return perform(async () => {
      const vaultKey = recovery.current.key;
      const count = lines.length;
      const result = await editLibraryFiles(async saveDrafts => {
        if (!(await saveDrafts([...plan.merges.map(merge => merge.id), 'Register.md']))) return null;
        const { cards, updated } = await invoke('convert_register', { vaultKey, expected: plan.register });
        return { cards, updated, deletedId: 'Register.md' };
      });
      if (!result) return false;
      setStatus(`The register is now ${count} index card${count === 1 ? '' : 's'}.`);
      return true;
    });
  }

  function printBibliography(entries) {
    return perform(async () => {
      if (await invoke('print_bibliography', { entries, portrait, fontSize, color, layout: cardLayout })) setStatus('Bibliography print job completed.');
    });
  }

  function changeZoom(key, shortcut) {
    setInterfaceSettings(changeStoredZoom(localStorage, key, shortcut));
  }

  function changeSetting(key, value) {
    if (key === 'zoteroStyle') {
      setZoteroStyle(value);
      localStorage.setItem('zotero-style', value);
      return;
    }
    if (key === 'output') return changeDocumentOutput(value === 'document');
    if (key === 'arrangement') {
      setArrangement(value);
      localStorage.setItem('workspace-arrangement', value);
      return;
    }
    if (key in cardLayout) return changeCardLayout({ ...cardLayout, [key]: key === 'margin' ? Number(value) : value });
    if (key === 'highlightCard') {
      setHighlightCard(value);
      localStorage.setItem('reader-card-mode', value);
      return;
    }
    if (key === 'appearance' || key === 'newCardType') {
      localStorage.setItem(key === 'appearance' ? key : 'new-card-type', value);
      setPreferences(readPreferences(localStorage));
      return;
    }
    const setting = {
      zoom: 'interface-zoom', accent: 'accent-color', typewriter: 'typewriter-mode', manuscriptOutlineBar: 'manuscript-outline-bar', expositionFont: 'exposition-font',
      expositionWidth: 'exposition-width', expositionSpacing: 'exposition-spacing', expositionTextSize: 'exposition-text-size',
      researchColors: 'research-colour-labels', researchCards: 'research-cards', inbox: 'show-inbox', highlightsButton: 'zotero-highlights-button',
      colourMark: 'colour-mark', cardRows: 'card-rows', zettelIdStyle: 'zettel-id-style', cardOverflow: 'card-overflow',
    }[key];
    if (setting) {
      localStorage.setItem(setting, key === 'accent' ? accentColor(value) : String(value));
      setInterfaceSettings(interfacePreferences(localStorage));
      if (key === 'inbox' && value && !(railKeys ?? RAIL_DEFAULT).includes('inbox')) changeRailKeys(withInbox(railKeys ?? RAIL_DEFAULT));
      if (key === 'inbox' && !value && shownSmart === 'inbox') chooseFolder(null);
    }
  }

  function submitPrint(event) {
    event.preventDefault();
    printDialog.current.close();
    if (printScope === 'current') outputCard('review_card');
    else if (printScope === 'changed') printBatch(changedCards);
    else if (printFolder) printBatch(printable.filter(entry => entry.id.startsWith(printFolder + '/')));
  }
  links.current = {
    candidates: () => linkPickerItems(vault?.cards ?? []),
    title: target => linkTitle(vault?.cards ?? [], target),
    follow(value, wiki, sourceSide, sourcePane) {
      if (busy) return;
      const source = sourceSide ?? (activeCard.current?.external ? null : activeCard.current?.id);
      try {
        const zoteroLink = !wiki && vault && zoteroReaderLink(value);
        if (zoteroLink) { void openZoteroLink(zoteroLink, value.trim()); return; }
        if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) {
          void invoke('open_external_card_link', { value }).then(() => setStatus('Opened link.'), error => setStatus(String(error)));
          return;
        }
        const pdf = vault && pdfLink(value, wiki, source);
        if (pdf) {
          void (wiki ? openWikiPdf(pdf) : openPdf(pdf));
          return;
        }
        // A picture opens beside the card, as a PDF does; any other file is shown in Finder.
        const file = vault && (sourceSide || !activeCard.current?.external) && fileLink(value, wiki, source ?? cardPlace(activeCard.current));
        if (file) {
          if (isPicturePath(file)) void openPdf({ id: file });
          else void revealLibraryItem(file);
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
      <EditorTabs tabs={tabs.map(tab => cardsById.get(tab.id) ?? tab)} active={selected} busy={busy} quiet={manuscriptTabs}
        focused={focusedPane === id} onTearOff={detachEditor} onBeside={() => openBeside(active, null, group, 'mirror')}
        onInspector={() => setSidePreview(value => !value)} inspectorVisible={sidePreview}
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
      </div>
      {tabs.map(tab => <SideEditor key={tab.id} tab={tab} group={id} active={tab.id === selected} color={cardsById.get(tab.id)?.color ?? null}
        busy={busy} source={source} typewriter={interfaceSettings.typewriter} document={sideEditors.current.get(tab.id)} actions={actions} />)}
    </section> };
  }

  const ribbonColor = ribbonEntry &&
    <ColorDot color={ribbonEntry.color ?? ribbonDraftFields.color} disabled={busy} onChange={async value => {
      if (await actions.current.changeCardMetadata('color', value)) {
        setStatus(value ? `Colour label: ${value}.` : 'Colour label removed.');
      }
    }} />;
  const ribbonDetails = ribbonEntry && <TagBox key={`tags:${ribbonKey}`} tags={vaultThemes} cardTags={ribbonTags} disabled={busy}
      onTag={async tag => {
        const changed = await actions.current.changeCardMetadata('theme', tag);
        if (changed) setStatus(`Tagged #${tag}.`);
        return changed;
      }}
      onFind={tag => { chrome.current.search(); setQuery(`#${tag}`); }}
      onRemove={tag => actions.current.changeCardMetadata('removeTag', tag)} />;

  const historyButton = historyOn && vault && <button type="button" className={focusWriting ? 'chrome-icon-button' : 'chrome-title-button'}
    title="Writing History" aria-label="Writing History" onClick={() => openAuthorTool('Writing History')}>
    <ChromeIcon name="writingHistory" /></button>;
  // A manuscript keeps the cards' layout (ribbon under the title bar, tabs over the writing): before 17 Dec opening
  // one moved the ribbon into the title bar and the tabs above the sidebar, and the window jumped each way.
  const expositionChrome = false;
  const workshopAction = writerOn ? [
    { label: 'Writer’s Workshop…', disabled: busy || !card?.id, run: () => openAuthorTool('Workshop') },
  ] : [];
  function switchResearchPane(mode) {
    if (focusWriting) updateWritingFocus(false);
    showManuscriptPane(mode);
  }
  const manuscriptActions = <ChromeMenu label="Exposition actions" icon="moreCircle" bare iconSize={16} items={[
    { label: 'Save', disabled: busy, run: () => perform(() => persistCard(true)) },
    { label: 'Save a Copy', disabled: busy || !vault, run: saveManuscriptCopy },
    { label: 'File History…', disabled: busy || !card?.id || card.external, run: showFileHistory },
    '-',
    ...(researcherOn ? [{ label: 'Research Desk', disabled: busy || !card?.id, run: () => setDeskOpen(true) }] : []),
    ...(highlightsOn ? [{ label: 'Import Zotero Highlights…', disabled: busy, run: showZoteroHighlights }] : []),
    { label: 'Cite Zotero Source…', disabled: busy, run: () => actions.current.selectionZotero() },
    { label: 'Update Bibliography', disabled: busy, run: updateBibliography },
    ...workshopAction,
    ...(writerOn ? [
      { label: bookFor(card?.id) ? 'Compile Manuscript…' : 'Compile…', disabled: busy || !manuscripts.length, run: () => bookFor(card?.id) ? compileBook(bookFor(card.id)) : openAuthorTool('Compile Expositions') },
      { label: 'Compare Drafts…', disabled: busy || !manuscripts.some(m => m.id !== card?.id), run: () => openAuthorTool('Compare Expositions') },
      { label: 'Cross-reference…', disabled: busy, run: () => openAuthorTool('Cross-reference') },
    ] : []),
    { label: 'Quote a Card…', disabled: !quoteCard, run: () => quoteCard?.() },
    { label: 'Open Card Beside…', disabled: busy || !vault, run: () => setQuickOpen({ beside: true }) },
    { label: 'Open Research in Maps', disabled: busy || !vault, run: () => {
      const groups = outline.map(section => ({ title: section.title, cards: cardsInStack(section.key) }));
      if (groups.some(group => group.cards.length)) makeResearchBoard(groups);
      else { showManuscriptPane('stack'); openMaps(); }
    } },
    '-',
    { label: expositionPane === 'preview' ? 'Show Research' : 'Show Preview', run: () => showManuscriptPane(expositionPane === 'preview' ? 'stack' : 'preview') },
    { label: source ? 'Show Live Editor' : 'Show Markdown Source', disabled: busy, run: toggleEditorSource },
    { label: 'Export PDF…', disabled: busy, run: () => outputCard('export_pdf') },
    ...(printSupported ? [{ label: 'Print or Save PDF…', disabled: busy, run: showPrintDialog }] : []),
  ]} />;
  const primaryTabs = <EditorTabs tabs={editorTabs} active={card?.id} busy={busy} manuscript={manuscriptTabs}
          quiet={false} label="Open tabs"
          focused={focusedPane === 'primary'} onTearOff={detachEditor}
          onManuscriptDrag={(transfer, tab) => writeManuscriptDrag(transfer, [tab.id], allCards)}
          onReturnTab={label => {
            if ([...detachedEditors.current.values()].includes(label)) {
              void invoke('editor_window_request_return', { label }).catch(error => setStatus(String(error)));
            }
          }}
          onBeside={card?.id && !card.external && !card.manuscript ? () => openBeside(card, null, null, 'mirror') : null}
          onInspector={!manuscriptOpen ? (sideGroups.length ? () => setSidePreview(value => !value) : () => hideMainPreview(!previewHidden)) : null}
          inspectorVisible={sideGroups.length ? sidePreview : !previewHidden}
          onSelect={openCard} onClose={closeTab} onNew={() => newCard(manuscriptTabs)}
          onMenu={(tab, event) => showWorkspaceMenu(event, [
            ...(tab.id && tab.manuscript && !tab.external ? [
              ['Rename Exposition…', () => setManuscriptLibrary({ mode: 'rename', id: tab.id })],
              ['Move Exposition…', () => setManuscriptLibrary({ mode: 'move', id: tab.id })],
            ] : []),
            ...(tab.id && !tab.manuscript && !tab.external ? [['Open Beside', () => openBeside(tab, null, null, tab.id === card?.id ? 'mirror' : undefined)]] : []),
            ...(tab.id && !tab.external ? [['Move to New Window', () => detachEditor(tab)]] : []),
            ...(tab.id && !tab.external ? [['Reveal in Library', () => revealInLibrary(tab)]] : []),
            ['Close Tab', () => closeTab(tab)],
            ...(closedTabs.current.length ? [['Reopen Closed Tab', () => chrome.current.reopenTab()]] : []),
          ])} />;
  const cardRibbon = <CardTypeBar current={ribbonType} exposition={manuscriptOpen} editingReference={Boolean(focusedSide)} titleRow={expositionChrome}
        onType={changeRibbonType}
        onExposition={showExposition} flashcards={vault ? { open: flashcardsOpen, due: flashcardsDue, toggle: () => setFlashcardsOpen(open => !open) } : null}
        trailing={manuscriptOpen && !flashcardsOpen && <div className="exposition-controls">
          {(sideGroups.length > 0 || reading) && <div className="exposition-pane-tabs" role="group" aria-label="Beside the writing">
            <button type="button" aria-pressed={!readerShown && expositionPane === 'stack'} onClick={() => showManuscriptPane('stack')}>Research</button>
            {sideGroups.length > 0 && <button type="button" aria-pressed={!readerShown && expositionPane === 'cards'} onClick={() => showManuscriptPane('cards')}>Cards</button>}
            {reading && <button type="button" aria-pressed={readerShown} onClick={showBook}>{isPicturePath(reading.id) ? 'Picture' : 'Reading'}</button>}
          </div>}
          <button type="button" className="chrome-icon-button" aria-label="Research pane" aria-pressed={readerShown || rightMode !== 'hidden'}
            title={readerShown || rightMode !== 'hidden' ? 'Hide the pane beside the writing' : 'Show research pane'}
            onClick={() => showManuscriptPane(!readerShown && rightMode === 'hidden' ? lastRightMode.current : 'hidden')}><ChromeIcon name="inspector" /></button>
          {researcherOn && <button type="button" className="chrome-icon-button" aria-label="Research Desk" aria-pressed={deskOpen}
            title={deskOpen ? 'Back to writing' : 'Research Desk: chapters, themes and sources'} onClick={() => setDeskOpen(open => !open)}><ChromeIcon name="desk" /></button>}
          <button type="button" className="chrome-icon-button" aria-label="Focus Writing" title="Focus Writing (⇧⌘↩)"
            onClick={() => updateWritingFocus(true)}><ChromeIcon name="focus" /></button>
          {manuscriptActions}
        </div>}>
        {highlightsOn && interfaceSettings.highlightsButton && outputEntry && !manuscriptOpen && !outputEntry.external &&
          <button type="button" className="chrome-icon-button" aria-label="Import Zotero Highlights" disabled={busy} onClick={showZoteroHighlights} title="Import Zotero Highlights…"><ChromeIcon name="mark" size={15} /></button>}
        {outputEntry && !manuscriptOpen && ribbonType === 'research' && !outputEntry.external &&
          <button type="button" className="chrome-menu-button" disabled={busy} onClick={showZoteroPicker}><ChromeIcon name="cite" /><span>Cite Zotero…</span></button>}
        {vault && ribbonType === 'research' && <button type="button" className="chrome-menu-button" disabled={busy}
          title="New Research card from this card’s source (⌘⇧D)" onClick={sameBook}><ChromeIcon name="bibliography" /><span>Same Book…</span></button>}
        {outputEntry?.id && !focusedSide && !manuscriptOpen && !outputEntry.external && ['research', 'bibliography'].includes(ribbonType) &&
          <button type="button" className="chrome-menu-button" disabled={busy} title="Your own numbered card, linked to this source"
            onClick={() => newLinkedIdea()}><ChromeIcon name="zettel" /><span>New Idea</span></button>}
        {ribbonEntry && !manuscriptOpen && cardFlashcards.id === ribbonEntry.id && cardFlashcards.list.length > 0 &&
          <ChromeMenu label={`${cardFlashcards.list.length} ${cardFlashcards.list.length === 1 ? 'flashcard' : 'flashcards'}`} items={() => cardFlashcards.list.map(id => ({
            label: cardsById.get(id)?.title ?? id, run: () => { const entry = cardsById.get(id); if (entry) openBeside(entry, null, undefined, undefined, true); } }))} />}
        {ribbonColor}
        {ribbonType === 'zettel' ? <ZettelControls key={`zettel:${ribbonKey}`} number={ribbonDraftFields.number ?? ribbonEntry.number}
          busy={busy} onBranch={() => createRelatedZettel(false)} onContinue={() => createRelatedZettel(true)}
          onNumber={value => changeCardMetadata('number', value)}
          onAutoNumber={() => changeCardMetadata('autoNumber', zettelTimestamp(interfaceSettings.zettelIdStyle))}>
          {ribbonDetails}
        </ZettelControls> : ribbonDetails}
        {!writing && ribbonType === 'quick' && <ChromeMenu label="Promote" icon="promote" items={[
          { label: 'Promote to Zettel (new top-level)', disabled: busy, run: () => changeRibbonType('zettel') },
          ...(promotionParents.length ? [{ label: 'Promote to Zettel, Branching From…', disabled: busy,
            run: () => promoteDialog.current.showModal() }] : []),
          { label: 'Promote to Research', disabled: busy, run: () => changeRibbonType('research') },
        ]} />}
        {vault && !manuscriptOpen && !media && <ChromeMenu label="Templates" icon="draft" disabled={busy}
          items={[...cardTemplates.map(template => ({ label: template.title, run: () => beginDraft(template.kind, folder, template) })),
            '-', { label: 'Same Book…', run: () => void sameBook() }, { label: 'New Source…', run: () => openNewSource() }]} />}
      </CardTypeBar>;

  // Manuscripts have no outline on the left (Wilbur, 12 Dec): the Research pane on the right lists the chapters and
  // sections, moves them and takes cards, so the writing has the left and middle to itself.

  return <>
    {!focusWriting && <TitleBar historyButton={historyButton} libraryVisible={libraryVisible} onToggleLibrary={() => chrome.current.toggleLibrary()}
      zoom={interfaceSettings.zoom} workspace={expositionChrome ? cardRibbon : null}
      canBack={Boolean(historyTarget(-1))} canForward={Boolean(historyTarget(1))}
      onBack={() => chrome.current.navigate(-1)} onForward={() => chrome.current.navigate(1)}
      onSearch={vault ? () => setQuickOpen({ pane: focusedPane, append: false }) : null}
      arrangement={arrangement} arrangements={arrangements} onArrangement={readerExpanded ? null : value => {
        setArrangement(value);
        localStorage.setItem('workspace-arrangement', value);
        if (manuscriptOpen && !readerShown) showManuscriptPane('preview');
        else if (sideGroups.length) setSidePreview(true);
        else hideMainPreview(false);
      }}
      writingOnly={manuscriptOpen ? rightMode === 'hidden' : sideGroups.length ? !sidePreview : previewHidden}
      onWritingOnly={readerExpanded || readerShown ? null : on => {
        if (manuscriptOpen) showManuscriptPane(on ? 'hidden' : 'preview');
        else if (sideGroups.length) setSidePreview(!on);
        else hideMainPreview(on);
      }}
      cardActions={() => [
        ...cardFlashcardActions(),
        ...(card?.id && !card.external && !focusedSide ? [{ label: 'File History…', disabled: busy, run: showFileHistory }] : []),
        { label: 'Save PDF', disabled: !outputEntry?.id || busy, run: () => void savePdfBeside() },
        { label: 'Export PDF…', disabled: !outputEntry || busy, run: () => outputCard('export_pdf') },
        '-',
        { label: source ? 'Show Live Editor' : 'Show Markdown Source', disabled: !outputEntry || busy, run: toggleEditorSource },
        { label: 'New Card from Same Book…', disabled: !vault || busy, run: () => void sameBook() },
        { label: 'New Linked Idea from Current…', disabled: !outputEntry?.id || outputEntry.external || outputEntry.manuscript || Boolean(focusedSide) || busy, run: () => void newLinkedIdea() },
        { label: 'Insert or Edit Diagram…', disabled: !outputEntry || busy, run: editDiagram },
        { label: 'Quick Add…', disabled: busy, run: () => setCapture({ clip: {} }) },
        { label: 'Open Markdown File…', disabled: !vault || busy, run: openMarkdownFile },
        { label: 'Save', disabled: !outputEntry || busy, run: () => focusedSide ? sideEditors.current.get(focusedSide.id)?.save(true) : saveCard() },
        ...(card && !focusedSide && !documentOnly ? [{ label: 'Save As…', disabled: busy, run: saveCardAs }] : []),
        ...(outputEntry?.id && !outputEntry?.external && !documentOnly ? [
          { label: 'Reveal in Library', disabled: busy, run: () => revealInLibrary(outputEntry) },
          { label: 'Add This Card to Index…', disabled: busy, run: () => libraryActions.addToIndex(outputEntry) },
        ] : []),
      ]}
      onPrint={printSupported ? showPrintDialog : null} printDisabled={!vault || busy} />}
    {expositionChrome && vault && primaryTabs}
    <main data-colour-mark={interfaceSettings.colourMark} data-card-rows={interfaceSettings.cardRows} className={`workspace tauri-workspace chrome-layout${manuscriptOpen ? ' exposition-workspace' : ''}${reading ? ' reading-workspace' : ''}${readerExpanded ? ' reading-expanded' : ''}${libraryVisible && !focusWriting ? '' : ' sidebars-hidden'}${focusWriting ? ' focus-writing' : ''}${cardListVisible ? '' : ' card-list-hidden'}`}>
      <aside id="card-library" className="library chrome-library" aria-label="Card library" hidden={readerExpanded || !libraryVisible || focusWriting}>
        <IconRail items={railList}
          current={canvasOpen ? (flashcardsOpen ? 'flashcards' : debateOpen && debateOn ? 'debate' : 'boards') : media ? 'media' : shownSmart ?? (!manuscriptList && !shownFolder && !searchQuery ? 'all' : null)}
          onRefresh={refreshNotes} refreshDisabled={!vault || busy || refreshing} navigationDisabled={!vault || busy}
          onSelect={(key, trigger) => {
            if (!vault || busy) return;
            if (flashcardsOpen && !['boards', 'debate', 'flashcards', 'search'].includes(key)) void setFlashcardsOpen(false);
            if (key === 'all') chooseFolder(null);
            else if (key === 'media') { chrome.current.leaveSearch(); setMedia(true); }
            else if (key === 'search') chrome.current.search();
            else if (key === 'boards') {
              trigger.focus({ preventScroll: true });
              setMapOpen(open => !open);
            }
            else if (key === 'debate') {
              trigger.focus({ preventScroll: true });
              setDebateOpen(open => !open);
            }
            else if (key === 'flashcards') {
              trigger.focus({ preventScroll: true });
              setFlashcardsOpen(open => !open);
            }
            else if (key === 'index' || key === 'bibliography') void openReference(key);
            else chooseSmart(key);
          }}
          onSettings={() => setSettingsOpen(true)}
          layout={railKeys} onLayout={changeRailKeys}
          onCustomize={(event, items) => setBesideMenu({ x: event.clientX, y: event.clientY, items, trigger: event.currentTarget })} />
        {flashcardsOpen && vault && cardListVisible && libraryVisible && !readerExpanded && !focusWriting && <div className="chrome-list-column">
          <LibraryWidthHandle onCollapse={() => chrome.current.toggleLibrary()} />
          <div className="flash-side" ref={setDeckSide} />
        </div>}
        <div className="chrome-list-column" hidden={!cardListVisible || flashcardsOpen}>
        <LibraryWidthHandle onCollapse={() => chrome.current.toggleLibrary()} />
        <LibraryHeader busy={busy}
          title={media ? 'Attachments' : search.cardSearch ? searchFolder?.split('/').at(-1) ?? 'Search' : manuscriptList ? 'Exposition' : smartInfo?.title ?? shownFolder?.split('/').at(-1) ?? (vault ? 'Unfiled' : 'Card Library')}
          newLabel={media ? 'Add Files' : inSources ? 'New Source' : 'New Card'} onNew={vault && !busy && (media || !manuscriptList) ? () => media ? void addAttachments() : inSources ? openNewSource() : newCard(false, folder) : null}
          onAllCards={!busy && (media || !manuscriptList) && (shownManuscriptFolder || manuscriptOpen && (shownFolder || shownSmart || media || search.cardSearch)) ? () => chooseFolder(null) : null}
          tags={!media && !manuscriptList ? vaultThemes : []} onTag={tag => { chrome.current.search(); setQuery(`#${tag}`); }}
          onPrint={printSupported && !manuscriptList && !media ? () => printBatch(listed.filter(entry => !entry.manuscript)) : null} printDisabled={busy || !listed.some(entry => !entry.manuscript)}
          sorts={SORTS} sort={librarySort} onSort={!manuscriptList && !media && vault && !bestFirst ? chooseSort : null} />
        {/* A folder inside a folder shows where it is, each step clickable (the tree shows a top-level folder plainly). */}
        {vault && !media && !search.cardSearch && !manuscriptList && shownFolder?.includes('/') && <nav className="library-path" aria-label="Folder path">
          {shownFolder.split('/').slice(0, -1).map((name, index, parts) => {
            const path = parts.slice(0, index + 1).join('/');
            return <React.Fragment key={path}>
              <button type="button" disabled={busy} title={path} onClick={() => chooseFolder(path)}>{name}</button>
              <span aria-hidden="true">›</span>
            </React.Fragment>;
          })}
          <span aria-current="location">{shownFolder.split('/').at(-1)}</span>
        </nav>}
        {search.cardSearch && <div className="search-scope" role="group" aria-label="Search scope">
          {folder && <button aria-pressed={!entireVault} title={folder + ' and subfolders'} onClick={() => setEntireVault(false)}>This Folder</button>}
          <button aria-pressed={!searchFolder} onClick={() => setEntireVault(true)}>Entire Vault</button>
        </div>}
        {search.field && <div className="chrome-search-row">
          <input id="search" className="chrome-search" ref={searchField} type="search" title={media ? 'Find an attachment' : 'Combine text, #tags, folder:"Church Fathers", type:research and source:Augustine'}
            placeholder={media ? 'Find an attachment' : 'Text, #tag, folder:, type:, source:'}
            aria-label={media ? 'Find an attachment' : 'Search cards'} value={query} disabled={!vault} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); setSearching(false); event.currentTarget.blur(); } }} />
          {!media && <button type="button" className="chrome-icon-button chrome-search-end" title="End search" aria-label="End search"
            onClick={() => { setQuery(''); setSearching(false); }}><ChromeIcon name="close" size={13} /></button>}
        </div>}
        {media ? <MediaLibrary key={vault?.session} vaultKey={vault && recovery.current.key}
          revision={mediaRevision} query={searchQuery} active={reading?.id} open={openPdf} busy={busy}
          rename={renameAttachment} reveal={libraryActions.reveal} /> :
          <div className="library-results" ref={manuscriptResults} tabIndex={shownManuscriptFolder ? -1 : undefined}
            onKeyDown={shownManuscriptFolder ? browseParentManuscriptFolder : browseParentLibraryFolder}>
            {/* In Exposition the sidebar is your writing only: Manuscripts and Documents (Wilbur, 18 Dec). */}
            {vault && manuscriptList && <ExpositionList key={`ExpositionList:${vault.session}`} root={expositionFolder} folders={folders} manuscripts={manuscripts} colours={folderLabels}
              draft={card && !card.id && card.draftKind === 'manuscript' ? card : null} active={card?.id} vaultKey={vaultKey} revision={orderRevision} busy={busy}
              openBook={openBook} open={entry => entry && openCard(entry)} newDocument={() => newCard(true, expositionFolder)}
              newManuscript={() => libraryActions.newBook(expositionFolder)} newChapter={book => newCard(true, book)}
              menu={expositionMenu} saveOrder={(book, ids, expected) => perform(async () => {
                try { await saveChapterOrder(vaultKey, book, ids, expected); setStatus('Saved the chapter order.'); return true; }
                finally { setOrderRevision(revision => revision + 1); }
              })} />}
            {/* Folders and cards are one list in one scroll (Wilbur, 17 Dec); choosing a folder starts it at the top. */}
            {vault && !manuscriptList && <FolderBrowser key={`FolderBrowser:${vault.session}`} layout="tree" searching={Boolean(searchQuery)} folders={folders} cards={vault.cards} colours={folderLabels}
              storageKey={vaultKey} smart={shownSmart} chooseSmart={chooseSmart} counts={counts} boards={boards} actions={libraryActions} lists={false}
              onExposition={() => manuscriptOpen ? chooseFolder(expositionFolder) : showExposition()} manuscriptCount={manuscripts.filter(entry => isExposition(entry.id)).length} expositionCards={expositionCardsFolder}
              expositionRoot={expositionFolder} expositionSelected={Boolean(shownManuscriptFolder)} selected={shownManuscriptFolder ?? shownFolder}
              choose={chooseFolder} busy={busy} hidden={readerExpanded || media || writing || search.cardSearch} />}
            {!manuscriptList && <CardList entries={search.waiting ? [] : listed} allCards={allCards} draft={libraryDraft} selected={outputEntry?.id} primary={card?.id} busy={busy} actions={actions}
              manuscriptFolder={shownManuscriptFolder}
              showColors={!/^Research(?:\/|$)/i.test(shownFolder ?? '') || interfaceSettings.researchColors}
              showTheme={!manuscriptList}
              emptyMessage={vault && search.cardSearch ? (search.typed ? 'No matching cards or writing.' : 'Search text or combine #tags, folder:, type: and source:.')
                : shownManuscriptFolder ? (manuscriptSubfolders.length ? null : 'No expositions in this folder.')
                  : vault && !searchQuery && !shownFolder ? smartInfo?.empty ?? 'No Markdown cards here yet.' : null}
              scope={`${vault?.session}|${manuscriptList}|${shownManuscriptFolder ?? shownFolder ?? ''}|${shownSmart ?? ''}|${searchQuery}`}
              favorites={favorites} onToggleFavorite={toggleFavorite} onReveal={libraryActions.reveal} onCopyDeepLink={copyDeepLink} fileActions={libraryActions} folders={folders}
              here={shownManuscriptFolder ?? shownFolder ?? ''}
              onPrint={printSupported && !manuscriptList ? printLibraryCards : null} />}
            {vault && !manuscriptList && (shownFolder || searchQuery) && <MediaLibrary key={`MediaLibrary:${vault.session}`} vaultKey={recovery.current.key} revision={mediaRevision}
              results={Boolean(searchQuery)} query={searchQuery} folder={searchQuery ? searchFolder : shownFolder ?? shownManuscriptFolder} showHeading={filtered.length > 0} active={reading?.id} open={openPdf} busy={busy}
              rename={renameAttachment} reveal={libraryActions.reveal} />}
          </div>}
        </div>
      </aside>
      <div className="chrome-editor-column">
      {focusWriting && <>{!(focusPinned && researchVisible) && <div className="exposition-hover-edge" aria-hidden="true"
        onPointerEnter={() => peekResearch(true)} onPointerLeave={() => peekResearch(false)} />}
      <div className="exposition-focus-controls">
        {historyButton}
        <button type="button" className="chrome-icon-button" aria-label="Full Screen" title="Toggle Full Screen"
          onClick={toggleFullscreen}><ChromeIcon name="fullscreen" /></button>
        <button type="button" className="chrome-icon-button" aria-label="Exit Focus Writing" title="Exit Focus Writing (Esc)"
          onClick={() => updateWritingFocus(false)}><ChromeIcon name="focus" /></button>
        {manuscriptOpen && <button type="button" className="chrome-icon-button exposition-pin-button" aria-pressed={focusPinned}
          aria-label={focusPinned ? 'Unpin Research and Outline' : 'Pin Research and Outline'}
          title={focusPinned ? 'Unpin: research and outline show on hover' : 'Pin research and outline beside the writing'}
          onClick={toggleFocusPinned}><ChromeIcon name="pin" /></button>}
        {!(focusPinned && researchVisible) && <button type="button" className="chrome-icon-button exposition-peek-button" aria-label="Show Research" aria-controls="exposition-research"
          aria-expanded={researchPeek} title="Show research while you write" onPointerEnter={() => peekResearch(true)}
          onPointerLeave={() => peekResearch(false)} onClick={() => peekResearch(true)}><ChromeIcon name="inspector" /></button>}
      </div></>}
      {!expositionChrome && !readerExpanded && !focusWriting && (!canvasOpen || flashcardsOpen) && cardRibbon}
      <WorkspaceSplit arrangement={researchVisible ? 'editor-left' : arrangement} research={researchVisible}
        overlay={focusWriting && !focusPinned} peek={researchPeek}
        onCollapse={readerShown ? null : researchVisible ? (focusWriting ? (focusPinned ? toggleFocusPinned : null) : () => showManuscriptPane('hidden'))
          : !manuscriptOpen ? (sideGroups.length ? (sidePreview ? () => setSidePreview(false) : null) : () => hideMainPreview(true)) : null}
        reader={readerShown} expanded={readerExpanded} zoom={interfaceSettings.zoom}
        writingOnly={(canvasOpen && !(mapOpen && researchVisible) && !(sourceBeside && readerShown)) || !readerShown && !focusWriting && (manuscriptOpen ? expositionPane === 'cards' || expositionPane === 'hidden' : Boolean(sideGroups.length ? !sidePreview : previewHidden))}>
      <WritingPanes hidden={readerExpanded} focused={focusedPane} focus={setFocusedPane}
        hideBeside={manuscriptOpen && (focusWriting || expositionPane !== 'cards')}
        panes={[{ id: 'primary', title: card?.title ?? 'Writing', content:
      <section id="writing-pane" className="work-area" aria-label="Card workspace" hidden={readerExpanded}
        data-manuscript={manuscriptOpen || undefined} data-exposition-font={interfaceSettings.expositionFont}
        data-exposition-width={interfaceSettings.expositionWidth} data-exposition-spacing={interfaceSettings.expositionSpacing}
        style={{ '--exposition-text-scale': interfaceSettings.expositionTextSize }}>
        {mapOpen && vault && <MapView key={vaultSession} saveMap={saveMap} manuscripts={manuscripts} sendResearch={sendMapResearch}
          createSection={manuscriptOpen && !busy ? async (board, group, level) => {
            if (await createResearchSection({ group: { board, id: group.id }, title: group.title, level })) setMapOpen(false);
          } : null}
          dropResearch={researchVisible && canEditStacks && !busy ? (key, ids) => placeResearchCards(key, { ids }) : null}
          showMenu={showWorkspaceMenu} copyDeepLink={copyDeepLink} reveal={revealLibraryItem} vaultKey={recovery.current.key} cards={vault.cards} boardId={mapBoard} chooseBoard={chooseMap}
          busy={busy} portrait={portrait} close={() => setMapOpen(false)}
          openCard={entry => { if (!busy) openBeside(entry, null, undefined, undefined, true); }}
          onCreatedCard={entry => setVault(previous => previous && ({
            ...previous, cards: [...previous.cards.filter(item => item.id !== entry.id), entry] }))} />}
        {debateOpen && debateOn && vault && !mapOpen && <DebateView vaultKey={recovery.current.key} cards={vault.cards} showMenu={showWorkspaceMenu}
          busy={busy} portrait={portrait} close={() => setDebateOpen(false)}
          openCard={entry => { if (!busy) openBeside(entry, null, undefined, undefined, true); }}
          onCreatedCard={entry => setVault(previous => previous && ({
            ...previous, cards: [...previous.cards.filter(item => item.id !== entry.id), entry] }))} />}
        {deskOpen && researcherOn && manuscriptOpen && vault && <DeskView load={loadDesk} revision={`${vaultSession}:${card?.id ?? ""}`}
          themes={(notes, tag) => researcher('deskThemes', notes, tag)} close={() => setDeskOpen(false)}
          openCard={id => { const entry = cardsById.get(id); if (entry && !busy) openBeside(entry, null, undefined, undefined, true); }} />}
        {flashcardsOpen && vault && <FlashcardsView vaultKey={recovery.current.key} side={deckSide}
          busy={busy} portrait={portrait} close={() => setFlashcardsOpen(false)}
          ankiTools={community.commands.filter(command => command.id.startsWith('flashcards-anki:'))}
          runTool={id => void invoke('addon_run', { id }).catch(error => setStatus(String(error.message ?? error)))}
          files={{ moveCards: libraryActions.moveCards, moveFolder: libraryActions.moveFolder, renameFolder: libraryActions.renameFolder,
            cardsIn: folder => vault.cards.filter(entry => entry.id.startsWith(`${folder}/`)) }}
          offer={cardOffer} tookOffer={() => setCardOffer(null)}
          // Flashcards covers the main editor, so the main card itself opens as a mirror beside instead of focusing behind it.
          openCard={path => { const entry = cardsById.get(path); if (entry && !busy) openBeside(entry, null, undefined, activeCard.current?.id === entry.id ? 'mirror' : undefined, true); }}
          openLink={(value, wiki, source) => {
            // A link on a flashcard follows like one in the editor, read from the flashcard's own place in the vault.
            if (busy) return;
            try {
              const zoteroLink = !wiki && zoteroReaderLink(value);
              if (zoteroLink) { void openZoteroLink(zoteroLink, value.trim()); return; }
              if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) { void invoke('open_external_card_link', { value }).catch(error => setStatus(String(error))); return; }
              const pdf = pdfLink(value, wiki, source);
              if (pdf) { void (wiki ? openWikiPdf(pdf) : openPdf(pdf)); return; }
              const { entry, heading, newTitle } = resolveCardLink(value, wiki, source, vault?.cards ?? []);
              if (entry) openBeside(entry, heading, undefined, activeCard.current?.id === entry.id ? 'mirror' : undefined, true);
              else if (newTitle) void openMissingWikiCard(newTitle);
            } catch (error) { setStatus(error.message); }
          }} />}
        <div className="map-hidden-writing" style={{ display: canvasOpen ? 'none' : 'contents' }}>
        {vault && !expositionChrome && primaryTabs}
        <div className="empty" hidden={!!card}>
          <div className="blank-card" aria-hidden="true"><span /><span /><span /></div>
          <h1>{vault ? 'Select a card' : 'Open a vault'}</h1>
          {!vault && <button className="primary" onClick={chooseVault} disabled={busy}>Choose Folder</button>}
        </div>
        <ManuscriptEditorRow hidden={!card} outline={null}>
        <div className="editor">
          <div className="chrome-visually-hidden"><p id="card-path">{card?.id}</p><h1 id="card-title">{card?.title}</h1></div>
          {interfaceSettings.manuscriptOutlineBar && <ManuscriptChapterTabs sections={outline} current={currentSection} select={selectSection}
            folds={folds} jump={section => {
              setOutlineCurrent(section.key);
              editor.current.revealLine(section.line, true);
            }} toggle={(line, next) => editor.current.toggleSection(line, next)} expand={() => editor.current.expandSections()} />}
          {/* Swift's colour label along the top of the writing (Cardify.swift, MarkdownEditor overlay). */}
          {/* The main card's own colour, whichever pane has focus (the ribbon follows focus; this bar doesn't). */}
          {card && !manuscriptOpen && mainColor && <div className="editor-color-bar" data-color={mainColor} aria-hidden="true" />}
          {/* The quiet card count sits in the corner, or beside Show Metadata when that bar is there (it covered it, 17 Dec). */}
          {cardOverflowing && interfaceSettings.cardOverflow === 'note' && !(hasMetadata || (dirty && saveProblem)) && overflowNote}
          {cardOverflowing && interfaceSettings.cardOverflow !== 'note' && <div className="card-overflow-notice" role="status">
            <span>{interfaceSettings.cardOverflow === 'stop'
              ? `The card is full (${cardPages} cards printed). Typing is paused; delete text or continue on a new card.`
              : `This text runs onto ${cardPages} printed cards.`}</span>
            <button type="button" disabled={busy} onClick={() => ribbonType === 'zettel' ? createRelatedZettel(true) : newLinkedIdea(false)}>
              {ribbonType === 'zettel' ? 'Continue in a new Zettel' : 'New linked card'}</button>
          </div>}
          {(hasMetadata || (dirty && saveProblem)) && <div className="editor-metadata-bar">
            {cardOverflowing && interfaceSettings.cardOverflow === 'note' && overflowNote}
            {hasMetadata && <button type="button" disabled={busy} onClick={() => {
              const next = !showMetadata;
              localStorage.setItem('show-card-metadata', String(next));
              setShowMetadata(next);
              editor.current.focus();
            }}>{showMetadata ? 'Hide Metadata' : 'Show Metadata'}</button>}
            {dirty && saveProblem && <button type="button" disabled={busy} onClick={manuscriptOpen ? saveManuscriptCopy : saveCardAs}>Save a Copy</button>}
          </div>}
          {findMode && <form className="editor-find" onSubmit={event => {
            event.preventDefault();
            const action = event.nativeEvent.submitter?.value;
            findMatch(action === 'previous' ? -1 : 1, action === 'replace');
          }}>
            <input ref={findInput} aria-label="Find in document" placeholder="Find in document" type="search" value={findQuery}
              onChange={event => setFindQuery(event.target.value)} />
            {findMode === 'replace' && <input aria-label="Replace with" placeholder="Replace with" value={replacement}
              onChange={event => setReplacement(event.target.value)} />}
            <button type="submit" value="next">Next</button><button type="submit" value="previous">Previous</button>
            {findMode === 'replace' && <button type="submit" value="replace">Replace</button>}
            <button type="button" onClick={() => { setFindMode(null); findEditor()?.focus(); }}>Close</button>
          </form>}
          <div id="live-editor" ref={editorParent} onDragOverCapture={manuscriptOpen ? event => {
            if (busy || !researchDragEffect(event.dataTransfer)) return;
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'copy';
          } : undefined} onDropCapture={manuscriptOpen ? event => {
            if (busy || !researchDragEffect(event.dataTransfer)) return;
            event.preventDefault();
            event.stopPropagation();
            const entries = readResearchDrag(event.dataTransfer).ids.map(id => cardsById.get(id)).filter(Boolean);
            insertResearchLinks(entries, editor.current.positionAt(event.clientX, event.clientY) ?? undefined);
          } : undefined} />
        </div>
        </ManuscriptEditorRow>
        </div>
      </section> }, ...sideGroups.map(renderBesideGroup)]} />
      {readerShown && isPicturePath(reading.id) ? <PictureView key={reading.key} id={reading.id} expanded={readerExpanded}
        toggle={() => setReaderExpanded(value => !value)} close={closeReader} reveal={() => revealLibraryItem(reading.id)} /> :
      readerShown && reading.id.endsWith('.webclip') ? <WebStudy key={reading.key} source={reading} vaultKey={recovery.current.key}
        expanded={readerExpanded} toggle={() => setReaderExpanded(value => !value)} close={closeReader}
        created={entry => { if (vaultKey === recovery.current.key) showReaderCard(entry, false); }} /> :
      readerShown ? <PdfReader key={reading.key} source={reading} vaultKey={recovery.current.key} expanded={readerExpanded}
        toggleExpanded={() => setReaderExpanded(value => !value)} close={closeReader} rememberPage={rememberReaderPage}
        detach={detachReader} libraryCards={vault?.cards}
        preferredCardMode={highlightCard} changePreferredCardMode={value => changeSetting('highlightCard', value)}
        parentCard={card?.number} showReaderCard={showReaderCard} /> : researchVisible ?
        <ManuscriptResearch key={card?.id ?? card?.draftKey} cardText={interfaceSettings.researchCards} sections={outline} active={currentSection?.key} allCards={allCards} showColors
          vaultKey={vaultKey} vaultSession={vaultSession} manuscriptPath={manuscriptPath}
          paneMenu={[
            ...workshopAction,
            { label: 'Show Preview', run: () => switchResearchPane('preview') },
            { label: 'Hide Research', run: () => switchResearchPane('hidden') },
          ]}
          busy={busy} printCards={printSupported ? printBatch : null} makeBoard={canEditStacks ? makeResearchBoard : null}
          moveCard={canEditStacks && !busy ? moveResearchCard : null}
          moveTargets={stacks ? outline.filter(section => Object.hasOwn(stacks.piles, section.key)) : []}
          moveSection={!busy ? moveManuscriptSection : null}
          onPointerEnter={focusWriting && !focusPinned ? () => peekResearch(true) : undefined} onPointerLeave={focusWriting && !focusPinned ? () => peekResearch(false) : undefined}
          cardsFor={cardsInStack}
          progressFor={writingStats ? section => ({ words: writingStats.counts.get(section.key) ?? 0, goal: writingStats.goals.sections[section.title] ?? null }) : null}
          setGoalFor={manuscriptPath && !busy ? setSectionGoal : null}
          writing={writingStats?.text} showInWriting={at => editor.current.revealLine(writingStats.text.slice(0, at).split('\n').length)}
          folded={foldedStacks} setFolded={setFoldedStacks} reveal={stackReveal}
          foldersFor={key => researchBoard?.piles.find(pile => pile.id === stacks.piles[key])?.folders ?? []}
          groupsFor={key => researchBoard?.piles.find(pile => pile.id === stacks.piles[key])?.boardGroups ?? []}
          unlinkGroup={removeResearchGroup}
          makeSection={makeSection}
          context={showWorkspaceMenu}
          addGroup={canEditStacks && !busy ? key => setGroupAssignment({ key }) : null}
          select={selectSection} open={entry => {
            if (busy) return;
            if (focusWriting) updateWritingFocus(false);
            void openBeside(entry);
          }}
          insert={entry => void useResearchCard(entry)} cite={entry => void useResearchCard(entry, true)}
          add={canEditStacks && !busy ? openResearchPicker : null}
          remove={(key, entry) => void updateManuscriptStack(key, ({ boards, boardId }, pile) => detachCard(boards, boardId, pile, entry))}
          unlink={(key, folder) => void updateManuscriptStack(key, ({ boards, boardId }, pile) => {
            const board = boards.find(item => item.id === boardId);
            const target = board.piles.find(item => item.id === pile);
            if (target.folders?.includes(folder)) unlinkFolder(board, target, folder);
            return boards;
          })}
          place={canEditStacks && !busy ? placeResearchCards : null} /> :
        <CardPreview key={outputEntry?.id ?? outputEntry?.draftKey ?? ''} card={outputEntry} getText={getOutputText}
          compact watchPages={watchCardSize} onPages={setCardPages}
          enabled={!sideGroups.length || sidePreview} schedule={previewSchedule} portrait={outputPortrait} setPortrait={changePortrait}
          fontSize={fontSize} setFontSize={changeFontSize} color={color} busy={busy} vaultKey={vault && recovery.current.key}
          layout={cardLayout} changeLayout={changeCardLayout} document={outputDocument} documentOnly={documentOnly}
          changeDocument={changeDocumentOutput} cards={cardsById} openCard={actions.current.openFromLibrary}
          followLink={(value, wiki) => links.current.follow(value, wiki, focusedSide?.id, focusedGroup?.id)} />}
      </WorkspaceSplit>
      </div>
    </main>
    {!focusWriting && <StatusBar location={vault?.name ?? 'No vault'}
      breadcrumbs={vault && !locationEntry?.external && !reading?.zotero && <nav className="file-crumbs" aria-label="File location">
        <button disabled={busy} onClick={() => visitFolder(null)} title="Unfiled">{vault.name}</button>
        {crumbs.map((name, i) => {
          const path = crumbs.slice(0, i + 1).join('/');
          const writingFolder = path === expositionFolder;
          return <React.Fragment key={path}><span>›</span><button disabled={busy} title={writingFolder ? 'Exposition' : path}
            onClick={() => writingFolder || isExposition(path) ? chooseFolder(expositionFolder) : visitFolder(path)}>{writingFolder ? 'Exposition' : name}</button></React.Fragment>;
        })}
        {/* Ends with the open file's name, so it reads as that file's location, not the folder shown in the sidebar. */}
        {locationEntry?.id && <><span>›</span><span className="file-crumbs-file" title={locationEntry.id}>{entryName(locationEntry.id).replace(/\.md$/i, '')}</span></>}
      </nav>} locationItems={[
      { label: 'Choose Another Folder…', disabled: busy, run: chooseVault },
      // The open card first: this menu sits under the card being written (Wilbur's bug list).
      ...(vault && outputEntry?.id && cardsById.has(outputEntry.id) ? [{ label: `${REVEAL_LABEL}: “${(cardsById.get(outputEntry.id).title || entryName(outputEntry.id).replace(/\.md$/i, '')).slice(0, 40)}”`, run: () => revealLibraryItem(outputEntry.id) }] : []),
      ...(vault ? [{ label: REVEAL_LABEL.replace(/^Show/, 'Show Vault'), run: () => libraryActions.reveal('') }] : []),
    ]} status={status === 'Autosaved' || status === 'Saved' || status === 'Draft' ? '' : status}
      liveStatus={dirty && (!status || status === 'Autosaved' || status === 'Saved') ? 'Draft' : status}
      getText={() => outputEntry ? getOutputText() : ''} version={`${outputEntry?.id ?? outputEntry?.draftKey ?? ''}|${dirty}|${status}`}
      saved={!dirty} action={statusUndo && status === statusUndo.message ? { label: 'Undo', run: undoMove, disabled: busy } : null}
      goal={manuscriptPath && writingStats ? { open: setManuscriptGoals, manuscript: writingStats.goals.manuscript,
        daily: Number(localStorage.getItem(dailyGoalKey())) || null, today: writingStats.today ?? 0, words: writingStats.words } : null} />}
    {historyFile && <FileHistory file={historyFile} close={() => setHistoryFile(null)} restore={restoreFileText} />}
    {authorTool?.kind === 'Workshop' ? writerOn && authorTool.target.session === vault?.session &&
      <React.Suspense fallback={null}><Workshop key={vaultKey} vaultKey={vaultKey} current={authorTool.current}
        manuscripts={manuscripts} request={writer} snapshot={authorTool.target.snapshot.toString()}
        read={async id => {
          if (!cardsById.get(id)?.manuscript) throw Error('Missing chapter — ' + id);
          return id === authorTool.current ? authorTool.target.snapshot.toString() : invoke('read_card', { id });
        }}
        proof={chapters => invoke('workshop_proof', { chapters, color, layout: cardLayout })}
        open={id => { setAuthorTool(null); if (id !== card?.id) void openCard(cardsById.get(id)); else focusPrimary(); }}
        apply={edit => {
          const now = citationTarget(), before = authorTool.target;
          if (!now || now.session !== before.session || now.id !== before.id || !now.snapshot.eq(before.snapshot))
            throw Error('This draft changed. Reopen the Workshop to compare again.');
          if (edit.reference) {
            const at = now.target.selectionRange().to;
            const insert = edit.reference.label + '<!--nb-ref:book-' + edit.reference.id + '-->';
            edit = { changes:[{ from:at, insert }], caret:at+insert.length };
          }
          if (!now.target.editAtCursor(() => edit)) throw Error('The editor did not accept this change.');
          setAuthorTool(null);
          focusPrimary();
        }}
        close={() => { setAuthorTool(null); requestAnimationFrame(() => editor.current?.focus()); }} /></React.Suspense>
      : authorTool && <React.Suspense fallback={null}><AuthorDialog tool={authorTool} manuscripts={manuscripts} submit={submitAuthorTool} close={() => setAuthorTool(null)} /></React.Suspense>}
    {webLinkFor && <WebLinkDialog label={webLinkFor.label} save={link => webLinkFor.target.replaceSelection(link)}
      close={() => { setWebLinkFor(null); requestAnimationFrame(() => webLinkFor.target.focus?.()); }} />}
    {goalRequest && <GoalDialog request={goalRequest} save={goalRequest.save} close={() => setGoalRequest(null)} />}
    <LinkPeek cards={vault?.cards} sourceId={activeCard.current?.external ? null : activeCard.current?.id}
      onOpen={entry => { if (!busy) openBeside(entry, null); }} />
    <SettingsDialog open={settingsOpen} close={() => setSettingsOpen(false)} arrangements={arrangements} themePacks={themePacks}
      railChoices={railList} railKeys={railKeys} onRailKeys={changeRailKeys}
      importPack={pack => updateThemePacks([...themePacks.filter(item => item.id !== pack.id), pack], importedThemeId(pack, pack.themes[0]))}
      removePack={id => updateThemePacks(themePacks.filter(pack => pack.id !== id),
        preferences.appearance.startsWith(`pack:${id}:`) ? 'system' : preferences.appearance)}
      addons={cardAddons} templates={cardTemplates} importAddon={addon => updateCardAddons([...cardAddons.filter(item => item.id !== addon.id), addon])}
      removeAddon={id => updateCardAddons(cardAddons.filter(addon => addon.id !== id))}
      values={{ ...preferences, ...interfaceSettings, ...cardLayout, highlightsOn, highlightCard, zoteroStyle, output: documentOutput ? 'document' : 'card', arrangement }}
      change={changeSetting} vaultPath={vault?.path}
      vaultName={vault?.name ?? ''} onChooseFolder={() => { setSettingsOpen(false); chooseVault(); }}
      zoteroPlugin={highlightsOn ? { connected: Boolean(zoteroLink), show: () => invoke('zotero_plugin_show').catch(error => setStatus(String(error))) } : null}
      clipperCode={clipperCode} changeClipper={changeClipper} showClipperExtension={() => invoke('show_clipper_extension').catch(error => setStatus(String(error)))}
      revealLabel={REVEAL_LABEL} onShowFolder={vault ? () => libraryActions.reveal('') : null}
      onBeforeRestore={() => actions.current.prepareClose()} onRestored={() => actions.current.reopenVault()} />
    {capture && !settingsOpen && !citationRequest && <CaptureDialog key={capture.sourceId ?? ''} request={capture} vault={vault} save={saveCapture}
      chooseVault={chooseVault} close={() => setCapture(null)} library={librarySources} chooseSource={chooseLibrarySource}
      newSource={() => openNewSource()} />}
    {sourceForm && <SourceDialog initial={sourceForm.initial} save={saveSource} close={() => setSourceForm(null)}
      lookup={value => invoke('lookup_source', { value })}
      fromZotero={() => { setSourceForm(null); setCitationRequest({ book: true, forSource: true }); }}
      openSource={id => {
        const entry = cardsById.get(id);
        setSourceForm(null);
        if (entry) actions.current.openFromLibrary(entry);
      }} />}
    {citationRequest && (citationRequest.sources
      ? <CitationChoice title={citationRequest.title} sources={citationRequest.sources} close={() => setCitationRequest(null)}
        choose={source => {
          const request = citationRequest;
          setCitationRequest(null);
          void perform(async () => writeCitation(request, await citationText(source)));
        }} />
      : <ZoteroPicker highlights={citationRequest.highlights ? {
          load: async source => highlightProvider('prepare', await invoke('zotero_passages', {
            library: source.library, attachment: source.attachment,
          }), source, citationRequest.snapshot.toString()),
          insert: async (source, rows, options) => {
            const text = await highlightProvider('compose', rows, { ...source, cite: zoteroMarkdown(source.citation) || source.title }, options);
            if (highlightRequest.current !== citationRequest) return;
            if (citationRequest.target.selectionRange().to !== citationRequest.at) throw Error('The cursor moved. Reopen Zotero Highlights.');
            writeCitation(citationRequest, text);
          },
        } : null} book={citationRequest.book} read={citationRequest.read} style={zoteroStyle} close={() => setCitationRequest(null)}
        choose={async (source, locator, pdfPage) => {
          if (citationRequest.read && source.attachment) {
            setCitationRequest(null);
            await openZoteroReader(source, source.attachment);
            return;
          }
          if (citationRequest.read) {
            const path = source.library === 'personal' ? 'library' : `groups/${source.library}`;
            const value = source.attachment ? `zotero://open/${path}/items/${source.attachment}` : `zotero://select/${path}/items/${source.key}`;
            await invoke('open_external_card_link', { value });
            setCitationRequest(null);
            return;
          }
          if (citationRequest.forSource) {
            setCitationRequest(null);
            setSourceForm({ initial: { fields: { author: source.author ?? '', title: source.title ?? '' },
              pasted: (zoteroMarkdown(source.citation) || '').trim() } });
            return;
          }
          if (citationRequest.book) {
            rememberZotero(source);
            setCitationRequest(null);
            setCapture({ source });
            return;
          }
          const done = await perform(() => writeCitation(citationRequest, formatZoteroCitation(source, locator, pdfPage)), error => { throw error; });
          if (!done) throw new Error('The editor is busy. Try again.');
          rememberZotero(source);
        }} />)}
    {reference && vault && <ReferenceSheet key={reference} kind={reference} vaultKey={recovery.current.key} cards={cardsById} zoom={interfaceSettings.zoom}
      close={() => setReference(null)} newSubject={() => { setReference(null); setStatus(''); setIndexRequest({}); }}
      openCard={id => { setReference(null); const entry = cardsById.get(id); if (entry) void openCard(entry); }}
      convertRegister={plan => { setReference(null); void convertRegister(plan); }}
      newSource={() => { setReference(null); openNewSource(); }}
      addQuote={row => { setReference(null); void quoteFromBibliography(row); }}
      print={printSupported ? entries => { setReference(null); void (reference === 'index' ? printBatch(entries) : printBibliography(entries)); } : null} />}
    {indexRequest && <IndexSubjectSheet entry={indexRequest.entry} cards={cardsById} error={status} close={() => setIndexRequest(null)}
      save={saveIndexSubject} zoom={interfaceSettings.zoom} />}
    {vault && <FlashcardBoxHost vaultKey={recovery.current.key} openCard={made => openBeside(cardsById.get(made.id) ?? made, null, undefined, undefined, true)} />}
    {besideMenu && <PopupMenu x={besideMenu.x} y={besideMenu.y} items={besideMenu.items} close={focus => {
      setBesideMenu(null);
      if (focus) besideMenu.trigger.focus();
    }} />}
    <ConfirmDialog request={conversionPrompt} done={finishExpositionConversion} />
    {manuscriptLibrary && vault && <ManuscriptLibrary books={books} active={card?.id} initial={manuscriptLibrary} root={expositionFolder}
      folders={folders} manuscripts={manuscripts} vaultKey={vaultKey} orderRevision={orderRevision}
      open={openCard} create={folder => newCard(true, folder)}
      rename={(id, title) => organizeManuscript({ kind: 'renameCard', id, title })}
      move={(id, folder) => organizeManuscript({ kind: 'moveCard', id, folder })} newFolder={newManuscriptFolder} newBook={async (parent, name) => {
        const path = await newManuscriptFolder(parent, name);
        setManuscriptLibrary(null);
        // A new manuscript starts with its first chapter open, once the new folder is in the vault's list.
        chooseFolder(expositionFolder);
        setFirstChapter(path);
      }}
      renameFolder={async (path, name) => (await organizeManuscript({ kind: 'renameFolder', path, name })).folder?.to ?? path}
      reveal={revealLibraryItem} close={() => setManuscriptLibrary(null)} />}
    {quickOpen?.section && <ResearchPicker title={quickOpen.section.title} cards={researchCards.filter(entry => !entry.flashcard)} byId={cardsById}
      boards={boards} destination={stacks && { boardId: stacks.boardId, pileId: stacks.piles[quickOpen.section.key] }}
      members={cardsInStack(quickOpen.section.key)} colourMark={interfaceSettings.colourMark}
      save={(add, remove) => saveResearchPicker(quickOpen, add, remove)}
      close={() => setQuickOpen(null)} />}
    {quickOpen?.quote && <QuoteCard cards={notesById} near={quickOpen.near} writing={quickOpen.writing}
      choose={(entry, cite) => { setQuickOpen(null); void useResearchCard(entry, cite); }}
      close={() => { setQuickOpen(null); requestAnimationFrame(() => editor.current?.focus()); }} />}
    {quickOpen && !quickOpen.section && !quickOpen.quote && <QuickOpen cards={notesById} label={quickOpen.beside ? 'Open Card Beside' : undefined}
      cardsOnly={quickOpen.beside || quickOpen.pane !== 'primary'} close={() => setQuickOpen(null)} choose={entry => {
      const group = sideGroups.find(item => item.id === quickOpen.pane);
      setQuickOpen(null);
      if (quickOpen.beside) void openBeside(entry);
      else void openResearchCard(entry, false, group ?? null, quickOpen.append ? 'choose' : 'replace');
    }} />}
    {groupAssignment && <dialog ref={groupDialog} aria-label="Link Map Group" onClose={() => setGroupAssignment(null)}>
      <form method="dialog" onSubmit={event => {
        if (event.nativeEvent.submitter?.value === 'cancel') return;
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const key = groupAssignment.key;
        const [board, group] = data.get('group').split(':');
        groupDialog.current.close();
        if (key && board && group) {
          revealStack(key);
          void linkResearchGroup(key, board, group);
        }
      }}>
        <h2>Link Map Group</h2>
        <label>Group<select name="group" required autoFocus defaultValue="">
          <option value="" disabled>Choose a map group</option>
          {boards.filter(isEditableMap).flatMap(board => (board.groups ?? []).map(group =>
            <option key={group.id} value={`${board.id}:${group.id}`}>{board.name} · {group.title}</option>))}
        </select></label>
        <div className="actions"><button value="cancel" formNoValidate>Cancel</button><button className="primary">Link Group</button></div>
      </form>
    </dialog>}
    {addonPicker && <AddonPalette commands={community.commands} close={() => setAddonPicker(false)}
      run={id => void invoke('addon_run', { id }).catch(error => setStatus(String(error.message ?? error)))} />}
    {labelRequest && <dialog ref={labelDialog} aria-label="Colour Label" onClose={() => setLabelRequest(null)}>
      <form method="dialog" onSubmit={event => {
        if (event.nativeEvent.submitter?.value === 'cancel') return;
        event.preventDefault();
        const value = new FormData(event.currentTarget).get('colour');
        labelDialog.current.close();
        if (labelRequest.folder) setFolderColour(labelRequest.path, value || null);
        else void setLibraryColour(labelRequest, value || null);
      }}>
        <h2>Colour Label</h2>
        <label>{labelRequest.title}<select name="colour" autoFocus defaultValue={labelRequest.color ?? ''}>
          <option value="">No Colour</option>
          {CARD_COLORS.map(name => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
        </select></label>
        <div className="actions"><button value="cancel">Cancel</button><button className="primary">Apply</button></div>
      </form>
    </dialog>}
    <dialog ref={newCardDialog}>
      <form method="dialog" onSubmit={event => {
        if (event.nativeEvent.submitter?.value === 'cancel') return;
        event.preventDefault();
        const destination = newCardDialog.current.dataset.folder || null;
        newCardDialog.current.close();
        const template = cardTemplates.find(item => item.key === cardType);
        void beginDraft(template?.kind ?? cardType, destination, template);
      }}>
        <h2>New Card</h2>
        <label htmlFor="card-type">Card type or template</label>
        <select id="card-type" value={cardType} onChange={event => setCardType(event.target.value)}>
          <optgroup label="Card types">
            <option value="research">Research</option>
            <option value="zettel">Zettel</option>
            <option value="quick">Quick</option>
            <option value="flashcard">Flashcard</option>
          </optgroup>
          <optgroup label="Templates">
            {cardTemplates.filter(template => template.key !== 'flashcard').map(template => <option key={template.key} value={template.key}>{template.title}</option>)}
          </optgroup>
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
    {diagramRequest && <DiagramEditor initial={diagramRequest.initial} portrait={outputPortrait} fontSize={fontSize} color={color} layout={cardLayout}
      apply={applyDiagram} close={() => { setDiagramRequest(null); diagramRequest.target.focus?.(); }} />}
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
// The native menu bar: a click replays its shortcut in this window; other items are actions.
void getCurrentWebviewWindow().listen('notebauer-menu', ({ payload }) => {
  if (!replayMenuKey(payload)) window.dispatchEvent(new CustomEvent('notebauer-menu-action', { detail: payload }));
}).catch(() => {});
if (windowLabel !== 'main') {
  const applySavedAppearance = () => {
    applyAppearance(document.documentElement, readPreferences(localStorage).appearance,
      accentColor(localStorage.getItem('accent-color')), readThemePacks(localStorage));
  };
  window.addEventListener('storage', event => {
    if ([null, 'appearance', 'accent-color', THEME_PACKS_KEY, 'notebauer-installed-themes'].includes(event.key)) applySavedAppearance();
  });
  void listen('themes-changed', applySavedAppearance);
  applySavedAppearance();
}
// CSS snippets: the main page sends them to every window whenever they change or a vault opens.
void listen('snippets-changed', ({ payload }) => applySnippets(Array.isArray(payload) ? payload : []));
if (windowLabel !== 'main' && windowLabel !== 'capture') void invoke('snippet_styles').then(applySnippets, () => {});
createRoot(document.getElementById('root')).render(
  windowLabel === 'capture' ? <QuickCaptureWindow /> : windowLabel.startsWith('reader-') ? <ReaderWindow />
    : windowLabel.startsWith('editor-') ? <EditorWindow /> : <Notebauer />,
);
