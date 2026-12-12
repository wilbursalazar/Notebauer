import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from '../shared/live-editor.mjs';
import type { Library, Note, OpenNote, Vault } from './vault';
import { activeManuscriptSection, attachResearch, manuscriptSections, moveSectionResearch, planSectionMove } from './exposition';
import type { Board, BoardSnapshot, ResearchCard, Section } from './exposition';
import ExpositionLayout from './exposition-layout';
import { dragResearch, ExpositionChapters, ExpositionOutline, ExpositionResearch, ResearchSectionActions } from './exposition-panes';
import { insertResearch, planResearchSection } from './manuscript-insertion';
import type { ManuscriptEdit, ResearchInsertion, ResearchSectionLevel } from './manuscript-insertion';
import type { PrintDocument, Printing } from './printing';

const PrintDialog = lazy(() => import('./print-dialog'));

interface Editor {
  load(text: string): void;
  text(): string;
  setDisabled(value: boolean): void;
  changeMetadata(change: { from: number; to: number; insert: string }): void;
  editAtCursor(edit: (text: string, at: number) => ManuscriptEdit | null): boolean;
  focus(): void;
  revealLine(line: number): void;
  destroy(): void;
}

const createEditor = create as unknown as (parent: HTMLElement, options: {
  nonce: string;
  nativeTyping?: boolean;
  changed(): void;
  follow(target: string, wiki: boolean): void;
  candidates(): { label: string; search: string }[];
  onSelectionLine(line: number, text: { toString(): string }): void;
}) => Editor;

const normalized = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const compactWorkspace = '(max-width: 800px)';

export default function Workspace({ vault, printing }: { vault: Vault; printing?: Printing }) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [opened, setOpened] = useState<OpenNote | null>(null);
  const [status, setStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showLibrary, setShowLibrary] = useState(true);
  const [showOutline, setShowOutline] = useState(true);
  const [showResearch, setShowResearch] = useState(true);
  const [pane, setPane] = useState<'writing' | 'outline' | 'research'>('writing');
  const [sections, setSections] = useState<Section[]>([]);
  const [libraryActions, setLibraryActions] = useState<string>();
  const [sectionKey, setSectionKey] = useState<string>();
  const [board, setBoard] = useState<Board>();
  const [boardError, setBoardError] = useState('');
  const [boardLoading, setBoardLoading] = useState(false);
  const [printRequest, setPrintRequest] = useState<{ document?: PrintDocument; cards: Note[]; dirtyId?: string }>();
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const base = useRef<OpenNote | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changing = useRef(false);
  const cursorLine = useRef(1);
  const notes = useRef<Note[]>([]);
  const manuscript = opened && library?.manuscripts.some(note => note.id === opened.id) ? opened : null;
  const section = sections.find(item => item.key === sectionKey);

  function clearTimer() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  function save(): Promise<boolean> {
    clearTimer();
    if (pending.current) return pending.current;
    const previous = base.current;
    const view = editor.current;
    if (!previous || !view) return Promise.resolve(true);
    const text = view.text();
    if (normalized(previous.text) === text) {
      setDirty(false);
      setStatus('');
      return Promise.resolve(true);
    }
    setStatus('Saving…');
    const job = vault.save(previous.id, text, previous.revision).then(saved => {
      base.current = saved;
      const hasDraft = view.text() !== normalized(saved.text);
      setDirty(hasDraft);
      setStatus(hasDraft ? 'Unsaved changes' : 'Saved');
      if (hasDraft && !changing.current) {
        clearTimer();
        timer.current = setTimeout(() => void save(), 650);
      }
      return !hasDraft;
    }, error => {
      setStatus(errorText(error));
      return false;
    }).finally(() => { pending.current = null; });
    pending.current = job;
    return job;
  }

  async function change(action: () => Promise<void>) {
    if (changing.current) return false;
    changing.current = true;
    setBusy(true);
    editor.current?.setDisabled(true);
    try {
      await pending.current;
      if (!await save()) return false;
      await action();
      return true;
    } catch (error) {
      setStatus(errorText(error));
      return false;
    } finally {
      changing.current = false;
      editor.current?.setDisabled(false);
      setBusy(false);
    }
  }

  function loadLibrary(next: Library) {
    notes.current = [...next.manuscripts, ...next.cards];
    setLibrary(next);
  }

  function open(note: Note) {
    const compact = window.matchMedia(compactWorkspace).matches;
    if (base.current?.id === note.id) {
      if (compact) setShowLibrary(false);
      setPane('writing');
      return;
    }
    void change(async () => {
      const next = await vault.read(note.id);
      base.current = next;
      setOpened(next);
      setDirty(false);
      setStatus('');
      setPane('writing');
      if (compact) setShowLibrary(false);
    });
  }

  function followNote(target: string, wiki: boolean) {
    if (!wiki) {
      if (!target.startsWith('/') || target.startsWith('//')) return;
      let id;
      try { id = decodeURIComponent(target.slice(1).split(/[?#]/, 1)[0]); } catch { return; }
      const note = notes.current.find(candidate => candidate.id === id);
      if (note) open(note);
      return;
    }
    const path = target.replace(/^\//, '').split(/[|#]/, 1)[0].replace(/\.md$/i, '');
    const matching = notes.current.filter(note => note.id.slice(0, -3) === path);
    const candidates = matching.length ? matching : notes.current.filter(note => note.id.split('/').at(-1)?.slice(0, -3) === path);
    if (candidates.length === 1) open(candidates[0]);
  }

  const canOpenPrint = printing && library && (opened || printing.batch && library.cards.length) && !busy && !printRequest;
  function openPrint() {
    if (!canOpenPrint || !library) return;
    const text = editor.current?.text();
    const document = opened && text !== undefined ? { id: opened.id, title: opened.title, text } : undefined;
    setPrintRequest({ document, cards: library.cards, dirtyId: dirty ? document?.id : undefined });
  }

  useEffect(() => {
    let active = true;
    vault.restore().then(next => { if (active && next) loadLibrary(next); }, error => {
      if (active) setStatus(errorText(error));
    });
    return () => { active = false; clearTimer(); };
  }, [vault]);

  useLayoutEffect(() => {
    if (!opened || !parent.current) return;
    let lastDocument: { toString(): string } | null = null;
    let headings: Section[] = [];
    const view = createEditor(parent.current, {
      nonce: '', nativeTyping: true,
      changed() {
        setDirty(true);
        setStatus('Unsaved changes');
        clearTimer();
        timer.current = setTimeout(() => void save(), 650);
      },
      candidates: () => notes.current.map(note => {
        const label = note.id.slice(0, -3);
        return { label, search: label.toLowerCase() };
      }),
      onSelectionLine(line, document) {
        if (!manuscript) return;
        cursorLine.current = line;
        if (lastDocument !== document) {
          lastDocument = document;
          headings = manuscriptSections(document.toString());
          setSections(headings);
        }
        setSectionKey(activeManuscriptSection(headings, line)?.key);
      },
      follow: followNote,
    });
    view.load(normalized(opened.text));
    editor.current = view;
    return () => { view.destroy(); editor.current = null; };
  }, [opened]);

  useEffect(() => {
    setBoard(undefined);
    setBoardError('');
    if (!manuscript) return;
    let active = true;
    setBoardLoading(true);
    vault.readBoards().then(snapshot => {
      if (active) setBoard(snapshot.boards.find(item => item.manuscript === manuscript.id));
    }, error => {
      if (active) setBoardError(errorText(error));
    }).finally(() => {
      if (active) setBoardLoading(false);
    });
    return () => { active = false; };
  }, [vault, manuscript]);

  async function placeResearch({ cardId, source }: ResearchCard, target: Section, before?: string | null) {
    if (!manuscript || boardLoading || !library?.cards.some(card => card.id === cardId)) return false;
    return change(async () => {
      const [snapshot, current, card] = await Promise.all([vault.readBoards(), vault.read(manuscript.id), vault.read(cardId)]);
      if (current.revision !== base.current?.revision) throw new Error('The manuscript changed on disk. Reopen it before changing its research.');
      const currentSections = manuscriptSections(normalized(current.text));
      const destination = currentSections.find(item => item.key === target.key && item.line === target.line);
      if (!destination) throw new Error('The manuscript sections changed. Select the heading again.');
      const boards = attachResearch(snapshot.boards, manuscript, currentSections, destination, card, { source, before });
      const saved = boards === snapshot.boards ? snapshot : await vault.saveBoards(boards, snapshot.revision);
      setBoard(saved.boards.find(item => item.manuscript === manuscript.id));
      setBoardError('');
      if (source && destination.key !== sectionKey) {
        setSectionKey(destination.key);
        if (!window.matchMedia(compactWorkspace).matches || pane === 'writing') editor.current?.revealLine(destination.line);
      }
    });
  }

  function useResearch(card: OpenNote, action: ResearchInsertion) {
    const view = editor.current;
    if (!manuscript || !view || changing.current) return false;
    if (!view.editAtCursor((text, at) => insertResearch(card.text, card.id, text, at, action))) {
      setStatus('This card has no passage to insert.');
      return false;
    }
    if (window.matchMedia(compactWorkspace).matches) {
      setPane('writing');
      requestAnimationFrame(() => { if (editor.current === view) view.focus(); });
    }
    setStatus(typeof action === 'object' ? 'Citation inserted' : action === 'link' ? 'Link inserted' : 'Passage inserted');
    return true;
  }

  async function saveSectionChange(previous: OpenNote, text: string, snapshot: BoardSnapshot, boards: Board[],
                                   showSaved: (saved: OpenNote) => void, failure: string) {
    const original = normalized(previous.text);
    if (text === original) {
      if (boards === snapshot.boards) return false;
      if ((await vault.read(previous.id)).revision !== previous.revision) {
        throw new Error('The manuscript changed on disk. Reopen it before editing its sections.');
      }
    }
    const saved = text === original ? previous : await vault.save(previous.id, text, previous.revision);
    if (boards !== snapshot.boards) {
      try {
        const updated = await vault.saveBoards(boards, snapshot.revision);
        setBoard(updated.boards.find(item => item.manuscript === previous.id));
        setBoardError('');
      } catch (error) {
        if (saved === previous) throw error;
        // Restore the text only if the revision we just saved is still current.
        const restored = await vault.save(previous.id, original, saved.revision).catch(() => undefined);
        if (restored) {
          base.current = restored;
          throw error;
        }
        showSaved(saved);
        throw new Error(`${failure} ${errorText(error)}`);
      }
    }
    showSaved(saved);
    return true;
  }

  function makeSection(cardId: string, level: ResearchSectionLevel) {
    const view = editor.current;
    if (!manuscript || !view || boardLoading) return Promise.resolve(false);
    const line = cursorLine.current;
    return change(async () => {
      const previous = base.current;
      if (!previous || previous.id !== manuscript.id) return;
      const original = view.text();
      const [card, snapshot] = await Promise.all([vault.read(cardId), vault.readBoards()]);
      const plan = planResearchSection(card, original, line, level);
      if (!plan) throw new Error('Could not add a heading here. Check for an unfinished code block.');
      const reordered = moveSectionResearch(snapshot.boards, manuscript.id, plan);
      const boards = attachResearch(reordered, manuscript, plan.sections, plan.added, card);
      await saveSectionChange(previous, plan.text, snapshot, boards, saved => {
        base.current = saved;
        view.changeMetadata({ from: plan.from, to: original.length, insert: normalized(saved.text).slice(plan.from) });
        clearTimer();
        setDirty(false);
        setSectionKey(plan.added.key);
        if (window.matchMedia(compactWorkspace).matches) setShowLibrary(false);
        setPane('writing');
        requestAnimationFrame(() => { if (editor.current === view) view.revealLine(plan.added.line); });
      }, 'The section was created, but its research card could not be attached.');
      setStatus(`Created “${plan.added.title}”.`);
    });
  }

  function moveSection(key: string, before: string | null) {
    const view = editor.current;
    if (!manuscript || !view || boardLoading) return;
    void change(async () => {
      const previous = base.current;
      if (!previous || previous.id !== manuscript.id) return;
      const original = view.text();
      const plan = planSectionMove(original, key, before);
      if (!plan) return;
      const { line, mapped } = plan;
      const manuscriptId = manuscript.id;
      const snapshot = await vault.readBoards();
      const boards = moveSectionResearch(snapshot.boards, manuscriptId, plan);
      const saved = await saveSectionChange(previous, plan.text, snapshot, boards, saved => {
        base.current = saved;
        if (saved !== previous) view.changeMetadata({ from: 0, to: original.length, insert: normalized(saved.text) });
        clearTimer();
        setDirty(false);
        setSectionKey(mapped.get(key)?.key);
        if (!window.matchMedia(compactWorkspace).matches || pane === 'writing') view.revealLine(line);
      }, 'The section moved, but its research stacks were not updated.');
      if (saved) setStatus('Section moved');
    });
  }

  function togglePane(target: 'outline' | 'research') {
    if (window.matchMedia(compactWorkspace).matches) {
      setShowLibrary(false);
      setPane(pane === target ? 'writing' : target);
    } else if (target === 'outline') setShowOutline(!showOutline);
    else setShowResearch(!showResearch);
  }

  function jumpToSection(item: Section) {
    setPane('writing');
    const view = editor.current;
    requestAnimationFrame(() => { if (editor.current === view) view?.revealLine(item.line); });
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = false; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const group = (label: string, entries: Note[], research = false) => entries.length > 0 && <section>
    <h2>{label}</h2>
    {entries.map(note => {
      const canMakeSection = research && Boolean(manuscript);
      const shown = libraryActions === note.id;
      const toggle = () => setLibraryActions(shown ? undefined : note.id);
      return <div key={note.id} className={canMakeSection ? 'research-row' : undefined}>
        <button type="button" disabled={busy} onClick={() => { setLibraryActions(undefined); open(note); }}
          draggable={canMakeSection} onDragStart={research ? event => dragResearch(event, note) : undefined}
          onContextMenu={canMakeSection && !busy && !boardLoading ? event => { event.preventDefault(); toggle(); } : undefined}
          aria-current={note.id === opened?.id ? 'page' : undefined}>{note.title}</button>
        {canMakeSection && <button className="research-actions" type="button" aria-label={`Actions for ${note.title}`} aria-expanded={shown}
          disabled={busy || boardLoading} onClick={toggle}>⋯</button>}
        {canMakeSection && shown && <div className="research-arrange">
          <ResearchSectionActions busy={busy || boardLoading} makeSection={level => {
            void makeSection(note.id, level).then(saved => { if (saved) setLibraryActions(undefined); });
          }} />
        </div>}
      </div>;
    })}
  </section>;

  return <div className="shared-workspace" data-library={showLibrary ? 'visible' : 'hidden'} onKeyDown={event => {
    if (!event.metaKey && !event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      if (!busy && !printRequest) void save();
    } else if (key === 'p' && printing) {
      event.preventDefault();
      openPrint();
    }
  }}>
    <header>
      <button type="button" disabled={!library} aria-expanded={showLibrary} onClick={() => { setPane('writing'); setShowLibrary(!showLibrary); }}>Library</button>
      <h1>{opened?.title ?? 'Notebauer'}</h1>
      {manuscript && <>
        <button type="button" aria-controls="exposition-outline" onClick={() => togglePane('outline')}>Outline</button>
        <button type="button" aria-controls="exposition-research" onClick={() => togglePane('research')}>Research</button>
      </>}
      {printing && <button type="button" disabled={!canOpenPrint} onClick={openPrint}>Print…</button>}
      <button type="button" disabled={!dirty || busy} onClick={() => void save()}>Save</button>
    </header>
    <nav aria-label="Vault library">
      {vault.choose && <button type="button" disabled={busy} onClick={() => void change(async () => {
        const next = await vault.choose!();
        if (!next) return;
        base.current = null;
        setOpened(null);
        loadLibrary(next);
        setShowLibrary(true);
        setStatus('');
      })}>Open Vault…</button>}
      {library && <>
        <p>{library.name}</p>
        {group('Manuscripts', library.manuscripts)}
        {group('Cards', library.cards, true)}
      </>}
    </nav>
    <ExpositionLayout pane={pane} showOutline={Boolean(manuscript && showOutline)} showResearch={Boolean(manuscript && showResearch)}
      outline={manuscript && <div id="exposition-outline" className="exposition-panel">
        <ExpositionOutline sections={sections} current={sectionKey} jump={jumpToSection}
          place={(card, item, before) => void placeResearch(card, item, before)} move={moveSection} busy={busy || boardLoading} />
      </div>}
      research={manuscript && library && <div id="exposition-research" className="exposition-panel">
        <ExpositionResearch key={manuscript.id} manuscriptId={manuscript.id} board={board} boardError={boardError} sections={sections} section={section}
          cards={library.cards} vault={vault} busy={busy || boardLoading} place={placeResearch} insert={useResearch} makeSection={makeSection} />
      </div>}>
      {opened ? <div className="exposition-writing">
        {manuscript && <ExpositionChapters sections={sections} line={section?.line} jump={jumpToSection} />}
        <div className="shared-markdown" ref={parent} />
      </div> : <p>Select a manuscript or card.</p>}
    </ExpositionLayout>
    <footer role="status">{status}</footer>
    {printing && printRequest && <Suspense fallback={null}>
      <PrintDialog {...printRequest} printing={printing} onClose={() => setPrintRequest(undefined)}
        follow={followNote} flush={async () => { await pending.current; return save(); }} />
    </Suspense>}
  </div>;
}
