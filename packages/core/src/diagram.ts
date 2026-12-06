// Printable diagrams (port of Swift's CardDiagram). The editable field values travel with the printable
// Typst block in ordinary Markdown: a `~~~typst` fence whose first line is `// kaster-diagram <base64>`,
// the base64 of the JSON {kind, values}, followed by the Typst drawing.

export const diagramKinds = ['Flowchart', 'Timeline', 'Cartesian plane', 'Venn diagram'] as const;
export type DiagramKind = typeof diagramKinds[number];

export interface CardDiagram {
  kind: DiagramKind;
  values: string[];
}

/** A blank diagram: four fields for the plane, three for the others (Swift's init). */
export function newDiagram(kind: DiagramKind): CardDiagram {
  return { kind, values: Array.from({ length: kind === 'Cartesian plane' ? 4 : 3 }, () => '') };
}

export function diagramLabels(diagram: CardDiagram): string[] {
  switch (diagram.kind) {
    case 'Flowchart': return diagram.values.map((_, i) => `Step ${i + 1}`);
    case 'Timeline': return diagram.values.map((_, i) => `Milestone ${i + 1}`);
    case 'Cartesian plane': return ['Top left', 'Top right', 'Bottom left', 'Bottom right'];
    case 'Venn diagram': return ['Left circle', 'Overlap', 'Right circle'];
  }
}

const typstString = (text: string) =>
  '"' + text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n').replaceAll('\r', '') + '"';

/** JSON as Foundation's JSONEncoder writes it: compact, "/" escaped. Swift's key order varies from
 * launch to launch (hash-seeded dictionary); this writes the declared order, kind first. */
function swiftJSON(diagram: CardDiagram): string {
  return JSON.stringify({ kind: diagram.kind, values: diagram.values }).replaceAll('/', '\\/');
}

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function unbase64(text: string): string | null {
  try {
    const binary = atob(text);
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** The fenced block Swift writes for a diagram (CardDiagram.markdown). */
export function diagramMarkdown(diagram: CardDiagram): string {
  const labels = diagramLabels(diagram);
  const entries = diagram.values.slice(0, labels.length).map((value, i) => typstString(value === '' ? labels[i] : value));
  let drawing: string;
  switch (diagram.kind) {
    case 'Flowchart': {
      const steps = entries.map(entry => `align(center, box(stroke: 0.6pt, radius: 3pt, inset: 4pt, text(${entry})))`);
      drawing = '#stack(dir: ttb, spacing: 2pt, ' + steps.join(', align(center, [↓]), ') + ')';
      break;
    }
    case 'Timeline': {
      const events = entries.map((item, index) => {
        const start = index === 0 ? 12 : 0;
        const end = index === entries.length - 1 ? 12 : 24;
        const line = `place(top + left, line(start: (7pt, ${start}pt), end: (7pt, ${end}pt), stroke: 0.7pt))`;
        const dot = 'place(center + horizon, circle(radius: 2.4pt, fill: black, stroke: none))';
        return `box(width: 14pt, height: 24pt, { ${line}; ${dot} }), text(${item})`;
      });
      drawing = '#grid(columns: (14pt, 1fr), column-gutter: 5pt, align: horizon, ' + events.join(', ') + ')';
      break;
    }
    case 'Cartesian plane':
      drawing = '#grid(columns: (1fr, 1fr), inset: 5pt, align: center + horizon, grid.vline(x: 1), grid.hline(y: 1), ' +
        entries.map(entry => `block(height: 0.52in, align(horizon, text(${entry})))`).join(', ') + ')';
      break;
    case 'Venn diagram':
      drawing = [
        '#align(center, block(width: 2.3in, height: 1.45in, {',
        '  place(top + left, circle(radius: 0.72in, stroke: 0.65pt))',
        '  place(top + right, circle(radius: 0.72in, stroke: 0.65pt))',
        `  place(horizon + left, dx: 0.06in, box(width: 0.75in, align(center, text(${entries[0]}))))`,
        `  place(horizon + center, box(width: 0.48in, align(center, text(${entries[1]}))))`,
        `  place(horizon + right, dx: -0.06in, box(width: 0.75in, align(center, text(${entries[2]}))))`,
        '}))',
      ].join('\n');
      break;
  }
  return '~~~typst\n// kaster-diagram ' + base64(swiftJSON(diagram)) + '\n' + drawing + '\n~~~';
}

export interface DiagramMatch {
  diagram: CardDiagram;
  /** UTF-16 offsets, as NSRange counts them. */
  from: number;
  to: number;
}

/** The diagram block containing `location` (or ending right at it), as Swift's CardDiagram.at. */
export function diagramAt(location: number, text: string): DiagramMatch | null {
  const block = /^~~~typst\r?\n\/\/ kaster-diagram ([A-Za-z0-9+/=]+)\r?\n[\s\S]*?^~~~[ \t]*\r?$/gm;
  for (const match of text.matchAll(block)) {
    const from = match.index!;
    const to = from + match[0].length;
    if (!(location >= from && location < to) && location !== to) continue;
    // Swift returns nil at the first block that contains the location but doesn't decode.
    const json = unbase64(match[1]);
    if (json == null) return null;
    let value: unknown;
    try { value = JSON.parse(json); } catch { return null; }
    const { kind, values } = (value ?? {}) as { kind?: unknown; values?: unknown };
    if (!diagramKinds.includes(kind as DiagramKind) || !Array.isArray(values) || !values.every(v => typeof v === 'string') || !values.length) return null;
    if (kind === 'Venn diagram' && values.length !== 3) return null;
    if (kind === 'Cartesian plane' && values.length !== 4) return null;
    return { diagram: { kind: kind as DiagramKind, values: values as string[] }, from, to };
  }
  return null;
}

/** What Apply puts in the card: the block alone over an existing diagram, else set off by blank lines
 * at the cursor (Swift's Cardify sheet). */
export function diagramInsertion(text: string, selection: { from: number; to: number }, diagram: CardDiagram): { from: number; to: number; insert: string } {
  const existing = diagramAt(selection.from, text);
  const block = diagramMarkdown(diagram);
  return existing ? { from: existing.from, to: existing.to, insert: block } : { from: selection.from, to: selection.to, insert: `\n\n${block}\n\n` };
}
