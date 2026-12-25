// The script Notebauer puts into every chapter of a book (Swift's BookReaderScript, carried over):
// typography and theme, Scroll / Pages layouts, selections reported with their EPUB CFI, highlights
// drawn with CSS highlights, going to a highlight. Messages go to the app with postMessage.
(() => {
  if (window.notebauer) return;
  const post = (m) => { try { parent.postMessage({ notebauerBook: m }, '*'); } catch (e) {} };
  const K = window.notebauer = { ranges: new Map(), pages: [], toc: [], mode: 'scroll', colors: new Set() };

  // ---------- Styles ----------
  const style = document.createElement('style');
  style.id = 'notebauer-style';
  style.textContent = `
    html { background: var(--k-bg) !important; -webkit-text-size-adjust: none; }
    body { background: transparent !important; color: var(--k-fg) !important; font-family: var(--k-font) !important;
           font-size: var(--k-size) !important; line-height: var(--k-line) !important; max-width: var(--k-width) !important;
           margin: 0 auto !important; padding: 44px 40px 120px !important; box-sizing: border-box !important; }
    body * { color: inherit !important; background-color: transparent !important; font-family: inherit !important; }
    body pre, body code, body kbd, body samp { font-family: ui-monospace, Menlo, monospace !important; }
    body a { color: var(--k-accent) !important; text-decoration: none !important; }
    body img, body svg, body video { max-width: 100% !important; height: auto !important; }
    ::selection { background: var(--k-sel); }
    html:not(.notebauer-pages) { overflow-x: hidden !important; }
    body { overflow-wrap: break-word !important; }
    html.notebauer-pages { height: 100vh !important; overflow: hidden !important; }
    html.notebauer-pages body { max-width: none !important; height: 100vh !important; margin: 0 !important;
           padding: 52px var(--k-side) 56px !important; column-width: var(--k-column) !important; column-gap: calc(2 * var(--k-side)) !important;
           column-fill: auto !important; }
    html.notebauer-pages body img { max-height: calc(100vh - 140px) !important; object-fit: contain; }
    ::highlight(notebauer-flash) { background-color: rgba(120, 120, 255, 0.35); }
    ::highlight(notebauer-note) { text-decoration: underline dotted 1.5px; text-underline-offset: 3px; }
  `;
  (document.head || document.documentElement).appendChild(style);
  const colorStyle = document.createElement('style');
  (document.head || document.documentElement).appendChild(colorStyle);

  K.configure = (c) => {
    const r = document.documentElement.style;
    r.setProperty('--k-bg', c.bg); r.setProperty('--k-fg', c.fg); r.setProperty('--k-accent', c.accent); r.setProperty('--k-sel', c.selection);
    r.setProperty('--k-font', c.font); r.setProperty('--k-size', c.size + 'px'); r.setProperty('--k-line', String(c.line));
    r.setProperty('--k-width', c.width + 'px');
    K.mode = c.mode; K.touch = Boolean(c.touch);
    document.documentElement.classList.toggle('notebauer-pages', c.mode === 'pages');
    K.layout();
  };
  K.layout = () => {
    if (K.mode !== 'pages') return;
    const w = window.innerWidth;
    const side = Math.max(40, Math.round((w - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--k-width'))) / 2));
    document.documentElement.style.setProperty('--k-side', side + 'px');
    document.documentElement.style.setProperty('--k-column', (w - 2 * side) + 'px');
    const page = Math.round(window.scrollX / w);
    window.scrollTo(page * w, 0);
  };
  window.addEventListener('resize', () => { K.layout(); post({ type: 'clear' }); });

  // ---------- EPUB CFI ----------
  // Element children count as even steps (2, 4, …); the runs of text between them as odd steps.
  const elementStep = (el) => { let n = 0; for (let c = el.parentNode.firstChild; c && c !== el; c = c.nextSibling) if (c.nodeType === 1) n++; return (n + 1) * 2; };
  const elementPath = (el) => { const steps = []; while (el && el !== document.documentElement) { steps.unshift(elementStep(el)); el = el.parentNode; } return steps; };
  // A point in the text as [element steps…, odd text step, character offset].
  function pointPath(node, offset) {
    if (node.nodeType !== 3) {
      // An element boundary: use the text just after it (or before, at the very end).
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const target = node.childNodes[offset] || node;
      walker.currentNode = target;
      let text = target.nodeType === 3 ? target : walker.nextNode();
      if (text) { node = text; offset = 0; }
      else { walker.currentNode = node; text = walker.previousNode(); if (!text) return null; node = text; offset = text.nodeValue.length; }
    }
    let n = 0, before = 0;
    for (let c = node.parentNode.firstChild; c && c !== node; c = c.nextSibling) {
      if (c.nodeType === 1) { n++; before = 0; } else if (c.nodeType === 3 || c.nodeType === 4) before += c.nodeValue.length;
    }
    return { steps: elementPath(node.parentNode), text: n * 2 + 1, offset: before + offset };
  }
  const fmt = (steps) => steps.map((s) => '/' + s).join('');
  K.cfiFor = (range, spine) => {
    const a = pointPath(range.startContainer, range.startOffset), b = pointPath(range.endContainer, range.endOffset);
    if (!a || !b) return null;
    let common = [];
    while (common.length < a.steps.length && common.length < b.steps.length && a.steps[common.length] === b.steps[common.length]) common.push(a.steps[common.length]);
    const rest = (p) => fmt(p.steps.slice(common.length)) + '/' + p.text + ':' + p.offset;
    return 'epubcfi(/6/' + ((spine + 1) * 2) + '!' + fmt(common) + ',' + rest(a) + ',' + rest(b) + ')';
  };
  // Steps like "/4/2[id]/3:10" → [{n:4},{n:2},{n:3,offset:10}].
  const parseSteps = (text) => (text.match(/\/\d+(\[[^\]]*\])?(:\d+)?(\[[^\]]*\])?/g) || []).map((s) => {
    const m = s.match(/\/(\d+)(?:\[[^\]]*\])?(?::(\d+))?/); return { n: parseInt(m[1], 10), offset: m[2] !== undefined ? parseInt(m[2], 10) : null };
  });
  function walk(start, steps) {
    let node = start;
    for (let i = 0; i < steps.length; i++) {
      const { n, offset } = steps[i];
      if (n % 2 === 0) {
        let count = 0, found = null;
        for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && ++count === n / 2) { found = c; break; }
        if (!found) return null;
        node = found;
        if (offset !== null && i === steps.length - 1) return locate(node, -1, offset);
      } else {
        // An odd step: the run of text after element (n-1)/2.
        return locate(node, (n - 1) / 2, offset || 0);
      }
    }
    return { node, offset: 0 };
  }
  // The text node and offset `offset` characters into the run after the `after`-th element child.
  function locate(parent, after, offset) {
    let count = 0, c = parent.firstChild;
    if (after > 0) { for (; c; c = c.nextSibling) if (c.nodeType === 1 && ++count === after) { c = c.nextSibling; break; } }
    if (after === -1) { // an offset into an element's text
      const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
      let t; while ((t = walker.nextNode())) { if (offset <= t.nodeValue.length) return { node: t, offset }; offset -= t.nodeValue.length; }
      return null;
    }
    let last = null;
    for (; c && c.nodeType !== 1; c = c.nextSibling) {
      if (c.nodeType === 3 || c.nodeType === 4) { last = c; if (offset <= c.nodeValue.length) return { node: c, offset }; offset -= c.nodeValue.length; }
    }
    return last ? { node: last, offset: last.nodeValue.length } : null;
  }
  K.rangeFor = (cfi) => {
    const m = cfi && cfi.match(/^epubcfi\((.*)\)$/); if (!m) return null;
    const bang = m[1].indexOf('!'); const doc = bang >= 0 ? m[1].slice(bang + 1) : m[1];
    const parts = doc.split(',');
    const commonSteps = parseSteps(parts[0]);
    try {
      if (parts.length === 3) {
        const base = commonSteps.length ? walk(document.documentElement, commonSteps) : { node: document.documentElement };
        if (!base) return null;
        const a = walk(base.node, parseSteps(parts[1])), b = walk(base.node, parseSteps(parts[2]));
        if (!a || !b) return null;
        const r = document.createRange(); r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); return r;
      }
      const p = walk(document.documentElement, commonSteps); if (!p) return null;
      const r = document.createRange(); r.setStart(p.node, p.offset); r.collapse(true); return r;
    } catch (e) { return null; }
  };

  // ---------- Where a passage is: printed page and heading ----------
  K.setMarkers = (pages, toc) => { K.pages = pages; K.toc = toc; };
  // The last marker at or before the passage (markers without an id mark the chapter's start).
  function lastBefore(markers, node) {
    let found = null;
    for (const m of markers) {
      if (!m.id) { found = m.index; continue; }
      const el = document.getElementById(m.id);
      if (!el) continue;
      if (el === node || el.contains(node) || (el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) found = m.index;
    }
    return found;
  }
  const offsetOf = (range) => { try { const pre = document.createRange(); pre.setStart(document.body, 0); pre.setEnd(range.startContainer, range.startOffset); return pre.toString().length; } catch (e) { return 0; } };
  const rectOf = (range) => { const r = range.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  K.describe = (cfi) => {
    const range = K.rangeFor(cfi); if (!range) return null;
    return { page: lastBefore(K.pages, range.startContainer), toc: lastBefore(K.toc, range.startContainer), offset: offsetOf(range) };
  };

  // ---------- Selections and clicks ----------
  K.spine = 0;
  function reportSelection() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed || !sel.toString().trim()) return false;
    const range = sel.getRangeAt(0);
    post({ type: 'selection', text: sel.toString(), cfi: K.cfiFor(range, K.spine), rect: rectOf(range), offset: offsetOf(range),
           page: lastBefore(K.pages, range.startContainer), toc: lastBefore(K.toc, range.startContainer) });
    return true;
  }
  document.addEventListener('mouseup', (event) => setTimeout(() => {
    if (reportSelection()) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    if (caret) {
      for (const [id, h] of K.ranges) {
        try { if (h.range.isPointInRange(caret.startContainer, caret.startOffset)) { post({ type: 'tap', id, rect: rectOf(h.range) }); return; } } catch (e) {}
      }
    }
    post({ type: 'clear' });
  }, 0));
  // On iPhone and iPad words are chosen by holding them and moving the handles, with no mouse to let go of.
  let choosing = 0;
  document.addEventListener('selectionchange', () => {
    if (!K.touch) return;
    clearTimeout(choosing);
    choosing = setTimeout(() => { if (!reportSelection()) post({ type: 'unselected' }); }, 250);
  });
  window.addEventListener('scroll', () => post({ type: 'scrolled' }), { passive: true });
  K.clearSelection = () => { const s = window.getSelection(); if (s) s.removeAllRanges(); };

  // ---------- Highlights ----------
  K.setHighlights = (list) => {
    for (const key of [...CSS.highlights.keys()]) if (key.startsWith('notebauer-') && key !== 'notebauer-flash') CSS.highlights.delete(key);
    K.ranges.clear();
    const groups = new Map(), notes = [], offsets = {};
    let rules = '';
    for (const h of list) {
      const range = K.rangeFor(h.cfi); if (!range) continue;
      K.ranges.set(h.id, { range, color: h.color });
      const name = 'notebauer-' + h.color.replace('#', '');
      if (!groups.has(name)) { groups.set(name, []); rules += `::highlight(${name}) { background-color: ${h.rgba}; }\n`; }
      groups.get(name).push(range);
      if (h.note) notes.push(range);
      offsets[h.id] = offsetOf(range);
    }
    colorStyle.textContent = rules;
    for (const [name, ranges] of groups) CSS.highlights.set(name, new Highlight(...ranges));
    if (notes.length) CSS.highlights.set('notebauer-note', new Highlight(...notes));
    post({ type: 'offsets', offsets });
  };

  // ---------- Going places ----------
  function show(rect) {
    if (K.mode === 'pages') {
      const w = window.innerWidth; const x = rect.left + window.scrollX;
      window.scrollTo(Math.floor(x / w) * w, 0);
    } else {
      window.scrollTo(0, Math.max(0, rect.top + window.scrollY - window.innerHeight / 3));
    }
  }
  K.reveal = (cfi) => {
    const range = K.rangeFor(cfi); if (!range) return false;
    show(range.getBoundingClientRect());
    CSS.highlights.set('notebauer-flash', new Highlight(range));
    setTimeout(() => CSS.highlights.delete('notebauer-flash'), 1400);
    return true;
  };
  K.revealFragment = (id) => { const el = document.getElementById(id); if (el) show(el.getBoundingClientRect()); };
  K.revealEnd = () => {
    if (K.mode === 'pages') { const w = window.innerWidth; window.scrollTo(Math.max(0, document.documentElement.scrollWidth - w), 0); K.layout(); }
    else window.scrollTo(0, document.documentElement.scrollHeight);
  };
  K.turn = (dir) => {
    if (K.mode !== 'pages') {
      const h = window.innerHeight * 0.9, y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
      if (dir > 0 && y >= max - 2) return post({ type: 'edge', dir: 1 });
      if (dir < 0 && y <= 2) return post({ type: 'edge', dir: -1 });
      window.scrollTo({ top: y + dir * h, behavior: 'smooth' }); return;
    }
    const w = window.innerWidth, x = window.scrollX, max = document.documentElement.scrollWidth - w;
    if (dir > 0 && x >= max - 2) return post({ type: 'edge', dir: 1 });
    if (dir < 0 && x <= 2) return post({ type: 'edge', dir: -1 });
    window.scrollTo(Math.round((x + dir * w) / w) * w, 0);
  };
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (K.mode === 'pages') {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key) && !e.shiftKey) { e.preventDefault(); K.turn(1); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key) || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); K.turn(-1); }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
      if (e.key === 'ArrowRight' && y >= max - 2) post({ type: 'edge', dir: 1 });
      if (e.key === 'ArrowLeft' && y <= 2) post({ type: 'edge', dir: -1 });
    }
  });
  // Swipes and the scroll wheel turn pages in Pages mode.
  let wheel = 0, wheelLock = false;
  window.addEventListener('wheel', (e) => {
    if (K.mode !== 'pages') return;
    e.preventDefault();
    if (wheelLock) return;
    wheel += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(wheel) > 60) { K.turn(wheel > 0 ? 1 : -1); wheel = 0; wheelLock = true; setTimeout(() => { wheelLock = false; }, 450); }
  }, { passive: false });
  // ---------- Talking to the app (Electron and Capacitor: postMessage, not WebKit handlers) ----------
  K.setSpine = (n) => { K.spine = n; };
  const callable = ['configure', 'setMarkers', 'setSpine', 'setHighlights', 'reveal', 'revealFragment', 'revealEnd', 'turn', 'clearSelection', 'describe', 'scrollTop'];
  K.scrollTop = () => window.scrollTo(0, 0);
  window.addEventListener('message', (event) => {
    if (event.source !== parent) return;
    const call = event.data && event.data.notebauerCall;
    if (!call || !callable.includes(call.name)) return;
    let value = null;
    try { value = K[call.name](...(call.args || [])); } catch (e) { value = null; }
    if (call.id != null) post({ type: 'result', id: call.id, value: value === undefined ? null : value });
  });
  // The app's shortcuts (⌘E, ⌘⇧H, ⌘⇧E, Escape) work while the book has focus.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.key === 'Escape') post({ type: 'key', key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey });
  }, true);
  // Links out of the book open in the browser (Swift: NSWorkspace); links inside it stay here.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const url = new URL(a.getAttribute('href'), location.href);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') { e.preventDefault(); post({ type: 'external', href: url.href }); }
    else if (url.protocol !== location.protocol || url.host !== location.host) e.preventDefault();
  }, true);
  post({ type: 'ready', path: decodeURIComponent(location.pathname.split('/').slice(2).join('/')) });
})();
