module.exports.onload = nb => nb.commands.add({
  id: 'import',
  name: 'Import Readwise highlights',
  async callback() {
    const escape = value => String(value).replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');
    let cursor;
    try {
      do {
        const url = 'https://readwise.io/api/v2/export/' + (cursor ? '?pageCursor=' + encodeURIComponent(cursor) : '');
        const response = await nb.network.get(url);
        if (response.status === 401 || response.status === 403) return nb.ui.notice('Check the Readwise token in Settings → Add-ons.');
        if (response.status !== 200) return nb.ui.notice('Readwise export failed (HTTP ' + response.status + ').');
        const data = JSON.parse(response.text);
        cursor = data.nextPageCursor;
        const books = data.results.filter(book => !book.is_deleted && Number.isSafeInteger(book.user_book_id) &&
          Array.isArray(book.highlights) && book.highlights.some(item => !item.is_deleted && item.text));
        for (let offset = 0; offset < books.length || (offset === 0 && cursor); offset += 49) {
          const page = books.slice(offset, offset + 49);
          const labels = page.map(book => [book.title || 'Untitled', book.author].filter(Boolean).join(' — '));
          if (offset + page.length < books.length || cursor) labels.push('More books…');
          const index = await nb.ui.prompt('Choose a book to import its highlights', labels);
          if (index === null) return;
          if (index === page.length) continue;
          const book = page[index];
          const lines = ['# ' + escape(book.title || 'Untitled'), ''];
          if (book.author) lines.push('By ' + escape(book.author), '');
          for (const item of book.highlights) {
            if (item.is_deleted || !item.text) continue;
            lines.push('> ' + escape(item.text), '');
            if (item.note) lines.push('Note — ' + escape(item.note), '');
          }
          const path = 'Readwise ' + book.user_book_id + '.md';
          await nb.vault.create(path, lines.join('\n'));
          return nb.ui.notice('Created ' + path);
        }
      } while (cursor);
      await nb.ui.notice('No highlights found.');
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
