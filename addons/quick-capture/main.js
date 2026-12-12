module.exports.onload = async nb => {
  for (const id of ['note', 'task']) {
    const task = id === 'task';
    await nb.commands.add({
      id,
      name: task ? 'Add a task to Daily Inbox' : 'Add a note to Daily Inbox',
      async callback() {
        try {
          const input = await nb.ui.prompt(task ? 'Add a task to today’s inbox' : 'Add a note to today’s inbox');
          if (!input?.trim()) return;
          const now = new Date();
          const pad = number => String(number).padStart(2, '0');
          const title = 'Capture inbox ' + now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
          const path = title + '.md';
          const time = pad(now.getHours()) + ':' + pad(now.getMinutes());
          const entry = (task ? '- [ ] ' : '- ') + time + ' ' + input.trim().replace(/[\r\n]+/g, ' ') + '\n';
          let previous;
          try {
            previous = await nb.vault.read(path);
          } catch {
            await nb.vault.create(path, '# ' + title + '\n\n' + entry);
            return nb.ui.notice('Created ' + path);
          }
          if (previous.split(/\r?\n/, 1)[0] !== '# ' + title) {
            return nb.ui.notice('Capture skipped. A different card already uses ' + path);
          }
          await nb.vault.replace(path, previous, previous + (previous.endsWith('\n') ? '' : '\n') + entry);
          await nb.ui.notice('Added to ' + path);
        } catch (error) {
          await nb.ui.notice(error.message);
        }
      },
    });
  }
};
