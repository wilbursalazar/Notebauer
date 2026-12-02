const { BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { body, markdown } = require('./card-format');
const { findRuntime, renderTypst, renderVectorPages, sizes } = require('./typst-print.cjs');

const parser = markdown(require('markdown-it'), require('markdown-it-footnote'));
function basicPage(cards, format, [width, height], options = {}) {
  const margin = format === 'document' ? 0.75 : 0.375;
  const fontSize = Number.isFinite(options.fontSize) && options.fontSize >= 6 && options.fontSize <= 36 ? options.fontSize : 11;
  const rendered = cards.map(({ text }) => `<section>${parser.render(body(text))}</section>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      @page { size: ${width}in ${height}in; margin: ${margin}in; }
      body { margin: 0; font: ${fontSize}pt/1.4 Georgia, serif; overflow-wrap: anywhere; }
      section { min-height: 1px; }
      section + section { break-before: page; }
      h1 { font-size: 17pt; margin-top: 0; }
      h2 { font-size: 14pt; }
      h1, h2, h3 { break-after: avoid; }
      a { color: inherit; }
      blockquote { border-left: 1px solid #444; margin-left: 0; padding-left: .12in; }
      pre { white-space: pre-wrap; }
      table { border-collapse: collapse; }
      th, td { border: 1px solid #555; padding: 2pt 4pt; }
    </style></head><body>${rendered}</body></html>`;
}

function vectorPage(pages, [width, height]) {
  const sheets = pages.map((page, index) => `<img alt="Page ${index + 1}" src="data:image/svg+xml;base64,${page.toString('base64')}">`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
    <style>
      @page { size: ${width}in ${height}in; margin: 0; }
      body { margin: 0; }
      img { display: block; width: ${width}in; height: ${height}in; break-inside: avoid; }
      img + img { break-before: page; }
    </style></head><body>${sheets}</body></html>`;
}

async function output(html, size, send) {
  const staging = await fs.mkdtemp(path.join(tmpdir(), 'notebauer-print-view-'));
  let page;
  try {
    const file = path.join(staging, 'Notebauer.html');
    await fs.writeFile(file, html);
    page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await page.loadFile(file);
    return await send(page.webContents, { width: size[0], height: size[1] });
  } finally {
    if (page && !page.isDestroyed()) page.destroy();
    await fs.rm(staging, { recursive: true, force: true });
  }
}

function pageSize(cards, format) {
  if (!Object.hasOwn(sizes, format) || !cards.length || cards.some(card => typeof card.text !== 'string')) throw new Error('This print format is unsupported.');
  return sizes[format];
}

async function makePDF(text, format, id, options, previewLinks = false) {
  const cards = [{ id, text }];
  const size = pageSize(cards, format);
  const runtime = await findRuntime();
  if (runtime) return { data: await renderTypst(cards, format, runtime, { ...options, previewLinks }), engine: 'typst' };
  const data = await output(basicPage(cards, format, size, options), size, (contents, pageSize) => contents.printToPDF({ preferCSSPageSize: true, pageSize }));
  return { data, engine: 'basic' };
}

async function printCards(cards, format, options, useBasicAfterError) {
  const size = pageSize(cards, format);
  const runtime = await findRuntime();
  let pages;
  if (runtime) {
    try { pages = await renderVectorPages(cards, format, runtime, options); }
    catch (error) {
      if (!useBasicAfterError) throw error;
      if (!await useBasicAfterError(error)) return false;
    }
  }
  const html = pages ? vectorPage(pages, size) : basicPage(cards, format, size, options);
  return output(html, size, (contents, { width, height }) => new Promise((resolve, reject) => {
    const pageSize = { width: Math.round(width * 25400), height: Math.round(height * 25400) };
    contents.print({ pageSize, margins: { marginType: 'none' } }, (success, reason) => {
      if (success) resolve(true);
      else if (reason === 'Print job canceled') resolve(false);
      else reject(new Error(reason || 'Printing failed.'));
    });
  }));
}

module.exports = { makePDF, printCards };
