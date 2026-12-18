import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadPdfLibrary } from '../../ui/src/desktop/preview.jsx';
import './Workshop.css';

const title = id => id.split('/').pop().replace(/\.md$/i, '');
const newBook = current => ({ name: title(current), order: [current], excluded: [], front: '', back: '' });

function Proof({ pdf, name, run }) {
  const [file, setFile] = useState(null);
  const [number, setNumber] = useState(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef(null);
  useEffect(() => {
    let task, stopped = false;
    loadPdfLibrary().then(({ worker, getDocument }) => {
      if (stopped) return;
      task = getDocument({ worker, data: pdf.slice() });
      return task.promise.then(doc => { if (!stopped) setFile(doc); });
    }).catch(e => { if (!stopped) setError(e.message); });
    return () => { stopped = true; void task?.destroy(); };
  }, [pdf]);
  useEffect(() => {
    if (!file) return;
    let stopped = false, render;
    setReady(false);
    file.getPage(number).then(async page => {
      if (stopped) return;
      const viewport = page.getViewport({ scale: 2 });
      const node = canvas.current;
      node.width = viewport.width;
      node.height = viewport.height;
      render = page.render({ canvasContext: node.getContext('2d'), viewport });
      await render.promise;
      if (!stopped) setReady(true);
    }).catch(e => { if (!stopped) setError(e.message); });
    return () => { stopped = true; render?.cancel(); };
  }, [file, number]);
  return <>
    <div className="ww-tools">
      <button disabled={number === 1} onClick={() => setNumber(number-1)}>Previous</button>
      <span>{number} / {file?.numPages ?? '…'}</span>
      <button disabled={!file || number >= file.numPages} onClick={() => setNumber(number+1)}>Next</button>
      <button className="primary" disabled={!ready || !!error} onClick={() => run(async () => {
        if (await window.notebauer.universal.exportPdf(pdf, name.replace(/[^\p{L}\p{N} _-]/gu,'').trim() || 'Book')) return 'PDF exported.';
      })}>Export PDF…</button>
    </div>
    {error ? <p role="alert">{error}</p> : <canvas key={number} ref={canvas} aria-label="Publication proof" />}
  </>;
}

function Revision({ current, vaultKey, snapshot, read, manuscripts, request, run, apply }) {
  const key = 'workshop-revisions:' + JSON.stringify([vaultKey, current]);
  const [saved, setSaved] = useState(() => JSON.parse(localStorage.getItem(key) || '[]'));
  const [label, setLabel] = useState('');
  const [other, setOther] = useState('');
  const [rows, setRows] = useState(null);
  const [index, setIndex] = useState(0);
  const changes = rows?.filter(row => row.changed) ?? [];
  const active = changes[index];
  const selected = useRef(null);
  useLayoutEffect(() => { selected.current?.scrollIntoView({ block:'center' }); }, [active]);
  function save(next) {
    localStorage.setItem(key, JSON.stringify(next));
    setSaved(next);
  }
  return <>
    <div className="ww-tools">
      <input aria-label="Checkpoint name" placeholder="Name this draft" value={label} onChange={e => setLabel(e.target.value)} />
      <button disabled={!label.trim()} onClick={() => run(() => {
        const id = crypto.randomUUID();
        save([{ id, name:label.trim(), text:snapshot, time:Date.now() }, ...saved]);
        setOther(id); setLabel(''); setRows(null);
        return 'Checkpoint saved on this Mac.';
      })}>Save checkpoint</button>
    </div>
    <div className="ww-tools">
      <select aria-label="Earlier version" value={other} onChange={e => { setOther(e.target.value); setRows(null); }}>
        <option value="">Choose a checkpoint or draft…</option>
        {saved.map(item => <option key={item.id} value={item.id}>{item.name} · {new Date(item.time).toLocaleString()}</option>)}
        {manuscripts.filter(m => m.id !== current).map(m => <option key={m.id} value={m.id}>{m.id}</option>)}
      </select>
      <button disabled={!other} onClick={() => run(async () => {
        const old = saved.find(item => item.id === other)?.text ?? await read(other);
        setRows(await request('revisions', snapshot, old)); setIndex(0);
      })}>Compare</button>
      {saved.some(item => item.id === other) && <button onClick={() => run(() => {
        if (!window.confirm('Delete this saved checkpoint? The manuscript will stay unchanged.')) return;
        save(saved.filter(item => item.id !== other)); setOther(''); setRows(null);
      })}>Delete checkpoint</button>}
    </div>
    {!rows && <p>Save a milestone before editing, or compare this chapter with another draft. Checkpoints stay in this app profile.</p>}
    {rows && !active && <p>The manuscript text is identical.</p>}
    {active && <>
      <div className="ww-tools">
        <button disabled={!index} onClick={() => setIndex(index-1)}>Previous</button>
        {index+1} of {changes.length}
        <button disabled={index+1 === changes.length} onClick={() => setIndex(index+1)}>Next</button>
        <button className="primary" onClick={() => run(() => {
          if (window.confirm('Replace the selected passage in the current draft with the earlier text? You can undo this edit.'))
            apply({ changes:[{from:active.from, to:active.to, insert:active.right}], caret:active.from+active.right.length });
        })}>{!active.right ? 'Remove addition' : 'Restore passage'}</button>
      </div>
      <div className="ww-diff">
        <header><b>Current draft</b><b>Earlier text</b></header>
        {rows.map((row,i) => <div key={i} ref={row===active ? selected : null} className={row===active ? 'selected' : row.changed ? 'changed' : ''}>
          <pre>{row.left}</pre><pre>{row.right}</pre>
        </div>)}
      </div>
    </>}
  </>;
}

export default function Workshop(props) {
  const { current, vaultKey, manuscripts, request, snapshot, read, proof, close, open, apply } = props;
  const key = 'writer-books:' + vaultKey;
  const [books, setBooks] = useState(() => JSON.parse(localStorage.getItem(key) || '[]'));
  const [book, setBook] = useState(() => books.find(b => b.order.includes(current)) ?? books[0] ?? newBook(current));
  const [mode, setMode] = useState('Book');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const dialog = useRef(null);
  const drag = useRef(null);
  const order = book.order.filter(id => !book.excluded.includes(id));
  const missing = id => !manuscripts.some(m => m.id === id);
  const saved = books.find(b => b.id === book.id);
  const dirty = saved ? saved !== book : book.name !== title(current) || !!book.front || !!book.back || book.order.length !== 1 || book.order[0] !== current || !!book.excluded.length;
  const leave = () => !dirty || window.confirm('Discard unsaved book settings? The chapter files will stay unchanged.');
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  async function run(action) {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const message = await action();
      if (typeof message === 'string') setNotice(message);
    } catch (error) { setNotice(error.message || String(error)); }
    finally { setBusy(false); }
  }
  function change(patch) {
    setBook({ ...book, ...patch }); setNotice(''); setResult(null); setMode('Book');
  }
  function move(i, j) {
    const next = [...book.order];
    next.splice(j, 0, ...next.splice(i,1));
    change({ order: next });
  }
  function saveBook() {
    const next = { ...book, name:book.name.trim(), id:book.id ?? crypto.randomUUID() };
    const list = [next, ...books.filter(b => b.id !== next.id)];
    localStorage.setItem(key, JSON.stringify(list));
    setBooks(list); setBook(next);
    return 'Book saved on this Mac.';
  }
  async function view(tab) {
    if (tab === 'Book' || tab === 'Revise') {
      if (tab === 'Revise' && dirty) throw Error('Save the book before revising.');
      setMode(tab); setResult(null); return;
    }
    if (!order.length) throw Error('Include a chapter first.');
    const chapters = await Promise.all(order.map(async id => ({ id, text:await read(id) })));
    const data = await request('prepareBook', chapters, book.front, book.back);
    if (tab === 'Proof' && !data.problems.length) {
      const print = await proof(data.pages);
      data.pdf = print.pdf;
      data.warnings.push(...print.warnings);
    }
    setMode(tab); setResult(data);
  }
  return <dialog className="ww" ref={dialog} aria-label="Writer’s Workshop" onCancel={e => { e.preventDefault(); if (!busy && leave()) close(); }}>
    <header><strong>Writer’s Workshop</strong>
      <nav>{['Book','Read','Revise','References','Proof'].map(tab =>
        <button key={tab} disabled={busy} aria-pressed={mode===tab} onClick={() => run(() => view(tab))}>{tab}</button>)}</nav>
      <button disabled={busy} onClick={() => { if (leave()) close(); }}>Done</button>
    </header>
    {(notice || busy) && <div role="status">{busy ? 'Working…' : notice}</div>}
    <fieldset disabled={busy}>
    {mode === 'Revise' ? <main><h2>{title(current)}</h2><Revision {...props} run={run}/></main> :
    <>
    <aside>
      <select aria-label="Book project" value={book.id ?? ''} onChange={e => {
        if (!leave()) return;
        setBook(books.find(b => b.id === e.target.value) ?? newBook(current)); setResult(null); setMode('Book'); setNotice('');
      }}>
        <option value="">New book…</option>
        {books.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <div className="ww-tools"><input aria-label="Book name" value={book.name} onChange={e => change({ name:e.target.value })}/>
        <button disabled={!book.name.trim()} onClick={() => run(saveBook)}>Save{dirty ? ' *' : ''}</button></div>
      <small>CHAPTERS · {order.length} included</small>
      {book.order.map((id,i) => <div key={id} className="ww-row" draggable
        onDragStart={() => { drag.current=i; }} onDragEnd={() => { drag.current=null; }}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (drag.current !== null) move(drag.current,i); }}>
        <input type="checkbox" aria-label={'Include '+id} checked={order.includes(id)} onChange={e => change({excluded:e.target.checked ? book.excluded.filter(x => x!==id) : [...book.excluded,id]})}/>
        <button className="ww-open" title={id} disabled={missing(id)} onClick={() => { if (leave()) open(id); }}>{missing(id) ? 'Missing · ' : ''}{title(id)}</button>
        <button aria-label={'Move up '+id} disabled={!i} onClick={() => move(i,i-1)}>↑</button>
        <button aria-label={'Move down '+id} disabled={i+1===book.order.length} onClick={() => move(i,i+1)}>↓</button>
        <button aria-label={'Remove '+id} onClick={() => change({order:book.order.filter(x => x!==id),excluded:book.excluded.filter(x => x!==id)})}>×</button>
      </div>)}
      <select aria-label="Add chapter" value="" onChange={e => change({order:[...book.order,e.target.value]})}>
        <option value="" disabled>Add chapter…</option>
        {manuscripts.filter(m => !book.order.includes(m.id)).map(m => <option key={m.id} value={m.id}>{m.id}</option>)}
      </select>
    </aside>
    <main key={mode}>
      {mode==='Book' && <>
        <h2>{book.name || 'Untitled book'}</h2>
        <p>Drag chapters to reorder them. Click a title to edit its manuscript. Removing a chapter here leaves its file untouched.</p>
        <label>Front matter<textarea placeholder="Title page, dedication or preface" value={book.front} onChange={e => change({front:e.target.value})}/></label>
        <label>Back matter<textarea placeholder="Appendix or acknowledgments" value={book.back} onChange={e => change({back:e.target.value})}/></label>
        <small>Book settings stay in this app profile. Chapters remain in your vault.</small>
      </>}
      {mode==='Read' && result.pages.map(page => <article key={page.id}>
        <div className="ww-tools"><b>{title(page.id)}</b>{order.includes(page.id) && <button onClick={() => { if (leave()) open(page.id); }}>Edit manuscript</button>}</div>
        <pre>{page.text}</pre>
      </article>)}
      {mode==='References' && <References {...props} items={result.items} run={run} leave={leave}/>}
      {(mode==='Proof' || mode==='References') && <>
        {result.problems.map((text,i) => <p role="alert" key={i}>{text}</p>)}
        {result.warnings.map((text,i) => <p key={i}>{text}</p>)}
      </>}
      {mode==='Proof' && result.pdf && <Proof pdf={result.pdf} name={book.name} run={run}/>}
    </main>
    </>}
    </fieldset>
  </dialog>;
}

function References({items, current, snapshot, run, leave, apply}) {
  const [search, setSearch] = useState('');
  const matches = items.filter(t => [t.file,t.title,t.label].join(' ').toLowerCase().includes(search.toLowerCase()));
  return <>
    <h2>References</h2>
    <p>Mark a destination in its own chapter. Then open another chapter and insert the reference at your cursor. Numbers follow the saved book order at export.</p>
    <input type="search" aria-label="Find reference" placeholder="Find a chapter, section, figure or table" value={search} onChange={e => setSearch(e.target.value)}/>
    {matches.map(t => {
      const here = current === t.file;
      const duplicate = t.id && items.some(o => o !== t && o.id === t.id);
      return <div className="ww-target" key={t.file+t.start}>
        <span><small>{title(t.file)} · {t.label}</small><br/>{t.title}</span>
        {duplicate ? <strong>Duplicate</strong> : !t.id ? here && <button onClick={() => run(() => {
          if (!leave()) return;
          const insert = '<!--nb-target:' + crypto.randomUUID() + '-->' + (t.heading ? '' : '\n');
          apply({ changes:[{from:t.anchor, insert}], caret:t.anchor+insert.length });
        })}>Mark target</button> :
        <button onClick={() => run(() => {
          if (!leave()) return;
          apply({reference:t});
        })}>Insert</button>}
      </div>;
    })}
  </>;
}

