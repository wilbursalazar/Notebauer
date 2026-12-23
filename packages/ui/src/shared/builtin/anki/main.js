const types = {
  basic: 'Basic',
  reverse: 'Basic (and reversed card)',
  typed: 'Basic (type in the answer)',
  cloze: 'Cloze',
};

const headerPattern = /^(?:\uFEFF)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

function parse(path, text) {
  const header = headerPattern.exec(text)?.[0] || '';
  const field = key => (header.split('\n').find(line => line.startsWith(key)) || '')
    .slice(key.length).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const body = text.slice(header.length);
  const split = /^[ \t]*%%[ \t]*back[ \t]*%%[ \t]*$/im.exec(body);
  const front = (split ? body.slice(0, split.index) : body).trim();
  const back = split ? body.slice(split.index + split[0].length).trim() : '';
  const cloze = /\{\{c0*[1-9]\d*::[\s\S]*?\}\}/.test(front);
  if (!split && !cloze) return;
  const declared = field('flashcard:').toLowerCase();
  const special = declared === 'reverse' || declared === 'typed';
  const type = split && special ? declared : cloze ? 'cloze' : 'basic';
  const deck = field('deck:') || path.split('/').slice(0, -1).join('/') || 'Default';
  return { path, deck, type, front, back, guid: field('anki_guid:'), tags: field('anki_tags:') };
}

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

function html(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br>').replace(/\[sound:/gi, '&#91;sound:')
    .replace(/^[=+@\-＝＋＠－#]/u, char => '&#' + char.codePointAt(0) + ';');
}


async function collect(nb) {
  const paths = new Map();
  for (const body of ['%%', '{{c']) {
    for (let offset = 0; ; offset += 100) {
      const page = await nb.vault.query({ body, offset, limit: 100 });
      for (const card of page.cards) if (card.kind !== 'manuscript') paths.set(card.path, card.tags);
      if (!page.hasMore) break;
    }
  }
  const cards = [];
  for (const [path, tags] of paths) {
    const card = parse(path, await nb.vault.read(path));
    if (card) {
      card.tags = [...new Set([...card.tags.split(/\s+/), ...tags].filter(Boolean))].join(' ');
      cards.push(card);
    }
  }
  return cards;
}

async function choose(nb, label, items) {
  for (let start = 0; start < items.length; start += 49) {
    const page = items.slice(start, start + 49);
    if (start + page.length < items.length) page.push('More…');
    const index = await nb.ui.prompt(label, page);
    if (index === null) return null;
    if (index < 49) return start + index;
  }
  return null;
}

const complete = card => card.front && (card.back || card.type === 'cloze');
const identity = card => JSON.stringify([card.deck, card.type, card.front.normalize('NFC')]);

async function exportCards(nb) {
  const cards = await collect(nb);
  const groups = new Map();
  let incomplete = 0;
  for (const card of cards) {
    if (!complete(card)) { incomplete++; continue; }
    const name = types[card.type] + ' · ' + card.deck;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(card);
  }
  if (!groups.size) return nb.ui.notice('No complete flashcards found.');
  const names = [...groups.keys()].sort();
  const selected = await choose(nb, 'Notes · Anki type · deck' + (incomplete ? ' (' + incomplete + ' incomplete skipped)' : ''),
    names.map(name => groups.get(name).length + ' · ' + name));
  if (selected === null) return;
  const group = groups.get(names[selected]);
  const repeated = group.length - new Set(group.map(identity)).size;
  const format = await nb.ui.prompt(repeated ? repeated + ' repeated fronts. Anki may merge them on import.' : 'Choose export fields',
    ['Front and back', 'Front, back and tags']);
  if (format === null) return;
  const rows = group.map(card => {
    const row = [html(card.front), html(card.back)];
    if (format === 1) row.push(card.tags);
    return row;
  });
  if (await nb.files.saveCsv(rows)) {
    await nb.ui.notice('Saved ' + count(rows.length, 'note') + '. In Anki, select Comma, enable HTML and use ' + types[group[0].type] + '.');
  }
}

async function audit(nb) {
  const cards = await collect(nb);
  if (!cards.length) return nb.ui.notice('No flashcards found.');
  const groups = new Map();
  const counts = new Map();
  const incomplete = [];
  for (const card of cards) {
    const key = identity(card);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
    const name = card.deck + ' · ' + types[card.type];
    counts.set(name, (counts.get(name) || 0) + 1);
    if (!complete(card)) incomplete.push(card);
  }
  const duplicates = [...groups.values()].filter(group => group.length > 1);
  const summary = count(cards.length, 'note') + ' · ' + count(duplicates.length, 'duplicate group') + ' · ' + incomplete.length + ' incomplete';
  if (await nb.ui.prompt(summary, ['Create linked deck report', 'Cancel']) !== 0) return;
  const escape = value => value.replace(/[\r\n]/g, ' ').replace(/[\\\x60*_{}[\]<>!|~$#%]/g, '\\$&');
  const link = card => '- ' + (/[#|[\]\\\r\n<>{}%]/.test(card.path) ? escape(card.path) : '[[/' + card.path + ']]');
  const lines = ['# Anki deck report', '', summary, '', '## Notes by deck and type', ''];
  for (const name of [...counts.keys()].sort()) lines.push('- ' + escape(name) + ' · ' + counts.get(name));
  if (incomplete.length) lines.push('', '## Incomplete', '', ...incomplete.map(link));
  for (const group of duplicates) {
    lines.push('', '## Repeated front in ' + escape(group[0].deck), '', ...group.map(link));
  }
  const path = await nb.vault.create('Anki report ' + new Date().toISOString().replace(/[:.]/g, '-') + '.md', lines.join('\n') + '\n');
  await nb.ui.notice('Created ' + path);
}

module.exports.onload = async nb => {
  let running = false;
  for (const [id, name, action] of [
    ['export', 'Export to Anki…', exportCards],
    ['audit', 'Check Decks for Duplicates…', audit],
  ]) {
    await nb.commands.add({ id, name, async callback() {
      if (running) return nb.ui.notice('Finish the current Anki command first.');
      running = true;
      try { await action(nb); }
      catch (error) { await nb.ui.notice(error.message); }
      finally { running = false; }
    } });
  }
};
