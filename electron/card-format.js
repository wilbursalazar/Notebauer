const CardFormat = (() => {
  const opening = /^\uFEFF?---[ \t]*\r?\n/;
  const header = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
  const body = text => text.replace(header, '');
  const stem = id => id.replace(/\.md$/i, '');
  const basename = id => id.split('/').at(-1);
  const key = value => value.normalize('NFC').toLowerCase();

  function splitAt(value, separator) {
    const index = value.indexOf(separator);
    return index < 0 ? [value, null] : [value.slice(0, index), value.slice(index + 1)];
  }

  function wiki(raw) {
    const [target, alias] = splitAt(raw, '|');
    const [path, fragment] = splitAt(target, '#');
    return { target: target.trim(), label: alias ?? `${basename(stem(path.trim()))}${fragment === null ? '' : `#${fragment}`}` };
  }

  function markdown(createParser, footnotes) {
    const parser = createParser({ html: false, linkify: true });
    parser.use(footnotes);
    parser.inline.ruler.before('link', 'wiki_link', (state, silent) => {
      if (!state.src.startsWith('[[', state.pos) || state.src[state.pos - 1] === '!') return false;
      const match = /^\[\[([^\]\r\n]+)\]\]/.exec(state.src.slice(state.pos, state.posMax));
      if (!match) return false;
      if (!silent) {
        const { target, label } = wiki(match[1]);
        const token = state.push('wiki_link', '', 0);
        token.meta = { target, label };
      }
      state.pos += match[0].length;
      return true;
    });

    parser.renderer.rules.wiki_link = (tokens, i, options, env) => {
      const { target, label } = tokens[i].meta;
      const { escapeHtml } = parser.utils;
      const text = env.wikiLabel?.(target, label) ?? label;
      return `<a href="#" data-wiki="${escapeHtml(target)}">${escapeHtml(text)}</a>`;
    };
    parser.renderer.rules.link_open = (tokens, i, options, env, renderer) => {
      const token = tokens[i];
      token.attrSet('data-link', token.attrGet('href'));
      token.attrSet('href', '#');
      return renderer.renderToken(tokens, i, options);
    };
    parser.renderer.rules.image = (tokens, i, options, env, renderer) => {
      const alt = renderer.renderInlineAsText(tokens[i].children, options, env);
      return `<span class="image-label">${parser.utils.escapeHtml(alt || 'Image')}</span>`;
    };
    return parser;
  }

  function index(cards) {
    const byPath = new Map();
    const byName = new Map();
    for (const card of cards) {
      const relative = stem(card.id);
      for (const [table, value] of [[byPath, relative], [byName, basename(relative)]]) {
        const normalized = key(value);
        const bucket = table.get(normalized) ?? [];
        bucket.push(card.id);
        table.set(normalized, bucket);
      }
    }

    return function resolve(raw, isWiki, source) {
      let [path, fragment] = splitAt(raw.trim(), '#');
      if (!isWiki) {
        try {
          path = decodeURIComponent(path);
          if (fragment !== null) fragment = decodeURIComponent(fragment);
        } catch {
          throw new Error('The note link is invalid.');
        }
      }
      path = path.trim();
      fragment = fragment?.trim() ?? null;
      if (fragment === '' || fragment?.startsWith('^')) throw new Error('The linked heading is unsupported.');
      if (!path && fragment) return { id: source, fragment };
      if (!path || /[\\:\p{Cc}]/u.test(path) || (!isWiki && !/\.md$/i.test(path))) throw new Error('This note path is not supported.');
      path = stem(path);
      const components = path.split('/');
      const explicit = components[0] === '.';
      const parent = components.includes('..');
      if (components.includes('') || (isWiki && parent)) throw new Error('This note path is not supported.');
      let matches = [];
      if (!isWiki || explicit) {
        const relative = source.split('/').slice(0, -1);
        for (const part of components) {
          if (part === '..') {
            if (!relative.length) throw new Error('This link leaves the selected vault.');
            relative.pop();
          } else if (part !== '.') {
            relative.push(part);
          }
        }
        matches = byPath.get(key(relative.join('/'))) ?? [];
      }
      if (!matches.length && !explicit && !parent) matches = (components.length > 1 ? byPath : byName).get(key(path)) ?? [];
      if (!matches.length) throw new Error('The linked note was not found.');
      if (matches.length > 1) throw new Error('More than one note matches this link. Use a folder path.');
      return { id: matches[0], fragment };
    };
  }

  function targets(parser, text) {
    if (!text.includes('[')) return [];
    const found = [];
    for (const block of parser.parse(body(text), {})) {
      for (const token of block.children ?? []) {
        const isWiki = token.type === 'wiki_link';
        if (!isWiki && token.type !== 'link_open') continue;
        found.push([isWiki ? token.meta.target : token.attrGet('href'), isWiki]);
      }
    }
    return found;
  }

  function linkedIDs(found, source, resolve) {
    const ids = new Set();
    for (const [value, isWiki] of found) {
      if (!isWiki && /^[a-z][a-z\d+.-]*:/i.test(value)) continue;
      try {
        const { id } = resolve(value, isWiki, source);
        if (id !== source) ids.add(id);
      } catch {
        // Broken links do not contribute to vault backlinks.
      }
    }
    return ids;
  }

  function references(parser, text, source, resolve) {
    return linkedIDs(targets(parser, text), source, resolve);
  }

  function connections(parser, cards, previous) {
    const samePaths = previous?.entries.size === cards.length && cards.every(card => previous.entries.has(card.id));
    const resolve = samePaths ? previous.resolve : index(cards);
    const entries = new Map();
    const incoming = new Map();
    for (const card of cards) {
      const old = previous?.entries.get(card.id);
      const unchanged = old?.text === card.text;
      const found = unchanged ? old.targets : targets(parser, card.text);
      const outgoing = samePaths && unchanged ? old.outgoing : linkedIDs(found, card.id, resolve);
      entries.set(card.id, { text: card.text, targets: found, outgoing });
      for (const target of outgoing) {
        if (!incoming.has(target)) incoming.set(target, []);
        incoming.get(target).push(card.id);
      }
    }
    return { resolve, entries, incoming };
  }

  function rank(cards, query) {
    const words = key(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const phrase = words.join(' ');
    const ranked = [];
    for (const card of cards) {
      const title = key(card.title);
      const id = key(card.cardID ?? '');
      const path = key(card.id);
      const content = key(card.text);
      if (!words.every(word => [title, id, path, content].some(value => value.includes(word)))) continue;
      let score = 7;
      if (title === phrase || id === phrase) score = 0;
      else if (title.startsWith(phrase)) score = 1;
      else if (title.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(phrase))) score = 2;
      else if (title.includes(phrase)) score = 3;
      else if (id.startsWith(phrase)) score = 4;
      else if (words.every(word => title.includes(word))) score = 5;
      else if (path.includes(phrase)) score = 6;
      ranked.push({ card, score });
    }
    return ranked.sort((a, b) => a.score - b.score || a.card.title.localeCompare(b.card.title, undefined, { numeric: true })).slice(0, 50).map(entry => entry.card);
  }

  function orientation(text, fallback) {
    const content = body(text);
    const header = text.slice(0, text.length - content.length);
    const match = /^orientation:[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^#\r\n]*))[ \t]*(?:#[^\r\n]*)?$/mi.exec(header);
    if (!match) return fallback;
    return (match[1] ?? match[2] ?? match[3]).trim().toLowerCase() === 'portrait' ? 'portrait' : 'landscape';
  }

  function orientationChange(text, value) {
    if (!['portrait', 'landscape'].includes(value)) return null;
    const metadata = header.exec(text)?.[0];
    const line = `orientation: ${value}`;
    const newline = text.match(/\r?\n/)?.[0] ?? '\n';
    if (!metadata) {
      if (opening.test(text)) return null;
      return { from: 0, to: 0, insert: `---${newline}${line}${newline}---${newline}` };
    }
    const field = /^orientation:[^\r\n]*/mi.exec(metadata);
    if (field) return { from: field.index, to: field.index + field[0].length, insert: line };
    const end = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
    end.lastIndex = opening.exec(metadata)[0].length;
    const position = end.exec(metadata).index;
    return { from: position, to: position, insert: line + newline };
  }

  function printLinkLookup(cards) {
    const paths = new Map();
    const names = new Map();
    for (const { id, title, cardID } of cards) {
      const path = key(stem(id));
      const name = basename(path);
      const number = /^[0-9]{1,6}([/,][0-9]+)?([a-z]+[0-9]*)*([/,][0-9a-z]+)*$/i.test(cardID ?? '') ? cardID : null;
      const card = { title, number };
      paths.set(path, card);
      names.set(name, names.has(name) ? null : card);
    }
    return destination => {
      const raw = key(stem(destination.split('#', 1)[0].trim()));
      const path = raw.replace(/^\//, '');
      const exact = paths.get(path);
      const unambiguous = names.get(path);
      const title = (path.includes('/') ? exact : unambiguous)?.title;
      const number = (paths.get(raw) ?? names.get(raw))?.number;
      return title || number ? { title, number } : undefined;
    };
  }

  function printLinkMetadata(text, lookup) {
    const links = Object.create(null);
    for (const [, target] of text.matchAll(/\[\[([^\]|\r\n]+)(?:\|[^\]\r\n]*)?\]\]/g)) {
      const entry = lookup(target);
      if (entry) links[target] = entry;
    }
    return links;
  }

  return { body, orientation, orientationChange, printLinkLookup, printLinkMetadata, index, markdown, references, connections, rank };
})();

if (typeof module !== 'undefined') module.exports = CardFormat;
