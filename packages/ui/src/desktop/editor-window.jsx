import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { listen } from './backend.js';
import { getCurrentWebviewWindow } from './backend.js';
import { FlashcardBoxHost } from './flashcard-box.jsx';
import SideEditor, { sideCardAt, sideDocument } from './side-editor.jsx';
import { insertLinks, takePictures } from '../shared/pictures.js';
import { dropLinks, parentOf } from './library-file-ops.js';
import { cardLink, headingLine, linkPickerItems, linkTitleLookup } from './card-links.js';
import { savedCardLayout } from './card-formatting.jsx';
import CardPreview, { cardFontSizes, initialPortrait } from './preview.jsx';
import WorkspaceSplit, { arrangements } from './workspace-split.jsx';
import { DETACHED_TAB_TYPE } from './editor-tabs.jsx';
import { ChromeIcon } from './app-layout.jsx';
import { changeStoredZoom, interfacePreferences, manuscriptOutline, sectionAtLine } from './app-layout.js';
import { DetachedManuscriptResearch, ManuscriptChapterTabs, ManuscriptEditorRow, saveResearchBoard, updateManuscriptResearch } from './exposition-panes.jsx';
import { manuscriptSectionReference, manuscriptSections, moveCardsBetweenPiles, placeCards, planSectionMove,
  resolveManuscriptSection } from './exposition-stacks.js';
import { isExposition, manuscriptName } from './card-library.js';
import { PopupMenu } from './card-library.jsx';
import { linkFolder } from './board-folders.js';
import { insertCitation, manuscriptInsertion } from './manuscript-insertion.js';
import { formatZoteroCitation, researchCitations } from './zotero-citations.js';
import ZoteroPicker, { CitationChoice } from './zotero-dialog.jsx';

const paperOrientation = raw => initialPortrait({ raw }, localStorage.getItem('card-orientation') === 'portrait');
const writingSettings = new Set(['exposition-font', 'exposition-width', 'exposition-spacing', 'exposition-text-size',
  'typewriter-mode', 'research-colour-labels', 'manuscript-outline-bar']);

export default function EditorWindow() {
  const [card, setCard] = useState(null);
  const [source, setSource] = useState(() => localStorage.getItem('editor-source-mode') === 'source');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [printSupported, setPrintSupported] = useState(false);
  const [inspector, setInspector] = useState(false);
  const [moreMenu, setMoreMenu] = useState(null);
  const [vaultKey, setVaultKey] = useState(null);
  const [linkRevision, setLinkRevision] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    const size = Number(localStorage.getItem('card-font-size'));
    return cardFontSizes.includes(size) ? size : 9;
  });
  const [layout, setLayout] = useState(savedCardLayout);
  const [documentOutput, setDocumentOutput] = useState(() => localStorage.getItem('card-output-mode') === 'document');
  const [manuscriptText, setManuscriptText] = useState(null);
  const [folds, setFolds] = useState([]);
  const [manuscriptLine, setManuscriptLine] = useState(1);
  const [showOutline, setShowOutline] = useState(false);
  const [showResearch, setShowResearch] = useState(true);
  const [vaultCards, setVaultCards] = useState(null);
  const cardsForLinks = useRef(null);
  cardsForLinks.current = vaultCards;
  const titleOf = useMemo(linkTitleLookup, []);
  const [researchReveal, setResearchReveal] = useState(null);
  const [boardRevision, setBoardRevision] = useState(0);
  const [citationChoice, setCitationChoice] = useState(null);
  const [zoteroTarget, setZoteroTarget] = useState(null);
  const zoteroStyle = localStorage.getItem('zotero-style') || 'chicago-notes-bibliography';
  const [expositionStyle, setExpositionStyle] = useState(() => interfacePreferences(localStorage));
  useEffect(() => {
    const update = event => {
      if (event.storageArea === localStorage && (event.key === null || writingSettings.has(event.key))) {
        setExpositionStyle(interfacePreferences(localStorage));
      }
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  useEffect(() => {
    if (!expositionStyle.manuscriptOutlineBar && folds.length) current.current?.view('detached')?.expandSections();
  }, [expositionStyle.manuscriptOutlineBar, folds]);
  const [arrangement] = useState(() => {
    const stored = localStorage.getItem('workspace-arrangement');
    return arrangements.some(([mode]) => mode === stored) ? stored : 'editor-left';
  });
  const current = useRef(null);
  const currentId = useRef(null);
  const fileRequest = useRef(null);
  const working = useRef(false);
  const previewSchedule = useRef(null);
  const getText = useCallback(() => current.current?.text() ?? '', []);
  const color = localStorage.getItem('print-ink') === 'color';
  const manuscript = Boolean(card?.manuscript);
  const researchVisible = Boolean(manuscript && vaultKey && vaultCards && showResearch && !inspector);
  const documentOutputSelected = manuscript || documentOutput;
  const outline = useMemo(() => manuscriptText ? manuscriptOutline(manuscriptText.toString()) : [], [manuscriptText]);
  const trackManuscript = useCallback((line, text) => {
    setManuscriptLine(line);
    setManuscriptText(text);
  }, []);
  const currentSection = sectionAtLine(outline, manuscriptLine) ?? outline[0];
  const savedManuscript = manuscript ? current.current?.savedText() : null;
  const actions = useRef({
    sideSaved(entry, text) {
      setCard(entry);
      if (text != null && !entry.external) void invoke('editor_window_saved', { text }).catch(() => {});
      setLinkRevision(revision => revision + 1);
      setPortrait(paperOrientation(current.current.savedText()));
    },
    sideRefreshed: (_id, raw) => setPortrait(paperOrientation(raw)),
    schedulePreviewFor: () => previewSchedule.current?.(),
    linkCandidates: () => linkPickerItems(cardsForLinks.current ?? []),
    linkTitle: target => titleOf(cardsForLinks.current ?? [], target),
    selectionZotero() {
      const view = current.current?.view('detached');
      if (view && !working.current) setZoteroTarget({ view, expected: view.snapshot() });
    },
    followLink(value, wiki) {
      if (value.startsWith('#')) {
        try {
          const line = headingLine(current.current?.text() ?? '', value.slice(1));
          if (line) current.current.view('detached')?.revealLine(line);
        } catch (error) {
          setStatus(error.message);
        }
      } else if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value.trim())) {
        void invoke('open_external_card_link', { value }).catch(error => setStatus(String(error)));
      } else {
        void invoke('editor_window_link', { value, wiki }).catch(error => setStatus(String(error)));
      }
    },
  });

  async function run(action, onError = error => setStatus(String(error))) {
    if (!current.current || working.current) return false;
    working.current = true;
    setBusy(true);
    setStatus('');
    try {
      return await action(current.current);
    } catch (error) {
      onError(error);
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function returnToMain() {
    if (!(await run(document => document.flush(true)))) return;
    working.current = true;
    setBusy(true);
    try {
      await invoke('editor_window_return');
    } catch (error) {
      working.current = false;
      setBusy(false);
      setStatus(String(error));
    }
  }

  function output(command) {
    return run(async document => {
      const text = document.text();
      const completed = await invoke(command, {
        id: card.id, text, portrait, fontSize, color, layout, document: documentOutputSelected,
      });
      if (completed) {
        if (command === 'review_card' && !card.manuscript) await invoke('editor_window_printed');
        setStatus(command === 'review_card' ? 'Print job completed' : 'PDF exported');
      }
      return completed;
    });
  }

  function printResearch(entries) {
    return run(async () => {
      const { printed, skipped, cancelled } = await invoke('print_batch', {
        ids: entries.map(entry => entry.id),
        fallbackPortrait: localStorage.getItem('card-orientation') === 'portrait',
        fontSize, color, layout,
      });
      if (printed && !skipped && !cancelled) await invoke('editor_window_printed');
      setStatus([
        printed ? `Printed ${printed} ${printed === 1 ? 'card' : 'cards'}.` : '',
        skipped ? `Skipped ${skipped} unreadable.` : '',
        cancelled ? 'Batch print cancelled.' : '',
      ].filter(Boolean).join(' '));
    });
  }

  function makeResearchBoard(groups) {
    return run(async () => {
      const board = await saveResearchBoard(vaultKey, card, groups);
      if (!board) return;
      const count = board.pins.length;
      await invoke('editor_window_show_board', { boardId: board.id });
      setStatus(`Made “${board.name}” with ${count} ${count === 1 ? 'card' : 'cards'}.`);
    });
  }

  async function writeResearchCitation(view, expected, source) {
    let text = source.text;
    if (source.action === 'open-pdf') {
      try {
        const parent = await invoke('zotero_source', { library: source.library, key: source.key,
          style: localStorage.getItem('zotero-style') || 'chicago-notes-bibliography', attachmentOnly: true });
        text = `${formatZoteroCitation(parent)} ${text}`;
      } catch { /* The saved attachment citation remains usable offline. */ }
    }
    if (current.current?.view('detached') !== view || !view.snapshot().eq(expected)) {
      throw new Error('The editor changed. Place the cursor again and retry the citation.');
    }
    return view.editAtCursor((writing, at) => insertCitation(writing, at, text));
  }

  function useResearchCard(entry, cite = false) {
    return run(async document => {
      const view = document.view('detached');
      if (!view) return false;
      const expected = view.snapshot();
      const raw = await invoke('read_card', { id: entry.id });
      if (!cite) {
        if (current.current?.view('detached') !== view || !view.snapshot().eq(expected)) {
          throw new Error('The editor changed. Place the cursor again and retry the insertion.');
        }
        return view.editAtCursor((writing, at) => manuscriptInsertion(raw, writing, at));
      }
      const sources = researchCitations(raw);
      if (sources.length > 1) {
        setCitationChoice({ title: entry.title, sources, view, expected });
        return true;
      }
      return writeResearchCitation(view, expected, sources[0] ?? { text: cardLink(entry.id, vaultCards) });
    });
  }

  async function editResearch(section, change) {
    const result = await run(async document => {
      const isCurrent = () => current.current === document && currentId.current === card.id;
      if (!isCurrent() || !(await document.flush(true))) throw new Error('Save the exposition before editing its research.');
      const raw = await invoke('read_card', { id: card.id });
      if (!isCurrent() || raw !== document.savedText()) throw new Error('The exposition changed. Reopen its research stack.');
      const target = resolveManuscriptSection(manuscriptSections(raw), section);
      if (!target) throw new Error('The section changed. Reopen its research stack.');
      const updated = await updateManuscriptResearch({ vaultKey, manuscript: { ...card, raw },
        cards: vaultCards.filter(entry => !entry.manuscript), isCurrent,
        change: (snapshot, folders) => change(snapshot, snapshot.piles[target.key], folders),
      });
      if (!updated) throw new Error('The exposition closed before the research change was saved.');
      setBoardRevision(revision => revision + 1);
      return target.key;
    }, error => { throw error; });
    if (!result) throw new Error('The editor is busy. Try again.');
    return result;
  }

  async function placeResearch(key, { ids, section, folder, manuscript: source }, before, move, revealDestination = false) {
    const target = manuscriptSectionReference(manuscriptSections(getText()), key);
    const cards = vaultCards.filter(entry => !entry.manuscript);
    const byId = new Map(cards.map(entry => [entry.id, entry]));
    const entries = ids.map(id => byId.get(id)).filter(Boolean);
    if (!target || (!entries.length && (!folder || isExposition(folder)))) return;
    try {
      const savedKey = await editResearch(target, ({ boards, boardId, piles }, pile, folders) => {
        if (folder && !isExposition(folder) && folders.includes(folder)) {
          const board = boards.find(item => item.id === boardId);
          linkFolder(board, board.piles.find(item => item.id === pile), folder, cards);
          return boards;
        }
        if (!entries.length) throw new Error('That research folder is no longer available.');
        return move && source === card.id && Object.hasOwn(piles, section) && piles[section] !== pile
          ? moveCardsBetweenPiles(boards, boardId, piles[section], pile, entries, byId.get(before))
          : placeCards(boards, boardId, pile, entries, byId.get(before));
      });
      if (revealDestination) {
        setResearchReveal({ key: savedKey });
        setShowResearch(true);
        setInspector(false);
      }
    } catch (error) {
      setStatus(String(error));
    }
  }

  function changePortrait(value) {
    return run(async document => {
      const edit = await invoke('change_orientation', { text: document.text(), portrait: value });
      document.view('detached')?.changeMetadata(edit);
      setPortrait(value);
      localStorage.setItem('card-orientation', value ? 'portrait' : 'landscape');
    });
  }

  useLayoutEffect(() => {
    current.current?.view('detached')?.focus();
  }, [card?.id]);

  useEffect(() => {
    if (!savedManuscript || !vaultKey || !vaultCards || card.external) return;
    const document = current.current;
    let live = true;
    const isCurrent = () => live && current.current === document && currentId.current === card.id &&
      document.savedText() === savedManuscript;
    const timer = setTimeout(() => {
      void updateManuscriptResearch({ vaultKey, manuscript: { ...card, raw: savedManuscript },
        cards: vaultCards.filter(entry => !entry.manuscript), isCurrent })
        .catch(error => { if (isCurrent()) setStatus(String(error)); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [savedManuscript, card?.id, card?.title, card?.external, vaultKey, vaultCards]);

  // Pictures and files dropped on the card, as in the main window.
  useEffect(() => {
    const cardAt = element => sideCardAt(element) ?? (element?.closest?.('.print-preview') && (found => found && { ...found, end: true })(sideCardAt(document.querySelector('.side-card-body'))));
    const pictures = takePictures({ cardAt: element => cardAt(element) || null, say: setStatus });
    let live = true, stop = null;
    getCurrentWebviewWindow().listen('notebauer-file-drop', async ({ payload }) => {
      const target = cardAt(document.elementFromPoint(payload.x, payload.y));
      if (!target || target.external || working.current) return;
      try {
        const result = await invoke('import_dropped', { paths: payload.paths, folder: parentOf(target.id) });
        const links = target.current() ? dropLinks(result, target.id) : [];
        if (links.length) insertLinks(target.editor, links, target.end ? null : target.editor.positionAt(payload.x, payload.y));
        setStatus(result.message);
      } catch (error) { setStatus(`Could not bring the file in: ${error}`); }
    }).then(unlisten => { if (live) stop = unlisten; else unlisten(); }, () => {});
    void invoke('enable_file_drops').catch(() => {});
    return () => { live = false; stop?.(); pictures(); };
  }, []);

  useEffect(() => {
    let live = true;
    const stops = [];
    const track = listener => listener.then(stop => {
      if (live) stops.push(stop);
      else stop();
    });
    const view = getCurrentWebviewWindow();
    Promise.all([
      track(view.listen('editor-window-request-return', returnToMain)),
      track(view.listen('editor-window-prepare-file', async ({ payload: request }) => {
        let expected = null;
        if (current.current && !working.current) {
          working.current = true;
          fileRequest.current = request;
          setBusy(true);
          if (await current.current.flush(true)) expected = current.current.savedText();
        }
        await invoke('editor_window_file_prepared', { request, expected });
      })),
      track(view.listen('editor-window-finish-file', ({ payload: { request, update } }) => {
        if (fileRequest.current !== request) return;
        if (update) {
          if (currentId.current !== update.card.id) {
            current.current.dispose();
            currentId.current = update.card.id;
            current.current = sideDocument(update.card.id, update.text, actions);
          } else current.current.replaceSaved(update.text);
          setCard(update.card);
          setPortrait(paperOrientation(update.text));
          setLinkRevision(revision => revision + 1);
          previewSchedule.current?.();
        }
        fileRequest.current = null;
        working.current = false;
        setBusy(false);
      })),
      track(view.listen('editor-window-return-blocked', () => {
        working.current = false;
        setBusy(false);
        setStatus('The main editor could not open this card.');
      })),
      track(view.onCloseRequested(async event => {
        if (working.current || (current.current && !(await run(document => document.flush(true))))) {
          event.preventDefault();
        }
      })),
      track(listen('vault-changed', ({ payload }) => {
        const id = currentId.current;
        if (!id) return;
        if (payload.boards_changed) setBoardRevision(revision => revision + 1);
        if (payload.full || payload.updated.length || payload.removed.length) setVaultCards(previous => {
          if (!previous) return previous;
          if (payload.full) return payload.full;
          const cards = new Map(previous.map(entry => [entry.id, entry]));
          for (const removed of payload.removed) cards.delete(removed);
          for (const entry of payload.updated) cards.set(entry.id, entry);
          return [...cards.values()];
        });
        if (fileRequest.current != null) return;
        const entry = (payload.full ?? payload.updated).find(card => card.id === id);
        if (entry) setCard(entry);
        if (entry || payload.full || payload.removed.includes(id)) void current.current?.refresh(Boolean(entry));
        if (payload.full || payload.updated.length || payload.removed.length) setLinkRevision(revision => revision + 1);
      })),
    ]).then(() => invoke('editor_window_context')).then(result => {
      if (!live) return;
      currentId.current = result.card.id;
      current.current = sideDocument(currentId.current, result.text, actions);
      setCard(result.card);
      setVaultKey(result.vaultKey);
      setVaultCards(result.vaultCards);
      setPortrait(paperOrientation(result.text));
    }).catch(error => { if (live) setStatus(String(error)); });
    invoke('can_print').then(value => { if (live) setPrintSupported(value); }).catch(() => {});
    return () => {
      live = false;
      stops.forEach(stop => stop());
      current.current?.dispose();
    };
  }, []);

  function shortcut(event) {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (manuscript && !event.defaultPrevented && !event.altKey && ['=', '+', '-', '0'].includes(key) &&
        event.target.closest?.('.side-card-body')) {
      event.preventDefault();
      setExpositionStyle(changeStoredZoom(localStorage, 'exposition-text-size', key));
    } else if (key === 's') {
      event.preventDefault();
      if (!busy) void run(document => document.flush(true));
    } else if (key === 'p' && printSupported) {
      event.preventDefault();
      if (card) void output('review_card');
    } else if (key === 'q') {
      event.preventDefault();
      void invoke('request_quit').catch(error => setStatus(String(error)));
    }
  }

  function selectSection(section) {
    current.current?.view('detached')?.revealLine(section.line, true);
    setResearchReveal({ key: section.key });
  }

  function moveSection(key, before) {
    const view = current.current?.view('detached');
    if (working.current || !view) return;
    const text = view.text();
    const next = planSectionMove(text, key, before);
    if (!next) return;
    view.changeMetadata({ from: 0, to: text.length, insert: next.text });
    const section = manuscriptOutline(next.text).find(item => item.line === next.line);
    if (section) selectSection(section);
  }
  const editor = card && <SideEditor tab={card} group="detached" active busy={busy} color={vaultCards?.find(entry => entry.id === card.id)?.color ?? null} source={source} document={current.current}
    actions={actions} saveLabel="Save" window typewriter={expositionStyle.typewriter}
    onFolds={manuscript ? setFolds : undefined} onSelectionLine={manuscript ? trackManuscript : undefined} />;

  // Swift's torn-off window: the tab sits in the title bar beside the window buttons (Mac), with
  // "Move to Main Window" as the one visible action; Source, Export PDF and Print are in the ⋯ menu.
  const mac = /Mac/i.test(navigator.platform);
  return <div className="detached-workspace" onKeyDown={shortcut}>
    <header className="card-header detached-toolbar" data-mac-inset={mac || undefined}>
      <div className="card-heading detached-tab" draggable={Boolean(card && !busy)}
        title={card ? `${card.id}\nDrag to the main tab bar to return this ${manuscript ? 'manuscript' : 'card'}` : undefined}
        onDragStart={event => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(DETACHED_TAB_TYPE, getCurrentWebviewWindow().label);
        }}><p id="card-path">{card?.id}</p>
        <ChromeIcon name={manuscript ? 'exposition' : 'cards'} size={14} />
        <h1 id="card-title">{manuscript ? manuscriptName(card.id) : card?.title ?? 'Notebauer'}</h1>
      </div>
      <div className="actions">
        {manuscript && <button type="button" className="chrome-icon-button" aria-label="Exposition outline" aria-pressed={showOutline}
          title={showOutline ? 'Hide Outline' : 'Show Outline'} onClick={() => setShowOutline(value => !value)}>
          <ChromeIcon name="sidebarLeft" size={15} />
        </button>}
        {manuscript && <button type="button" className="chrome-icon-button" aria-label="Research pane" aria-pressed={researchVisible}
          title={researchVisible ? 'Hide Research' : 'Show Research'} onClick={() => {
            setShowResearch(!researchVisible);
            setInspector(false);
          }}><ChromeIcon name="research" size={15} /></button>}
        <button type="button" className="chrome-icon-button" disabled={!card} aria-pressed={inspector}
          aria-label={inspector ? 'Hide Inspector' : 'Show Inspector'} title={inspector ? 'Hide Inspector' : 'Show Inspector'}
          onClick={() => setInspector(value => !value)}><ChromeIcon name="inspector" size={15} /></button>
        <button type="button" className="chrome-icon-button" aria-label="More" title="More" aria-haspopup="menu" disabled={!card}
          onClick={event => { const box = event.currentTarget.getBoundingClientRect(); setMoreMenu({ x: box.right - 200, y: box.bottom + 4 }); }}>
          <ChromeIcon name="more" size={15} /></button>
        <button className="detached-return" aria-label="Move to Main Window" title="Move to Main Window"
          disabled={!card || busy} onClick={returnToMain}>
          <ChromeIcon name="rectangle" size={14} /><span>Move to Main Window</span>
        </button>
      </div>
    </header>
    {moreMenu && <PopupMenu x={moreMenu.x} y={moreMenu.y} close={() => setMoreMenu(null)} items={[
      { label: source ? 'Show Live Text' : 'Show Markdown Source', disabled: !card || busy, run: () => setSource(value => !value) },
      '-',
      { label: 'Export PDF…', disabled: !card || busy, run: () => output('export_pdf') },
      ...(printSupported ? [{ label: 'Print…', disabled: !card || busy, run: () => output('review_card') }] : []),
    ]} />}
    <WorkspaceSplit arrangement={researchVisible ? 'editor-left' : arrangement} research={researchVisible}
      writingOnly={!researchVisible && !inspector}>
      <div className="writing-panes"><div className="writing-pane-slot">
        <section id="writing-pane" className="work-area detached-editor" aria-label={manuscript ? 'Detached exposition editor' : 'Detached card editor'}
          data-manuscript={manuscript || undefined} data-exposition-font={expositionStyle.expositionFont}
          data-exposition-width={expositionStyle.expositionWidth} data-exposition-spacing={expositionStyle.expositionSpacing}
          style={{ '--exposition-text-scale': expositionStyle.expositionTextSize }}>
          {manuscript ? <ManuscriptEditorRow outline={showOutline ? { sections: outline, current: currentSection, select: selectSection,
            moveSection: !busy ? moveSection : null,
            place: !busy && vaultKey && vaultCards
              ? (key, payload) => placeResearch(key, payload, undefined, false, true) : null,
          } : null}>
            <div className="editor">
              {expositionStyle.manuscriptOutlineBar && <ManuscriptChapterTabs sections={outline} current={currentSection} select={selectSection}
                folds={folds} jump={selectSection} toggle={(line, next) => current.current?.view('detached')?.toggleSection(line, next)}
                expand={() => current.current?.view('detached')?.expandSections()} />}
              {editor}
            </div>
          </ManuscriptEditorRow> : editor}
          {status && <p className="workspace-status" role="status">{status}</p>}
        </section>
      </div></div>
      {researchVisible ? <DetachedManuscriptResearch key={card.id} manuscript={card} text={manuscriptText} sections={outline}
        current={currentSection} reveal={researchReveal} allCards={vaultCards} vaultKey={vaultKey} boardRevision={boardRevision}
        showColors={expositionStyle.researchColors} cardText={expositionStyle.researchCards}
        select={selectSection} open={entry => actions.current.followLink('/' + entry.id.replace(/\.md$/i, ''), true)}
        insert={entry => void useResearchCard(entry)} cite={entry => void useResearchCard(entry, true)} edit={editResearch} place={placeResearch}
        moveSection={!busy ? moveSection : null}
        printCards={printSupported ? printResearch : null}
        makeBoard={makeResearchBoard}
        onMove={(key, title) => {
          setResearchReveal({ key, focusHeading: true });
          setStatus(`Moved “${title}” to “${key}”.`);
        }}
        busy={busy} onError={setStatus} /> :
      <CardPreview key={card?.id} card={card} getText={getText} schedule={previewSchedule} enabled={inspector}
        portrait={portrait} setPortrait={changePortrait} fontSize={fontSize} setFontSize={value => {
          setFontSize(value);
          localStorage.setItem('card-font-size', String(value));
        }} color={color} busy={busy} layout={layout} changeLayout={value => {
          setLayout(value);
          localStorage.setItem('card-layout', JSON.stringify(value));
        }} document={documentOutputSelected} documentOnly={Boolean(card?.manuscript)} changeDocument={value => {
          setDocumentOutput(value);
          localStorage.setItem('card-output-mode', value ? 'document' : 'card');
        }} vaultKey={vaultKey} linkRevision={linkRevision}
        openCard={({ id }) => actions.current.followLink('/' + id.replace(/\.md$/i, ''), true)}
        followLink={actions.current.followLink} />}
    </WorkspaceSplit>
    {zoteroTarget && <ZoteroPicker style={zoteroStyle} close={() => setZoteroTarget(null)}
      choose={async (source, locator, pdfPage) => {
        await writeResearchCitation(zoteroTarget.view, zoteroTarget.expected, { text: formatZoteroCitation(source, locator, pdfPage) });
        setZoteroTarget(null);
      }} />}
    {citationChoice && <CitationChoice title={citationChoice.title} sources={citationChoice.sources} close={() => setCitationChoice(null)}
      choose={source => {
        const { view, expected } = citationChoice;
        setCitationChoice(null);
        void run(() => writeResearchCitation(view, expected, source));
      }} />}
    <FlashcardBoxHost vaultKey={vaultKey} openCard={({ id }) => actions.current.followLink('/' + id.replace(/\.md$/i, ''), true)} />
  </div>;
}
