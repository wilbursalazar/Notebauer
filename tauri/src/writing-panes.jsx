import React, { useLayoutEffect, useRef, useState } from 'react';

export default function WritingPanes({ main, side, focused, focus, title, sideTitle, hidden }) {
  const row = useRef(null);
  const drag = useRef(null);
  const [width, setWidth] = useState(0);
  const [fraction, setFraction] = useState(0.5);
  const available = Math.max(0, width - 18);
  const fold = Boolean(side && available < 400);
  const mainFolded = fold && focused;
  const sideFolded = fold && !focused;
  const writingWidth = fold ? (mainFolded ? 30 : Math.max(0, available - 30))
    : Math.max(200, Math.min(available * fraction, available - 200));

  useLayoutEffect(() => {
    const node = row.current;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  function spine(name, highlightSide) {
    return <button type="button" className="writing-spine" title={name} onClick={() => focus(highlightSide)}>
      {name}
    </button>;
  }

  return <div className="writing-panes" ref={row} hidden={hidden} data-split={Boolean(side) || undefined}
    style={{ '--primary-pane-width': writingWidth + 'px' }}>
    <div className="writing-pane-slot" data-focused={side && !focused || undefined} data-folded={mainFolded || undefined}
      onFocusCapture={() => { if (!mainFolded) focus(false); }} onPointerDownCapture={() => { if (!mainFolded) focus(false); }}>
      {main}
      {mainFolded && spine(title, false)}
    </div>
    {side && <>
      <div className="writing-pane-divider" role="separator" aria-label="Resize writing panes"
        aria-orientation="vertical" tabIndex={fold ? -1 : 0} aria-hidden={fold || undefined}
        onDoubleClick={() => setFraction(0.5)}
        onPointerDown={event => {
          if (event.button !== 0 || fold) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, width: writingWidth };
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (start?.id === event.pointerId && !fold) setFraction((start.width + event.clientX - start.x) / available);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setFraction(writingWidth / available + (event.key === 'ArrowRight' ? 0.05 : -0.05));
        }} />
      <div className="writing-pane-slot" data-focused={focused || undefined} data-folded={sideFolded || undefined}
        onFocusCapture={() => { if (!sideFolded) focus(true); }} onPointerDownCapture={() => { if (!sideFolded) focus(true); }}>
        {side}
        {sideFolded && spine(sideTitle, true)}
      </div>
    </>}
  </div>;
}
