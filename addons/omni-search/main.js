const fold = text => text.toLowerCase().normalize('NFC');
const clip = (text, length) => text.length > length ? text.slice(0, length - 1) + '…' : text;

function parse(input) {
  const filters = { tags: [] }, terms = [];
  if ((input.match(/"/g) || []).length % 2) throw Error('Close the quoted phrase with a second double quote.');
  for (const [raw] of input.matchAll(/(?:[^\s"]+|"[^"]*")+/g)) {
    const exclude = raw.startsWith('-');
    const value = fold(raw.slice(exclude ? 1 : 0).replaceAll('"', '').trim());
    if (!value) continue;
    if (!exclude && !raw.startsWith('"')) {
      if (value.startsWith('#') && value.length > 1) { filters.tags.push(value.slice(1)); continue; }
      if (value.startsWith('folder:') || value.startsWith('kind:')) {
        const key = value.split(':')[0];
        const filter = value.slice(key.length + 1).replace(/^\/+|\/+$/g, '');
        if (!filter || filters[key]) throw Error('Use one nonempty ' + key + ' filter.');
        filters[key] = filter;
        continue;
      }
    }
    terms.push({ value, exclude, fuzzy: !exclude && !raw.includes('"') && /^[\p{L}\p{N}]{4,}$/u.test(value) });
  }
  if (!terms.length && !filters.tags.length && !filters.kind && !filters.folder) throw Error('Enter a search term or filter.');
  return { terms, filters };
}

// One insertion, deletion, substitution or adjacent transposition.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return near(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && b[i] === a[i + 1] && a.slice(i + 2) === b.slice(i + 2));
}

async function* query(nb, filters) {
  for (let offset = 0; ; offset += 100) {
    const page = await nb.vault.query({ ...filters, offset, limit: 100 });
    yield* page.cards;
    if (!page.hasMore) return;
  }
}

async function search(nb, { filters, terms }) {
  const hits = new Map();
  for await (const card of query(nb, filters)) {
    hits.set(card.path, { card, title: fold(card.title), path: fold(card.path), score: 0, approximate: false });
  }
  for (const term of terms) {
    if (!hits.size) break;
    const body = new Set();
    for await (const card of query(nb, { ...filters, body: term.value })) {
      if (hits.has(card.path)) body.add(card.path);
    }
    for (const [key, hit] of hits) {
      const { card, title, path } = hit;
      const value = term.value;
      const points = title === value ? 100 : title.startsWith(value) ? 65 : title.includes(value) ? 50
        : card.tags.includes(value) ? 40 : path.includes(value) ? 30 : body.has(key) ? 10 : 0;
      if (term.exclude) {
        if (points) hits.delete(key);
      } else if (points) hit.score += points;
      else if (term.fuzzy && (title + ' ' + path.split('/').pop()).split(/[^\p{L}\p{N}]+/u).some(word => near(word, value))) {
        hit.approximate = true;
        hit.score += near(title, value) ? 9 : title.split(/[^\p{L}\p{N}]+/u).some(word => near(word, value)) ? 7 : 5;
      } else hits.delete(key);
    }
  }
  const positive = terms.filter(term => !term.exclude);
  if (hits.size > 1 && positive.length > 1) {
    const phrase = positive.map(term => term.value).join(' ');
    for await (const card of query(nb, { ...filters, body: phrase })) {
      const hit = hits.get(card.path);
      if (hit) hit.score += 8;
    }
  }
  return [...hits.values()].sort((a, b) => Number(a.approximate) - Number(b.approximate) ||
    b.score - a.score || a.card.path.localeCompare(b.card.path));
}

function passages(text, terms, inFile = false) {
  const lines = text.split(/\r?\n/);
  const matches = [];
  const wanted = terms.filter(term => !term.exclude).map(term => term.value);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim().normalize('NFC');
    if (!line || (!inFile && line.startsWith('# '))) continue;
    const lower = fold(line);
    const offsets = wanted.map(word => lower.indexOf(word)).filter(index => index >= 0);
    if (!offsets.length) continue;
    const start = Math.max(0, Math.min(...offsets) - 45);
    const snippet = (start ? '…' : '') + clip(line.slice(start), 190);
    matches.push({ at: i, score: offsets.length + (/^#{2,6} /.test(line) ? 0.5 : 0), snippet });
  }
  matches.sort((a, b) => b.score - a.score || a.at - b.at);
  return { lines, matches };
}

async function readFrom(nb, lines, at) {
  const rows = [];
  let start = 0;
  for (const [i, line] of lines.entries()) {
    if (i === at) start = rows.length;
    const chars = Array.from(line.trim());
    for (let j = 0; j < chars.length; j += 140) {
      rows.push('L' + (i + 1) + (j ? ' … ' : ' · ') + chars.slice(j, j + 140).join(''));
    }
  }
  for (;;) {
    const page = rows.slice(start, start + 10);
    const actions = ['Back to passages'];
    if (start) actions.unshift('Earlier text');
    if (start + page.length < rows.length) actions.unshift('Later text');
    const pick = await nb.ui.prompt('Reading · ' + page[0].split(' ')[0], [...page, ...actions]);
    if (pick === null || pick < page.length) return;
    const action = actions[pick - page.length];
    if (action === 'Earlier text') start = Math.max(0, start - 10);
    else if (action === 'Later text') start += 10;
    else return;
  }
}

async function preview(nb, card, terms) {
  const text = await nb.vault.read(card.path);
  let { lines, matches } = passages(text, terms);
  if (!matches.length) matches = lines.map((snippet, at) => ({ at, snippet })).filter(item => clip(item.snippet.trim(), 280));
  let start = 0;
  for (;;) {
    const page = matches.slice(start, start + 46);
    const labels = page.map(item => 'L' + (item.at + 1) + ' · ' + clip(item.snippet.trim(), 280));
    labels.push('Back to results', 'Find in this card');
    if (start) labels.push('Previous passages');
    if (start + page.length < matches.length) labels.push('Next passages');
    const pick = await nb.ui.prompt(clip(card.path, 118), labels);
    if (pick === null || pick === page.length) return;
    if (pick === page.length + 1) {
      const phrase = await nb.ui.prompt('Find a word or phrase in this card');
      if (!phrase) continue;
      const found = passages(text, [{ value: fold(phrase) }], true).matches;
      if (!found.length) { await nb.ui.notice('No matching lines.'); continue; }
      matches = found;
      start = 0;
      continue;
    }
    if (pick >= page.length) { start += labels[pick] === 'Next passages' ? 46 : -46; continue; }
    const { at, snippet } = page[pick];
    const context = [];
    for (let i = Math.max(0, at - 2); i <= Math.min(lines.length - 1, at + 2); i++) {
      if (lines[i].trim()) context.push((i === at ? '› ' : '') + 'L' + (i + 1) + ' · ' + (i === at ? snippet : clip(lines[i].trim(), 280)));
    }
    const choice = await nb.ui.prompt('Context around line ' + (at + 1), [...context, 'Save full line with source link', 'Back to results', 'Read from here']);
    if (choice === null || choice === context.length + 1) return;
    if (choice === context.length + 2) await readFrom(nb, lines, at);
    if (choice === context.length) {
      await save(nb, [{ card, snippet: 'L' + (at + 1) + ' · ' + lines[at].trim() }]);
      return;
    }
  }
}

async function save(nb, page) {
  const escape = text => text.replace(/[\\\x60*_{}[\]<>!|~$#%]/g, '\\$&');
  const lines = ['# Search results', ''];
  for (const { card, snippet } of page) {
    const link = /[#|[\]{}\\\r\n<>]/.test(card.path) ? escape(card.path) : '[[/' + card.path + ']]';
    lines.push('- ' + link);
    if (snippet) lines.push('  > ' + escape(snippet));
  }
  const name = 'Search results ' + new Date().toISOString().replace(/[:.]/g, '-') + '.md';
  await nb.vault.create(name, lines.join('\n') + '\n');
  await nb.ui.notice('Created ' + name);
}

module.exports.onload = nb => nb.commands.add({
  id: 'search',
  name: 'Enhanced Search',
  async callback() {
    try {
      const history = [];
      for (;;) {
        const input = history.at(-1) ?? await nb.ui.prompt('Search · "exact phrase"  -exclude  #tag  folder:Research  kind:manuscript');
        if (!input) return;
        if (!history.length) history.push(input);
        const parsed = parse(input);
        const results = await search(nb, parsed);
        if (!results.length) {
          const options = ['New search', 'Done'];
          if (history.length > 1) options.unshift('Undo refinement');
          const choice = options[await nb.ui.prompt('No matches found', options)];
          if (choice === 'Undo refinement') { history.pop(); continue; }
          if (choice === 'New search') { history.length = 0; continue; }
          return;
        }
        let start = 0;
        for (;;) {
          const page = results.slice(start, start + 10);
          await Promise.all(page.map(async hit => {
            if (hit.snippet !== undefined) return;
            const { matches } = passages(await nb.vault.read(hit.card.path), parsed.terms);
            hit.snippet = matches.length ? 'L' + (matches[0].at + 1) + ' · ' + matches[0].snippet : '';
          }));
          const labels = page.map(({ card, approximate, snippet }) => (approximate ? '≈ ' : '') +
            clip(card.title, 55) + ' · ' + clip(card.path, 75) + (snippet ? ' — ' + clip(snippet, 145) : ''));
          const actions = ['Refine search', 'New search', 'Save this page as a linked card', 'Done'];
          if (history.length > 1) actions.unshift('Undo refinement');
          if (start) actions.unshift('Previous results');
          if (start + page.length < results.length) actions.unshift('Next results');
          const index = await nb.ui.prompt((start + 1) + '–' + (start + page.length) + ' of ' + results.length + ' · ' + input,
            [...labels, ...actions]);
          if (index === null) return;
          if (index < page.length) { await preview(nb, page[index].card, parsed.terms); continue; }
          const action = actions[index - page.length];
          if (action === 'New search') { history.length = 0; break; }
          if (action === 'Undo refinement') { history.pop(); break; }
          if (action === 'Refine search') {
            const extra = await nb.ui.prompt('Add terms, exclusions or filters');
            if (!extra?.trim()) continue;
            const next = input + ' ' + extra.trim();
            try { parse(next); } catch (error) { await nb.ui.notice(error.message); continue; }
            history.push(next);
            break;
          }
          if (action === 'Next results') start += 10;
          else if (action === 'Previous results') start -= 10;
          else if (action === 'Save this page as a linked card') return await save(nb, page);
          else return;
        }
      }
    } catch (error) { await nb.ui.notice(error.message); }
  },
});
