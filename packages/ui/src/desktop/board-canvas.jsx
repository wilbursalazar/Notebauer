import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { offsetPosition } from './board-layout.js';

export function BoardZoomSurface({ zoom, children }) {
  const frame = useRef(null);
  const layer = useRef(null);
  useLayoutEffect(() => {
    const viewport = frame.current.parentElement;
    const measure = () => {
      const width = viewport.clientWidth / zoom;
      layer.current.style.width = width + 'px';
      const overflow = Math.max(0, layer.current.scrollWidth - Math.round(width));
      frame.current.style.width = viewport.clientWidth + Math.ceil(overflow * zoom) + 'px';
      frame.current.style.height = Math.ceil(layer.current.scrollHeight * zoom) + 'px';
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(layer.current);
    if (layer.current.firstElementChild) observer.observe(layer.current.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [zoom]);
  return <div className="board-zoom-frame" ref={frame}>
    <div className="board-zoom-layer" ref={layer} style={{ transform: `scale(${zoom})` }}>{children}</div>
  </div>;
}

function trackBoardPointer(event, zoom, onMove, onEnd) {
  if (event.button !== 0) return;
  const handle = event.currentTarget;
  const { pointerId, clientX, clientY } = event;
  const delta = pointer => [(pointer.clientX - clientX) / zoom, (pointer.clientY - clientY) / zoom];
  const move = pointer => {
    if (pointer.pointerId === pointerId) onMove(delta(pointer), pointer);
  };
  const finish = pointer => {
    if (pointer.pointerId !== pointerId) return;
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', finish);
    handle.removeEventListener('lostpointercapture', finish);
    onEnd(pointer.type === 'pointerup' ? delta(pointer) : null, pointer);
  };
  handle.setPointerCapture(pointerId);
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('lostpointercapture', finish);
}

export function dragBoardItems(event, canvas, entries, zoom, save) {
  const paint = delta => {
    for (const [element, position] of entries) {
      const [x, y] = delta ? offsetPosition(position, delta) : position;
      element.style.left = x + 'px';
      element.style.top = y + 'px';
    }
    canvas.dispatchEvent(new Event('board-geometry'));
  };
  trackBoardPointer(event, zoom, paint, delta => {
    paint(null);
    if (delta?.some(Boolean)) save(delta);
  });
}

export function BoardGroup({ group, canvas, zoom, members, blocked, move, resize, edit }) {
  const region = useRef(null);
  const [[x, y], [width, height]] = group.frame;

  function drag(event) {
    if (blocked) return;
    const byId = new Map(members().map(item => [item.id, item.position]));
    const entries = [[region.current, [x, y]]];
    for (const item of canvas.current.querySelectorAll('[data-board-item]')) {
      const position = byId.get(item.dataset.boardItem);
      if (position) entries.push([item, position]);
    }
    dragBoardItems(event, canvas.current, entries, zoom, move);
  }

  function dragSize(event) {
    if (blocked) return;
    const element = region.current;
    const size = ([dx, dy]) => [Math.max(160, width + dx), Math.max(100, height + dy)];
    trackBoardPointer(event, zoom, delta => {
      const [newWidth, newHeight] = size(delta);
      element.style.width = newWidth + 'px';
      element.style.height = newHeight + 'px';
    }, delta => {
      element.style.width = Math.max(160, width) + 'px';
      element.style.height = Math.max(100, height) + 'px';
      if (delta?.some(Boolean)) resize(size(delta));
    });
  }

  return <div ref={region} className="board-group" style={{
    left: x, top: y, width: Math.max(160, width), height: Math.max(100, height),
  }}>
    <button className="board-group-title board-grip" title="Drag to move. Double-click to rename."
      disabled={blocked} onPointerDown={drag} onDoubleClick={edit}
      onClick={event => { if (event.detail === 0) edit(); }}
      onContextMenu={event => { event.preventDefault(); if (!blocked) edit(); }}>{group.title}</button>
    <span className="board-group-resize" aria-label={`Resize ${group.title}`} onPointerDown={dragSize}>⤡</span>
  </div>;
}

function edge(rect, toward) {
  const dx = toward.cx - rect.cx;
  const dy = toward.cy - rect.cy;
  if (dx === 0 && dy === 0) return [rect.cx, rect.cy];
  const scale = Math.min(
    dx === 0 ? Infinity : rect.width / (2 * Math.abs(dx)),
    dy === 0 ? Infinity : rect.height / (2 * Math.abs(dy)),
  );
  return [rect.cx + dx * scale, rect.cy + dy * scale];
}

export function BoardConnections({ links, canvas, items, blocked, edit }) {
  const [geometry, setGeometry] = useState([]);
  useEffect(() => {
    const surface = canvas.current;
    const endpoints = new Set(links.flatMap(link => [link.from, link.to]));
    const elements = new Map([...surface.querySelectorAll('[data-board-item]')]
      .filter(item => endpoints.has(item.dataset.boardItem)).map(item => [item.dataset.boardItem, item]));
    let frame;
    const measure = () => {
      const rects = new Map([...elements].map(([id, item]) => {
        const width = item.offsetWidth, height = item.offsetHeight;
        return [id, { width, height, cx: item.offsetLeft + width / 2, cy: item.offsetTop + height / 2 }];
      }));
      setGeometry(links.flatMap(link => {
        const from = rects.get(link.from), to = rects.get(link.to);
        if (!from || !to) return [];
        return [{ link, start: edge(from, to), end: edge(to, from) }];
      }));
    };
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(queue);
    for (const item of elements.values()) observer.observe(item);
    surface.addEventListener('board-geometry', queue);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      surface.removeEventListener('board-geometry', queue);
    };
  }, [canvas, items, links]);

  return <>
    <svg className="board-lines" aria-hidden="true">
      <defs><marker id="board-line-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10"
        markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10Z" /></marker></defs>
      {geometry.map(({ link, start, end }) => <line key={link.id}
        x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} markerEnd="url(#board-line-arrow)" />)}
      <line data-board-draft hidden className="board-draft-line" />
    </svg>
    <div className="board-link-labels" style={{ zIndex: items.reduce((top, item) => Math.max(top, item.layer ?? 0), 0) + 2 }}>
      {geometry.map(({ link, start, end }) => <button key={link.id} className="board-link-label"
        disabled={blocked} style={{ left: (start[0] + end[0]) / 2, top: (start[1] + end[1]) / 2 }}
        aria-label={link.label ? 'Edit line ' + link.label : 'Edit unlabeled line'}
        title="Double-click to label; right-click for line actions."
        onDoubleClick={() => edit(link)} onClick={event => { if (event.detail === 0) edit(link); }}
        onContextMenu={event => { event.preventDefault(); if (!blocked) edit(link); }}>{link.label || '•'}</button>)}
    </div>
  </>;
}

export function dragConnection(event, canvas, id, zoom, choose) {
  const item = event.currentTarget.closest('[data-board-item]');
  const line = canvas.querySelector('[data-board-draft]');
  const render = (_, pointer) => {
    const { left, top } = canvas.getBoundingClientRect();
    line.setAttribute('x1', item.offsetLeft + item.offsetWidth);
    line.setAttribute('y1', item.offsetTop + item.offsetHeight / 2);
    line.setAttribute('x2', (pointer.clientX - left) / zoom);
    line.setAttribute('y2', (pointer.clientY - top) / zoom);
    line.removeAttribute('hidden');
  };
  trackBoardPointer(event, zoom, render, (delta, pointer) => {
    line.setAttribute('hidden', '');
    if (!delta?.some(Boolean)) return;
    const target = document.elementsFromPoint(pointer.clientX, pointer.clientY)
      .map(element => element.closest('[data-board-item]'))
      .find(element => element && canvas.contains(element));
    if (target && canvas.contains(target) && target.dataset.boardItem !== id) choose(target.dataset.boardItem);
  });
}
