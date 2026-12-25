// The Reader's sheets on iPhone and iPad: where to go in a PDF, and what is highlighted in it.
import React, { useState } from 'react';
import { Glyph } from '../desktop/icons.jsx';
import { ActionMenu, Sheet } from './parts.jsx';

/** Pages: go to one by number, or to a bookmark or chapter. */
export function PlacesSheet({ page, pages, label, saved, outline, go, close }) {
  return <Sheet title="Pages" close={close}>
    <form className="m-search m-reader-go" onSubmit={event => {
      event.preventDefault();
      const value = Number(new FormData(event.currentTarget).get('page'));
      if (Number.isInteger(value) && value > 0) { go(value); close(); }
    }}><input name="page" type="number" inputMode="numeric" min="1" max={pages} placeholder={`Page ${page} of ${pages}`} aria-label="Go to PDF page" />
      <button className="m-text-button">Go</button></form>
    {saved.length > 0 && <><h2 className="m-section">Bookmarks</h2>
      <ul className="m-list m-inset">{saved.map(n => <li key={n}><button onClick={() => { go(n); close(); }}>Page {label(n)}</button></li>)}</ul></>}
    {outline.length > 0 && <><h2 className="m-section">Contents</h2>
      <ul className="m-list m-inset">{outline.map((item, i) => <li key={i}><button onClick={() => { go(item); close(); }}>{item.title}</button></li>)}</ul></>}
  </Sheet>;
}

export function HighlightsSheet({ highlights, show, cardModes, cardMode, changeCardMode, close }) {
  return <Sheet title="Highlights" close={close}>
    {highlights.length ? <ul className="m-list m-inset m-reader-marks">{highlights.map(mark => <li key={mark.id}><button onClick={() => { close(); show(mark); }}>
      <i style={{ backgroundColor: mark.color }} aria-hidden="true" />
      <span><span>{mark.text || 'Figure'}</span>{mark.note && <small>{mark.note}</small>}</span><small>{mark.pageLabel}</small></button></li>)}</ul>
      : <p className="m-empty">Hold a word to highlight it, make a card, or add a note.</p>}
    <ul className="m-list m-inset m-inset-next"><li><label className="m-row-static"><span>New cards</span><span className="m-spacer" />
      <select aria-label="Card type" value={cardMode} onChange={event => changeCardMode(event.target.value)}>
        {cardModes.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label></li></ul>
  </Sheet>;
}

/** A book's own controls: its contents, how its text looks, and its highlights. */
export function BookControls({ book, view, settings, change, highlights, showHighlights }) {
  const [sheet, setSheet] = useState(null);
  const close = () => setSheet(null);
  const go = (chapter, fragment) => { close(); view.current?.go(chapter, fragment); };
  const here = view.current?.chapter ?? 0;
  const entries = book.toc.length ? book.toc : book.chapters.map((_, chapter) => ({ title: `Chapter ${chapter + 1}`, chapter, fragment: null, depth: 0 }));
  const step = by => change({ scale: Math.min(2, Math.max(0.7, +(settings.scale + by).toFixed(1))) });
  return <><span className="m-spacer" />
    <button className="m-icon" aria-label="Contents" onClick={() => setSheet('contents')}><Glyph name="bookOpen" size={20} /></button>
    <button className="m-icon" aria-label="Text Size and Font" onClick={() => setSheet('text')}>Aa</button>
    {highlights != null && <button className="m-icon" aria-label="Highlights" onClick={showHighlights}><Glyph name="mark" size={20} />{highlights > 0 && <small>{highlights}</small>}</button>}
    {sheet === 'contents' && <Sheet title="Contents" close={close}>
      <ul className="m-list m-inset m-inset-next">{entries.map((entry, index) => <li key={index}><button aria-current={entry.chapter === here || undefined} style={{ paddingLeft: 16 + entry.depth * 16 }}
        onClick={() => go(entry.chapter, entry.fragment)}>{entry.title}</button></li>)}</ul></Sheet>}
    {sheet === 'text' && <Sheet title="Text" close={close}>
      <div className="m-book-size"><button aria-label="Smaller Text" disabled={settings.scale <= 0.7} onClick={() => step(-0.1)}>A</button>
        <button className="m-secondary" aria-label="Actual Size" onClick={() => change({ scale: 1 })}>{Math.round(settings.scale * 100)}%</button>
        <button aria-label="Larger Text" disabled={settings.scale >= 2} onClick={() => step(0.1)}>A</button></div>
      <div className="m-tabs" role="tablist" aria-label="Font">{[['serif', 'Serif'], ['sans', 'Sans Serif']].map(([face, name]) =>
        <button key={face} role="tab" aria-selected={settings.face === face} onClick={() => change({ face })}>{name}</button>)}</div></Sheet>}
  </>;
}

export const readerTouch = { ActionMenu, Sheet, PlacesSheet, HighlightsSheet, BookControls };
