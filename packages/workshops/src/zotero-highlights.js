// All transformations run in the installed add-on's worker. No Zotero writes.
const key = value => typeof value === 'string' && /^[A-Za-z0-9]{1,32}$/.test(value);
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const escape = value => clean(value).replace(/[\\_*<>~$\x60[\]|#=!%]/g, '\\$&')
  .replace(/^([-+])(?= )/, '\\$1').replace(/^(\d{1,9})([.)])(?= )/, '$1\\$2'); // not a list item

function scope(source) {
  if (!key(source.key) || !key(source.attachment) || !(source.library === 'personal' || /^\d+$/.test(source.library))) {
    throw Error('Choose a Zotero attachment.');
  }
  return (source.library === 'personal' ? 'library' : 'groups/' + source.library) + '/items/';
}

export function prepare(items, source, raw) {
  const path = scope(source) + source.attachment;
  const linked = new Set();
  for (const match of raw.matchAll(/zotero:\/\/open(?:-pdf)?\/([^?\s)]+)\?([^\s)]+)/gi)) {
    if (match[1] !== path) continue;
    const id = /(?:^|&)annotation=([A-Za-z0-9]+)(?:&|$)/.exec(match[2])?.[1];
    if (id) linked.add(id);
  }
  const rows = new Map();
  for (const item of items) {
    const data = item?.data;
    if (!data || item.deleted || data.deleted || data.itemType !== 'annotation' || data.parentItem !== source.attachment ||
        !['highlight', 'underline'].includes(data.annotationType)) continue;
    const id = data.key || item.key;
    const text = clean(data.annotationText);
    if (!key(id) || !text || rows.has(id)) continue;
    let position;
    try { position = JSON.parse(data.annotationPosition); } catch { /* The annotation key still locates the passage. */ }
    const index = position?.pageIndex;
    const page = Number.isSafeInteger(index) && index >= 0 ? index + 1 : null;
    const label = clean(data.annotationPageLabel) || String(page || 'Passage');
    const tags = (data.tags || []).map(tag => clean(tag?.tag)).filter(Boolean);
    rows.set(id, { id, page, label, text, tags, note: clean(data.annotationComment),
      color: /^#[a-f0-9]{6}$/i.test(data.annotationColor) ? data.annotationColor : '',
      sort: clean(data.annotationSortIndex), imported: linked.has(id) });
  }
  return [...rows.values()].sort((a,b) => (a.page ?? Infinity) - (b.page ?? Infinity) || a.sort.localeCompare(b.sort));
}

export function compose(rows, source, options) {
  const path = scope(source);
  const cite = clean(source.cite || source.title).replace(/\.$/, '').replace(/[\[\]\\]/g, '\\$&');
  const item = '[' + cite + '](zotero://select/' + path + source.key + ')';
  return rows.map(row => {
    const page = options.reader ? (/^[1-9]\d*$/.test(row.label) ? row.label : null) : row.page;
    const uri = (options.reader ? 'zotero://open-pdf/' : 'zotero://open/') + path + source.attachment +
      '?' + (page ? 'page=' + page + '&' : '') + 'annotation=' + row.id;
    const location = '[' + escape(row.label) + '](' + uri + ')';
    const pieces = ['> ' + escape(row.text)];
    if (options.comments && row.note) pieces.push('**Note** — ' + escape(row.note));
    if (options.tags && row.tags.length) pieces.push('**Tags** — ' + row.tags.map(escape).join(' · '));
    pieces.push('Source: ' + item + ', ' + location + '.');
    return pieces.join('\n\n');
  }).join('\n\n');
}
