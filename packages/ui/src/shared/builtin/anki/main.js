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

function decode(text) {
  return text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:div|p)>\s*/gi, '\n').replace(/<(?:div|p)(?:\s[^>]*)?>/gi, '')
    .replace(/<\/?(?:b|strong)(?:\s[^>]*)?>/gi, '**').replace(/<\/?(?:i|em)(?:\s[^>]*)?>/gi, '*').replace(/&(?:lt|gt|amp|quot|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, entity => {
    if (entity[1] !== '#') return ({ lt: '<', gt: '>', amp: '&', quot: '"', nbsp: ' ' })[entity.slice(1, -1).toLowerCase()];
    const n = Number(entity.slice(2, -1).replace(/^x/i, '0x'));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entity;
  }).trim();
}

function ankiColumns(rows) {
  const columns = new Map();
  let html = false, start = 0;
  while (start < rows.length) {
    const [key, ...padding] = rows[start];
    if (!key.startsWith('#') || padding.some(Boolean)) break;
    if (/^#columns:/i.test(key)) { start++; continue; }
    const match = /^#(guid|notetype|deck|tags) column:(\d+)$/.exec(key);
    if (match) {
      const index = Number(match[2]) - 1;
      if (index < 0 || index >= rows[0].length || columns.has(match[1]) || [...columns.values()].includes(index)) {
        throw Error('Invalid Anki column markers. Check the CSV export.');
      }
      columns.set(match[1], index);
    } else if (key === '#html:true') html = true;
    else if (key !== '#html:false' && !key.startsWith('#separator:')) break;
    start++;
  }
  const fields = rows[0].map((_, i) => i).filter(i => ![...columns.values()].includes(i));
  if (fields.length < 2) throw Error('The export needs front and back fields.');
  return { start, fields, html, columns };
}

async function importCollection(nb, rows) {
  const { start, fields, html, columns } = ankiColumns(rows);
  const extra = fields.slice(2);
  if (extra.length && rows.slice(start).some(row => extra.some(i => row[i].trim()))) {
    return nb.ui.notice('Import stopped. This export contains extra fields. Export just front and back, or use a CSV with headers to choose columns.');
  }
  let fallbackType, fallbackDeck;
  if (!columns.has('notetype')) {
    const choice = await nb.ui.prompt('Choose the Anki note type', Object.values(types));
    if (choice === null) return;
    fallbackType = Object.keys(types)[choice];
  }
  if (!columns.has('deck')) {
    fallbackDeck = await pickDeck(nb);
    if (!fallbackDeck) return;
  }
  const cards = [];
  for (const row of rows.slice(start)) {
    const deck = fallbackDeck ?? row[columns.get('deck')].trim().replaceAll('::', '/');
    const type = fallbackType ?? Object.keys(types).find(key => types[key] === row[columns.get('notetype')]);
    const read = html ? decode : text => text.trim();
    cards.push({
      deck, type, front: read(row[fields[0]]), back: read(row[fields[1]]),
      tags: row[columns.get('tags')] || '', guid: row[columns.get('guid')] || '',
    });
  }
  await saveNotes(nb, cards);
}

async function importCards(nb) {
  const rows = await nb.files.openCsv();
  if (!rows) return;
  if (!rows.length || rows[0].length < 2) return nb.ui.notice('Choose a CSV or an Anki text export with at least two fields.');
  if (/^#separator:/i.test(rows[0][0]) && rows[0].slice(1).every(cell => !cell)) return importCollection(nb, rows);
  const mode = await nb.ui.prompt('Map CSV columns', ['Front, back, optional tags (no header)', 'Choose columns by header']);
  if (mode === null) return;
  await mapColumns(nb, rows, mode === 1, false);
}

async function mapColumns(nb, rows, hasHeader, fromText) {
  let front = 0, back = 1, tags = 2;
  if (hasHeader) {
    const labels = rows.shift().map((name, i) => (i + 1) + ' · ' + name);
    front = await choose(nb, fromText ? 'Question column' : 'Front or cloze text', labels);
    if (front === null) return;
    back = await choose(nb, fromText ? 'Answer column' : 'Back or cloze extra', labels);
    if (back === null) return;
    const selected = await choose(nb, 'Anki tags', ['No tags', ...labels]);
    if (selected === null) return;
    tags = selected - 1;
    if (front === back || tags === front || tags === back) return nb.ui.notice('Choose a different column for each field.');
  } else if (rows[0].length > 3) return nb.ui.notice('Use a header to map more than three columns.');
  await createNotes(nb, rows, front, back, tags, fromText);
}

async function sourceText(nb, body, description) {
  const match = await nb.ui.prompt('Find a note with ' + description + ' by title or path');
  if (!match) return;
  const paths = [];
  for (let offset = 0; ; offset += 100) {
    const page = await nb.vault.query({ match, body, offset, limit: 100 });
    paths.push(...page.cards.map(card => card.path));
    if (!page.hasMore) break;
  }
  if (!paths.length) return nb.ui.notice('No matching notes with ' + description + '.');
  const index = await choose(nb, 'Choose a source note', paths);
  if (index !== null) return nb.vault.read(paths[index]);
}

async function fromTable(nb) {
  const text = await sourceText(nb, '|', 'a table');
  if (!text) return;
  const blocks = await nb.tables.blocks(text);
  if (!blocks.length) return nb.ui.notice('No Markdown tables found in this note.');
  const selected = blocks.length === 1 ? 0 : await choose(nb, 'Choose a table',
    blocks.map((block, i) => (i + 1) + ' · ' + block.split('\n')[0]));
  if (selected === null) return;
  const table = await nb.tables.parse(blocks[selected]);
  if (!table) return nb.ui.notice('A row in this table has more cells than the header. Fix that row, then try again.');
  if (!table?.rows.length || table.header.length < 2) return nb.ui.notice('Choose a table with two or more columns and at least one row.');
  const rows = [table.header, ...table.rows].map(row => row.map(cell => cell.replace(/\\\|/g, '|')));
  await mapColumns(nb, rows, true, true);
}

async function sourceLines(nb, blanks) {
  const source = blanks ? await sourceText(nb, '{{hide:', '{{hide:answer}} markers')
    : await sourceText(nb, 'Q:', 'Q: and A: lines');
  if (!source) return;
  const text = source.replace(headerPattern, '');
  const lines = [];
  let fence = '';
  for (const line of text.split(/\r?\n/)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker && !fence) fence = marker[1];
    else if (marker && fence && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
    lines.push(marker || fence ? null : line);
  }
  return lines;
}

async function fromNote(nb) {
  const lines = await sourceLines(nb, false);
  if (!lines) return;
  const rows = [];
  let question = '';
  for (const line of lines) {
    if (line === null) { question = ''; continue; }
    if (!line.trim()) continue;
    if (question && /^A:\s+\S/.test(line)) rows.push([question, line.slice(2).trim()]);
    question = /^Q:\s+\S/.test(line) ? line.slice(2).trim() : '';
  }
  if (!rows.length) return nb.ui.notice('Use Q: question followed by A: answer on its own line.');
  await createNotes(nb, rows, 0, 1, -1, true);
}

async function fromBlanks(nb) {
  const lines = await sourceLines(nb, true);
  if (!lines) return;
  const fronts = [];
  let multiple = false;
  for (const line of lines) {
    if (!line || /^(?: {4}|\t)|\x60|\\\{\{|\{\{c\d+::/.test(line)) continue;
    let count = 0;
    const front = line.trim().replace(/\{\{hide:([^{}]*)\}\}/g, (match, answer) => {
      const parts = answer.split('|').map(part => part.trim());
      if (parts.length > 2 || parts.some(part => !part || part.includes('::'))) return match;
      return '{{c' + ++count + '::' + parts.join('::') + '}}';
    });
    if (!count || front.includes('{{hide:')) continue;
    if (count > 1) multiple = true;
    fronts.push(front);
  }
  if (!fronts.length) return nb.ui.notice('Mark answers like {{hide:Paris}} or {{hide:Paris|city}} on a line of text.');
  const mode = multiple ? await nb.ui.prompt('How should multiple answers on one line be tested?',
    ['One at a time', 'Hide together']) : 0;
  if (mode === null) return;
  const deck = await pickDeck(nb);
  if (!deck) return;
  await saveNotes(nb, fronts.map(front => ({
    deck, type: 'cloze', front: mode ? front.replace(/\{\{c\d+::/g, '{{c1::') : front, back: '', tags: '',
  })));
}

async function pickDeck(nb) {
  const deck = (await nb.ui.prompt('Destination deck (use / for subdecks)'))?.split('/').map(part => part.trim()).filter(Boolean).join('/');
  if (!deck) return;
  if (/["\\\x00-\x1f]/.test(deck)) return nb.ui.notice('Use a deck name without double quotes, backslashes or control characters.');
  return deck;
}

async function createNotes(nb, rows, front, back, tags, fromText) {
  const typeIndex = await nb.ui.prompt('Choose the Anki note type', Object.values(types).slice(0, fromText ? 3 : 4));
  if (typeIndex === null) return;
  const type = Object.keys(types)[typeIndex];
  const deck = await pickDeck(nb);
  if (!deck) return;
  const read = fromText ? text => text : decode;
  await saveNotes(nb, rows.map(row => ({
    deck, type, front: read(row[front]), back: read(row[back]), tags: row[tags] || '',
  })));
}

async function saveNotes(nb, cards) {
  const existing = await collect(nb);
  const known = new Set(existing.map(identity));
  const untracked = new Set(existing.filter(card => !card.guid).map(identity));
  const ids = new Set(existing.map(card => card.guid).filter(Boolean));
  const decks = new Set();
  const pending = [];
  let invalid = 0, duplicates = 0;
  for (const card of cards) {
    const { deck, type } = card;
    if (!type || !deck || /["\\\x00-\x1f]/.test(deck)) { invalid++; continue; }
    const guid = card.guid && encodeURIComponent(card.guid);
    const cloze = /\{\{c0*[1-9]\d*::[\s\S]*?\}\}/.test(card.front);
    const rawTags = card.tags.trim().replace(/\s+/g, ' ');
    if (!complete(card) || cloze !== (type === 'cloze') || /["\\]/.test(rawTags) ||
        [card.front, card.back].some(value => /^[ \t]*%%[ \t]*back[ \t]*%%[ \t]*$/im.test(value) ||
          /\[sound:|<img\b/i.test(value)) || /\{\{c\d+::/.test(card.back)) { invalid++; continue; }
    const key = identity(card);
    if (guid ? ids.has(guid) || untracked.has(key) : known.has(key)) { duplicates++; continue; }
    known.add(key);
    if (guid) ids.add(guid);
    else untracked.add(key);
    decks.add(deck);
    const meta = ['---', 'deck: "' + deck + '"', 'flashcard: ' + type];
    if (guid) meta.push('anki_guid: "' + guid + '"');
    if (rawTags) meta.push('anki_tags: "' + rawTags + '"');
    const text = meta.join('\n') + '\n---\n' + card.front + (card.back ? '\n\n%% back %%\n\n' + card.back : '') + '\n';
    const name = card.front.replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, '$1')
      .replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim() || 'Note';
    pending.push({ name, text });
  }
  const summary = pending.length + ' new · ' + duplicates + ' duplicate · ' + invalid + ' unsupported';
  if (!pending.length) return nb.ui.notice(summary);
  const destination = decks.size === 1 ? [...decks][0] : decks.size + ' decks';
  if (await nb.ui.prompt(summary, ['Import into ' + destination, 'Cancel']) !== 0) return;
  let saved = 0;
  try {
    for (const { name, text } of pending) {
      await nb.vault.create('Anki ' + name + ' - ' + crypto.randomUUID().slice(0, 12) + '.md', text);
      saved++;
    }
    await nb.ui.notice('Imported ' + count(saved, 'note') + ' into ' + destination + '.');
  } catch (error) {
    await nb.ui.notice('Stopped after ' + saved + ' of ' + pending.length + '. ' + error.message);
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
    ['import', 'Import Anki notes (Notes in Plain Text or CSV)', importCards],
    ['export', 'Export flashcards to Anki CSV', exportCards],
    ['from-note', 'Make flashcards from Q: and A: lines', fromNote],
    ['highlights', 'Make cloze cards from {{hide:answer}}', fromBlanks],
    ['table', 'Make flashcards from a table', fromTable],
    ['audit', 'Check decks for duplicates and incomplete cards', audit],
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
