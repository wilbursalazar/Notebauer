module.exports.onload = nb => nb.commands.add({
  id: 'import',
  name: 'Create a reading list from Zotero CSV',
  async callback() {
    try {
      const rows = await nb.files.openCsv();
      if (!rows) return;
      const [header, ...items] = rows;
      const fields = header.map(value => value.trim().toLowerCase());
      if (!['key', 'item type', 'title'].every(name => fields.includes(name))) {
        return nb.ui.notice('Choose a Zotero CSV export with Key, Item Type and Title columns.');
      }
      const seen = new Set();
      const books = [];
      for (const row of items) {
        const get = field => (row[fields.indexOf(field)] || '').trim().replace(/\s+/g, ' ');
        const key = get('key');
        if (!key || seen.has(key) || !get('title')) continue;
        seen.add(key);
        books.push({ title: get('title'), author: get('author') || get('editor'), year: get('publication year'),
          source: get('publication title') || get('publisher'), doi: get('doi'), abstract: get('abstract note') });
      }
      if (!books.length) return nb.ui.notice('No titled references with item keys found.');
      const skipped = items.length - books.length;
      const mode = await nb.ui.prompt(books.length + ' references · ' + skipped + ' duplicate or incomplete rows skipped',
        ['Reading checklist', 'Checklist with available abstracts']);
      if (mode === null) return;
      const title = (await nb.ui.prompt('Name this reading list'))?.trim();
      if (!title) return;
      if (/[\\/:*?"<>|\x00-\x1f]/.test(title)) return nb.ui.notice('Use a list name without filename separators or special characters.');
      const escape = text => text.replace(/[\\`*_{}[\]<>!|~$#]/g, '\\$&');
      const lines = ['# ' + escape(title), ''];
      for (const book of books) {
        const info = [book.author, book.year, book.source].filter(Boolean).map(escape);
        if (/^10\.\d{4,9}\/\S+$/i.test(book.doi)) {
          const doi = encodeURIComponent(book.doi).replace(/%2F/g, '/').replace(/\(/g, '%28').replace(/\)/g, '%29');
          info.push('[DOI](https://doi.org/' + doi + ')');
        }
        lines.push('- [ ] ' + escape(book.title) + (info.length ? ' — ' + info.join(' · ') : ''));
        if (mode === 1 && book.abstract) lines.push('  > ' + escape(book.abstract));
      }
      const path = await nb.vault.create('Reading list - ' + title + '.md', lines.join('\n') + '\n');
      await nb.ui.notice('Created ' + path);
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
