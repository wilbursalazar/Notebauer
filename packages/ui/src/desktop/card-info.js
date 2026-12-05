const headerPattern = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export function cardInfo(text) {
  const header = headerPattern.exec(text)?.[0] ?? '';
  const number = /^card_id:[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|([^#\r\n]+))/m.exec(header);
  const body = number ? text.slice(header.length) : text;
  const words = body.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  let characters = 0;
  for (const _ of segmenter?.segment(text) ?? text) characters++;
  const tags = new Map();
  let fence;
  for (const line of text.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = null;
      continue;
    }
    if (fence || !line.includes('#')) continue;
    const content = line.replace(/(`+)(?!`).*?\1(?!`)/g, '');
    for (const [, tag] of content.matchAll(/(?<![\p{L}\p{N}_#&/])#([A-Za-z][\w/-]*)/gu)) {
      const key = tag.toLowerCase();
      if (!tags.has(key)) tags.set(key, tag);
    }
  }
  return { number: (number?.[1] ?? number?.[2] ?? number?.[3])?.trim(), words, characters, tags: [...tags.values()] };
}
