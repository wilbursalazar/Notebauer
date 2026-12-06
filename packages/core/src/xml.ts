// A small XML tree for EPUB package files (port of Swift's XMLTree): elements with attributes and
// text in document order, looked up by local name ("dc:title" → "title"). No DOM, so it runs in
// Node, Electron and the mobile web views alike. Entities: the five XML ones and character references;
// DOCTYPE, comments, CDATA and processing instructions are handled, external entities never resolved.

export class XMLTree {
  name: string;
  attributes: Record<string, string>;
  children: XMLTree[] = [];
  ownText = '';
  constructor(name: string, attributes: Record<string, string> = {}) {
    this.name = name;
    this.attributes = attributes;
  }

  /** All text inside, in order. */
  get text(): string { return this.ownText + this.children.map(child => child.text).join(''); }

  get localName(): string { return this.name.split(':').pop() ?? this.name; }

  all(local: string, deep = false): XMLTree[] {
    const found: XMLTree[] = [];
    for (const child of this.children) {
      if (child.localName === local) found.push(child);
      if (deep) found.push(...child.all(local, true));
    }
    return found;
  }

  first(local: string, deep = true): XMLTree | null {
    for (const child of this.children) {
      if (child.localName === local) return child;
      if (deep) { const found = child.first(local, true); if (found) return found; }
    }
    return null;
  }

  static parse(source: string | Uint8Array): XMLTree | null {
    const text = typeof source === 'string' ? source : new TextDecoder().decode(source);
    const root = new XMLTree('#document');
    const stack: XMLTree[] = [root];
    const addText = (value: string) => {
      if (!value) return;
      const node = stack[stack.length - 1];
      // Text after a child element still belongs to this element's text, in order.
      if (!node.children.length) node.ownText += value;
      else { const run = new XMLTree('#text'); run.ownText = value; node.children.push(run); }
    };
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('<', i);
      if (open < 0) { addText(decode(text.slice(i))); break; }
      addText(decode(text.slice(i, open)));
      if (text.startsWith('<!--', open)) { const close = text.indexOf('-->', open + 4); if (close < 0) break; i = close + 3; continue; }
      if (text.startsWith('<![CDATA[', open)) { const close = text.indexOf(']]>', open + 9); if (close < 0) break; addText(text.slice(open + 9, close)); i = close + 3; continue; }
      if (text.startsWith('<?', open)) { const close = text.indexOf('?>', open + 2); if (close < 0) break; i = close + 2; continue; }
      if (text.startsWith('<!', open)) {
        // DOCTYPE, possibly with an internal subset in brackets.
        let depth = 0, j = open + 2;
        for (; j < text.length; j++) { const c = text[j]; if (c === '[') depth++; else if (c === ']') depth--; else if (c === '>' && depth <= 0) break; }
        i = j + 1; continue;
      }
      // A tag: find its end outside quoted attribute values.
      let j = open + 1, quote = '';
      for (; j < text.length; j++) { const c = text[j]; if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
      if (j >= text.length) break;
      const body = text.slice(open + 1, j);
      i = j + 1;
      if (body.startsWith('/')) {
        const name = body.slice(1).trim();
        // Close up to the matching element (tolerates stray end tags, as XMLParser stops on them).
        for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
        continue;
      }
      const selfClosing = body.endsWith('/');
      const inner = selfClosing ? body.slice(0, -1) : body;
      const nameMatch = /^\s*([^\s/>]+)/.exec(inner);
      if (!nameMatch) continue;
      const attributes: Record<string, string> = {};
      for (const match of inner.slice(nameMatch[0].length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes[match[1]] = decode(match[2] ?? match[3] ?? '');
      }
      const node = new XMLTree(nameMatch[1], attributes);
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) stack.push(node);
    }
    return root.children.some(child => child.name !== '#text') ? root : null;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return whole; }
    }
    return ENTITIES[name] ?? whole;
  });
}
