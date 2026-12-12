module.exports.onload = nb => nb.commands.add({
  id: 'review',
  name: 'Find duplicate card titles',
  async callback() {
    try {
      const groups = new Map();
      for (const { title, path } of await nb.vault.list()) {
        const key = title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
        if (!key) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(path);
      }
      const matches = [...groups.keys()].filter(key => groups.get(key).length > 1).sort();
      if (!matches.length) return nb.ui.notice('No duplicate titles found.');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const name = 'Duplicate review ' + stamp;
      const lines = ['# ' + name, '', 'Matching titles only. Compare the cards before making changes.', ''];
      const escape = value => value.replace(/[\\*_\x60[\]<>!|~$#]/g, '\\$&');
      for (const key of matches) {
        lines.push('## ' + escape(key), '');
        for (const path of groups.get(key).sort()) {
          lines.push('- ' + (/[#|[\]\\\r\n<>]/.test(path) ? escape(path) : '[[/' + path + ']]'));
        }
        lines.push('');
      }
      await nb.vault.create(name + '.md', lines.join('\n'));
      await nb.ui.notice('Found ' + matches.length + ' matching title groups. Created ' + name + '.md');
    } catch (error) {
      await nb.ui.notice(error.message);
    }
  },
});
