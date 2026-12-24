import { Glyph } from './icons.jsx';
import React, { useLayoutEffect, useRef, useState } from 'react';

export default function ReaderHighlightMenu({
  anchor, colors, mark, hasCard, withNote, busy, picture, onColor, onCard, onFlashcard, onNote, onCopy, onDelete, docked = false,
}) {
  const menu = useRef(null);
  const [noteOpen, setNoteOpen] = useState(Boolean(withNote));
  const [note, setNote] = useState(mark?.note ?? '');
  // On touch it sits at the foot of the Reader, clear of iOS's own menu, and stays while the selection is changed.
  const { rect, bounds } = docked ? {} : anchor;

  useLayoutEffect(() => {
    if (docked) return undefined;
    const element = menu.current;
    const place = () => {
      const { offsetWidth: width, offsetHeight: height } = element;
      const left = Math.max(bounds.left + 4, Math.min((rect.left + rect.right - width) / 2, bounds.right - width - 4));
      const above = rect.top - height - 8;
      const top = above > bounds.top + 4 ? above
        : Math.max(bounds.top + 4, Math.min(rect.bottom + 8, bounds.bottom - height - 4));
      element.style.left = left + 'px';
      element.style.top = top + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [docked, bounds, rect]);

  return <form className={`reader-highlight-menu${docked ? ' reader-highlight-docked' : ''}`} ref={menu} aria-label="Passage actions"
    style={docked ? undefined : { maxWidth: Math.max(0, bounds.width - 8) }}
    onPointerDown={event => {
      if (event.target.closest('button')) event.preventDefault();
    }}
    onSubmit={event => {
      event.preventDefault();
      if (noteOpen && !busy) onNote(note);
    }}>
    <div className="reader-highlight-actions">
      {colors && <div className="reader-highlight-colors" role="group" aria-label="Highlight color">
        {colors.map(([name, color]) => <button key={color} type="button" disabled={busy}
          aria-label={`${mark ? 'Change to' : 'Highlight in'} ${name}`}
          aria-pressed={mark ? mark.color?.toLowerCase() === color : undefined}
          title={name} onClick={() => onColor(color)} style={{ backgroundColor: color }} />)}
      </div>}
      {/* Swift's HighlightMenu: Card with its label, then Note, Copy and Delete as icons with Swift's tooltips. */}
      <button type="button" className="reader-highlight-card" disabled={busy} onClick={() => onCard(noteOpen ? note : '')}
        title={hasCard ? 'Open the card made from this highlight' : colors ? 'Highlight and make a card (⌘E)' : 'Make a card that quotes this passage'}>
        <Glyph name="cards" size={13} />{hasCard ? 'Open Card' : 'Card'}
      </button>
      {onFlashcard && <>
        <button type="button" className="reader-highlight-card" title={picture ? 'Cover parts of this figure and ask for them' : 'The passage is the answer; you write the question (⇧⌘A)'} onClick={() => onFlashcard('basic')}>Flashcard</button>
        {!picture && <button type="button" className="reader-highlight-card" title="Hide words in this passage (⇧⌘C)" onClick={() => onFlashcard('cloze')}>Cloze</button>}
      </>}
      {onNote && <button type="button" className="reader-highlight-icon" disabled={busy} aria-expanded={noteOpen} aria-label="Note"
        title="Add a note: it's kept with the highlight and written into the card"
        onClick={() => setNoteOpen(open => !open)}><Glyph name="draft" size={14} /></button>}
      <button type="button" className="reader-highlight-icon" aria-label="Copy" title="Copy the passage" onClick={onCopy}><Glyph name="copy" size={14} /></button>
      {mark && <button type="button" className="reader-highlight-icon" disabled={busy} aria-label="Delete" title="Delete this highlight (its card stays)"
        onClick={onDelete}><Glyph name="trash" size={14} /></button>}
    </div>
    {noteOpen && <div className="reader-highlight-inline-note">
      <textarea autoFocus rows={1} value={note} placeholder="Your note on this passage"
        aria-label="Your note on this passage" onChange={event => setNote(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form.requestSubmit();
          }
        }} />
      <button disabled={busy}>{mark ? 'Save' : 'Highlight'}</button>
    </div>}
  </form>;
}
