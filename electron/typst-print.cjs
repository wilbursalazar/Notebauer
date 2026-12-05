const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { body } = require('./card-format');
const { cardID } = require('./card-identity.cjs');

const exec = promisify(execFile);
const nativeMac = [
  '/Applications/Notebauer Swift.app/Contents/Resources/typst',
  '/Applications/Notebauer.app/Contents/Resources/typst',
];
const sizes = { portrait: [3, 5], landscape: [5, 3], document: [8.5, 11] };

async function findRuntime(options = {}) {
  const locations = [options.resources, process.resourcesPath && path.join(process.resourcesPath, 'typst'),
    ...(process.platform === 'darwin' ? nativeMac : [])].filter(Boolean);
  const binary = process.platform === 'win32' ? 'typst.exe' : 'typst';
  const configured = process.env.NOTEBAUER_TYPST_PACKAGES;
  const candidates = [...(configured ? [[configured, null]] : []), ...locations.map(directory => [path.join(directory, 'packages'), directory])];
  for (const [packages, directory] of candidates) {
    try {
      await fs.access(path.join(packages, 'preview', 'cmarker', '0.1.10', 'typst.toml'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const executable = process.env.NOTEBAUER_TYPST || (directory ? path.join(directory, binary) : binary);
    if (directory && !process.env.NOTEBAUER_TYPST) {
      try { await fs.access(executable); }
      catch (error) { if (error.code === 'ENOENT') return { packages, executable: binary }; throw error; }
    }
    return { packages, executable };
  }
  return null;
}

function previewAction(type, target) {
  return `cardify-preview://${type}/${Buffer.from(target).toString('base64url')}`;
}

function prepareCard(text, relative = '', previewLinks = false, links = {}, showLinkNumbers = true) {
  const normalized = text.replace(/\r\n/g, '\n');
  const source = body(normalized);
  const metadata = normalized.slice(0, normalized.length - source.length);
  let fence = null;
  const markdown = source.replace(/^\n+/, '').split('\n').map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (fence[0] === marker[1][0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      return line;
    }
    if (fence || /^(?: {4}|\t)/.test(line)) return line;
    return line.replace(/(\\.|(`+)(.*?)\2)|(?<!!)\[\[([^\]\n]+)\]\]|==(?=\S)([^=\n]+?)(?<=\S)==|(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((zotero:\/\/[^)\s]+)\)/g, (match, literal, ticks, code, wiki, highlight, zoteroLabel, zoteroTarget) => {
      if (literal) return literal;
      if (highlight) return `<mark>${highlight}</mark>`;
      if (zoteroTarget) return previewLinks ? `[${zoteroLabel}](${previewAction('url', zoteroTarget)})` : zoteroLabel;
      const pipe = wiki.indexOf('|');
      const target = pipe < 0 ? wiki : wiki.slice(0, pipe);
      const slash = target.split('#', 1)[0];
      const name = slash.split('/').at(-1).replace(/\.md$/i, '');
      const linked = Object.hasOwn(links, target) ? links[target] : undefined;
      const original = pipe < 0 ? name + target.slice(slash.length) : wiki.slice(pipe + 1);
      const label = pipe < 0 && linked?.title ? linked.title + target.slice(slash.length) : original;
      const escaped = label.replace(/[\[\]]/g, '\\$&');
      const display = previewLinks && target ? `[${escaped}](${previewAction('wiki', target)})` : escaped;
      const number = showLinkNumbers && /^[0-9a-z/,]+$/i.test(linked?.number ?? '') ? linked.number : null;
      return number && !original.toLowerCase().includes(number.toLowerCase()) ? `${display} <kn>(${number})</kn>` : display;
    });
  }).join('\n');
  let graphics = false;
  const withGraphics = markdown.replace(/^(```|~~~)typst[ \t]*\n([\s\S]*?)^\1[ \t]*$/gm, (match, fence, code) => {
    graphics = true;
    return `<!--raw-typst\n${code.replaceAll('-->', '--\u2060>')}-->`;
  });
  return { markdown: withGraphics, id: cardID(relative, metadata), graphics };
}

function optionsSource(format, options, useGraphics) {
  if (!Object.hasOwn(sizes, format)) throw new Error('This print format is unsupported.');
  const [width, height] = sizes[format];
  const document = format === 'document';
  const fontSize = Number.isFinite(options.fontSize) && options.fontSize >= 6 && options.fontSize <= 36 ? options.fontSize : document ? 11 : 9;
  const margin = [18, 27, 36].includes(options.margin) ? options.margin : 27;
  const black = options.color !== 'color';
  const grid = options.dotGrid && !document
    ? `place(top + left, dx: ${margin}pt, dy: ${margin}pt, rect(width: 100% - ${2 * margin}pt, height: 100% - ${2 * margin}pt, stroke: none, fill: tiling(size: (12pt, 12pt), place(dx: 2.55pt, dy: 2.55pt, circle(radius: 0.45pt, fill: cmyk(0%, 0%, 0%, 28%))))))`
    : 'none';
  const flow = options.justify === false ? '(justify: false)' : '(justify: true, justification-limits: (spacing: (min: 80%, max: 150%), tracking: (min: -0.012em, max: 0.025em)))';
  const imports = useGraphics ? `#import "@preview/cetz:0.5.2"
#import "@preview/cetz-plot:0.1.4": plot, chart
#import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
#let graphics = (cetz: cetz, plot: plot, chart: chart, fletcher: fletcher, diagram: diagram, node: node, edge: edge)` : '#let graphics = (:)';
  return `${imports}
#let card-page = (width: ${width}in, height: ${height}in, margin: ${document ? '(x: 0.45in, y: 0.4in)' : `${margin}pt`})
#let card-background = ${grid}
#let card-size = ${fontSize}pt
#let card-flow = ${flow}
#let card-hyphenate = ${options.hyphenate === true}
#let accent = ${black ? 'cmyk(0%, 0%, 0%, 100%)' : 'rgb("#6b40c2")'}
#let marker = ${black ? 'cmyk(0%, 0%, 0%, 18%)' : 'rgb("#fff3a0")'}
`;
}

async function render(cards, format, runtime, options, vector) {
  const job = await fs.mkdtemp(path.join(tmpdir(), 'notebauer-print-'));
  try {
    const prepared = cards.map(card => prepareCard(card.text, card.id, !vector && options.previewLinks === true, card.links ?? options.links, options.showLinkNumbers));
    const optionsFile = optionsSource(format, options, prepared.some(card => card.graphics));
    await Promise.all([
      fs.copyFile(path.join(__dirname, 'typst-layout.typ'), path.join(job, 'main.typ')),
      fs.writeFile(path.join(job, 'layout-options.typ'), optionsFile),
      fs.writeFile(path.join(job, 'ids.json'), JSON.stringify(prepared.map(card => ({ id: card.id })))),
      ...prepared.map((card, index) => fs.writeFile(path.join(job, `card-${index}.md`), card.markdown)),
    ]);
    const env = { ...process.env };
    delete env.TYPST_FONT_PATHS;
    const output = vector ? 'sheet-{0p}.svg' : 'out.pdf';
    await exec(runtime.executable, ['compile', '--root', job, '--package-path', runtime.packages, '--package-cache-path', runtime.packages, '--ignore-system-fonts', '--diagnostic-format', 'short', 'main.typ', output], { cwd: job, env, timeout: 20000 });
    if (!vector) return await fs.readFile(path.join(job, output));
    const files = (await fs.readdir(job)).filter(file => /^sheet-\d+\.svg$/.test(file)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return await Promise.all(files.map(file => fs.readFile(path.join(job, file))));
  } catch (error) {
    const diagnostic = String(error.stderr ?? '').trim();
    throw new Error(diagnostic || error.message);
  } finally {
    await fs.rm(job, { recursive: true, force: true });
  }
}

function renderTypst(cards, format, runtime, options = {}) {
  return render(cards, format, runtime, options, false);
}

function renderVectorPages(cards, format, runtime, options = {}) {
  return render(cards, format, runtime, options, true);
}

module.exports = { findRuntime, prepareCard, renderTypst, renderVectorPages, sizes };
