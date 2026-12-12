module.exports.onload = nb => nb.commands.add({
  id: 'search',
  name: 'Find a book on Open Library',
  async callback() {
    const query = await nb.ui.prompt('Book title, author, or ISBN');
    if (!query) return;
    try {
      const response = await nb.network.get('https://openlibrary.org/search.json?limit=10&fields=key,title,author_name,first_publish_year&q=' + encodeURIComponent(query));
      if (response.status !== 200) return nb.ui.notice('Search failed (HTTP ' + response.status + ').');
      const books = JSON.parse(response.text).docs.filter(book =>
        /^\/works\/OL\d+W$/.test(book?.key) && typeof book.title === 'string' && book.title.trim()
      ).slice(0, 10);
      if (!books.length) return nb.ui.notice('No matching books found.');
      const clean = value => value.replace(/\s+/g, ' ').trim().slice(0, 180);
      const labels = books.map(book => [clean(book.title), book.author_name?.[0], book.first_publish_year].filter(Boolean).join(' — '));
      const index = await nb.ui.prompt('Choose a book to create a card', labels);
      if (index === null) return;
      const book = books[index];
      const escape = value => clean(value).replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');
      const lines = ['# ' + escape(book.title), ''];
      if (book.author_name?.length) lines.push('By ' + book.author_name.slice(0, 5).map(escape).join(', '), '');
      if (Number.isInteger(book.first_publish_year)) lines.push('First published in ' + book.first_publish_year, '');
      lines.push('[Open Library](https://openlibrary.org' + book.key + ')', '');
      const path = 'Open Library ' + book.key.split('/').pop() + '.md';
      await nb.vault.create(path, lines.join('\n'));
      await nb.ui.notice('Created ' + path);
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
