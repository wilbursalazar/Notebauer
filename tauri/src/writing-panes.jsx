import React, { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { paneGap, paneLayout, resizePanes } from './pane-layout.js';

export default function WritingPanes({ panes, focused, focus, hidden, hideBeside = false, single = null }) {
  const row = useRef(null);
  const drag = useRef(null);
  const [width, setWidth] = useState(0);
  const [weights, setWeights] = useState({});
  const ids = single ? [panes.some(pane => pane.id === single) ? single : panes[0].id]
    : (hideBeside ? panes.slice(0, 1) : panes).map(pane => pane.id);
  const slots = paneLayout(ids, width, focused, weights);
  const split = ids.length > 1;

  useLayoutEffect(() => {
    const node = row.current;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return <div className="writing-panes" ref={row} hidden={hidden} data-split={split || undefined}
    style={split ? { gridTemplateColumns: slots.map(slot => `${slot.width}px`).join(` ${paneGap}px `) } : undefined}>
    {panes.map(({ id, title, content }, index) => {
      const { folded } = slots[ids.indexOf(id)] ?? {};
      const canResize = !folded && !slots[index + 1]?.folded;
      return <Fragment key={id}>
        <div className="writing-pane-slot" hidden={!ids.includes(id)}
          data-focused={split && focused === id || undefined} data-folded={folded || undefined}
          onFocusCapture={() => { if (!folded) focus(id); }} onPointerDownCapture={() => { if (!folded) focus(id); }}>
          {content}
          {folded && <button type="button" className="writing-spine" title={title} onClick={() => focus(id)}>{title}</button>}
        </div>
        {index < ids.length - 1 && <div className="writing-pane-divider" role={canResize ? 'separator' : undefined}
          aria-label={canResize ? 'Resize writing panes' : undefined} aria-orientation={canResize ? 'vertical' : undefined}
          tabIndex={canResize ? 0 : undefined} aria-hidden={!canResize || undefined}
          onDoubleClick={() => { if (canResize) setWeights({}); }}
          onPointerDown={event => {
            if (!canResize || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id, pointer: event.pointerId, x: event.clientX, ids, slots, weights };
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (canResize && start?.id === id && start.pointer === event.pointerId) {
              setWeights(resizePanes(start.weights, start.ids, start.slots, start.ids.indexOf(id), event.clientX - start.x));
            }
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={event => {
            if (!canResize || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
            event.preventDefault();
            const step = (slots[index].width + slots[index + 1].width) * 0.05;
            setWeights(resizePanes(weights, ids, slots, index, event.key === 'ArrowRight' ? step : -step));
          }} />}
      </Fragment>;
    })}
  </div>;
}
