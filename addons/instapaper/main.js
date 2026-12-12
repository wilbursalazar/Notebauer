const clean = value => String(value).replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]<>!|~$]/g, '\\$&');

async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function syncCard(nb, item) {
  if (!Number.isSafeInteger(item.id) || item.id < 1) throw Error('Invalid Instapaper bookmark ID.');
  const path = 'Instapaper ' + item.id + '.md';
  const lines = ['# ' + clean(item.title || 'Untitled bookmark'), ''];
  if (item.author) lines.push('By ' + clean(item.author), '');
  if (item.description) lines.push(clean(item.description).replace(/^%% *back *%%$/i, '\\$&'), '');
  if (item.url && /^https?:\/\/[^\s<>\\]+$/i.test(item.url)) {
    const url = item.url.replaceAll('{', '%7B').replaceAll('}', '%7D');
    lines.push('[Open article](<' + url + '>)', '');
  }
  if (item.tags?.length) lines.push('Tags — ' + item.tags.map(tag => clean(tag.name)).join(', '), '');
  lines.push((item.archived ? 'Archived' : 'Saved') + (item.liked ? ' · Liked' : ''), '');
  const body = lines.join('\n');
  const text = body + '\n<!-- instapaper:' + item.id + ':' + await digest(body) + ' -->\n';
  let previous;
  try { previous = await nb.vault.read(path); }
  catch {
    // Creation is exclusive, so an unreadable or concurrently created card is never overwritten.
    await nb.vault.create(path, text);
    return 'created';
  }
  if (previous === text) return 'unchanged';
  const marker = /\n<!-- instapaper:(\d+):([a-f0-9]{64}) -->\n$/.exec(previous);
  if (!marker || Number(marker[1]) !== item.id || await digest(previous.slice(0, marker.index)) !== marker[2]) return 'edited';
  await nb.vault.replace(path, previous, text);
  return 'updated';
}

module.exports.onload = async nb => {
  let running = false;
  await nb.commands.add({
    id: 'sync',
    name: 'Sync Instapaper bookmarks',
    async callback() {
      if (running) return nb.ui.notice('A sync is already running.');
      running = true;
      try {
        const state = await nb.data.load();
        const choice = await nb.ui.prompt('Create or refresh cards for Instapaper bookmarks?', state?.since
          ? ['Changes since last sync', 'All bookmarks'] : ['All bookmarks']);
        if (choice === null) return;
        const since = choice === 0 && state?.since ? state.since : 1;
        const started = Math.floor(Date.now() / 1000) - 1;
        const counts = { created: 0, updated: 0, unchanged: 0, edited: 0 };
        let offset = 0;
        while (true) {
          const response = await nb.network.get('https://www.instapaper.com/api/2/bookmarks?since=' + since + '&limit=25&offset=' + offset);
          if ([401, 403].includes(response.status)) return nb.ui.notice('Check your Instapaper token in Settings → Add-ons.');
          if (response.status !== 200) return nb.ui.notice('Sync interrupted (HTTP ' + response.status + '). Run sync again to retry.');
          const { bookmarks, deleted_ids = [], total } = JSON.parse(response.text);
          const received = bookmarks.length + deleted_ids.length;
          if (!Array.isArray(bookmarks) || !Array.isArray(deleted_ids) || !Number.isInteger(total) || received > 25 ||
              (!received && offset < total)) throw Error('Invalid Instapaper page.');
          for (const item of bookmarks) counts[await syncCard(nb, item)]++;
          offset += received;
          if (offset >= total) break;
        }
        await nb.data.save({ since: started });
        await nb.ui.notice(counts.created + ' created, ' + counts.updated + ' updated, ' + counts.edited + ' edited locally and skipped.');
      } catch (error) { await nb.ui.notice('Sync stopped. ' + error.message); }
      finally { running = false; }
    },
  });
};
