// Send to Notebauer: the clipper's window (popup.js), its shortcuts and its right-click menu. A clip goes to the
// Notebauer app on this computer (127.0.0.1:23120, apps/desktop/clipper.cjs) with its pairing code and becomes a
// Research card there. The Chromium and Firefox folders share these files.
const api = globalThis.browser ?? globalThis.chrome;
const endpoint = 'http://127.0.0.1:23120/clip';
const MAX = 512 * 1024;

// Menus are made again on every start: Firefox forgets them when its background page sleeps.
function makeMenus() {
  api.contextMenus.removeAll(() => {
    const everywhere = ['page', 'selection', 'link', 'image'];
    api.contextMenus.create({ id: 'notebauer', title: 'Notebauer', contexts: everywhere });
    api.contextMenus.create({ id: 'clip-selection', parentId: 'notebauer', title: 'Clip Selection', contexts: ['selection'] });
    api.contextMenus.create({ id: 'clip-page', parentId: 'notebauer', title: 'Clip Page', contexts: everywhere });
    api.contextMenus.create({ id: 'highlighter', parentId: 'notebauer', title: 'Highlighter', contexts: everywhere });
    api.contextMenus.create({ id: 'separator', parentId: 'notebauer', type: 'separator', contexts: everywhere });
    api.contextMenus.create({ id: 'pair', parentId: 'notebauer', title: 'Pair with Notebauer…', contexts: everywhere });
  });
}
api.runtime.onInstalled.addListener(makeMenus);
api.runtime.onStartup?.addListener(makeMenus);

api.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'pair') void api.runtime.openOptionsPage();
  else if (info.menuItemId === 'highlighter') void highlighter(tab);
  else if (info.menuItemId === 'clip-page') void quick(tab, 'page');
  else if (info.menuItemId === 'clip-selection') void quick(tab, 'selection', info);
});
api.commands?.onCommand.addListener((command, tab) => {
  if (command === 'clip-page' && tab) void quick(tab);
  if (command === 'highlighter' && tab) void highlighter(tab);
});
api.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== api.runtime.id) return false;
  if (message.type === 'send') post(message.clip).then(() => reply({}), error => reply({ problem: error.message }));
  else if (message.type === 'clip-highlights') quick(sender.tab, 'highlights').then(problem => reply({ problem }));
  else return false;
  return true;
});

async function prepare(tab, frameIds) {
  if (!tab?.id || !/^https?:\/\//i.test(tab.url || 'https://')) throw new Error('Open a web page to clip it.');
  const target = { tabId: tab.id, ...(frameIds ? { frameIds } : {}) };
  await api.scripting.insertCSS({ target, files: ['page.css'] });
  await api.scripting.executeScript({ target, files: ['reader.js', 'page.js'] });
  return target;
}
async function highlighter(tab) {
  try {
    const target = await prepare(tab);
    await api.scripting.executeScript({ target, func: () => globalThis.notebauerPage.toggle() });
  } catch (error) { await showStatus(tab?.id, error.message, false); }
}

/** Clips without the window: what's selected, else the highlights, else the page. Returns the problem, if any. */
async function quick(tab, part, info = {}) {
  try {
    const { pairingCode } = await api.storage.local.get('pairingCode');
    if (!pairingCode) { await api.runtime.openOptionsPage(); return 'Pair with Notebauer first.'; }
    let page;
    try {
      const target = await prepare(tab, part === 'selection' && Number.isInteger(info.frameId) ? [info.frameId] : undefined);
      page = (await api.scripting.executeScript({ target, func: () => globalThis.notebauerPage.read() }))[0].result;
    } catch (error) {
      // A frame or a PDF the extension can't read still gives its selected words.
      if (!info.selectionText) throw error;
      page = { title: tab.title, source: info.frameUrl || info.pageUrl || tab.url, selection: info.selectionText };
    }
    const chosen = part ?? (page.selection ? 'selection' : page.highlights ? 'highlights' : 'page');
    const text = page[chosen] || info.selectionText;
    if (!text?.trim()) throw new Error('This page has no readable text.');
    await post({ title: page.title || tab.title, author: page.author, published: page.published, site: page.site, source: page.source,
      text, selection: chosen !== 'page', direct: true });
    await showStatus(tab.id, 'Added to Notebauer', true);
    return '';
  } catch (error) {
    await showStatus(tab?.id, error.message, false);
    return error.message;
  }
}

async function post(clip) {
  const { pairingCode } = await api.storage.local.get('pairingCode');
  const body = JSON.stringify(clip);
  if (new TextEncoder().encode(body).length > MAX) throw new Error('This page is too long to clip whole. Select the part you want.');
  let response;
  try {
    response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Notebauer-Clipper': pairingCode ?? '' },
      body, signal: AbortSignal.timeout(8000) });
  } catch { throw new Error('Open Notebauer and turn on Browser Clipper in Settings.'); }
  if (!response.ok) throw new Error(await response.text());
}

async function showStatus(tabId, message, successful) {
  if (!tabId) return;
  await api.action.setBadgeText({ tabId, text: successful ? '✓' : '!' });
  await api.action.setBadgeBackgroundColor({ tabId, color: successful ? '#39775b' : '#a34747' });
  await api.action.setTitle({ tabId, title: message });
  // The tick clears after a moment, so the next clip shows its own result.
  if (successful) setTimeout(() => void api.action.setBadgeText({ tabId, text: '' }), 4000);
}
