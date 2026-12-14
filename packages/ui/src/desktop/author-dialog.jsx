import React, { useLayoutEffect, useRef, useState } from 'react';
import { dayKey } from './author-tools.js';
import './author-dialog.css';

function readingText(raw) {
  return raw.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*\r?\n/, '')
    .replace(/^<!-- (?:\/?notebauer-zotero-bibliography|nb-auto:\w+) -->\r?\n?/gm, '')
    .replace(/<!--nb-(?:target|ref):[\w-]+-->/g, '')
    .replace(/\[\^cite-(\d+)\]/g, '[^$1]');
}

function Comparison({ left, right }) {
  const panes = useRef([]);
  const [sync, setSync] = useState(true);
  function scroll(index) {
    if (!sync) return;
    const a = panes.current[index], b = panes.current[1-index];
    if (a.scrollHeight <= a.clientHeight) return;
    const top = (b.scrollHeight - b.clientHeight) * a.scrollTop / (a.scrollHeight - a.clientHeight);
    if (Math.abs(top - b.scrollTop) > 1) b.scrollTop = top;
  }
  return <>
    <label><input type="checkbox" checked={sync} onChange={e => setSync(e.target.checked)} /> Scroll together</label>
    <div className="author-panes">{[left, right].map(({ title, text }, i) => <section key={i}>
      <strong>{title}</strong>
      <pre ref={node => { panes.current[i] = node; }} tabIndex={0} onScroll={() => scroll(i)}>{readingText(text)}</pre>
    </section>)}</div>
  </>;
}

function History({ rows }) {
  const today = new Date();
  const [selected, select] = useState(today);
  const days = new Map();
  for (const row of rows) {
    const key = dayKey(row.start);
    days.set(key, (days.get(key) ?? 0) + row.words);
  }
  const dates = Array.from({ length: 364 + today.getDay() + 1 }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364 - today.getDay() + i));
  const active = dates.filter(d => days.has(dayKey(d))).length;
  const total = dates.reduce((sum, d) => sum + (days.get(dayKey(d)) ?? 0), 0);
  const sessions = rows.filter(r => dayKey(r.start) === dayKey(selected));
  const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return <>
    <p>{total.toLocaleString()} net words · {active} active {active === 1 ? 'day' : 'days'} · last 53 weeks</p>
    <div className="author-calendar">
      <div className="author-months">{dates.map((d, i) => i % 7 === 0 && d.getDate() <= 7 && i < 350 &&
        <span key={dayKey(d)} style={{ gridColumn: (i / 7 + 1) + ' / span 3' }}>{d.toLocaleDateString(undefined, { month: 'short' })}</span>)}</div>
      <div className="author-heat">{dates.map(d => {
        const key = dayKey(d), count = days.get(key) ?? 0;
        const hint = d.toLocaleDateString() + ' · ' + count + ' net words';
        return <button key={key} type="button" title={hint} aria-label={hint} aria-pressed={key === dayKey(selected)}
          style={{ '--heat': (days.has(key) ? Math.min(100, 24 + Math.max(0,count) / 13) : 0) + '%' }}
          onClick={() => select(d)} />;
      })}</div>
    </div>
    <p>Sunday to Saturday ↓ · Stronger colors show more words. A 15-minute pause starts a new session.</p>
    <strong>{selected.toLocaleDateString()} · {days.get(dayKey(selected)) ?? 0} net words</strong>
    {sessions.length ? sessions.map(row => <div key={row.start}>{clock(row.start)} – {clock(row.end)} · {row.words} words</div>)
      : <p>No sessions recorded on this device for this date.</p>}
  </>;
}

export default function AuthorDialog({ tool, manuscripts, submit, close }) {
  const dialog = useRef(null);
  const [selected, setSelected] = useState(tool.targets?.[0]?.start ?? manuscripts.find(m => m.id !== tool.current)?.id ?? '');
  const [order, setOrder] = useState(manuscripts.map(m => m.id).filter(id => id === tool.current));
  const [front, setFront] = useState(''), [back, setBack] = useState('');
  const [page, setPage] = useState(''), [problem, setProblem] = useState(''), [pending, setPending] = useState(false);
  const history = tool.kind === 'Writing History', compare = tool.kind === 'Compare Manuscripts', compile = tool.kind === 'Compile Manuscripts';
  const [pair, setPair] = useState(null);
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  const name = id => id.replace(/^Manuscripts\//i, '').replace(/\.md$/i, '');
  function move(i, step) {
    const next = [...order];
    next.splice(i + step, 0, ...next.splice(i, 1));
    setOrder(next);
  }
  async function run(event) {
    event.preventDefault();
    if (pending || pair || history) return;
    setProblem('');
    setPending(true);
    try {
      const result = await submit({ selected, order, front, back, page });
      if (compare) setPair(result);
      else if (result !== false) close();
    } catch (error) { setProblem(error.message ?? String(error)); }
    finally { setPending(false); }
  }
  return <dialog ref={dialog} aria-label={tool.kind} className="library-name-dialog author-dialog"
    data-wide={Boolean(pair || history)} onCancel={e => { if (pending) e.preventDefault(); }} onClose={close}>
    <form onSubmit={run}>
      <h2>{tool.kind}</h2>
      {history && <History rows={tool.rows} />}
      {tool.item && <><strong>{tool.item.title}</strong><label>Page or range (optional)
        <input autoFocus placeholder="42 or 42–48" value={page} onChange={e => setPage(e.target.value)} /></label></>}
      {compile && <>
        <label>Front matter<textarea aria-label="Front matter" placeholder="Title page, preface or dedication in Markdown" value={front} onChange={e => setFront(e.target.value)} /></label>
        <label>Chapters in publication order<select value="" onChange={e => setOrder([...order, e.target.value])}>
          <option value="" disabled>Add a manuscript…</option>
          {manuscripts.filter(m => !order.includes(m.id)).map(m => <option key={m.id} value={m.id}>{name(m.id)}</option>)}
        </select></label>
        {order.map((id, i) => <div className="author-chapter" key={id}><span>{i+1}. {name(id)}</span>
          <button type="button" aria-label="Move up" disabled={!i} onClick={() => move(i,-1)}>↑</button>
          <button type="button" aria-label="Move down" disabled={i === order.length-1} onClick={() => move(i,1)}>↓</button>
          <button type="button" aria-label="Remove chapter" onClick={() => setOrder(order.filter(x => x !== id))}>×</button>
        </div>)}
        <label>Back matter<textarea aria-label="Back matter" placeholder="Appendix or acknowledgments in Markdown" value={back} onChange={e => setBack(e.target.value)} /></label>
      </>}
      {compare && !pair && <label>Compare the current text with<select value={selected} onChange={e => setSelected(e.target.value)}>
        {manuscripts.filter(m => m.id !== tool.current).map(m => <option key={m.id} value={m.id}>{name(m.id)}</option>)}
      </select></label>}
      {pair && <Comparison left={pair[0]} right={pair[1]} />}
      {tool.targets && (tool.targets.length ? <><p>Top-level headings are chapters. Subheadings, images and tables each have their own numbering.</p><label>Reference<select value={selected} onChange={e => setSelected(Number(e.target.value))}>
        {tool.targets.map(t => <option value={t.start} key={t.start}>{t.label} · {t.title}</option>)}
      </select></label></> : <p>Add a Markdown heading, image or table first.</p>)}
      {problem && <p role="alert">{problem}</p>}
      <div className="library-name-actions">
        <button type="button" disabled={pending} onClick={close}>{history || pair ? 'Done' : 'Cancel'}</button>
        {!history && !pair && <button className="primary" disabled={pending || (compile ? !order.length : !tool.item && selected === '')}>
          {pending ? 'Working…' : compare ? 'Compare' : compile ? 'Export PDF…' : 'Insert'}</button>}
      </div>
    </form>
  </dialog>;
}
