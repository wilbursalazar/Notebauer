/** The Markdown for a link to a typed address, or null when it isn't one. "example.com" is taken as https. */
export function webLink(address, label = '') {
  const typed = address.trim();
  if (!typed || /\s/.test(typed)) return null;
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  return `[${(label || url.hostname).replace(/[\[\]]/g, '\\$&')}](<${url.href}>)`;
}
