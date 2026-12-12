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
    id: 'import-notion',
    name: 'Import a Notion page',
    async callback() {
      try {
        const input = await nb.ui.prompt('Notion page link or page ID');
        if (!input) return;
        const link = /^https:\/\/(?:[a-z0-9-]+\.)*notion\.(?:so|site|com)\/([^?#]+)(?:[?#].*)?$/i.exec(input);
        const candidate = link ? link[1].replace(/\/$/, '').split('/').pop() : input;
        const id = /(?:^|-)([a-f0-9]{8})-?([a-f0-9]{4})-?([a-f0-9]{4})-?([a-f0-9]{4})-?([a-f0-9]{12})$/i.exec(candidate);
        if (!id || (!link && id.index !== 0)) return nb.ui.notice('Enter a Notion page link or its full ID.');
        const pageId = id.slice(1).join('-').toLowerCase();
        const url = 'https://api.notion.com/v1/pages/' + pageId + '/markdown';
        const response = await nb.network.get(url);
        if ([401, 403, 404].includes(response.status)) return nb.ui.notice('Check the Notion token and share this page with its connection.');
        if (response.status !== 200) return nb.ui.notice('Notion import failed (HTTP ' + response.status + ').');
        const page = JSON.parse(response.text);
        if (page.object !== 'page_markdown' || page.id !== pageId || typeof page.markdown !== 'string' ||
            page.truncated !== false || page.unknown_block_ids?.length || /<unknown\b/i.test(page.markdown)) {
          return nb.ui.notice('Notion returned incomplete content. Check page access or import a smaller page.');
        }
        const title = await nb.ui.prompt('Title for the new card');
        if (!title) return;
        const source = 'https://www.notion.so/' + pageId.replaceAll('-', '');
        const heading = title.replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');
        const path = await nb.vault.create('Notion ' + pageId + '.md',
          '# ' + heading + '\n\n' + page.markdown.trim() + '\n\n[Open in Notion](' + source + ')\n');
        await nb.ui.notice('Created ' + path);
      } catch (error) { await nb.ui.notice(error.message); }
    },
  });

  for (const excel of [false, true]) {
    await nb.commands.add({
      id: excel ? 'import-excel' : 'import',
      name: excel ? 'Import Excel worksheet' : 'Import CSV as a table',
      async callback() {
        try {
          let rows;
          if (excel) {
            const sheets = await nb.files.openXlsx();
            if (!sheets) return;
            const sheet = sheets.length === 1 ? sheets[0] : await choose('Choose a worksheet', sheets, item => item.name);
            rows = sheet?.rows;
          } else rows = await nb.files.openCsv();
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
      id: excel ? 'export-excel' : 'export',
      name: excel ? 'Export a table to Excel' : 'Export a table to CSV',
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
          const saved = excel ? await nb.files.saveXlsx(rows) : await nb.files.saveCsv(rows);
          if (saved) await nb.ui.notice(excel ? 'Saved the Excel workbook.' : 'Saved the CSV file.');
        } catch (error) { await nb.ui.notice(error.message); }
      },
    });
  }
};
