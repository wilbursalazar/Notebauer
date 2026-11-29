const Artifacts = (() => {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const habitsHeader = `| Habit | ${days.join(' | ')} |`;
  const habitsRule = '| --- | --- | --- | --- | --- | --- | --- | --- |';
  const todoMarker = '<!-- cardify:todo -->';
  const fallbackTitles = { todo: 'To-do list', habits: 'Weekly habits' };

  function parse(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.at(-1) === '') lines.pop();
    if (lines[0] === todoMarker && lines[1] === '' && /^# ./.test(lines[2]) && lines[3] === '') {
      const rows = lines.slice(4).map(line => /^- \[([ xX])\] (.*)$/.exec(line));
      if (rows.every(Boolean)) return { kind: 'todo', title: lines[2].slice(2), rows: rows.map(([, done, text]) => ({ text, checked: [done !== ' '] })) };
    }
    if (/^# ./.test(lines[0]) && lines[1] === '' && lines[2] === habitsHeader && lines[3] === habitsRule) {
      const rows = lines.slice(4).map(line => /^\| ((?:\\[\\|]|[^\\|])*) \| ((?:X? \| ){6}X? \|)$/i.exec(line));
      if (rows.every(Boolean)) return { kind: 'habits', title: lines[0].slice(2), rows: rows.map(([, name, data]) => ({ text: name.replace(/\\([\\|])/g, '$1'), checked: data.split('|').slice(0, 7).map(cell => Boolean(cell.trim())) })) };
    }
    return null;
  }

  function serialize({ kind, title, rows }) {
    const single = text => text.replace(/[\r\n]+/g, ' ');
    const heading = `# ${single(title) || fallbackTitles[kind]}`;
    const header = kind === 'todo' ? [todoMarker, '', heading, ''] : [heading, '', habitsHeader, habitsRule];
    const lines = rows.map(row => {
      if (kind === 'todo') return `- [${row.checked[0] ? 'x' : ' '}] ${single(row.text)}`;
      const name = single(row.text).replace(/[\\|]/g, '\\$&');
      return `| ${name} | ${row.checked.map(done => done ? 'X' : '').join(' | ')} |`;
    });
    return [...header, ...lines].join('\n') + '\n';
  }

  function render(container, model, change) {
    function field(value, label, update) {
      const input = document.createElement('input');
      input.value = value;
      input.setAttribute('aria-label', label);
      input.addEventListener('input', () => { update(input.value); change(serialize(model)); });
      return input;
    }
    function button(label, action, disabled = false) {
      const element = document.createElement('button');
      element.textContent = label;
      element.disabled = disabled;
      element.addEventListener('click', () => {
        action();
        change(serialize(model));
        render(container, model, change);
      });
      return element;
    }
    const title = field(model.title, 'Title', value => { model.title = value; });
    const isHabit = model.kind === 'habits';
    const rows = model.rows.map((row, index) => {
      const element = document.createElement('div');
      element.className = isHabit ? 'habit-row' : 'todo-row';
      const name = field(row.text, `${isHabit ? 'Habit' : 'Task'} ${index + 1}`, value => { row.text = value; });
      element.append(name);
      for (const [column, state] of row.checked.entries()) {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = state;
        label.append(checkbox, isHabit ? days[column] : 'Done');
        checkbox.addEventListener('change', () => { row.checked[column] = checkbox.checked; change(serialize(model)); });
        element.append(label);
      }
      const move = direction => { [model.rows[index], model.rows[index + direction]] = [model.rows[index + direction], model.rows[index]]; };
      element.append(button('Earlier', () => move(-1), index === 0), button('Later', () => move(1), index === model.rows.length - 1), button('Remove', () => model.rows.splice(index, 1)));
      return element;
    });
    const add = button(isHabit ? 'Add Habit' : 'Add Task', () => model.rows.push({ text: '', checked: Array(isHabit ? 7 : 1).fill(false) }));
    container.replaceChildren(title, ...rows, add);
  }

  return { parse, serialize, render };
})();

if (typeof module !== 'undefined') module.exports = Artifacts;
