import React, { useLayoutEffect, useRef, useState } from 'react';

export const arrangements = [
  ['editor-left', 'Writing left · Preview right'],
  ['preview-left', 'Preview left · Writing right'],
  ['editor-above', 'Writing above · Preview below'],
];

export default function WorkspaceSplit({ arrangement, reader, expanded, writingOnly, research, overlay, peek, children, zoom = 1 }) {
  const container = useRef(null);
  const drag = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [horizontal, setHorizontal] = useState(0.55);
  const [vertical, setVertical] = useState(0.55);
  const [researchWidth, setResearchWidth] = useState(() => Number(localStorage.getItem('exposition-research-width')) || 300);
  const stacked = arrangement === 'editor-above';
  const reversed = arrangement === 'preview-left';
  const fraction = stacked ? vertical : horizontal;
  const setFraction = stacked ? setVertical : setHorizontal;
  const total = stacked ? size.height : size.width;
  const handle = Math.min(10 / zoom, total);
  const available = total - handle;
  const writingMinimum = (stacked ? 200 : 280) / zoom;
  const previewMinimum = (research ? 240 : stacked ? 170 : 230) / zoom;
  const minimumScale = Math.min(1, available / (writingMinimum + previewMinimum));
  const minWriting = Math.max(writingMinimum * minimumScale, research ? available * 0.4 : 0);
  const maxWriting = available - previewMinimum * minimumScale;
  const clamp = value => Math.min(Math.max(value, minWriting), maxWriting);
  const writing = clamp(research ? available - researchWidth : available * fraction);
  const actual = available ? writing / available : 0.5;

  useLayoutEffect(() => {
    const element = container.current;
    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function adjust(value) {
    if (available <= 0) return;
    const next = clamp(value * available);
    if (research) {
      setResearchWidth(available - next);
      localStorage.setItem('exposition-research-width', String(available - next));
    } else setFraction(next / available);
  }

  const coordinate = event => stacked ? event.clientY : event.clientX;
  return <div ref={container} className="workspace-split" data-arrangement={arrangement}
    data-reader={reader || undefined} data-expanded={expanded || undefined} data-writing-only={writingOnly || undefined}
    data-overlay={overlay || undefined} data-peek={peek || undefined}
    style={{ '--writing-length': writing + 'px', '--split-handle': handle + 'px' }}>
    {children[0]}
    <div className="workspace-splitter" role="separator" tabIndex={expanded || writingOnly || overlay ? -1 : 0} hidden={expanded || writingOnly || overlay}
      aria-label={research ? 'Resize research pane' : 'Adjust writing and preview sizes'} aria-controls="writing-pane"
      aria-orientation={stacked ? 'horizontal' : 'vertical'} aria-valuenow={Math.round(actual * 100)}
      aria-valuemin={available ? Math.round(Math.min(minWriting, maxWriting) / available * 100) : 0}
      aria-valuemax={available ? Math.round(maxWriting / available * 100) : 100}
      aria-valuetext={`Writing area ${Math.round(actual * 100)} percent`}
      title={research ? 'Drag or use the arrow keys to resize research' : 'Drag or use the arrow keys to resize writing and preview'}
      onDoubleClick={research ? () => {
        setResearchWidth(300);
        localStorage.removeItem('exposition-research-width');
      } : undefined}
      onPointerDown={event => {
        if (event.button !== 0 || !available) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, start: coordinate(event), fraction: actual };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (start?.id !== event.pointerId || !available) return;
        const delta = (coordinate(event) - start.start) * (reversed ? -1 : 1);
        adjust(start.fraction + delta / available);
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        const negative = stacked ? 'ArrowUp' : reversed ? 'ArrowRight' : 'ArrowLeft';
        const positive = stacked ? 'ArrowDown' : reversed ? 'ArrowLeft' : 'ArrowRight';
        if (event.key !== negative && event.key !== positive) return;
        event.preventDefault();
        adjust(actual + (event.key === positive ? 0.05 : -0.05));
      }} />
    {children[1]}
  </div>;
}
