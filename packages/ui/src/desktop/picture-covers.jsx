// The covers on a picture flashcard: drawn on its face, and dragged into place in the New Flashcard box.
import React, { useEffect, useRef, useState } from 'react';
import { imageUrl } from './math-image.js';
import './picture-covers.css';

const box = ({ x, y, w, h, oval }) => ({ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, borderRadius: oval ? '50%' : undefined });

/** A picture under its covers, for a flashcard's face. */
export function CoveredPicture({ url, label, covers }) {
  return <span className="flash-picture"><img src={url} alt={label} draggable={false} />
    {covers.map((cover, i) => <span key={i} className={`flash-cover ${cover.kind}`} style={box(cover)}>{cover.kind === 'ask' ? '?' : ''}</span>)}</span>;
}

/** The address of a chosen picture: { card, location } in the vault, or { name, bytes }. */
export function usePicture(picture) {
  const [url, setUrl] = useState(undefined);
  useEffect(() => {
    if (!picture) { setUrl(undefined); return undefined; }
    if (picture.bytes) {
      const made = URL.createObjectURL(new Blob([picture.bytes], { type: /\.svg$/i.test(picture.name) ? 'image/svg+xml' : '' }));
      setUrl(made);
      return () => URL.revokeObjectURL(made);
    }
    let live = true;
    void imageUrl(picture.card, picture.location).then(found => { if (live) setUrl(found); });
    return () => { live = false; };
  }, [picture]);
  return url;
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const SMALLEST = 1; // percent: less is a click that slipped

/** Drag on the picture for a new cover; drag a cover to move it, or its corner to size it. */
export function CoverStage({ url, covers, change, picked, pick, drawn }) {
  const stage = useRef(null), drag = useRef(null);
  const [draft, setDraft] = useState(null);
  useEffect(() => { stage.current.focus({ preventScroll: true }); }, []); // its keys, and Esc, work at once
  const at = event => {
    const { left, top, width, height } = stage.current.getBoundingClientRect();
    return [clamp((event.clientX - left) / width * 100, 0, 100), clamp((event.clientY - top) / height * 100, 0, 100)];
  };
  const down = event => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    stage.current.setPointerCapture(event.pointerId);
    stage.current.focus({ preventScroll: true });
    const on = event.target.closest('[data-cover]');
    const index = on ? Number(on.dataset.cover) : null;
    drag.current = { id: event.pointerId, from: at(event), index, size: Boolean(event.target.closest('.flash-cover-size')), was: index == null ? null : covers[index] };
    pick(index);
  };
  const shape = event => {
    const { from, was, size } = drag.current, [x, y] = at(event);
    if (!was) return { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
    if (size) return { ...was, w: clamp(x - was.x, SMALLEST, 100 - was.x), h: clamp(y - was.y, SMALLEST, 100 - was.y) };
    return { ...was, x: clamp(was.x + x - from[0], 0, 100 - was.w), y: clamp(was.y + y - from[1], 0, 100 - was.h) };
  };
  const move = event => {
    if (drag.current?.id !== event.pointerId) return;
    if (drag.current.was) change(covers.map((cover, i) => i === drag.current.index ? shape(event) : cover));
    else setDraft(shape(event));
  };
  const up = event => {
    if (drag.current?.id !== event.pointerId) return;
    const { was, index } = drag.current, next = shape(event);
    drag.current = null;
    setDraft(null);
    if (was) { if (event.type === 'pointercancel') change(covers.map((cover, i) => i === index ? was : cover)); return; }
    if (event.type === 'pointercancel' || next.w < SMALLEST || next.h < SMALLEST) return;
    change([...covers, { ...next, n: Math.max(0, ...covers.map(cover => cover.n)) + 1, oval: false, open: false, label: '' }]);
    pick(covers.length);
    drawn(event.pointerType);
  };
  return <div className="flash-stage" ref={stage} tabIndex={0} role="group" aria-label="Picture. Drag over what you want to hide."
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    onKeyDown={event => {
      if (picked == null) return;
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); change(covers.filter((_cover, i) => i !== picked)); pick(null); }
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (step) { event.preventDefault(); change(covers.map((cover, i) => i === picked ? { ...cover, x: clamp(cover.x + step[0], 0, 100 - cover.w), y: clamp(cover.y + step[1], 0, 100 - cover.h) } : cover)); }
    }}>
    <img src={url} alt="" draggable={false} />
    {covers.map((cover, i) => <span key={i} data-cover={i} className={`flash-cover edit${picked === i ? ' picked' : ''}`} style={box(cover)}><span>{cover.label}</span>
      {picked === i && <i className="flash-cover-size" />}</span>)}
    {draft && <span className="flash-cover edit picked" style={box(draft)} />}
  </div>;
}
