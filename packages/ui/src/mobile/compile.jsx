// Compile Manuscript: its chapters in their order as one PDF, to share or print.
import React, { useEffect, useState } from 'react';
import { invoke } from '../desktop/backend.js';
import { savedCardLayout } from '../desktop/card-formatting.jsx';
import { manuscriptName } from '../desktop/card-library.js';
import { chapterOrder } from '../desktop/exposition-list.jsx';
import { compileParts, looseEnds } from './compile.js';
import { Sheet } from './parts.jsx';
import { settleEditors } from './unsaved.js';

export function CompileSheet({ library, book, close }) {
  const [ids, setIds] = useState(null);
  const [left, setLeft] = useState(() => new Set());
  const kept = `compile:${library.key}:${book}`; // the opening and closing pages, as last written here
  const [ends, setEnds] = useState(() => { try { return { front: '', back: '', ...JSON.parse(localStorage.getItem(kept) ?? '{}') }; } catch { return { front: '', back: '' }; } });
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    chapterOrder(library.key, book, library.cards.filter(card => card.manuscript)).then(result => setIds(result.ids), error => setProblem(String(error?.message ?? error)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [loose, setLoose] = useState([]);
  useEffect(() => {
    if (!ids) return undefined;
    let live = true;
    settleEditors().then(() => Promise.all(ids.filter(id => !left.has(id)).map(async id => ({ id, text: await invoke('read_card', { id }) }))))
      .then(chapters => { if (live) setLoose(looseEnds(chapters)); }, () => {});
    return () => { live = false; };
  }, [ids, left]);
  const write = change => { const next = { ...ends, ...change }; setEnds(next); localStorage.setItem(kept, JSON.stringify(next)); };
  const include = (id, on) => setLeft(now => { const next = new Set(now); if (on) next.delete(id); else next.add(id); return next; });
  const make = command => async () => {
    setWorking(true);
    setProblem('');
    try {
      await settleEditors(); // the chapter being written, too
      const chapters = await compileParts({ ids, left, ...ends, read: id => invoke('read_card', { id }) });
      await invoke(command, { chapters, color: localStorage.getItem('print-ink') === 'color', layout: savedCardLayout(), name: book.split('/').pop() });
    } catch (error) { setProblem(String(error?.message ?? error).replace(/^Error: /, '')); }
    finally { setWorking(false); }
  };
  const ready = ids?.some(id => !left.has(id)) && !working;
  return <Sheet title="Compile Manuscript" close={close}>
    <h2 className="m-section">Chapters</h2>
    {ids?.length > 0 && <ul className="m-list m-inset">{ids.map(id => <li key={id}><label className="m-row-static">
      <span className="m-goal-name">{manuscriptName(id)}</span>
      <input type="checkbox" role="switch" checked={!left.has(id)} onChange={event => include(id, event.target.checked)} /></label></li>)}</ul>}
    {ids?.length === 0 && <p className="m-empty">This manuscript has no chapters yet.</p>}
    {loose.length > 0 && <><h2 className="m-section">Loose ends</h2>
      <ul className="m-list m-inset m-loose">{loose.slice(0, 20).map((text, i) => <li key={i} className="m-row-static">{text}</li>)}
        {loose.length > 20 && <li className="m-row-static m-secondary">and {loose.length - 20} more</li>}</ul></>}
    <h2 className="m-section">Before and after</h2>
    <div className="m-compile-ends">
      <textarea rows={2} aria-label="Opening pages" placeholder="Title page, dedication or preface" value={ends.front} onChange={event => write({ front: event.target.value })} />
      <textarea rows={2} aria-label="Closing pages" placeholder="Appendix or acknowledgments" value={ends.back} onChange={event => write({ back: event.target.value })} />
      {problem && <p className="m-problem" role="alert">{problem}</p>}
      <button className="m-prominent" disabled={!ready} onClick={make('export_publication')}>{working ? 'Making the PDF…' : 'Save PDF…'}</button>
      <button className="m-text-button" disabled={!ready} onClick={make('print_publication')}>Print…</button>
    </div>
  </Sheet>;
}
