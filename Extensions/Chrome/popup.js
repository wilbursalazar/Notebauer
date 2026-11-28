const api = typeof browser !== 'undefined' ? browser : chrome;
const status = document.getElementById('status');
const selection = document.getElementById('selection');
const send = document.getElementById('send');

// Runs in the page: the selected passage and what the page says about itself (citation tags,
// Open Graph, JSON-LD), as Zotero reads it. Notebauer fills in anything missing and saves a copy.
function readPage() {
  const meta = (...keys) => {
    for (const key of keys) {
      const el = document.querySelector(`meta[name="${key}" i], meta[property="${key}" i], meta[itemprop="${key}" i]`);
      if (el && el.content && el.content.trim()) return el.content.trim();
    }
    return '';
  };
  const metaAll = (...keys) => keys.flatMap(key => Array.from(document.querySelectorAll(`meta[name="${key}" i], meta[property="${key}" i]`)).map(el => (el.content || '').trim())).filter(Boolean);
  let ld = {};
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const found = [].concat(JSON.parse(script.textContent)).flatMap(o => o && o['@graph'] ? o['@graph'] : [o]);
      const article = found.find(o => o && (o.headline || o.datePublished));
      if (article) { ld = article; break; }
    } catch (e) {}
  }
  const names = v => !v ? [] : Array.isArray(v) ? v.flatMap(names) : typeof v === 'string' ? [v] : (v.name ? [v.name] : []);
  let authors = metaAll('citation_author', 'dc.creator', 'author', 'parsely-author').filter(a => !/^https?:/.test(a));
  if (!authors.length) authors = names(ld.author);
  const time = document.querySelector('time[datetime]');
  return {
    text: window.getSelection().toString(),
    title: meta('citation_title', 'og:title') || ld.headline || document.title,
    author: [...new Set(authors)].join('; '),
    published: meta('citation_publication_date', 'citation_date', 'article:published_time', 'dc.date', 'date') || ld.datePublished || (time ? time.getAttribute('datetime') : ''),
    site: meta('og:site_name', 'citation_journal_title', 'application-name') || names(ld.publisher)[0] || ''
  };
}

async function prepareClip() {
  try {
    const [tab] = await api.tabs.query({active: true, currentWindow: true});
    if (!tab || !/^https?:\/\//i.test(tab.url || '')) throw new Error('Open a regular web page first. Browser settings and local pages are not supported.');
    const results = await api.scripting.executeScript({target: {tabId: tab.id}, func: readPage});
    const page = results[0]?.result || {text: ''};
    const fields = [['title', page.title || tab.title || ''], ['text', page.text || ''], ['source', tab.url],
                    ['author', page.author || ''], ['published', page.published || ''], ['site', page.site || '']];
    const link = 'notebauerresearch://clip?' + fields.map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&');
    if (new TextEncoder().encode(link).length > 12000) throw new Error('This selection is too long to send. Select a shorter passage and try again.');
    const by = page.author ? ' by ' + page.author : '';
    status.textContent = (page.text ? 'Selected passage from: ' : 'No text selected. Notebauer will add the details and a copy of: ') + (page.title || tab.title || tab.url) + by;
    selection.textContent = page.text || '';
    send.href = link;
    send.hidden = false;
  } catch (error) {
    status.textContent = error.message || 'This page cannot be clipped. Try a regular web page.';
  }
}
prepareClip();
