module.exports.onload = async nb => {
  async function choose(label, items, describe) {
    for (let offset = 0; offset < items.length; offset += 49) {
      const labels = items.slice(offset, offset + 49).map(describe);
      if (offset + labels.length < items.length) labels.push('More…');
      const index = await nb.ui.prompt(label, labels);
      if (index === null) return null;
      if (index < 49) return items[offset + index];
    }
  }

  await nb.commands.add({
    id: 'import',
    name: 'Import CSV as a table',
    async callback() {
      try {
        const rows = await nb.files.openCsv();
        if (!rows) return;
        const title = await nb.ui.prompt('New card title');
        if (!title) return;
        if (/[\\/:*?"<>|]/.test(title)) return nb.ui.notice('Choose a title without filename separators or special characters.');
        const escape = value => value.trim().replace(/\r\n?|\n/g, ' ').replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');
        const line = row => '| ' + row.map(escape).join(' | ') + ' |';
        const table = rows.map(line);
        table.splice(1, 0, '| ' + rows[0].map(() => '---').join(' | ') + ' |');
        const markdown = table.join('\n');
        await nb.tables.parse(markdown);
        const path = await nb.vault.create(title + '.md', '# ' + escape(title) + '\n\n' + markdown + '\n');
        await nb.ui.notice('Created ' + path);
      } catch (error) { await nb.ui.notice(error.message); }
    },
  });

  await nb.commands.add({
    id: 'export',
    name: 'Export a table to CSV',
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
        const blocks = await nb.tables.blocks(await nb.vault.read(card.path));
        if (!blocks.length) return nb.ui.notice('No tables on this card.');
        const block = await choose('Choose a table', blocks, item => item.split('\n')[0]);
        if (!block) return;
        const table = await nb.tables.parse(block);
        if (!table) return nb.ui.notice('The table needs a header and divider row.');
        const rows = [table.header, ...table.rows].map(row => row.map(cell => cell.replace(/\\([\\`*_{}[\]<>!|~$])/g, '$1')));
        if (await nb.files.saveCsv(rows)) await nb.ui.notice('Saved the CSV file.');
      } catch (error) { await nb.ui.notice(error.message); }
    },
  });
};
