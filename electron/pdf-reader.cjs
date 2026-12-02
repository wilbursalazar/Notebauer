const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createCard, regularPath } = require('./vault.cjs');

async function readNotes(root) {
  const file = path.join(root, '.kaster-reader.json');
  try {
    if (!(await fs.lstat(file)).isFile()) throw new Error('The reader settings file is not a regular file.');
    const bytes = await fs.readFile(file);
    const state = JSON.parse(bytes);
    if (typeof state.pdfs !== 'object' || !state.pdfs || Array.isArray(state.pdfs)) throw new Error('The reader settings file is invalid.');
    return { state, bytes };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { state: { pdfs: {} }, bytes: null };
  }
}

async function writeNotes(root, state, previous) {
  const file = path.join(root, '.kaster-reader.json');
  const temporary = path.join(root, `.notebauer-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, JSON.stringify(state, null, 2), { flag: 'wx' });
    const { bytes } = await readNotes(root);
    if (!(previous ? previous.equals(bytes ?? Buffer.alloc(0)) : bytes === null)) throw new Error('Reader notes changed on disk. Open the PDF again.');
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function openPDF(root, id) {
  const data = await fs.readFile(await regularPath(root, id, false, '.pdf'));
  const { state } = await readNotes(root);
  return { data, highlights: state.pdfs[id]?.highlights ?? [] };
}

async function addHighlight(root, id, draft) {
  await regularPath(root, id, false, '.pdf');
  const { pageIndex, pageLabel, rects, text, note } = draft;
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 || typeof pageLabel !== 'string' || typeof text !== 'string' || !text.trim() || typeof note !== 'string' || !Array.isArray(rects) || !rects.length || !rects.every(rect => Array.isArray(rect) && rect.length === 2 && rect.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)))) {
    throw new Error('Select text on a PDF page to highlight it.');
  }
  const highlight = { id: randomUUID().toUpperCase(), kind: 'text', pageIndex, pageLabel, text, rects, note, color: '#ffd400', created: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') };
  const { state, bytes } = await readNotes(root);
  const entry = state.pdfs[id] ??= { highlights: [] };
  entry.highlights.push(highlight);
  await writeNotes(root, state, bytes);
  return highlight;
}

async function makeCard(root, id, highlightID) {
  await regularPath(root, id, false, '.pdf');
  const { state, bytes } = await readNotes(root);
  const entry = state.pdfs[id];
  const highlight = entry?.highlights.find(item => item.id === highlightID);
  if (!highlight || highlight.kind !== 'text') throw new Error('The text highlight was not found.');
  const existing = entry.cards?.[highlightID] ?? highlight.card;
  if (existing) return `${existing}.md`;
  const title = highlight.text.replace(/\s+/g, ' ').trim().slice(0, 80);
  const quote = highlight.text.trim().split(/\r?\n/).map(line => `> ${line}`).join('\n');
  const parts = id.split('/').map(part => encodeURIComponent(part).replace(/[()]/g, char => char === '(' ? '%28' : '%29'));
  const target = `/${parts.join('/')}#page=${highlight.pageIndex + 1}&highlight=${highlight.id}`;
  const book = path.posix.basename(id).slice(0, -4).replace(/[*_\[\]\\]/g, '\\$&');
  const label = highlight.pageLabel.replace(/[\[\]\\]/g, '\\$&');
  const citation = `[^1]: *${book}*, [${label}](${target}).`;
  const markdown = `## Quotation\n\n${quote}[^1]\n\n## Response\n\n${highlight.note ?? ''}\n\n${citation}\n`;
  const card = await createCard(root, { title, kind: 'research' }, markdown);
  entry.cards ??= {};
  entry.cards[highlightID] = card.id.slice(0, -3);
  try {
    await writeNotes(root, state, bytes);
  } catch (error) {
    const cardPath = await regularPath(root, card.id);
    if (await fs.readFile(cardPath, 'utf8') === card.text) await fs.unlink(cardPath);
    throw error;
  }
  return card.id;
}

module.exports = { openPDF, addHighlight, makeCard };
