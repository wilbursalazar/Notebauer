// Run inside the app by speed.py. Reports one line of JSON through the console.
(async () => {
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const drawn = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)));
  const until = async (test, limit = 8000) => { const start = performance.now(); while (!test()) { if (performance.now() - start > limit) throw new Error('waited too long: ' + test); await wait(4); } return performance.now() - start; };
  const middle = list => { const s = [...list].sort((a, b) => a - b); return { median: +s[s.length >> 1].toFixed(1), worst: +s[s.length - 1].toFixed(1) }; };
  const out = {};
  try {
    const rows = () => [...document.querySelectorAll('.m-rows .m-row, .m-rows > li')];
    await until(() => rows().length > 20);
    out.rows = document.querySelectorAll('.m-rows > li').length;
    const list = document.querySelector('.m-rows').closest('.m-scroll');
    // Scrolling: how long each frame takes while the list runs past.
    const frames = []; let last = performance.now();
    for (let i = 0; i < 90; i++) { list.scrollTop += 240; await new Promise(requestAnimationFrame); const now = performance.now(); frames.push(now - last); last = now; }
    out.scrollFrame = middle(frames.slice(2));
    list.scrollTop = 0; await wait(300);
    // Opening cards.
    const opens = [];
    for (let i = 1; i < 13; i++) {
      const button = [...document.querySelectorAll('.m-rows > li')[i].querySelectorAll('button')].find(item => /Card \d{4}/.test(item.textContent));
      const title = /Card \d{4}/.exec(button.textContent)[0];
      const start = performance.now(); button.click();
      await until(() => document.querySelector('.m-card .cm-content')?.textContent.includes(title));
      await drawn(); opens.push(performance.now() - start); await wait(120);
    }
    out.openCard = middle(opens);
    // Typing: each letter from the key to the drawn page.
    const content = document.querySelector('.m-card .cm-content'); content.focus();
    // The keyboard and its bar opening are timed apart from the letters.
    { const start = performance.now(); let last = start, longest = 0; while (performance.now() - start < 1200) { await new Promise(requestAnimationFrame); const now = performance.now(); longest = Math.max(longest, now - last); last = now; } out.keyboardStall = +longest.toFixed(1); }
    let tile = content.cmTile ?? content.cmView; const view = (tile.root ?? tile).view ?? tile.view;
    const keys = [], before = view.state.doc.toString(), blocks = [];
    for (const letter of 'the quick brown fox jumps over the lazy dog and reads on') {
      const at = view.state.doc.length, start = performance.now();
      view.dispatch({ changes: { from: at, insert: letter }, selection: { anchor: at + 1 }, userEvent: 'input.type' });
      blocks.push(performance.now() - start); await drawn(); keys.push(performance.now() - start); await wait(40);
    }
    out.typeWork = middle(blocks); out.typeDrawn = middle(keys); out.firstLetters = keys.slice(0, 4).map((ms, i) => [+blocks[i].toFixed(1), +ms.toFixed(1)]);
    // The save after typing, which redraws the list: the longest stall.
    let stall = 0, beat = performance.now(); const pulse = setInterval(() => { const now = performance.now(); stall = Math.max(stall, now - beat - 10); beat = now; }, 10);
    await wait(2500); clearInterval(pulse); out.saveStall = +stall.toFixed(1);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: before } }); await wait(1800);
    // Search, from the last letter to the settled list (120 ms of it is the pause for typing).
    const field = document.querySelector('.m-search input'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set, finds = [];
    for (const words of ['0042', '0107', '0203']) {
      const start = performance.now(), count = document.querySelectorAll('.m-rows > li').length, first = document.querySelector('.m-rows > li')?.textContent;
      set.call(field, words); field.dispatchEvent(new Event('input', { bubbles: true }));
      await until(() => document.querySelectorAll('.m-rows > li').length !== count || document.querySelector('.m-rows > li')?.textContent !== first, 1500).catch(() => {});
      await drawn(); finds.push(performance.now() - start);
      set.call(field, ''); field.dispatchEvent(new Event('input', { bubbles: true })); await wait(500);
    }
    out.search = middle(finds);
    // Coming back from another app.
    const back = performance.now(); let busy = 0, pulseAt = performance.now();
    const watch = setInterval(() => { const now = performance.now(); busy = Math.max(busy, now - pulseAt - 10); pulseAt = now; }, 10);
    document.dispatchEvent(new Event('visibilitychange')); await wait(2500); clearInterval(watch);
    out.returnStall = +busy.toFixed(1);
  } catch (error) { out.error = String(error.message ?? error); }
  console.log('SPEED ' + JSON.stringify(out));
})(); 0;
