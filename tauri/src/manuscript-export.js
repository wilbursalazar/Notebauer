import MarkdownIt from 'markdown-it';
import footnotes from 'markdown-it-footnote';

const parser = new MarkdownIt({ html: false }).use(footnotes);
const escape = parser.utils.escapeHtml;
const frontmatter = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const body = text => text.replace(frontmatter, '').replace(/^\uFEFF/, '');
const slug = text => text.toLowerCase().trim().replace(/[^\p{L}\p{N}_\s-]/gu, '').replace(/\s+/g, '-');

parser.inline.ruler.before('link', 'manuscript_wiki', (state, silent) => {
  if (!state.src.startsWith('[[', state.pos) && !state.src.startsWith('![[', state.pos)) return false;
  const match = /^!?\[\[([^\]\r\n]+)\]\]/.exec(state.src.slice(state.pos, state.posMax));
  if (!match) return false;
  if (!silent) {
    const [target, alias] = match[1].split('|', 2);
    const [path, heading] = target.split('#', 2);
    state.push('manuscript_wiki', '', 0).meta = { path, heading, alias };
  }
  state.pos += match[0].length;
  return true;
});
parser.renderer.rules.manuscript_wiki = (tokens, index) => {
  const { path, heading, alias } = tokens[index].meta;
  const label = alias || [path.split('/').at(-1).replace(/\.md$/i, ''), heading].filter(Boolean).join(' › ');
  return !path && heading ? `<a href="#${escape(slug(heading))}">${escape(label)}</a>` : escape(label);
};

export function manuscriptTitle(text, entry) {
  if (entry.id) return entry.title || entry.id.split('/').at(-1).replace(/\.md$/i, '');
  const heading = /^ {0,3}#\s+(.+)$/m.exec(body(text))?.[1]?.trim();
  return heading?.replace(/[\x60*_~]/g, '') || entry.title || 'Untitled Manuscript';
}

function contentTree(text, owner = document) {
  const template = owner.createElement('template');
  template.innerHTML = parser.render(body(text));
  const headings = new Set();
  for (const heading of template.content.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const base = slug(heading.textContent) || 'section';
    let id = base;
    for (let suffix = 2; headings.has(id); suffix++) id = `${base}-${suffix}`;
    headings.add(id);
    heading.id = id;
  }
  for (const backlink of template.content.querySelectorAll('.footnote-backref')) backlink.remove();
  const notes = template.content.querySelector('.footnotes');
  if (notes) {
    const heading = owner.createElement('h2');
    heading.textContent = 'Notes';
    notes.prepend(heading);
  }
  return template;
}

function inline(node, style = {}) {
  if (node.nodeType === 3) return [{ ...style, text: node.nodeValue.replace(/\n/g, ' ') }];
  if (node.nodeName === 'BR') return [{ ...style, text: '\n' }];
  if (node.nodeName === 'IMG') return [{ ...style, text: node.getAttribute('alt') || 'Image' }];
  const tag = node.nodeName;
  const next = { ...style };
  if (tag === 'STRONG') next.bold = true;
  if (tag === 'EM') next.italic = true;
  if (tag === 'S') next.strike = true;
  if (tag === 'CODE') next.code = true;
  if (tag === 'SUP') next.sup = true;
  if (tag === 'A') next.link = node.getAttribute('href');
  return Array.from(node.childNodes).flatMap(child => inline(child, next));
}

function readBlocks(parent, indent = 0) {
  return Array.from(parent.children).flatMap(node => {
    const tag = node.nodeName;
    const heading = /^H[1-6]$/.test(tag) ? Number(tag[1]) : 0;
    if (heading || tag === 'P') return [{ runs: inline(node), indent, heading, id: node.id }];
    if (tag === 'PRE') return [{ runs: [{ text: node.textContent.replace(/\n$/, ''), code: true }], indent, code: true }];
    if (tag === 'BLOCKQUOTE') return readBlocks(node, indent + 1);
    if (tag === 'SECTION') return readBlocks(node, indent);
    if (tag === 'TABLE') return [{ rows: Array.from(node.rows, row => Array.from(row.cells, cell => inline(cell))), indent }];
    if (tag !== 'OL' && tag !== 'UL') return [];
    const start = Number(node.getAttribute('start') || 1);
    return Array.from(node.children).flatMap((item, index) => {
      const prefix = tag === 'OL' ? `${start + index}. ` : '• ';
      const children = Array.from(item.childNodes);
      const blocks = readBlocks(item, indent + 1);
      if (!children.some(child => child.nodeName === 'P')) {
        const runs = children.filter(child => !['OL', 'UL', 'PRE', 'BLOCKQUOTE', 'TABLE'].includes(child.nodeName))
          .flatMap(child => inline(child));
        blocks.unshift({ runs, indent: indent + 1 });
      }
      if (blocks.length) {
        blocks[0].runs.unshift({ text: prefix });
        blocks[0].id ||= item.id;
      }
      return blocks;
    });
  });
}

function readable(runs) {
  let text = '';
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index];
    const href = safeLink(run.link);
    if (href && !href.startsWith('#')) {
      let label = run.text;
      while (runs[index + 1]?.link === href) label += runs[++index].text;
      text += href === label ? label : `${label} (${href})`;
    } else text += run.text;
  }
  return text;
}
const xml = value => escape(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''));
const rtfText = text => text.replace(/[\\{}\n\t\u0080-\uffff]/g, ch => {
  if (ch === '\n') return '\\line ';
  if (ch === '\t') return '\\tab ';
  if (ch.charCodeAt(0) < 128) return `\\${ch}`;
  const code = ch.charCodeAt(0);
  return `\\u${code > 32767 ? code - 65536 : code}?`;
});
const safeLink = value => /^(?:https?:|mailto:|#)/i.test(value ?? '') ? value : null;
const paperSize = paper => paper === 'a4' ? [11906, 16838] : [12240, 15840];

function plainText(blocks) {
  return blocks.map(block => {
    if (block.rows) return block.rows.map(row => row.map(readable).join('\t')).join('\n');
    return '  '.repeat(block.indent) + readable(block.runs);
  }).join('\n\n') + '\n';
}

function richText(blocks, paper) {
  const [width, height] = paperSize(paper);
  function runs(values) {
    return values.map(run => {
      const properties = `${run.bold ? '\\b' : ''}${run.italic ? '\\i' : ''}${run.strike ? '\\strike' : ''}${run.sup ? '\\super' : ''}${run.code ? '\\f1' : ''}`;
      const content = properties ? `{${properties} ${rtfText(run.text)}}` : rtfText(run.text);
      const href = safeLink(run.link);
      return href && !href.startsWith('#') ? `{\\field{\\*\\fldinst HYPERLINK "${rtfText(href.replaceAll('"', '%22'))}"}{\\fldrslt ${content}}}` : content;
    }).join('');
  }
  const paragraphs = blocks.map(block => {
    if (block.rows) return block.rows.map(row => row.map(runs).join('\\tab ') + '\\par\n').join('');
    const title = block.heading ? `\\b\\fs${block.heading === 1 ? 32 : 26}` : '\\fs24';
    return `\\pard\\li${block.indent * 360}\\sa160\\sl360\\slmult1{${title} ${runs(block.runs)}}\\par\n`;
  });
  return `{\\rtf1\\ansi\\uc1\\deff0{\\fonttbl{\\f0 Times New Roman;}{\\f1 Courier New;}}\\paperw${width}\\paperh${height}\\margl1440\\margr1440\\margt1440\\margb1440\n${paragraphs.join('')}}`;
}

function wordParts(blocks, paper) {
  const [width, height] = paperSize(paper);
  const outbound = new Map();
  const bookmarkIds = new Map(blocks.filter(block => block.id).map((block, index) => [block.id, index + 1]));
  const bookmark = id => `section_${id}`;
  function runs(values) {
    return values.map(run => {
      const href = safeLink(run.link);
      const properties = [run.bold && '<w:b/>', run.italic && '<w:i/>', run.strike && '<w:strike/>',
        run.sup && '<w:vertAlign w:val="superscript"/>', run.code && '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>',
        href && '<w:color w:val="215FA6"/><w:u w:val="single"/>'].filter(Boolean).join('');
      const text = run.text.split('\n').map(part => `<w:t xml:space="preserve">${xml(part)}</w:t>`).join('<w:br/>');
      const markup = `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}${text}</w:r>`;
      if (!href) return markup;
      if (href.startsWith('#')) {
        const id = bookmarkIds.get(href.slice(1));
        return id ? `<w:hyperlink w:anchor="${bookmark(id)}">${markup}</w:hyperlink>` : markup;
      }
      if (!outbound.has(href)) outbound.set(href, `rLink${outbound.size + 1}`);
      return `<w:hyperlink r:id="${outbound.get(href)}">${markup}</w:hyperlink>`;
    }).join('');
  }
  const paragraphs = blocks.map(block => {
    if (block.rows) {
      const columns = Math.max(...block.rows.map(row => row.length), 1);
      const columnWidth = Math.floor((width - 2880) / columns);
      const grid = `<w:tblGrid>${`<w:gridCol w:w="${columnWidth}"/>`.repeat(columns)}</w:tblGrid>`;
      const rows = block.rows.map(row => `<w:tr>${row.map(cell => `<w:tc><w:tcPr><w:tcW w:w="${columnWidth}" w:type="dxa"/></w:tcPr><w:p>${runs(cell)}</w:p></w:tc>`).join('')}</w:tr>`);
      return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${grid}${rows.join('')}</w:tbl>`;
    }
    const style = block.heading ? `Heading${block.heading}` : block.code ? 'Code' : 'Normal';
    const id = bookmarkIds.get(block.id);
    const anchor = id ? `<w:bookmarkStart w:id="${id}" w:name="${bookmark(id)}"/><w:bookmarkEnd w:id="${id}"/>` : '';
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${block.indent ? `<w:ind w:left="${360 * block.indent}"/>` : ''}</w:pPr>${anchor}${runs(block.runs)}</w:p>`;
  }).join('');
  const relationships = [...outbound].map(([target, id]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(target)}" TargetMode="External"/>`).join('');
  return {
    document: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    relationships: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${relationships}</Relationships>`,
  };
}

async function htmlDocument(template, title, paper, imageSource) {
  const copied = new Map();
  for (const image of template.content.querySelectorAll('img')) {
    const src = image.getAttribute('src');
    if (!src || /^https?:|^data:/i.test(src)) continue;
    if (!copied.has(src)) copied.set(src, await imageSource(src));
    const data = copied.get(src);
    if (data) image.setAttribute('src', data);
    else image.replaceWith(template.ownerDocument.createTextNode(image.getAttribute('alt') || 'Image'));
  }
  const size = paper === 'a4' ? 'A4' : 'letter';
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>
@page{size:${size};margin:1in}body{max-width:42rem;margin:2rem auto;padding:0 1rem;font:12pt/1.55 Georgia,serif;color:#171717}img{max-width:100%;height:auto}pre{white-space:pre-wrap}blockquote{margin-inline-start:1em;padding-inline-start:1em;border-inline-start:2px solid #ddd}table{border-collapse:collapse}td,th{padding:.3em .6em;border:1px solid #aaa}a{color:#215fa6}@media print{body{margin:0;padding:0}}
</style></head><body><main>\n${template.innerHTML}</main></body></html>\n`;
}

export async function formatManuscript({ format, text, title, paper, imageSource = () => null }) {
  if (format === 'markdown') return text;
  const template = contentTree(text);
  if (format === 'html') return htmlDocument(template, title, paper, imageSource);
  const blocks = readBlocks(template.content);
  if (format === 'text') return plainText(blocks);
  if (format === 'rtf') return richText(blocks, paper);
  if (format === 'docx') return wordParts(blocks, paper);
  throw new Error('Choose a manuscript export format.');
}
