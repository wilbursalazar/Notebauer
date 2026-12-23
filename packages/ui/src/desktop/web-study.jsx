import React, { useEffect, useRef, useState } from 'react';
import { invoke } from './backend.js';
import { captureMarkdown } from './capture.jsx';
import ReaderHighlightMenu from './reader-highlight-menu.jsx';
import { flowing, newFlashcard, useCanMakeFlashcards } from './flashcard-box.jsx';
import { encodeLink } from '@notebauer/core/reader.ts';
import './web-study.css';

export default function WebStudy({ source, vaultKey, close, expanded, toggle, created }) {
  const [article, setArticle] = useState(null);
  const [selection, setSelection] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [size, setSize] = useState(19);
  const [pending, setPending] = useState(false);
  const body = useRef(null);
  const index = useRef(-1);
  useEffect(() => {
    let disposed = false;
    invoke('read_web_source', { vaultKey, id: source.id }).then(data => {
      if (!disposed) setArticle(data);
    }, e => { if (!disposed) setStatus(e.message); });
    return () => { disposed = true; };
  }, [source, vaultKey]);
  function reveal(i) {
    const el = body.current?.querySelector('[data-paragraph="' + i + '"]');
    if (!el) return;
    body.current.querySelector('.found')?.classList.remove('found');
    el.classList.add('found');
    el.scrollIntoView({ block: 'center' });
  }
  useEffect(() => { if (article && source.page > 1) reveal(source.page-1); }, [article, source]);
  function select() {
    const s = window.getSelection();
    if (!s?.rangeCount || s.isCollapsed) return setSelection(null);
    const range = s.getRangeAt(0);
    const start = range.startContainer;
    const p = (start.parentElement?.closest('[data-paragraph]') ?? start.closest?.('[data-paragraph]'));
    if (!p || !body.current.contains(range.commonAncestorContainer)) return setSelection(null);
    const i = Number(p.dataset.paragraph);
    const section = article.paragraphs.slice(0,i+1).findLast(row => row.heading)?.text;
    const text = s.toString().trim();
    const { left, right, top, bottom } = range.getBoundingClientRect();
    setSelection(text ? {text, i, section, anchor: { bounds: body.current.getBoundingClientRect(), rect: { left, right, top, bottom } }} : null);
    setStatus('');
  }
  function find(event) {
    event.preventDefault();
    if (!article || !query.trim()) return;
    const matches = article.paragraphs.flatMap((p,i) => p.text.toLowerCase().includes(query.trim().toLowerCase()) ? [i] : []);
    if (!matches.length) return setStatus('No matches.');
    index.current = (index.current+1) % matches.length;
    reveal(matches[index.current]);
    setStatus((index.current+1) + ' of ' + matches.length + ' matching paragraphs');
  }
  const canFlashcard = useCanMakeFlashcards();
  function flashcard(type) {
    if (!selection || !canFlashcard) return false;
    const text = flowing(selection.text);
    const { i, section, anchor } = selection;
    setSelection(null);
    return newFlashcard({ type, front: type === 'cloze' ? text : '', back: type === 'cloze' ? '' : text, place: source.id, anchor: anchor.rect,
      source: { href: `/${encodeLink(source.id)}#page=${i + 1}`, label: `${article.title}, ${section || `paragraph ${i + 1}`}` } });
  }
  async function copy() {
    try { await navigator.clipboard.writeText(selection.text); setSelection(null); } catch (error) { setStatus(error.message); }
  }
  async function makeCard() {
    if (!selection || pending) return;
    setPending(true);
    try {
      const clip = { ...article, source:article.url, selection:true };
      const label = selection.section || 'Paragraph ' + (selection.i+1);
      const path = source.id.split('/').map(part => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
      const text = captureMarkdown({ title:selection.text.replace(/\s+/g,' ').slice(0,72), text:selection.text, clip })
        + '\n[Return to ' + label.replace(/[\\[\]]/g,'\\$&') + '](/' + path + '#page=' + (selection.i+1) + ')\n';
      const result = await invoke('create_card', { vaultKey, kind:'research', text, folder:null });
      created(result.card);
      setStatus('Research card saved with citation.');
      setSelection(null);
    } catch (error) { setStatus(error.message); }
    finally { setPending(false); }
  }
  return <aside className={'reader web-study' + (expanded ? ' reader-expanded' : '')} aria-label="Web source">
    <form onSubmit={find}>
      <input type="search" aria-label="Search in source" value={query} placeholder="Find in article" onChange={e => {setQuery(e.target.value);index.current=-1;}} />
      <button>Find next</button>
      <button type="button" aria-label="Smaller text" disabled={size<=14} onClick={() => setSize(size-1)}>A−</button>
      <button type="button" aria-label="Larger text" disabled={size>=32} onClick={() => setSize(size+1)}>A+</button>
      <button type="button" onClick={toggle}>{expanded ? 'Split view' : 'Expand'}</button>
      <button type="button" onClick={close}>Close</button>
    </form>
    <article style={{fontSize:size}} ref={body} onMouseUp={select} onKeyUp={select} tabIndex={0} onScroll={() => setSelection(null)}
      onKeyDown={event => {
        const key = event.key.toLowerCase();
        if (event.key === 'Escape' && selection) { event.preventDefault(); event.stopPropagation(); setSelection(null); }
        else if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && (key === 'a' || key === 'c') && flashcard(key === 'c' ? 'cloze' : 'basic')) { event.preventDefault(); event.stopPropagation(); }
      }}>
      {article && <>
        <h1>{article.title}</h1>
        <small>{[article.author,article.site,article.published].filter(x=>typeof x==='string' && x).join(' · ')}</small>
        <small>{article.url}</small>
        {article.paragraphs.map(({text,heading},i) => {
          const Tag = heading ? 'h' + Math.max(2,Math.min(6,heading)) : 'p';
          return <Tag data-paragraph={i} key={i}>{text}</Tag>;
        })}
      </>}
    </article>
    {selection && <ReaderHighlightMenu anchor={selection.anchor} busy={pending} onCard={makeCard} onCopy={copy} onFlashcard={canFlashcard ? flashcard : null} />}
    <footer><span role="status">{status || (selection ? 'Paragraph ' + (selection.i+1) : 'Select a passage to quote it.')}</span></footer>
  </aside>;
}

