module.exports.onload = nb => nb.commands.add({
  id: 'search',
  name: 'Search Wikipedia',
  async callback() {
    const query = await nb.ui.prompt('Search English Wikipedia');
    if (!query) return;
    try {
      const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2' +
        '&generator=search&gsrnamespace=0&gsrlimit=10&prop=extracts&exintro=1&explaintext=1&exchars=1200&exlimit=10&gsrsearch=';
      const response = await nb.network.get(url + encodeURIComponent(query));
      if (response.status !== 200) return nb.ui.notice('Search failed (HTTP ' + response.status + ').');
      const data = JSON.parse(response.text);
      if (data.error) return nb.ui.notice('Wikipedia could not complete this search.');
      const articles = (data.query?.pages ?? []).filter(page =>
        Number.isSafeInteger(page?.pageid) && page.pageid > 0 && typeof page.title === 'string' && page.title.trim()
      ).sort((a, b) => a.index - b.index).slice(0, 10);
      if (!articles.length) return nb.ui.notice('No matching articles found.');
      const index = await nb.ui.prompt('Choose an article to create a card', articles.map(page => page.title));
      if (index === null) return;
      const { pageid, title, extract } = articles[index];
      const escape = value => value.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');
      const lines = ['# ' + escape(title), ''];
      if (typeof extract === 'string' && extract.trim()) {
        lines.push('> ' + escape(extract), '',
          'Excerpt from [Wikipedia contributors](https://en.wikipedia.org/?curid=' + pageid + '), ' +
          '[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Formatting simplified.', '');
      } else {
        lines.push('[Read on Wikipedia](https://en.wikipedia.org/?curid=' + pageid + ')', '');
      }
      const path = 'Wikipedia ' + pageid + '.md';
      await nb.vault.create(path, lines.join('\n'));
      await nb.ui.notice('Created ' + path);
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
