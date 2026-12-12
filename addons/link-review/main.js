const fold = text => text.toLowerCase().normalize('NFC');
const stem = path => fold(path.replace(/\.md$/, ''));

// Match Notebauer's wiki links while retaining line numbers for repair.
function* links(text) {
  const header = /^(?:\uFEFF)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)?.[0] || '';
  let number = header.split('\n').length;
  let fence = '';
  for (const line of text.slice(header.length).split(/\r?\n/)) {
    const at = number++;
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      continue;
    }
    if (fence || /^(    |\t)/.test(line) || !line.includes('[[')) continue;
    const tokens = [...line.matchAll(/\\.|\x60+|(!?)\[\[([^\]\n]+)\]\]/g)];
    const closes = new Map();
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (token[0].startsWith('\x60')) {
        token.end = closes.get(token[0]);
        closes.set(token[0], i);
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.end !== undefined) { i = token.end; continue; }
      if (!token[2] || token[1]) continue;
      const raw = token[2].split(/[|#]/)[0].trim();
      const target = fold(raw).replace(/^\/+/, '').replace(/\.md$/, '');
      if (target) yield { raw, target, at };
    }
  }
}

function add(index, key, path) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(path);
}

function resolve(source, { raw, target }, paths, names) {
  if (!raw.startsWith('/') && !target.includes('/')) return names.get(target);
  if (paths.has(target) || raw.startsWith('/') || !/^\.\.?\//.test(target)) return paths.get(target);
  const parts = stem(source).split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (!part) return;
    if (part === '..') { if (!parts.length) return; parts.pop(); }
    else if (part !== '.') parts.push(part);
  }
  return paths.get(parts.join('/'));
}

async function* indexed(nb, body) {
  for (let offset = 0; ; offset += 100) {
    const page = await nb.vault.query({ body, limit: 100, offset });
    for (const card of page.cards) yield card.path;
    if (!page.hasMore) return;
  }
}

async function review(nb) {
  const paths = new Map(), names = new Map(), unlinked = new Set();
  for await (const path of indexed(nb, '')) {
    const key = stem(path);
    add(paths, key, path);
    add(names, key.split('/').pop(), path);
    unlinked.add(path);
  }
  if (!unlinked.size) return nb.ui.notice('No indexed cards to review.');
  const missing = [], ambiguous = [];
  for await (const source of indexed(nb, '[[')) {
    for (const link of links(await nb.vault.read(source))) {
      const matches = resolve(source, link, paths, names);
      if (!matches) missing.push(['Missing', source, String(link.at), link.raw, '']);
      else if (matches.length > 1) ambiguous.push(['Ambiguous', source, String(link.at), link.raw, matches.join(' · ')]);
      else if (matches[0] !== source) unlinked.delete(matches[0]);
    }
  }
  const groups = [missing, ambiguous, [...unlinked].sort().map(path => ['No incoming links', path, '', '', ''])];
  const summary = missing.length + ' missing · ' + ambiguous.length + ' ambiguous · ' + unlinked.size + ' without incoming links';
  if (!groups.some(rows => rows.length)) return nb.ui.notice('All wiki links resolve and every card has an incoming link.');
  for (;;) {
    const actions = ['Missing destinations', 'Ambiguous names', 'No incoming links'];
    const options = actions.map((name, i) => name + ' (' + groups[i].length + ')');
    const selected = await nb.ui.prompt(summary, [...options, 'Save full CSV report', 'Done']);
    if (selected === null || selected === 4) return;
    if (selected === 3) {
      if (await nb.files.saveCsv([['Issue', 'Card', 'Line', 'Destination', 'Candidates'], ...groups.flat()])) {
        await nb.ui.notice('Saved the link report.');
      }
      return;
    }
    const rows = groups[selected];
    if (!rows.length) { await nb.ui.notice('No results in this category.'); continue; }
    let start = 0;
    for (;;) {
      const page = rows.slice(start, start + 47);
      const labels = page.map(([, path, line, target]) => line ? path + ':' + line + ' → ' + target : path);
      const options = [...labels, 'Back to summary'];
      if (start) options.push('Previous page');
      if (start + page.length < rows.length) options.push('Next page');
      const index = await nb.ui.prompt(actions[selected] + ' · ' + (start + 1) + '–' + (start + page.length), options);
      if (index === null || index === labels.length) break;
      if (index < page.length) {
        const candidates = page[index][4];
        await nb.ui.notice(candidates ? 'Possible matches — ' + candidates : labels[index]);
      } else start += options[index] === 'Next page' ? 47 : -47;
    }
  }
}

module.exports.onload = nb => nb.commands.add({
  id: 'review',
  name: 'Review wiki links across the vault',
  async callback() {
    try { await review(nb); }
    catch (error) { await nb.ui.notice(error.message); }
  },
});
