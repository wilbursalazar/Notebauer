module.exports.onload = async nb => {
  await nb.commands.add({
    id: 'import',
    name: 'Import Word or OpenDocument',
    async callback() {
      try {
        const markdown = await nb.files.openDocument();
        if (markdown === null) return;
        if (!markdown.trim()) return nb.ui.notice('The document has no text to import.');
        const title = await nb.ui.prompt('New card filename without .md');
        if (!title) return;
        if (/[\\/:*?"<>|]/.test(title)) return nb.ui.notice('Choose a filename without separators or special characters.');
        const text = /^#\s/.test(markdown) ? markdown : '# ' + title + '\n\n' + markdown;
        const path = await nb.vault.create(title + '.md', text);
        await nb.ui.notice('Created ' + path);
      } catch (error) { await nb.ui.notice(error.message); }
    },
  });

  await nb.commands.add({
    id: 'export',
    name: 'Export card with Pandoc',
    async callback() {
      try {
        const query = await nb.ui.prompt('Find a card by title or path');
        if (!query) return;
        let card;
        for (let offset = 0; !card; offset += 49) {
          const { cards, hasMore } = await nb.vault.query({ match: query, limit: 49, offset });
          if (!cards.length) return nb.ui.notice('No matching cards.');
          const labels = cards.map(item => item.path);
          if (hasMore) labels.push('More…');
          const index = await nb.ui.prompt('Choose a card', labels);
          if (index === null) return;
          card = cards[index];
        }
        const format = await nb.ui.prompt('Export format', ['Word (.docx)', 'OpenDocument (.odt)']);
        if (format === null) return;
        const markdown = await nb.vault.read(card.path);
        if (await nb.files.saveDocument(markdown, format === 0 ? 'docx' : 'odt')) await nb.ui.notice('Saved the document.');
      } catch (error) { await nb.ui.notice(error.message); }
    },
  });
};
