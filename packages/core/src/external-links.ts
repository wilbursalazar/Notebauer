// Which links in a card may open outside Notebauer: web pages and Zotero's select, open and
// open-pdf links. Port of external_links.rs.
export function externalUrl(value: string): string {
  const trimmed = value.trim();
  if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) throw new Error('The link is invalid.');
  let url: URL;
  try { url = new URL(trimmed); } catch { throw new Error('The link is invalid.'); }
  if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) return url.href;
  if (url.protocol === 'zotero:' && ['select', 'open-pdf', 'open'].includes(url.hostname.toLowerCase())) return url.href;
  throw new Error('This link type is not supported.');
}
