// Black-only output never uses color ink, but a card's drawing can still name colors. Swift on the
// Mac redraws such PDFs through macOS's Gray Tone filter; this is the portable equivalent: every
// RGB or CMYK color the page content sets becomes the neutral gray of the same luminance, kept as
// vectors. The changed content streams are appended as an incremental update, so everything else
// (fonts, links, outline, tags) stays byte for byte. Raster images are turned gray before
// typesetting (assets.ts). Gradients (shadings) are left as they are. Anything this doesn't
// understand (cross-reference streams, inline images, unknown filters) leaves the PDF unchanged.

type Value = number | boolean | null | string | Name | Ref | Value[] | Dict | Str;
interface Name { name: string }
interface Ref { ref: number }
interface Str { str: true }
/** Dictionaries keep each value's source text, so rewritten objects copy them exactly. */
type Dict = Map<string, Value> & { raw?: Map<string, string> };

const isName = (value: Value | undefined): value is Name => typeof value === 'object' && value !== null && 'name' in value;
const isRef = (value: Value | undefined): value is Ref => typeof value === 'object' && value !== null && 'ref' in value;
const isDict = (value: Value | undefined): value is Dict => value instanceof Map;

const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITER = new Set([...'()<>[]{}/%'].map(c => c.charCodeAt(0)));
const latin1 = (bytes: Uint8Array) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return text; };
const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 0xff);

class Parser {
  readonly text: string;
  at: number;
  constructor(text: string, at = 0) { this.text = text; this.at = at; }
  skip() {
    for (;;) {
      while (this.at < this.text.length && WHITE.has(this.text.charCodeAt(this.at))) this.at++;
      if (this.text[this.at] !== '%') return;
      while (this.at < this.text.length && this.text[this.at] !== '\n' && this.text[this.at] !== '\r') this.at++;
    }
  }
  word(): string {
    const start = this.at;
    while (this.at < this.text.length && !WHITE.has(this.text.charCodeAt(this.at)) && !DELIMITER.has(this.text.charCodeAt(this.at))) this.at++;
    return this.text.slice(start, this.at);
  }
  /** Skips a literal string, returning its end. */
  literal() {
    let depth = 0;
    for (; this.at < this.text.length; this.at++) {
      const c = this.text[this.at];
      if (c === '\\') this.at++;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) { this.at++; return; }
    }
    throw new Error('Unterminated string');
  }
  value(): Value {
    this.skip();
    const c = this.text[this.at];
    if (c === '/') { this.at++; return { name: this.word() }; }
    if (c === '(') { this.literal(); return { str: true }; }
    if (c === '<' && this.text[this.at + 1] === '<') {
      this.at += 2;
      const dict: Dict = new Map();
      const raw = new Map<string, string>();
      dict.raw = raw;
      for (;;) {
        this.skip();
        if (this.text.startsWith('>>', this.at)) { this.at += 2; return dict; }
        const key = this.value();
        if (!isName(key)) throw new Error('Bad dictionary');
        this.skip();
        const begin = this.at;
        dict.set(key.name, this.value());
        raw.set(key.name, this.text.slice(begin, this.at));
      }
    }
    if (c === '<') { const end = this.text.indexOf('>', this.at); if (end < 0) throw new Error('Bad hex string'); this.at = end + 1; return { str: true }; }
    if (c === '[') {
      this.at++;
      const items: Value[] = [];
      for (;;) {
        this.skip();
        if (this.text[this.at] === ']') { this.at++; return items; }
        items.push(this.value());
      }
    }
    const word = this.word();
    if (!word) throw new Error(`Unexpected ${JSON.stringify(c)}`);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      // "12 0 R" is a reference.
      const save = this.at;
      if (/^\d+$/.test(word)) {
        this.skip();
        const generation = this.word();
        if (/^\d+$/.test(generation)) {
          this.skip();
          if (this.text[this.at] === 'R' && (this.at + 1 >= this.text.length || WHITE.has(this.text.charCodeAt(this.at + 1)) || DELIMITER.has(this.text.charCodeAt(this.at + 1)))) {
            this.at++;
            return { ref: Number(word) };
          }
        }
      }
      this.at = save;
      return Number(word);
    }
    if (word === 'true' || word === 'false') return word === 'true';
    if (word === 'null') return null;
    return word;
  }
}

interface PdfObject { value: Value; stream?: { start: number; length: number } }

class Pdf {
  readonly text: string;
  readonly offsets = new Map<number, number>();
  readonly trailer: Dict;
  readonly startxref: number;
  private cache = new Map<number, PdfObject | null>();

  readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.text = latin1(bytes);
    const found = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(this.text.slice(-1024));
    if (!found) throw new Error('No startxref');
    this.startxref = Number(found[1]);
    let at: number | null = this.startxref;
    let trailer: Dict | null = null;
    const seen = new Set<number>();
    while (at !== null && !seen.has(at)) {
      seen.add(at);
      const parser: Parser = new Parser(this.text, at);
      parser.skip();
      if (parser.word() !== 'xref') throw new Error('Cross-reference streams are not supported');
      for (;;) {
        parser.skip();
        const save = parser.at;
        const first = parser.word();
        if (first === 'trailer') break;
        if (!/^\d+$/.test(first)) { parser.at = save; throw new Error('Bad xref'); }
        parser.skip();
        const count = Number(parser.word());
        for (let i = 0; i < count; i++) {
          parser.skip();
          const offset = Number(parser.word()); parser.skip(); parser.word(); parser.skip();
          const kind = parser.word();
          const number = Number(first) + i;
          if (kind === 'n' && !this.offsets.has(number)) this.offsets.set(number, offset);
          else if (!this.offsets.has(number)) this.offsets.set(number, -1);
        }
      }
      const dict: Value = parser.value();
      if (!isDict(dict)) throw new Error('Bad trailer');
      if (dict.has('XRefStm')) throw new Error('Hybrid cross-references are not supported');
      trailer ??= dict;
      const previous: Value | undefined = dict.get('Prev');
      at = typeof previous === 'number' ? previous : null;
    }
    if (!trailer) throw new Error('No trailer');
    this.trailer = trailer;
  }

  object(number: number): PdfObject | null {
    if (this.cache.has(number)) return this.cache.get(number)!;
    const offset = this.offsets.get(number);
    let result: PdfObject | null = null;
    if (offset !== undefined && offset >= 0) {
      const parser = new Parser(this.text, offset);
      parser.skip(); parser.word(); parser.skip(); parser.word(); parser.skip();
      if (parser.word() !== 'obj') throw new Error(`Object ${number} not found`);
      const value = parser.value();
      result = { value };
      parser.skip();
      if (isDict(value) && this.text.startsWith('stream', parser.at)) {
        let start = parser.at + 6;
        if (this.text[start] === '\r') start++;
        if (this.text[start] === '\n') start++;
        const length = this.resolve(value.get('Length'));
        if (typeof length !== 'number') throw new Error('Bad stream length');
        result.stream = { start, length };
      }
    }
    this.cache.set(number, result);
    return result;
  }

  resolve(value: Value | undefined): Value | undefined {
    for (let depth = 0; isRef(value) && depth < 32; depth++) value = this.object(value.ref)?.value;
    return value;
  }
}

type Space = 'gray' | 'rgb' | 'cmyk' | null;

function spaceOf(pdf: Pdf, resources: Dict | undefined, name: string): Space {
  if (name === 'DeviceGray' || name === 'G' || name === 'CalGray') return 'gray';
  if (name === 'DeviceRGB' || name === 'RGB') return 'rgb';
  if (name === 'DeviceCMYK' || name === 'CMYK') return 'cmyk';
  const spaces = pdf.resolve(resources?.get('ColorSpace'));
  if (!isDict(spaces)) return null;
  let value = pdf.resolve(spaces.get(name));
  if (isName(value)) return spaceOf(pdf, undefined, value.name);
  if (!Array.isArray(value) || !isName(value[0])) return null;
  const family = value[0].name;
  if (family === 'CalRGB') return 'rgb';
  if (family === 'ICCBased') {
    const profile = isRef(value[1]) ? pdf.object(value[1].ref)?.value : undefined;
    const components = isDict(profile) ? pdf.resolve(profile.get('N')) : undefined;
    return components === 3 ? 'rgb' : components === 4 ? 'cmyk' : components === 1 ? 'gray' : null;
  }
  return null;
}

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encoded = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const number = (value: number) => {
  const text = (Math.round(value * 10000) / 10000).toFixed(4).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
};

/** sRGB components to the sRGB gray of the same luminance (D50, as raster images are grayed). */
export function grayOf(r: number, g: number, b: number): number {
  return clamp(encoded(0.2225 * linear(clamp(r)) + 0.7169 * linear(clamp(g)) + 0.0606 * linear(clamp(b))));
}

const fromCmyk = (c: number, m: number, y: number, k: number) => grayOf((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));

/** Rewrites one content stream's colors; null when nothing changed or it can't be read. */
export function grayContent(content: string, space: (name: string) => Space): string | null {
  const parser = new Parser(content);
  const operands: { start: number; end: number; value: Value }[] = [];
  const edits: { start: number; end: number; text: string }[] = [];
  let fill: Space = 'gray';
  let stroke: Space = 'gray';
  const saved: Space[][] = [];
  const numbers = (count: number) => operands.length === count && operands.every(item => typeof item.value === 'number')
    ? operands.map(item => item.value as number) : null;
  // The operator and its operands become a DeviceGray color (g, or G for strokes), as the Gray
  // Tone filter writes, so printers use black ink only. The tracked space stays the original, so
  // later colors in it are converted too.
  let operatorEnd = 0;
  const replace = (gray: number, stroking: boolean) =>
    edits.push({ start: operands[0].start, end: operatorEnd, text: `${number(gray)} ${stroking ? 'G' : 'g'}` });
  for (;;) {
    parser.skip();
    if (parser.at >= content.length) break;
    const start = parser.at;
    const c = content[start];
    if (c === '/' || c === '(' || c === '<' || c === '[' || /[0-9+\-.]/.test(c)) {
      // Operands; numbers are read alone (no references inside content streams).
      let value: Value;
      if (/[0-9+\-.]/.test(c)) { const word = parser.word(); value = Number(word); if (Number.isNaN(value)) return null; }
      else value = parser.value();
      operands.push({ start, end: parser.at, value });
      continue;
    }
    const operator = parser.word();
    if (!operator) return null;
    operatorEnd = parser.at;
    if (operator === 'BI') return null;
    if (operator === 'q') saved.push([fill, stroke]);
    else if (operator === 'Q') [fill, stroke] = saved.pop() ?? ['gray', 'gray'];
    else if ((operator === 'cs' || operator === 'CS') && operands.length === 1 && isName(operands[0].value)) {
      const chosen = space(operands[0].value.name);
      if (operator === 'cs') fill = chosen; else stroke = chosen;
    } else if (operator === 'rg' || operator === 'RG') {
      const rgb = numbers(3);
      if (rgb) replace(grayOf(rgb[0], rgb[1], rgb[2]), operator === 'RG');
      if (operator === 'rg') fill = 'rgb'; else stroke = 'rgb';
    } else if (operator === 'k' || operator === 'K') {
      const cmyk = numbers(4);
      if (cmyk && (cmyk[0] || cmyk[1] || cmyk[2])) replace(fromCmyk(cmyk[0], cmyk[1], cmyk[2], cmyk[3]), operator === 'K');
      if (operator === 'k') fill = 'cmyk'; else stroke = 'cmyk';
    } else if (operator === 'g') fill = 'gray';
    else if (operator === 'G') stroke = 'gray';
    else if (operator === 'sc' || operator === 'scn' || operator === 'SC' || operator === 'SCN') {
      const current = operator === 'sc' || operator === 'scn' ? fill : stroke;
      const stroking = operator === 'SC' || operator === 'SCN';
      if (current === 'rgb') {
        const rgb = numbers(3);
        if (rgb) replace(grayOf(rgb[0], rgb[1], rgb[2]), stroking);
      } else if (current === 'cmyk') {
        const cmyk = numbers(4);
        if (cmyk && (cmyk[0] || cmyk[1] || cmyk[2])) replace(fromCmyk(cmyk[0], cmyk[1], cmyk[2], cmyk[3]), stroking);
      }
    }
    operands.length = 0;
  }
  if (!edits.length) return null;
  let result = '';
  let last = 0;
  for (const edit of edits) { result += content.slice(last, edit.start) + edit.text; last = edit.end; }
  return result + content.slice(last);
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The PDF with every RGB and CMYK color in its page content turned gray; unchanged if there are
 * none or the file uses features this pass doesn't read. */
export async function grayscalePdf(bytes: Uint8Array): Promise<Uint8Array> {
  let pdf: Pdf;
  try { pdf = new Pdf(bytes); } catch { return bytes; }
  if (pdf.trailer.has('Encrypt')) return bytes;
  const changed = new Map<number, { dict: Dict; data: Uint8Array }>();
  const visited = new Set<number>();
  try {
    const visit = async (number: number, resources: Dict | undefined) => {
      if (visited.has(number)) return;
      visited.add(number);
      const object = pdf.object(number);
      if (!object?.stream || !isDict(object.value)) return;
      const dict = object.value;
      const filter = pdf.resolve(dict.get('Filter'));
      const filters = (Array.isArray(filter) ? filter : filter === undefined ? [] : [filter]).map(item => (isName(item) ? item.name : '?'));
      if (filters.some(name => name !== 'FlateDecode') || filters.length > 1 || dict.has('DecodeParms')) return;
      let data = pdf.bytes.subarray(object.stream.start, object.stream.start + object.stream.length);
      if (filters.length) data = await inflate(data);
      const own = pdf.resolve(dict.get('Resources'));
      const scope = isDict(own) ? own : resources;
      const rewritten = grayContent(latin1(data), name => spaceOf(pdf, scope, name));
      if (rewritten !== null) changed.set(number, { dict, data: bytesOf(rewritten) });
      await forms(scope);
    };
    const forms = async (resources: Dict | undefined) => {
      const xobjects = pdf.resolve(resources?.get('XObject'));
      if (!isDict(xobjects)) return;
      for (const value of xobjects.values()) {
        if (!isRef(value)) continue;
        const form = pdf.object(value.ref)?.value;
        if (isDict(form) && isName(form.get('Subtype')) && (form.get('Subtype') as Name).name === 'Form') await visit(value.ref, resources);
      }
    };
    const pages = async (node: Value | undefined, inherited: Dict | undefined, depth: number) => {
      const dict = pdf.resolve(node);
      if (!isDict(dict) || depth > 64) return;
      const own = pdf.resolve(dict.get('Resources'));
      const resources = isDict(own) ? own : inherited;
      const kids = pdf.resolve(dict.get('Kids'));
      if (Array.isArray(kids)) { for (const kid of kids) await pages(kid, resources, depth + 1); return; }
      const contents = pdf.resolve(dict.get('Contents'));
      const refs = Array.isArray(dict.get('Contents')) || Array.isArray(contents) ? (contents as Value[]) : [dict.get('Contents')];
      for (const ref of refs) if (isRef(ref)) await visit(ref.ref, resources);
    };
    const root = pdf.resolve(pdf.trailer.get('Root'));
    if (!isDict(root)) return bytes;
    await pages(root.get('Pages'), undefined, 0);
  } catch { return bytes; }
  if (!changed.size) return bytes;

  // The incremental update: new versions of the changed streams and a cross-reference section for them.
  const parts: Uint8Array[] = [bytes];
  let offset = bytes.length;
  const add = (part: Uint8Array | string) => { const data = typeof part === 'string' ? bytesOf(part) : part; parts.push(data); offset += data.length; };
  if (bytes[bytes.length - 1] !== 0x0a) add('\n');
  const written: [number, number][] = [];
  for (const [number, { dict, data }] of [...changed].sort((a, b) => a[0] - b[0])) {
    const compressed = await deflate(data);
    const entries = [...dict.keys()].filter(key => !['Length', 'Filter', 'DecodeParms'].includes(key)).map(key => `/${key} ${dict.raw!.get(key)}`);
    written.push([number, offset]);
    add(`${number} 0 obj\n<</Length ${compressed.length}/Filter/FlateDecode${entries.length ? ' ' + entries.join(' ') : ''}>>\nstream\n`);
    add(compressed);
    add('\nendstream\nendobj\n');
  }
  const xref = offset;
  let table = 'xref\n';
  for (const [number, at] of written) table += `${number} 1\n${String(at).padStart(10, '0')} 00000 n\r\n`;
  const keep = ['Size', 'Root', 'Info', 'ID'].filter(key => pdf.trailer.has(key)).map(key => `/${key} ${pdf.trailer.raw!.get(key)}`);
  add(`${table}trailer\n<<${keep.join(' ')} /Prev ${pdf.startxref}>>\nstartxref\n${xref}\n%%EOF\n`);
  const result = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) { result.set(part, at); at += part.length; }
  return result;
}
