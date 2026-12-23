// The clipper's window: what will be saved, ready to change, and one button to add it.
const api = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
const status = $('status'), form = $('clip'), pairing = $('pairing');
const PARTS = { selection: 'Selection', highlights: 'Highlights', page: 'Page' };
let page = null, part = 'page', tab = null;
const edited = {}; // what was typed in each part, so looking at another doesn't lose it

function show(next) {
  part = next;
  $('text').value = edited[part] ?? page[part];
  $('study').hidden = part === 'page';
  for (const button of $('parts').children) button.setAttribute('aria-checked', String(button.dataset.part === part));
}
async function inPage(func) {
  return (await api.scripting.executeScript({ target: { tabId: tab.id }, func }))[0].result;
}
async function start() {
  const { pairingCode, keepPdf } = await api.storage.local.get(['pairingCode', 'keepPdf']);
  if (!pairingCode) { status.textContent = ''; pairing.hidden = false; pairing.elements.code.focus(); return; }
  // `?tab=` is for the tests, which open this page in a tab of its own.
  const id = Number(new URLSearchParams(location.search).get('tab'));
  tab = id ? { id } : (await api.tabs.query({ active: true, currentWindow: true }))[0];
  try {
    await api.scripting.insertCSS({ target: { tabId: tab.id }, files: ['page.css'] });
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['reader.js', 'page.js'] });
    page = await inPage(() => globalThis.notebauerPage.read());
  } catch { status.textContent = 'This page can’t be clipped. Open a web page and try again.'; return; }
  if (!/^https?:/.test(page.source)) { status.textContent = 'Only web pages can be clipped.'; return; }
  for (const [name, label] of Object.entries(PARTS)) if (page[name]) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', textContent: name === 'highlights' ? `${label} (${page.count})` : label });
    button.dataset.part = name;
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => show(name));
    $('parts').append(button);
  }
  $('title').value = page.title;
  $('author').value = page.author;
  $('published').value = page.published;
  $('source').textContent = page.source.replace(/^https?:\/\/(www\.)?/, '');
  $('source').title = page.source;
  $('pdf').checked = Boolean(keepPdf);
  status.textContent = '';
  form.hidden = false;
  show(page.selection ? 'selection' : page.highlights ? 'highlights' : 'page');
  form.querySelector('.primary').focus();
}

$('text').addEventListener('input', () => { edited[part] = $('text').value; });
$('highlighter').addEventListener('click', async () => { await inPage(() => globalThis.notebauerPage.toggle()); window.close(); });
$('pdf').addEventListener('change', () => void api.storage.local.set({ keepPdf: $('pdf').checked }));
form.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.target.id === 'title')) { event.preventDefault(); form.requestSubmit(form.querySelector('.primary')); }
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  const make = event.submitter?.value, pdf = $('pdf').checked;
  if (!$('text').value.trim()) { status.textContent = 'There’s nothing to add yet.'; return; }
  for (const button of form.querySelectorAll('footer button')) button.disabled = true;
  status.textContent = 'Adding…';
  const { problem } = await api.runtime.sendMessage({ type: 'send', clip: {
    title: $('title').value.trim() || page.title, author: $('author').value.trim(), published: $('published').value.trim(), site: page.site, source: page.source,
    text: $('text').value, selection: part !== 'page', direct: true, make: make === 'card' ? undefined : make,
    ...(pdf ? { pdf, pageText: page.pageText, headings: page.headings } : {}),
  } });
  for (const button of form.querySelectorAll('footer button')) button.disabled = false;
  status.textContent = problem || 'Added to Notebauer';
  if (/^Pair /.test(problem)) { form.hidden = true; pairing.hidden = false; }
  if (!problem) setTimeout(() => window.close(), 800);
});
pairing.addEventListener('submit', async event => {
  event.preventDefault();
  await api.storage.local.set({ pairingCode: pairing.elements.code.value.trim() });
  location.reload();
});
void start();
