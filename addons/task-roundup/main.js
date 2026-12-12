function localDay(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function deadline(text) {
  const dates = [...text.matchAll(/(?:📅\uFE0F?|\[due::|(?:^|\s)due:)\s*([^\s\]]*)/gi)];
  if (!dates.length) return null;
  const value = dates[0][1];
  if (dates.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : '';
}

function agenda(tasks, today) {
  const groups = ['Overdue', 'Due today', 'Upcoming', 'Check dates', 'No due date'].map(title => ({ title, items: [] }));
  for (const task of tasks) {
    const day = deadline(task.text);
    const group = day === null ? 4 : !day ? 3 : day < today ? 0 : day === today ? 1 : 2;
    groups[group].items.push({ ...task, day });
  }
  const lines = [];
  for (const { title, items } of groups) {
    if (!items.length) continue;
    lines.push('## ' + title + ' (' + items.length + ')', '');
    items.sort((a, b) => (a.day || '').localeCompare(b.day || ''));
    for (const item of items) lines.push('- ' + item.display + ' — ' + item.source);
    lines.push('');
  }
  return lines;
}

module.exports.onload = nb => nb.commands.add({
  id: 'collect',
  name: 'Collect open tasks',
  async callback() {
    try {
      const paths = new Set();
      for (let offset = 0; ; offset += 100) {
        const page = await nb.vault.query({ body: '[ ]', limit: 100, offset });
        for (const card of page.cards) paths.add(card.path);
        if (!page.hasMore) break;
      }
      if (!paths.size) return nb.ui.notice('No open checkboxes found.');
      const view = await nb.ui.prompt('Group open tasks from ' + paths.size + ' candidate cards', ['By source', 'By due date', 'Cancel']);
      if (view !== 0 && view !== 1) return;
      const now = new Date();
      const name = (view ? 'Task agenda ' : 'Task roundup ') + now.toISOString().replace(/[:.]/g, '-');
      const lines = ['# ' + (view ? 'Task agenda for ' + localDay(now) : name), '', 'Open tasks at capture time. Check them off in the source cards.', ''];
      const escape = value => value.replace(/[\\*_\x60{}[\]<>!|~$#]/g, '\\$&');
      let count = 0;
      const dated = [];
      for (const path of [...paths].sort()) {
        const source = /[#|[\]{}\\\r\n<>]/.test(path) ? escape(path) : '[[/' + path + ']]';
        let fence = '', first = true;
        for (const line of (await nb.vault.read(path)).split(/\r?\n/)) {
          const marker = /^\s*(\x60{3,}|~{3,})(.*)$/.exec(line);
          if (marker && !fence) fence = marker[1];
          else if (marker && fence && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
          if (marker || fence) continue;
          const task = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]\s+(\S.*)$/.exec(line);
          if (!task) continue;
          const display = escape(task[1]);
          if (view === 1) dated.push({ text: task[1], display, source });
          else {
            if (first) lines.push('## ' + source, '');
            first = false;
            lines.push('- ' + display);
          }
          count++;
        }
        if (!first) lines.push('');
      }
      if (!count) return nb.ui.notice('No open tasks found.');
      if (view === 1) lines.push(...agenda(dated, localDay(now)));
      await nb.vault.create(name + '.md', lines.join('\n'));
      await nb.ui.notice('Collected ' + count + ' tasks in ' + name + '.md');
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
