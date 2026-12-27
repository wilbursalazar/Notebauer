// A card made from words chosen in another card: the passage quoted, its citation kept, and a link back.

const definition = /^\[\^([^\]]+)\]:[ \t]*(.+(?:\n(?:[ \t]+\S.*))*)$/gm;

/** The first words of a passage, as a card's title. */
export function passageTitle(text) {
  const plain = text.replace(/^\s*(?:>\s?)+/gm, '').replace(/^\s*(?:#{1,6}|[-+*]|\d+[.)])\s+/gm, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\^[^\]]+\]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1').replace(/<[^>]+>|[*_`=~$\[\]#]/g, '').trim();
  const words = plain.split(/[.!?;:\n]/)[0].trim().split(/\s+/).filter(Boolean);
  return words.length ? words.slice(0, 8).join(' ') + (words.length > 8 ? '…' : '') : 'Passage';
}

/** `text` chosen in `note` (its whole Markdown), which `link` leads back to; `own`: the writer's own words, moved rather than quoted. */
export function passageCard(text, note, link, own = false) {
  const words = text.trim().split('\n');
  // Already a quotation: its own marks go, so it isn't quoted twice.
  const quoted = words.every(line => !line.trim() || /^\s*>/.test(line)) ? words.map(line => line.replace(/^\s*> ?/, '')) : words;
  let passage = quoted.join('\n').trim();
  const known = new Map([...note.matchAll(definition)].map(match => [match[1], match[2]]));
  const used = [...new Set([...passage.matchAll(/\[\^([^\]]+)\](?!:)/g)].map(match => match[1]))].filter(id => known.has(id));
  const notes = used.map(id => [id, known.get(id)]);
  if (!notes.length && !own) {
    // A clipping names its page on a Source: line; a clipped passage has it as its only footnote.
    const source = /^Source:[ \t]*(\S.*)$/m.exec(note)?.[1] ?? (known.size === 1 && /^\s*>/m.test(note) ? [...known.values()][0] : null);
    if (source) { passage += '[^1]'; notes.push(['1', source.trim()]); }
  }
  if (own) {
    const title = passageTitle(text), heading = /^#{1,6}[ \t]+.*(?:\n+|$)/.exec(passage)?.[0] ?? '';
    // A heading, or a line short enough to be the title whole, is not said twice.
    const [line, ...rest] = passage.split('\n');
    const body = heading ? passage.slice(heading.length) : line.replace(/[.!?;:]$/, '') === title && !rest[0]?.match(/^\w/) ? rest.join('\n').trim() : passage;
    return `# ${title}\n\n${body ? body + '\n\n' : ''}From ${link}\n${notes.map(([id, words]) => `\n[^${id}]: ${words}\n`).join('')}`;
  }
  const quote = passage.split('\n').map(line => `> ${line}`.trimEnd()).join('\n');
  return `# ${passageTitle(text)}\n\n${quote}\n\n\n\nFrom ${link}\n${notes.map(([id, words]) => `\n[^${id}]: ${words}\n`).join('')}`;
}
