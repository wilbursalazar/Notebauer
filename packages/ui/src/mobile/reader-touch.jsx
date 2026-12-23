// The Reader's sheets on iPhone and iPad: where to go in a PDF, and what is highlighted in it.
import React from 'react';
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

export const readerTouch = { ActionMenu, Sheet, PlacesSheet, HighlightsSheet };
