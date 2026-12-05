import React, { useLayoutEffect, useRef, useState } from 'react';

export default function ReaderHighlightMenu({
  anchor, colors, mark, hasCard, withNote, busy, onColor, onCard, onNote, onCopy, onDelete,
}) {
  const menu = useRef(null);
  const [noteOpen, setNoteOpen] = useState(Boolean(withNote));
  const [note, setNote] = useState(mark?.note ?? '');
  const { rect, bounds } = anchor;

  useLayoutEffect(() => {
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
  }, [bounds, rect]);

  return <form className="reader-highlight-menu" ref={menu} aria-label="Passage actions"
    style={{ maxWidth: Math.max(0, bounds.width - 8) }}
    onPointerDown={event => {
      if (event.target.closest('button')) event.preventDefault();
    }}
    onSubmit={event => {
      event.preventDefault();
      if (noteOpen && !busy) onNote(note);
    }}>
    <div className="reader-highlight-actions">
      <div className="reader-highlight-colors" role="group" aria-label="Highlight color">
        {colors.map(([name, color]) => <button key={color} type="button" disabled={busy}
          aria-label={`${mark ? 'Change to' : 'Highlight in'} ${name}`}
          aria-pressed={mark ? mark.color?.toLowerCase() === color : undefined}
          title={name} onClick={() => onColor(color)} style={{ backgroundColor: color }} />)}
      </div>
      <button type="button" disabled={busy} onClick={() => onCard(noteOpen ? note : '')}>
        {hasCard ? 'Open Card' : 'Card'}
      </button>
      <button type="button" disabled={busy} aria-expanded={noteOpen}
        onClick={() => setNoteOpen(open => !open)}>Note</button>
      <button type="button" onClick={onCopy}>Copy</button>
      {mark && <button type="button" disabled={busy} onClick={onDelete}>Delete</button>}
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
