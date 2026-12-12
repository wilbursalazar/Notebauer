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
      if (await nb.ui.prompt('Check ' + paths.size + ' candidate cards for open tasks?', ['Create roundup', 'Cancel']) !== 0) return;
      const name = 'Task roundup ' + new Date().toISOString().replace(/[:.]/g, '-');
      const lines = ['# ' + name, '', 'Open tasks at capture time. Check them off in the source cards.', ''];
      const escape = value => value.replace(/[\\*_\x60[\]<>!|~$#]/g, '\\$&');
      let count = 0;
      for (const path of [...paths].sort()) {
        let fence = '', first = true;
        for (const line of (await nb.vault.read(path)).split(/\r?\n/)) {
          const marker = /^\s*(\x60{3,}|~{3,})(.*)$/.exec(line);
          if (marker && !fence) fence = marker[1];
          else if (marker && fence && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
          if (marker || fence) continue;
          const task = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]\s+(\S.*)$/.exec(line);
          if (!task) continue;
          if (first) {
            lines.push('## ' + (/[#|[\]\\\r\n<>]/.test(path) ? escape(path) : '[[/' + path + ']]'), '');
            first = false;
          }
          lines.push('- ' + escape(task[1]));
          count++;
        }
        if (!first) lines.push('');
      }
      if (!count) return nb.ui.notice('No open tasks found.');
      await nb.vault.create(name + '.md', lines.join('\n'));
      await nb.ui.notice('Collected ' + count + ' tasks in ' + name + '.md');
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
