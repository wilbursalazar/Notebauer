// JSON as Swift's JSONEncoder writes it with [.prettyPrinted, .sortedKeys], so files the Swift app
// also writes (.kaster-reader.json) come out byte for byte the same: two-space indent, " : ",
// escaped slashes, and empty collections opened and closed on their own lines.
const escape = (text: string, slashes = true) => (slashes ? JSON.stringify(text).replaceAll('/', '\\/') : JSON.stringify(text));

/** `escapeSlashes: false` is Swift's .withoutEscapingSlashes (theme files use it). */
export function swiftJSON(value: unknown, indent = '', escapeSlashes = true): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return escape(value, escapeSlashes);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return String(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (!value.length) return `[\n\n${indent}]`;
    return `[\n${value.map(item => inner + swiftJSON(item, inner, escapeSlashes)).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (!entries.length) return `{\n\n${indent}}`;
  return `{\n${entries.map(([key, item]) => `${inner}${escape(key, escapeSlashes)} : ${swiftJSON(item, inner, escapeSlashes)}`).join(',\n')}\n${indent}}`;
}
