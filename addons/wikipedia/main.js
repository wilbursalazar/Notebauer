module.exports.onload = nb => nb.commands.add({
  id: 'search',
  name: 'Search Wikipedia',
  async callback() {
    const query = await nb.ui.prompt('Search English Wikipedia');
    if (!query) return;
    try {
      const api = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2';
      const url = api + '&generator=search&gsrnamespace=0&gsrlimit=10&gsrsearch=';
      const response = await nb.network.get(url + encodeURIComponent(query));
      if (response.status !== 200) return nb.ui.notice('Search failed (HTTP ' + response.status + ').');
      const data = JSON.parse(response.text);
      if (data.error) return nb.ui.notice('Wikipedia could not complete this search.');
      const articles = (data.query?.pages ?? []).filter(page =>
        Number.isSafeInteger(page?.pageid) && page.pageid > 0 && typeof page.title === 'string' && page.title.trim()
      ).sort((a, b) => a.index - b.index).slice(0, 10);
      if (!articles.length) return nb.ui.notice('No matching articles found.');
      const index = await nb.ui.prompt('Choose a full article to import', articles.map(page => page.title));
      if (index === null) return;
      const { pageid } = articles[index];
      const article = await nb.network.get(api + '&prop=extracts&explaintext=1&exsectionformat=wiki&pageids=' + pageid);
      if (article.status !== 200) return nb.ui.notice('Article request failed (HTTP ' + article.status + ').');
      const result = JSON.parse(article.text);
      const page = result.query?.pages?.[0];
      if (result.error || result.continue || !result.batchcomplete || page?.pageid !== pageid ||
          typeof page.title !== 'string' || typeof page.extract !== 'string' || !page.extract.trim()) {
        return nb.ui.notice('Wikipedia did not return a complete article. No card was created.');
      }
      const escape = value => value.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]<>!|~$#]/g, '\\$&')
        .replace(/^%% *back *%%$/i, '\\$&')
        .replace(/^([-+]) /, '\\$1 ').replace(/^(\d+)([.)]) /, '$1\\$2 ');
      const lines = ['# ' + escape(page.title), '',
        'From [Wikipedia contributors](https://en.wikipedia.org/?curid=' + pageid + '), ' +
        '[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Converted to plain text.', ''];
      for (const paragraph of page.extract.split(/\r?\n/)) {
        const text = paragraph.trim();
        if (!text) continue;
        const heading = /^(={2,6}) (.+) \1$/.exec(text);
        lines.push(heading ? '#'.repeat(heading[1].length) + ' ' + escape(heading[2]) : escape(text), '');
      }
      const path = 'Wikipedia ' + pageid + ' - Full article.md';
      await nb.vault.create(path, lines.join('\n'));
      await nb.ui.notice('Created ' + path);
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
