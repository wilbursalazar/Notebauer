import React, { useEffect, useRef, useState } from 'react';
import { findPassages, pageText, resolveChapter } from './pdf-navigation.js';
import { Glyph } from './icons.jsx';
import { ChromeMenu } from './app-layout.jsx';

const steps = [50, 75, 100, 125, 150, 200, 300];

function chapters(items, depth = 0) {
  return (items ?? []).flatMap(item => [
    ...(item.dest ? [{ title: '› '.repeat(depth) + item.title, dest: item.dest }] : []),
    ...chapters(item.items, depth + 1),
  ]);
}

export default function PdfControls({ pdf, storageKey, page, label, navigate, zoom, changeZoom, find, status, touch = null, menu = [], children }) {
  const input = useRef(null);
  const button = useRef(null);
  const zoomed = useRef(zoom);
  zoomed.current = zoom;
  const [open, setOpen] = useState(null); // on touch: 'places', or where the menu is
  const [query, setQuery] = useState(null);
  const [hits, setHits] = useState([]);
  const [index, setIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [outline, setOutline] = useState([]);
  const [saved, setSaved] = useState(() => {
    try {
      const pages = JSON.parse(localStorage.getItem(storageKey));
      return pages.filter(n => Number.isInteger(n) && n > 0 && n <= pdf.numPages);
    } catch { return []; }
  });
  const marked = saved.includes(page);
  const text = useRef(new Map());
  function bookmark() {
    const next = marked ? saved.filter(n => n !== page) : [...saved, page].sort((a, b) => a - b);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setSaved(next); }
    catch { status('Could not save the bookmark on this device.'); }
  }
  useEffect(() => {
    let active = true;
    pdf.getOutline().then(items => { if (active) setOutline(chapters(items)); }).catch(() => {});
    return () => { active = false; };
  }, [pdf]);

  function openFind() {
    setQuery(value => value ?? '');
    requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
  }
  useEffect(() => {
    const reader = button.current.closest('.reader');
    const adjust = direction => {
      const current = Number(zoomed.current) || (reader.querySelector('.reader-sheet canvas')?.clientWidth ?? 0) * 75 /
        (reader.querySelector('.reader-sheet')?.dataset.originalWidth || 612);
      changeZoom(String(direction > 0 ? steps.find(n => n > current + 0.1) ?? 300 : steps.findLast(n => n < current - 0.1) ?? 50));
    };
    function shortcut(event) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.target.closest?.('.cm-editor, input, textarea, [contenteditable=true]') && !reader.contains(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'f' && !event.shiftKey) openFind();
      else if (key === '0') changeZoom('width');
      else if (['+', '=', '-'].includes(key)) adjust(key === '-' ? -1 : 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    }
    let last = -Infinity;
    function pinch(event) {
      if (!event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      if (event.timeStamp - last < 150) return;
      last = event.timeStamp;
      adjust(-event.deltaY);
    }
    reader.addEventListener('wheel', pinch, { passive: false });
    window.addEventListener('keydown', shortcut, true);
    return () => {
      window.removeEventListener('keydown', shortcut, true);
      reader.removeEventListener('wheel', pinch);
    };
  }, [changeZoom]);

  useEffect(() => {
    setHits([]);
    setIndex(0);
    find(null);
    setSearching(Boolean(query?.trim()));
    if (!query?.trim()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const found = [];
      let skipped = 0;
      for (let n = 1; n <= pdf.numPages; n++) {
        try {
          if (!text.current.has(n)) {
            const content = await (await pdf.getPage(n)).getTextContent();
            if (cancelled) return;
            text.current.set(n, pageText(content.items));
          }
          const matches = findPassages(text.current.get(n), query);
          for (let i = 0; i < matches.length; i++) found.push({ page: n, index: i, query });
          if (found.length && found.length === matches.length) find(found[0]);
        } catch { if (cancelled) return; skipped++; }
        if (n % 20 === 0) {
          setHits(found.slice());
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (cancelled) return;
      }
      if (skipped) status('Pages unavailable for search: ' + skipped);
      setHits(found);
      setSearching(false);
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [pdf, query, find, status]);

  function step(direction) {
    if (!hits.length) return;
    const next = (index + direction + hits.length) % hits.length;
    setIndex(next);
    find({ ...hits[next] });
  }

  async function goTo(target) {
    if (typeof target === 'number') { navigate(target); return; }
    const place = await resolveChapter(pdf, target.dest).catch(() => null);
    if (place) navigate(place);
    else status('Could not locate this section.');
  }

  const finder = query !== null && <div className="pdf-find">
      <input ref={input} aria-label="Find text in PDF" placeholder="Find in PDF" value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
          if (event.key === 'Escape') { event.stopPropagation(); setQuery(null); }
        }} />
      <span role="status">{hits.length ? (index + 1) + ' / ' + hits.length : query.trim() && !searching ? 'No matches' : ''}{searching && '…'}</span>
      <button aria-label="Previous match" disabled={!hits.length} onClick={() => step(-1)}>↑</button>
      <button aria-label="Next match" disabled={!hits.length} onClick={() => step(1)}>↓</button>
      <button aria-label="Close PDF search" onClick={() => setQuery(null)}>×</button>
    </div>;

  // iPhone and iPad: the page count opens Pages; zooming is a pinch; the rest is in the menu.
  if (touch) return <>
    <button ref={button} className="reader-place" aria-label="Pages" onClick={() => setOpen('places')}>{page === Number(label(page)) ? page : label(page)} / {pdf.numPages}</button>
    <span className="m-spacer" />
    <button className="m-icon" aria-label="Find in PDF" onClick={openFind}><Glyph name="search" size={20} /></button>
    {children}
    <button className="m-icon" aria-label="Reader Menu" aria-haspopup="menu" onClick={event => {
      const box = event.currentTarget.getBoundingClientRect();
      setOpen({ x: box.right - 220, y: box.bottom + 4 });
    }}>⋯</button>
    {finder}
    {open === 'places' && <touch.PlacesSheet page={page} pages={pdf.numPages} label={label} saved={saved} outline={outline} go={target => void goTo(target)} close={() => setOpen(null)} />}
    {open?.x !== undefined && <touch.ActionMenu at={open} close={() => setOpen(null)} items={[
      [marked ? 'Remove Bookmark' : 'Bookmark Page', bookmark],
      zoom === 'width' ? ['Fit Page', () => changeZoom('page')] : ['Fit Width', () => changeZoom('width')], ...menu]} />}
  </>;

  const sizes = [['width', 'Fit Width'], ['page', 'Fit Page'], ...[100, 150, 200].map(n => [String(n), `${n}%`])];
  return <>
    <form className="reader-place" title="Type a page to go there" onSubmit={event => {
      event.preventDefault();
      const wanted = new FormData(event.currentTarget).get('page').trim();
      const place = Array.from({ length: pdf.numPages }, (_, i) => i + 1).find(n => label(n) === wanted) ?? Number(wanted);
      if (Number.isInteger(place) && place >= 1 && place <= pdf.numPages) navigate(place);
      event.currentTarget.reset();
      event.currentTarget.firstElementChild.blur();
    }}>
      <input key={page} name="page" aria-label="Go to PDF page" autoComplete="off" defaultValue={label(page)}
        size={Math.max(2, label(page).length)} onFocus={event => event.target.select()} />
      <span aria-label="PDF page counter">{label(page) === String(page) ? `/ ${pdf.numPages}` : `(${page} / ${pdf.numPages})`}</span>
    </form>
    <button ref={button} className="reader-icon" aria-label="Find in PDF" title="Find in PDF (⌘F)" onClick={openFind}><Glyph name="search" size={14} /></button>
    {(outline.length > 0 || saved.length > 0) && <span className="reader-icon reader-jump" title="Contents and bookmarks"><Glyph name="bookOpen" size={14} />
      <select className="pdf-sections" aria-label="PDF contents and bookmarks" value="" onChange={async event => {
        const value = event.target.value;
        await goTo(value.startsWith('p') ? Number(value.slice(1)) : outline[Number(value)]);
      }}>
        <option value="" disabled>Jump to…</option>
        {saved.length > 0 && <optgroup label="Bookmarks">{saved.map(n => <option key={n} value={'p' + n}>Page {label(n)}</option>)}</optgroup>}
        {outline.length > 0 && <optgroup label="Contents">{outline.map((item, i) => <option key={i} value={i}>{item.title}</option>)}</optgroup>}
      </select></span>}
    {children}
    <ChromeMenu label="Reader options" icon="more" bare items={[
      ...menu, '-', { label: marked ? 'Remove Bookmark' : 'Bookmark This Page', run: bookmark }, '-',
      ...sizes.map(([value, name]) => ({ label: name, checked: zoom === value, run: () => changeZoom(value) }))]} />
    {finder}
  </>;
}
