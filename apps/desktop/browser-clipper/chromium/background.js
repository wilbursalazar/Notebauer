// Send to Notebauer: right-click a page or a selection ▸ Notebauer ▸ Clip Page / Clip Selection. The clip goes to
// the Notebauer app on this computer (127.0.0.1:23120, apps/desktop/clipper.cjs) with its pairing code, and
// opens there as a Research card to review. The Chromium and Firefox folders share this file.
const api = globalThis.browser ?? globalThis.chrome;
const endpoint = 'http://127.0.0.1:23120/clip';

// Menus are made again on every start: Firefox forgets them when its background page sleeps.
function makeMenus() {
  api.contextMenus.removeAll(() => {
    api.contextMenus.create({ id: 'notebauer', title: 'Notebauer', contexts: ['page', 'selection', 'link', 'image'] });
    api.contextMenus.create({ id: 'clip-selection', parentId: 'notebauer', title: 'Clip Selection', contexts: ['selection'] });
    api.contextMenus.create({ id: 'clip-page', parentId: 'notebauer', title: 'Clip Page', contexts: ['page', 'selection', 'link', 'image'] });
    api.contextMenus.create({ id: 'separator', parentId: 'notebauer', type: 'separator', contexts: ['page', 'selection', 'link', 'image'] });
    api.contextMenus.create({ id: 'pair', parentId: 'notebauer', title: 'Pair with Notebauer…', contexts: ['page', 'selection', 'link', 'image'] });
  });
}
api.runtime.onInstalled.addListener(makeMenus);
api.runtime.onStartup?.addListener(makeMenus);

api.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'clip-selection') void send(tab, info);
  else if (info.menuItemId === 'clip-page') void send(tab, { ...info, selectionText: undefined });
  else if (info.menuItemId === 'pair') void api.runtime.openOptionsPage();
});
api.action.onClicked.addListener(tab => { void send(tab, {}); });
api.commands?.onCommand.addListener((command, tab) => {
  if (command === 'clip-page' && tab) void send(tab, {});
});

function readPage(selectedOnly) {
  const meta = (...keys) => {
    for (const key of keys) {
      const contents = [...document.querySelectorAll(`meta[name="${key}" i], meta[property="${key}" i]`)]
        .map(element => element.content.trim()).filter(Boolean);
      if (contents.length) return [...new Set(contents)].join('; ');
    }
    return '';
  };
  const selection = selectedOnly ? window.getSelection()?.toString().trim() || '' : '';
  const main = document.querySelector('main, [role="main"], article');
  const content = main?.innerText.trim() ? main : document.body;
  const page = content?.innerText.trim() || '';
  const isSelection = Boolean(selection) || selectedOnly;
  const headings = [];
  for (const element of content?.querySelectorAll('h1, h2, h3, h4, h5, h6') || []) {
    if (headings.length === 160) break;
    const text = element.innerText.trim();
    if (text && text.length <= 128 && !text.includes('\n') && element.getClientRects().length &&
        getComputedStyle(element).visibility === 'visible') {
      headings.push({ text, level: Number(element.tagName[1]) });
    }
  }
  return {
    title: meta('citation_title', 'og:title') || document.title,
    author: meta('citation_author', 'author', 'dc.creator'),
    published: meta('citation_publication_date', 'article:published_time', 'date'),
    site: meta('og:site_name', 'citation_journal_title'),
    selection: isSelection,
    text: isSelection ? selection : page,
    pageText: isSelection ? page : undefined,
    headings,
  };
}

async function showStatus(tabId, message, successful) {
  await api.action.setBadgeText({ tabId, text: successful ? '✓' : '!' });
  await api.action.setBadgeBackgroundColor({ tabId, color: successful ? '#39775b' : '#a34747' });
  await api.action.setTitle({ tabId, title: message });
  // The tick clears after a moment, so the next clip shows its own result.
  if (successful) setTimeout(() => void api.action.setBadgeText({ tabId, text: '' }), 4000);
}

async function send(tab, info) {
  if (!tab?.id) return;
  try {
    const { pairingCode } = await api.storage.local.get('pairingCode');
    if (!pairingCode) { await api.runtime.openOptionsPage(); return; }
    const source = info.frameUrl || info.pageUrl || tab.url;
    if (!/^https?:\/\//i.test(source || '')) throw new Error('Open a web page to send it.');
    const frame = Number.isInteger(info.frameId) ? { frameIds: [info.frameId] } : {};
    const [result] = await api.scripting.executeScript({
      target: { tabId: tab.id, ...frame }, func: readPage, args: [Boolean(info.selectionText)],
    }).catch(error => { if (info.selectionText) return [{ result: {} }]; throw error; });
    const clip = { ...result.result, source };
    clip.title ||= tab.title || source;
    if (info.selectionText) { clip.text ||= info.selectionText; clip.selection = true; }
    if (!clip.text?.trim()) throw new Error('This page has no readable text.');
    const encoder = new TextEncoder();
    let body = JSON.stringify(clip);
    if (encoder.encode(body).length > 512 * 1024 && clip.selection && clip.pageText) {
      delete clip.pageText;
      delete clip.headings;
      body = JSON.stringify(clip);
    }
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Notebauer-Clipper': pairingCode },
      body, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(await response.text());
    await showStatus(tab.id, 'Sent to Notebauer', true);
  } catch (error) {
    const message = error instanceof TypeError ? 'Open Notebauer and turn on Browser Clipper in Settings.' : error.message;
    await showStatus(tab.id, message, false);
  }
}
