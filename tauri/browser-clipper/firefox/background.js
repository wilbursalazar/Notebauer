const api = globalThis.browser ?? globalThis.chrome;
const endpoint = 'http://127.0.0.1:23120/clip';

api.runtime.onInstalled.addListener(() => {
  api.contextMenus.create({ id: 'send-to-notebauer', title: 'Send to Notebauer', contexts: ['page', 'selection'] });
});

api.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'send-to-notebauer') void send(tab, info);
});
api.action.onClicked.addListener(tab => { void send(tab, {}); });

function readPage(selectedOnly) {
  const meta = (...keys) => {
    for (const key of keys) {
      const contents = [...document.querySelectorAll(`meta[name="${key}" i], meta[property="${key}" i]`)]
        .map(element => element.content.trim()).filter(Boolean);
      if (contents.length) return [...new Set(contents)].join('; ');
    }
    return '';
  };
  const selection = window.getSelection()?.toString().trim() || '';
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
    const message = error instanceof TypeError ? 'Open Notebauer and enable Browser Clipper in Settings.' : error.message;
    await showStatus(tab.id, message, false);
  }
}
