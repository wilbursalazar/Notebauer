// The book in the Reader (Swift's BookReaderView and BookController): the contents on the left, the
// chapter in a frame (served by the platform at `base`, with book-frame.js in it), a chapter bar
// below. Selections and clicks on highlights come back as passages for the Reader's floating menu.
import React, { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { invoke } from './backend.js';

const chapterKey = id => `book-chapter.${id}`;
const SERIF = "'New York', 'Iowan Old Style', Georgia, serif";
const SANS = "-apple-system, 'Helvetica Neue', sans-serif";
export const BOOK_WIDTHS = { narrow: 560, medium: 680, wide: 820 };

function rgba(hex, alpha) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/** The Reader's book view. `settings`: { mode: 'scroll' | 'pages', face, scale, width }. */
const BookPages = forwardRef(function BookPages({ id, base, book, startChapter, marks, activeMark, settings, showContents, touch = false,
  onSelect, onPassage, onDismiss, onOffsets, onError }, ref) {
  const frame = useRef(null);
  const [chapter, setChapter] = useState(() => {
    const saved = Number(localStorage.getItem(chapterKey(id)));
    const first = startChapter ?? (Number.isInteger(saved) ? saved : 0);
    return Math.max(0, Math.min(book.chapters.length - 1, first));
  });
  const [ready, setReady] = useState(false);
  const pending = useRef(null);
  const state = useRef({});
  state.current = { chapter, ready, marks, settings, onSelect, onPassage, onDismiss, onOffsets };

  const call = (name, ...args) => frame.current?.contentWindow?.postMessage({ notebauerCall: { name, args } }, '*');
  const chapterUrl = index => base + book.chapters[index].path.split('/').map(encodeURIComponent).join('/');

  function configure() {
    const style = getComputedStyle(document.documentElement);
    const css = name => style.getPropertyValue(name).trim();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const { face, scale, width, mode } = state.current.settings;
    call('configure', {
      bg: css('--paper') || (dark ? '#1E1E1E' : '#FBFBFA'), fg: css('--ink') || (dark ? '#E2E2E2' : '#222222'),
      accent: css('--accent') || (dark ? '#6CB6FF' : '#2F6FC2'), selection: dark ? 'rgba(140,170,255,0.35)' : 'rgba(60,110,230,0.22)',
      font: face === 'sans' ? SANS : SERIF, size: 18 * scale, line: 1.6, width: (BOOK_WIDTHS[width] ?? 680) * scale, mode: touch ? 'scroll' : mode, touch,
    });
  }

  function paintHighlights() {
    const { chapter: current, marks: list } = state.current;
    call('setHighlights', list.filter(mark => mark.pageIndex === current && mark.cfi).map(mark => ({
      id: mark.id, cfi: mark.cfi, color: mark.color, rgba: rgba(mark.color, 0.38), note: Boolean(mark.note?.trim()),
    })));
  }

  /** Goes to a chapter (and an element in it, or its end), then runs `then`. */
  function go(index, fragment = null, atEnd = false, then = null) {
    if (index < 0 || index >= book.chapters.length) return;
    onDismiss();
    if (touch) onSelect(null);
    const done = () => {
      if (fragment) call('revealFragment', fragment);
      else if (atEnd) call('revealEnd');
      then?.();
    };
    if (index === state.current.chapter && state.current.ready) {
      if (!fragment && !atEnd && !then) call('scrollTop');
      done();
      return;
    }
    pending.current = done;
    setReady(false);
    setChapter(index);
    localStorage.setItem(chapterKey(id), String(index));
  }

  useImperativeHandle(ref, () => ({
    go,
    reveal(mark) {
      if (!mark?.cfi) return;
      go(mark.pageIndex, null, false, () => call('reveal', mark.cfi));
    },
    clearSelection: () => call('clearSelection'),
    chapter,
  }));

  useEffect(() => {
    const received = event => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = event.data?.notebauerBook;
      if (!message) return;
      const current = state.current;
      const bounds = frame.current.getBoundingClientRect();
      const anchorOf = rect => ({ bounds, rect: { left: bounds.left + rect.x, right: bounds.left + rect.x + rect.w, top: bounds.top + rect.y, bottom: bounds.top + rect.y + rect.h } });
      switch (message.type) {
        case 'ready': {
          // A link inside the book may have led to another chapter.
          const index = book.chapters.findIndex(item => item.path === message.path);
          if (index >= 0 && index !== current.chapter) { setChapter(index); localStorage.setItem(chapterKey(id), String(index)); }
          const shown = index >= 0 ? index : current.chapter;
          state.current.chapter = shown;
          configure();
          const markers = list => list.map((item, position) => ({ index: position, id: item.fragment ?? '', chapter: item.chapter }))
            .filter(item => item.chapter === shown).map(({ index: position, id: element }) => ({ index: position, id: element }));
          call('setSpine', shown);
          call('setMarkers', markers(book.pages), markers(book.toc));
          paintHighlights();
          setReady(true);
          const work = pending.current;
          pending.current = null;
          work?.();
          break;
        }
        case 'selection': {
          const selection = { text: message.text, cfi: message.cfi, page: message.page, toc: message.toc, offset: message.offset,
            chapter: current.chapter, anchor: anchorOf(message.rect) };
          if (!selection.cfi) return;
          current.onSelect(selection);
          current.onPassage({ selection, anchor: selection.anchor });
          break;
        }
        case 'tap': current.onSelect(null); current.onPassage({ highlight: message.id, anchor: anchorOf(message.rect) }); break;
        case 'unselected': current.onSelect(null); break;
        case 'clear': current.onSelect(null); current.onDismiss(); break;
        case 'scrolled': current.onDismiss(); break;
        case 'edge':
          if (message.dir > 0) go(current.chapter + 1);
          else if (message.dir < 0 && current.chapter > 0) go(current.chapter - 1, null, true);
          break;
        case 'offsets': current.onOffsets(message.offsets ?? {}); break;
        case 'external': void invoke('open_external_card_link', { value: message.href }).catch(error => onError(String(error))); break;
        case 'key':
          // The app's shortcuts, pressed while the book had focus.
          frame.current.dispatchEvent(new KeyboardEvent('keydown', { key: message.key, code: message.code, metaKey: message.metaKey,
            ctrlKey: message.ctrlKey, shiftKey: message.shiftKey, altKey: message.altKey, bubbles: true, cancelable: true }));
          break;
        default: break;
      }
    };
    window.addEventListener('message', received);
    return () => window.removeEventListener('message', received);
  }, [book, id]);

  useEffect(() => { if (ready) paintHighlights(); }, [marks, ready]);
  useEffect(() => { if (ready) configure(); }, [settings.mode, settings.face, settings.scale, settings.width, ready]);

  // The heading the reader is in: the chapter's first entry, else the last one at or before it.
  const entries = book.toc.map((entry, index) => ({ ...entry, index })).filter(entry => entry.chapter === chapter);
  const currentEntry = entries.length && (entries[0].fragment == null || entries.length === 1) ? entries[0].index
    : book.toc.findLastIndex(entry => entry.chapter <= chapter);
  const chapterTitle = currentEntry >= 0 && book.toc[currentEntry] ? book.toc[currentEntry].title : `Chapter ${chapter + 1} of ${book.chapters.length}`;

  return <div className={`book-pages${showContents ? '' : ' book-no-contents'}`}>
    {showContents && <nav className="book-contents" aria-label="Contents">
      <h3>Contents</h3>
      <ul>
        {!book.toc.length && book.chapters.map((_, index) => <li key={index}>
          <button aria-current={index === chapter ? 'true' : undefined} onClick={() => go(index)}>Chapter {index + 1}</button>
        </li>)}
        {book.toc.map((entry, index) => <li key={index} style={{ paddingLeft: entry.depth * 12 }}>
          <button aria-current={index === currentEntry ? 'true' : undefined} title={entry.title} onClick={() => go(entry.chapter, entry.fragment)}>{entry.title}</button>
        </li>)}
      </ul>
    </nav>}
    <div className="book-stage">
      <iframe ref={frame} className="book-frame" title={touch ? "Book" : "Manuscript"} src={chapterUrl(chapter)} sandbox="allow-scripts" />
      <div className="book-chapter-bar">
        <button disabled={chapter === 0} onClick={() => go(chapter - 1)}>‹ Previous</button>
        <span aria-label="Chapter">{chapterTitle}</span>
        <button disabled={chapter >= book.chapters.length - 1} onClick={() => go(chapter + 1)}>Next ›</button>
      </div>
    </div>
  </div>;
});

export default BookPages;
