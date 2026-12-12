const fold = text => text.toLowerCase().normalize('NFC');

function excerpts(text, themes, all) {
  const header = /^(?:\uFEFF)?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)?.[0] || '';
  let number = header.split('\n').length, fence = '';
  const cells = themes.map(() => []);
  const passages = [];
  for (const line of text.slice(header.length).split(/\r?\n/)) {
    const at = number++;
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker && !fence) fence = marker[1];
    else if (marker && fence && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
    if (marker || fence || /^(?: {4}|\t| {0,3}#{1,6}\s)/.test(line)) continue;
    const plain = line.normalize('NFC').trim().replace(/^>\s*/, '');
    const lower = fold(plain);
    if (all) {
      const matches = themes.filter(theme => lower.includes(theme));
      if (matches.length) passages.push([String(at), matches.join(', '), line]);
      continue;
    }
    for (let i = 0; i < themes.length; i++) {
      if (cells[i].length >= 2) continue;
      const pos = lower.indexOf(themes[i]);
      if (pos < 0) continue;
      const start = Math.max(0, pos - 65), end = pos + themes[i].length + 85;
      const snippet = (start ? '…' : '') + plain.slice(start, end) + (end < plain.length ? '…' : '');
      cells[i].push('L' + at + ' · ' + snippet);
    }
  }
  if (all) return passages;
  return cells.map(cell => cell.join(' / '));
}

module.exports.onload = nb => nb.commands.add({
  id: 'compare',
  name: 'Compare sources by theme',
  async callback() {
    try {
      const scope = await nb.ui.prompt('Choose sources', ['Research cards', 'Cards with a tag', 'Cards in a folder']);
      if (scope === null) return;
      const filters = {};
      if (scope === 0) filters.kind = 'research';
      else {
        const query = (await nb.ui.prompt(scope === 1 ? 'Tag to include' : 'Folder path inside the vault'))?.trim();
        if (!query) return;
        if (scope === 1) filters.tags = [query];
        else filters.folder = query;
      }
      const input = await nb.ui.prompt('Enter 2–6 words or phrases separated by commas');
      if (!input) return;
      const themes = [...new Set(input.split(',').map(term => fold(term.trim())).filter(Boolean))];
      if (themes.length < 2 || themes.length > 6) return nb.ui.notice('Choose 2–6 distinct themes.');
      const candidates = new Set();
      for (const body of themes) {
        for (let offset = 0; ; offset += 100) {
          const page = await nb.vault.query({ ...filters, body, limit: 100, offset });
          for (const card of page.cards) candidates.add(card.path);
          if (!page.hasMore) break;
        }
      }
      if (!candidates.size) return nb.ui.notice('No matching sources found.');
      const mode = await nb.ui.prompt('Check ' + candidates.size + ' candidate sources for passages?',
        ['Create a comparison card', 'Save comparison as CSV', 'Save every matching line as CSV']);
      if (mode === null) return;
      const rows = [];
      for (const path of [...candidates].sort()) {
        const cells = excerpts(await nb.vault.read(path), themes, mode === 2);
        if (mode === 2) {
          for (const passage of cells) rows.push([path, ...passage]);
        } else if (cells.some(Boolean)) rows.push([path, ...cells]);
      }
      if (!rows.length) return nb.ui.notice('No matching passages outside headings, metadata or code blocks.');
      const header = mode === 2 ? ['Source', 'Line', 'Themes', 'Passage'] : ['Source', ...themes];
      if (mode !== 0) {
        if (await nb.files.saveCsv([header, ...rows])) await nb.ui.notice('Saved ' + rows.length + (mode === 2 ? ' passages.' : ' sources.'));
        return;
      }
      const escape = value => value.replace(/[\\\x60*_{}[\]<>!|~$#%]/g, '\\$&');
      const table = row => '| ' + row.join(' | ') + ' |';
      const lines = ['# Evidence matrix · ' + themes.map(escape).join(' · '), '',
        'First two matching lines per theme. Check the original context before quoting.', '',
        table(header.map(escape)), table(header.map(() => '---'))];
      for (const [path, ...cells] of rows) {
        const source = /[#|[\]{}\\\r\n<>]/.test(path) ? escape(path) : '[[/' + path + ']]';
        lines.push(table([source, ...cells.map(escape)]));
      }
      const name = 'Evidence matrix ' + new Date().toISOString().replace(/[:.]/g, '-') + '.md';
      await nb.vault.create(name, lines.join('\n') + '\n');
      await nb.ui.notice('Created ' + name);
    } catch (error) { await nb.ui.notice(error.message); }
  },
});
