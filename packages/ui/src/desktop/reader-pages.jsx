import { markPassages } from './pdf-navigation.js';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadPdfLibrary } from './preview.jsx';

export function pdfRect(viewport, start, end) {
  const [x1, y1] = viewport.convertToPdfPoint(...start);
  const [x2, y2] = viewport.convertToPdfPoint(...end);
  return [[Math.min(x1, x2), Math.min(y1, y2)], [Math.abs(x2 - x1), Math.abs(y2 - y1)]];
}

export function markRect(viewport, [[x, y], [width, height]]) {
  const [x1, y1] = viewport.convertToViewportPoint(x, y);
  const [x2, y2] = viewport.convertToViewportPoint(x + width, y + height);
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

function passageAnchor(stage, rects) {
  return {
    bounds: stage.getBoundingClientRect(),
    rect: {
      left: Math.min(...rects.map(rect => rect.left)),
      right: Math.max(...rects.map(rect => rect.right)),
      top: Math.min(...rects.map(rect => rect.top)),
      bottom: Math.max(...rects.map(rect => rect.bottom)),
    },
  };
}

function pageSelection(stage, viewports) {
  const selection = document.getSelection();
  const text = selection?.toString().trim();
  if (!text || !stage.contains(selection.anchorNode) || !stage.contains(selection.focusNode)) return null;
  const range = selection.getRangeAt(0);
  const start = range.startContainer;
  const sheet = (start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement)?.closest('.reader-sheet');
  const page = Number(sheet?.dataset.page);
  const viewport = viewports.get(page);
  if (!viewport) return null;
  const bounds = sheet.getBoundingClientRect();
  const textLayer = sheet.querySelector('.textLayer');
  const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
  const line = document.createRange();
  const rects = [];
  const clientRects = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    line.setStart(node, node === range.startContainer ? range.startOffset : 0);
    line.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
    for (const rect of line.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      clientRects.push(rect);
      rects.push(pdfRect(viewport, [rect.left - bounds.left, rect.top - bounds.top],
        [rect.right - bounds.left, rect.bottom - bounds.top]));
    }
  }
  return rects.length ? { page, text, rects, anchor: passageAnchor(stage, clientRects) } : null;
}

function pageScale({ width, height, zoom }, original) {
  const fit = Math.max(1, width - 24) / original.width;
  if (zoom === 'page') return Math.min(fit, Math.max(1, height - 24) / original.height);
  return zoom === 'width' ? fit : Number(zoom) / 75;
}

function Page({ pdf, page, width, match, placeholder, marks, activeMark, figure, viewports, reveal, onError }) {
  const level = useRef(null);
  const [textLayer, setTextLayer] = useState(null);
  useLayoutEffect(() => {
    if (match && textLayer?.isConnected) return markPassages(textLayer, match.query, match.index);
  }, [textLayer, match]);
  const [size, setSize] = useState(null);
  const [painted, setPainted] = useState(null);
  const { viewport, width: renderedWidth } = painted ?? {};
  const ready = renderedWidth === width;
  const dimensions = size ?? placeholder;
  const scale = pageScale(width, dimensions);

  useEffect(() => {
    let disposed = false;
    let render;
    let layer;
    const content = level.current;
    async function draw() {
      try {
        const [pdfPage, { TextLayer }] = await Promise.all([pdf.getPage(page), loadPdfLibrary()]);
        if (disposed) return;
        const original = pdfPage.getViewport({ scale: 1 });
        const scale = pageScale(width, original);
        const viewport = pdfPage.getViewport({ scale });
        const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(8_000_000 / (viewport.width * viewport.height)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width * ratio);
        canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = viewport.width + 'px';
        canvas.style.height = viewport.height + 'px';
        canvas.setAttribute('aria-label', `PDF page ${page}`);
        const text = document.createElement('div');
        text.className = 'textLayer';
        text.style.setProperty('--total-scale-factor', scale * pdfPage.userUnit);
        text.style.setProperty('--scale-round-x', '1px');
        text.style.setProperty('--scale-round-y', '1px');
        render = pdfPage.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
        await render.promise;
        if (disposed) return;
        content.replaceChildren(canvas);
        setSize(original);
        setPainted({ width, viewport });
        // A broken selection layer must never hide the page itself.
        layer = new TextLayer({ textContentSource: pdfPage.streamTextContent(), container: text, viewport });
        await layer.render();
        if (!disposed) { content.append(text); setTextLayer(text); }
      } catch (error) {
        if (!disposed) onError(page, String(error));
      }
    }
    void draw();
    return () => {
      disposed = true;
      render?.cancel();
      layer?.cancel();
    };
  }, [pdf, page, width, onError]);

  useLayoutEffect(() => {
    if (!ready) return;
    viewports.set(page, viewport);
    reveal(page, viewport);
    return () => { viewports.delete(page); };
  }, [page, ready, viewport, viewports, reveal]);

  return <div className={`reader-sheet${figure.enabled ? ' reader-figure' : ''}`} data-page={page} data-original-width={dimensions.width} aria-busy={!ready}
    style={{ width: dimensions.width * scale, height: dimensions.height * scale }}
    onPointerDown={event => { if (ready) figure.start(event, page, viewport); }}
    onPointerMove={figure.move} onPointerUp={figure.end}
    onLostPointerCapture={figure.end} onPointerCancel={figure.end}>
    <div ref={level} />
    <div className="reader-marks" aria-hidden="true">
      {ready && marks?.flatMap(mark => (mark.rects ?? []).map((rect, index) => <span key={mark.id + ':' + index} data-highlight={mark.id}
        className={`reader-mark${activeMark === mark.id ? ' active' : ''}${mark.kind === 'area' ? ' reader-area-mark' : ''}`}
        style={{ ...markRect(viewport, rect), color: mark.color, backgroundColor: mark.kind === 'text' ? mark.color : undefined }} />))}
      {figure.box?.page === page && <span className="reader-figure-box" style={figure.box.rect} />}
    </div>
  </div>;
}

export default function ReaderPages({ pdf, initial, zoom, match, jump, marks, activeMark, figure, onPage, onSelect, onPassage, onDismiss, onError }) {
  const stage = useRef(null);
  const pending = useRef(null);
  const viewports = useRef(new Map()).current;
  const [visible, setVisible] = useState(initial);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const width = React.useMemo(() => ({ ...bounds, zoom }), [bounds, zoom]);
  const [placeholder, setPlaceholder] = useState(null);
  const sizes = useRef(new Map()).current;

  useEffect(() => {
    let current = true;
    pdf.getPage(initial).then(page => {
      if (current) setPlaceholder(page.getViewport({ scale: 1 }));
    }, error => { if (current) onError(String(error)); });
    return () => { current = false; };
  }, [pdf, initial, onError]);

  useLayoutEffect(() => {
    const surface = stage.current;
    const resize = () => setBounds(previous => {
      const { clientWidth: width, clientHeight: height } = surface;
      return previous.width === width && previous.height === height ? previous : { width, height };
    });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  const showPage = useCallback((page, viewport) => {
    const surface = stage.current;
    const slot = surface.children[page - 1];
    if (!slot) return;
    const rect = pending.current?.rect;
    surface.scrollTop = slot.offsetTop - 12 + (rect && viewport ? Math.max(0, markRect(viewport, rect).top - 60) : 0);
  }, []);
  const reveal = useCallback((page, viewport) => {
    sizes.set(page, viewport.clone({ scale: 1 }));
    if (pending.current?.page === page) {
      showPage(page, viewport);
      pending.current = null;
    }
  }, [showPage, sizes]);

  const pageError = useCallback((page, error) => {
    if (pending.current?.page === page) pending.current = null;
    onError(error);
  }, [onError]);

  useLayoutEffect(() => {
    if (stage.current.children.length) showPage(visible);
  }, [zoom]);

  // A jump can target a page whose bitmap has not been rendered yet.
  const hasLayout = Boolean(placeholder && bounds.width);
  useLayoutEffect(() => {
    if (!hasLayout) return;
    const target = jump && jump.page <= pdf.numPages ? jump : { page: initial };
    pending.current = target;
    showPage(target.page, viewports.get(target.page));
    if (viewports.has(target.page)) pending.current = null;
    setVisible(target.page);
    onPage(target.page);
  }, [jump, initial, hasLayout, pdf.numPages, onPage, showPage, viewports]);

  useEffect(() => {
    const surface = stage.current;
    const picked = () => {
      const selection = pageSelection(surface, viewports);
      if (selection || !document.activeElement?.closest('.reader-capture')) onSelect(selection);
    };
    document.addEventListener('selectionchange', picked);
    return () => document.removeEventListener('selectionchange', picked);
  }, [onSelect, viewports]);

  useEffect(() => {
    const surface = stage.current;
    let frame = 0;
    const scrolled = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (pending.current || !surface.children.length) return;
        const point = surface.scrollTop + Math.min(60, surface.clientHeight / 4);
        let lo = 0;
        let hi = surface.children.length - 1;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (surface.children[mid].offsetTop <= point) lo = mid;
          else hi = mid - 1;
        }
        const atBottom = surface.scrollTop > 0 && surface.scrollTop + surface.clientHeight >= surface.scrollHeight - 1;
        const page = atBottom ? surface.children.length : lo + 1;
        setVisible(page);
        onPage(page);
      });
    };
    surface.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      surface.removeEventListener('scroll', scrolled);
      cancelAnimationFrame(frame);
    };
  }, [onPage]);

  const marksByPage = new Map();
  for (const mark of marks) {
    const page = mark.pageIndex + 1;
    if (!marksByPage.has(page)) marksByPage.set(page, []);
    marksByPage.get(page).push(mark);
  }

  function openPassage(event) {
    const sheet = event.target.closest('.reader-sheet');
    if (event.button !== 0 || figure.enabled || !sheet) return;
    const { clientX, clientY } = event;
    const surface = stage.current;
    requestAnimationFrame(() => {
      if (!surface.isConnected || !surface.contains(sheet)) return;
      const selection = pageSelection(surface, viewports);
      if (selection) {
        onPassage({ selection, anchor: selection.anchor });
        return;
      }
      const marks = [...sheet.querySelectorAll('[data-highlight]')].map(node => ({
        id: node.dataset.highlight, rect: node.getBoundingClientRect(),
      }));
      const hit = marks.find(({ rect }) => clientX >= rect.left && clientX <= rect.right &&
        clientY >= rect.top && clientY <= rect.bottom);
      if (hit) {
        const rects = marks.filter(mark => mark.id === hit.id).map(mark => mark.rect);
        onPassage({ highlight: hit.id, anchor: passageAnchor(surface, rects) });
      }
    });
  }

  return <div ref={stage} className="reader-stage" aria-label="PDF pages" tabIndex={0}
    onPointerUp={openPassage} onScroll={onDismiss}
    onWheel={() => { pending.current = null; }} onTouchStart={() => { pending.current = null; }}>
    {placeholder && bounds.width > 0 && Array.from({ length: pdf.numPages }, (_, index) => {
      const page = index + 1;
      const size = sizes.get(page) ?? placeholder;
      const scale = pageScale(width, size);
      const radius = Math.max(2, Math.ceil((stage.current?.clientHeight ?? 0) / (size.height * scale + 8)));
      const nearby = Math.abs(page - visible) <= radius;
      return <div key={page} className="reader-page-slot" style={{ height: nearby ? undefined : size.height * scale }}>
        {nearby && <Page pdf={pdf} match={match?.page === page ? match : null} page={page} width={width} placeholder={size} marks={marksByPage.get(page)}
          activeMark={activeMark} figure={figure} viewports={viewports} onError={pageError}
          reveal={reveal} />}
      </div>;
    })}
  </div>;
}
