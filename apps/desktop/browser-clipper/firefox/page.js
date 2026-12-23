// Runs in the page only when the clipper is used on it (after reader.js): reads the article and the selection as
// Markdown, and keeps the highlighter's marks. Marks are remembered in the browser, by page address.
(() => {
  if (globalThis.notebauerPage) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const key = `highlights:${location.href.replace(/#.*$/, '')}`;
  let marks = null; // { quote, before, after, markdown, range }
  let bar = null;

  // Cards don't load pictures from the web, so a picture is kept as a link to it.
  const pictures = markdown => markdown
    .replace(/\[!\[([^\]]*)\]\([^)]*\)\]\(([^)]*)\)/g, (_all, alt, href) => `[${alt || 'Image'}](${href})`)
    .replace(/!\[[^\]]*\]\(data:[^)]*\)/g, '')
    .replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_all, alt, source) => `[${alt || 'Image'}](${source})`).trim();
  function rangeMarkdown(range) {
    const holder = document.createElement('div');
    holder.append(range.cloneContents());
    holder.querySelectorAll('script, style, noscript, template').forEach(element => element.remove());
    // Part of one list item or heading loses its wrapper when copied; whole blocks keep theirs.
    return pictures(notebauerReader.markdown(holder.innerHTML)) || range.toString().trim();
  }

  // --- The highlighter ---
  const pageText = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), nodes = [];
    let text = '';
    while (walker.nextNode()) { nodes.push([text.length, walker.currentNode]); text += walker.currentNode.data; }
    return { nodes, text };
  };
  function find({ nodes, text }, { quote, before, after }) {
    let at = text.indexOf(before + quote + after);
    at = at >= 0 ? at + before.length : text.indexOf(quote);
    if (at < 0) return null;
    const point = offset => { let found = nodes[0]; for (const node of nodes) { if (node[0] > offset) break; found = node; } return [found[1], offset - found[0]]; };
    const range = document.createRange(), [startNode, start] = point(at), [endNode, end] = point(at + quote.length - 1);
    range.setStart(startNode, start);
    range.setEnd(endNode, end + 1);
    return range;
  }
  const paint = () => {
    const shown = (marks ?? []).map(mark => mark.range).filter(Boolean);
    if (globalThis.CSS?.highlights) {
      if (shown.length) CSS.highlights.set('notebauer', new Highlight(...shown)); else CSS.highlights.delete('notebauer');
    }
    if (bar) {
      const count = marks?.length ?? 0;
      bar.count.textContent = count ? `${count} highlight${count === 1 ? '' : 's'}` : 'Select text to highlight it';
      bar.clip.hidden = bar.clear.hidden = !count;
    }
  };
  async function load() {
    if (marks) return;
    const saved = (await api.storage.local.get(key))[key] ?? [], text = saved.length ? pageText() : null;
    marks = saved.map(mark => ({ ...mark, range: find(text, mark) }));
    paint();
  }
  async function keep() {
    paint();
    if (marks.length) await api.storage.local.set({ [key]: marks.map(({ range: _range, ...mark }) => mark) });
    else await api.storage.local.remove(key);
  }
  function add() {
    const selection = getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return false;
    const range = wholeWords(selection.getRangeAt(0).cloneRange()), quote = range.toString();
    if (!quote.trim() || !document.body.contains(range.commonAncestorContainer)) return false;
    // The words on both sides tell two identical passages apart when the page is opened again.
    const before = document.createRange(), after = document.createRange();
    before.setStart(document.body, 0); before.setEnd(range.startContainer, range.startOffset);
    after.setStart(range.endContainer, range.endOffset); after.setEnd(document.body, document.body.childNodes.length);
    const mark = { quote, before: before.toString().slice(-32), after: after.toString().slice(0, 32), markdown: rangeMarkdown(range), range };
    marks.push(mark);
    marks.sort((a, b) => a.range && b.range ? a.range.compareBoundaryPoints(Range.START_TO_START, b.range) : 0);
    selection.removeAllRanges();
    void keep();
    return true;
  }
  /** A drag that stops inside a word takes the whole word. */
  function wholeWords(range) {
    const { startContainer: from, endContainer: to } = range, word = /[\p{L}\p{N}\p{M}'’]/u;
    let start = range.startOffset, end = range.endOffset;
    if (from.nodeType === Node.TEXT_NODE && word.test(from.data[start] ?? '')) while (start && word.test(from.data[start - 1])) start--;
    if (to.nodeType === Node.TEXT_NODE && end && word.test(to.data[end - 1])) while (end < to.length && word.test(to.data[end])) end++;
    range.setStart(from, start);
    range.setEnd(to, end);
    return range;
  }
  const inBar = event => bar && event.composedPath().includes(bar.host);
  function onUp(event) {
    if (inBar(event) || add()) return;
    // A click on a mark takes it away.
    const spot = document.caretPositionFromPoint?.(event.clientX, event.clientY), old = spot ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = spot?.offsetNode ?? old?.startContainer, offset = spot?.offset ?? old?.startOffset;
    const at = node ? marks.findIndex(mark => mark.range?.isPointInRange(node, offset)) : -1;
    if (at >= 0) { marks.splice(at, 1); void keep(); }
  }
  const onKey = event => { if (event.key === 'Escape') stop(); };
  // With the highlighter on, a click on a mark inside a link takes the mark away rather than leaving the page.
  const onClick = event => { if (!inBar(event) && event.target.closest?.('a')) event.preventDefault(); };
  function stop() {
    if (!bar) return;
    document.removeEventListener('mouseup', onUp, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('click', onClick, true);
    bar.host.remove();
    bar = null;
  }
  async function toggle() {
    if (bar) { stop(); return; }
    await load();
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), row = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%)';
    row.style.cssText = 'display:flex;align-items:center;gap:4px;padding:6px 6px 6px 14px;border-radius:12px;background:#26252a;color:#ececf0;font:13px system-ui,sans-serif;box-shadow:0 8px 28px rgb(0 0 0 / .35)';
    const count = document.createElement('span');
    count.style.marginRight = '8px';
    const button = (label, run, strong) => {
      const element = document.createElement('button');
      element.textContent = label;
      element.style.cssText = `font:inherit;padding:5px 11px;border:0;border-radius:8px;cursor:pointer;color:${strong ? '#1d1626' : 'inherit'};background:${strong ? '#b48cf2' : 'transparent'}`;
      element.addEventListener('click', run);
      return element;
    };
    const clip = button('Clip', async () => {
      clip.disabled = true;
      const { problem } = await api.runtime.sendMessage({ type: 'clip-highlights' });
      clip.disabled = false;
      if (bar) bar.count.textContent = problem || 'Added to Notebauer';
    }, true);
    const clear = button('Clear', () => { marks = []; void keep(); });
    row.append(count, clip, clear, button('Done', stop));
    root.append(row);
    document.documentElement.append(host);
    bar = { host, count, clip, clear };
    document.addEventListener('mouseup', onUp, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick, true);
    if (!add()) paint();
  }

  // --- What there is to clip ---
  function snapshot() {
    const main = document.querySelector('main, [role="main"], article'), content = main?.innerText.trim() ? main : document.body, headings = [];
    for (const element of content.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      if (headings.length === 160) break;
      const text = element.innerText.trim();
      if (text && text.length <= 128 && !text.includes('\n') && element.getClientRects().length) headings.push({ text, level: Number(element.tagName[1]) });
    }
    return { pageText: content.innerText.trim(), headings };
  }
  async function read() {
    await load();
    const selection = getSelection(), chosen = selection.rangeCount && !selection.isCollapsed ? rangeMarkdown(selection.getRangeAt(0)) : '';
    let found = {};
    try { found = notebauerReader.article(); } catch { /* the page's own text is used below */ }
    // Scholarly pages name their authors in citation tags.
    const tags = name => [...document.querySelectorAll(`meta[name="${name}" i]`)].map(tag => tag.content.trim()).filter(Boolean);
    const plain = snapshot();
    return {
      title: tags('citation_title')[0] || found.title || document.title, author: tags('citation_author').join('; ') || found.author || '',
      published: (tags('citation_publication_date')[0] || found.published || '').replace(/T.*$/, ''), site: tags('citation_journal_title')[0] || found.site || '',
      source: location.href, selection: chosen, highlights: marks.map(mark => mark.markdown).join('\n\n'), count: marks.length,
      page: pictures(found.contentMarkdown ?? found.content ?? '') || plain.pageText, ...plain,
    };
  }
  globalThis.notebauerPage = { read, toggle };
})();
