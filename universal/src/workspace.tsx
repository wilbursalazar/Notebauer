import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from '../../electron/live-editor.mjs';
import type { Library, Note, OpenNote, Vault } from './vault';

interface Editor {
  load(text: string): void;
  text(): string;
  setDisabled(value: boolean): void;
  destroy(): void;
}

const createEditor = create as unknown as (parent: HTMLElement, options: {
  nonce: string;
  changed(): void;
  follow(target: string, wiki: boolean): void;
  candidates(): { label: string; search: string }[];
}) => Editor;

const normalized = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export default function Workspace({ vault }: { vault: Vault }) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [opened, setOpened] = useState<OpenNote | null>(null);
  const [status, setStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showLibrary, setShowLibrary] = useState(true);
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const base = useRef<OpenNote | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changing = useRef(false);
  const notes = useRef<Note[]>([]);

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
    if (changing.current) return;
    changing.current = true;
    setBusy(true);
    editor.current?.setDisabled(true);
    try {
      await pending.current;
      if (await save()) await action();
    } catch (error) {
      setStatus(errorText(error));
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
    const compact = window.matchMedia('(max-width: 660px)').matches;
    if (base.current?.id === note.id) { if (compact) setShowLibrary(false); return; }
    void change(async () => {
      const next = await vault.read(note.id);
      base.current = next;
      setOpened(next);
      setDirty(false);
      setStatus('');
      if (compact) setShowLibrary(false);
    });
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
    const view = createEditor(parent.current, {
      nonce: '',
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
      follow(target, wiki) {
        if (!wiki) return;
        const path = target.replace(/^\//, '').split(/[|#]/, 1)[0].replace(/\.md$/i, '');
        const matching = notes.current.filter(note => note.id.slice(0, -3) === path);
        const candidates = matching.length ? matching : notes.current.filter(note => note.id.split('/').at(-1)?.slice(0, -3) === path);
        if (candidates.length === 1) open(candidates[0]);
      },
    });
    view.load(normalized(opened.text));
    editor.current = view;
    return () => { view.destroy(); editor.current = null; };
  }, [opened]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = false; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const group = (label: string, entries: Note[]) => entries.length > 0 && <section>
    <h2>{label}</h2>
    {entries.map(note => <button key={note.id} type="button" disabled={busy} onClick={() => open(note)}
      aria-current={note.id === opened?.id ? 'page' : undefined}>{note.title}</button>)}
  </section>;

  return <div className="shared-workspace" data-library={showLibrary ? 'visible' : 'hidden'} onKeyDown={event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!busy) void save();
    }
  }}>
    <header>
      <button type="button" disabled={!library} aria-expanded={showLibrary} onClick={() => setShowLibrary(!showLibrary)}>Library</button>
      <h1>{opened?.title ?? 'Notebauer'}</h1>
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
        {group('Exposition', library.manuscripts)}
        {group('Cards', library.cards)}
      </>}
    </nav>
    <main aria-label="Writing">
      {opened ? <div className="shared-markdown" ref={parent} /> : <p>Select a manuscript or card.</p>}
    </main>
    <footer role="status">{status}</footer>
  </div>;
}
