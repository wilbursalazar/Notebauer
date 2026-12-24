// Speed benchmark (Area 2 targets: keystroke under 2 ms median, preview under 60 ms), measured the
// way the Tauri beta measured it (docs/TAURI-PARITY.md): a generated 501-card vault, synthetic input in
// the edited pane, and the time from an edit until the preview shows it.
//   keystroke: one character inserted through the browser's editing path (execCommand insertText),
//              timed until CodeMirror has read it into its state (DOM observer flushed), median of 200.
//   preview:   from the edit until the preview's new canvas is on screen, edits paced 300 ms apart.
// Run: node bench.cjs (after npm run build:bridge and the UI build). Prints JSON.
// NOTEBAUER_BENCH_CARDS=5000 node bench.cjs also measures a large vault: time to show the library,
// search, switching folders, and memory.
const { app, BrowserWindow } = require('electron');
const { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const path = require('node:path');

if (!process.versions.electron) {
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-bench-'));
  try {
    const child = spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 900000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else if (!process.argv.some(arg => arg.startsWith('--user-data-dir='))) {
  // Started with electron directly: there is no throwaway profile, so say how to run it instead of crashing.
  console.error('Run the benchmark with: node bench.cjs');
  app.exit(2);
} else {
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Bench Vault');
  const words = 'memory index place card note slip reading method loci archive branch link thought'.split(' ');
  const paragraph = (seed, count) => Array.from({ length: count }, (_, i) => words[(seed * 7 + i * 3) % words.length]).join(' ') + '.';
  for (const folder of ['Zettel', 'Research', 'Quick']) mkdirSync(path.join(vault, folder), { recursive: true });
  const count = Math.max(10, Number(process.env.NOTEBAUER_BENCH_CARDS) || 500);
  for (let i = 1; i <= count; i++) {
    const folder = ['Zettel', 'Research', 'Quick'][i % 3];
    const id = folder === 'Zettel' ? `card_id: '${i}'\n` : '';
    const body = Array.from({ length: 3 }, (_, p) => paragraph(i + p, 40)).join('\n\n');
    writeFileSync(path.join(vault, folder, `${i} Card ${i}.md`), `---\n${id}---\n# Card ${i}\n\n${body}\n\nSee [[${(i % count) + 1} Card ${(i % count) + 1}]].\n`);
  }
  // The long card: about 5,000 words in 100 paragraphs, with headings, lists and blocks.
  // Blocks through it, as a real card has them: a table, to-dos, a callout, a toggle, an equation and
  // inline math in every section, so the editor's block parsing and widgets are part of each keystroke.
  const blocks = n => `| Item | Count |\n| --- | --- |\n| Cards ${n} | ${n} |\n\n- [ ] Task ${n}\n- [x] Done ${n}\n\n> [!tip] Note ${n}\n> ${paragraph(n, 10)}\n\n> [!toggle]- More ${n}\n> ${paragraph(n + 2, 10)}\n\n$$\n\\frac{${n}}{2}\n$$\n\nInline $x^${n % 9}$ math.`;
  const long = Array.from({ length: 100 }, (_, p) => (p % 10 === 0 ? `## Section ${p / 10 + 1}\n\n${blocks(p)}\n\n` : '') + (p % 7 === 3 ? `- ${paragraph(p, 12)}\n- ${paragraph(p + 1, 12)}` : paragraph(p, 50))).join('\n\n');
  writeFileSync(path.join(vault, 'Zettel', '0 Long card.md'), `---\ncard_id: '0'\n---\n# Long card\n\n${long}\n`);
  // Flashcards, a fifth as many as the notes, each with a year of reviews behind it.
  mkdirSync(path.join(vault, 'Latin')); mkdirSync(path.join(vault, 'Manuscripts')); mkdirSync(path.join(vault, '.notebauer'), { recursive: true });
  writeFileSync(path.join(vault, 'Manuscripts', 'Bench Essay.md'), `# Bench Essay\n\n${long}\n`);
  const review = { version: 1, newPerDay: 20, items: {}, log: [] }, day = 86_400_000, today = Date.now();
  for (let i = 1; i <= Math.ceil(count / 5); i++) {
    writeFileSync(path.join(vault, 'Latin', `Q${i}.md`), `---\nuid: bench${i}\nnotebauer_kind: flashcard\n---\nQuestion ${i}\n\n%% back %%\n\nAnswer ${i}\n`);
    review.items[`bench${i}#forward`] = { state: 'review', due: today + (i % 9 - 4) * day, stability: 20, difficulty: 5, reps: 9, lapses: i % 5, last: today - 9 * day, step: 0 };
    for (let r = 0; r < 12; r++) review.log.push({ id: `bench${i}#forward`, at: today - ((i * 7 + r * 31) % 360) * day, rating: 3, state: 'review', interval: 1440 });
  }
  review.log.sort((a, b) => a.at - b.at);
  writeFileSync(path.join(vault, '.notebauer', 'flashcards.json'), JSON.stringify(review));
  // Written a while ago, as nearly every real note was (a file changed in the last seconds is always read again).
  const hourAgo = new Date(Date.now() - 3_600_000);
  for (const name of readdirSync(vault, { recursive: true })) utimesSync(path.join(vault, name), hourAgo, hourAgo);
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  process.env.NOTEBAUER_NO_GLOBALS = '1';
  const launched = performance.now();
  require('./main.cjs');

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stats = values => {
    if (!values.length) return { n: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    const at = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    return { n: sorted.length, median: +at(0.5).toFixed(2), p90: +at(0.9).toFixed(2), max: +sorted.at(-1).toFixed(2) };
  };
  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const page = window.webContents;
    const run = code => page.executeJavaScript(code);
    const waitFor = async (code, label, tries = 300) => {
      for (let i = 0; i < tries; i++) { if (await run(code).catch(() => false)) return; await wait(100); }
      throw new Error(`Timed out waiting for ${label}`);
    };
    try {
      await waitFor('document.querySelectorAll("button.library-card").length > 0', 'the library', 1200);
      const results = { cards: count + 1, libraryShownMs: Math.round(performance.now() - launched) };
      // Time from a change in the page until a test holds, polled every animation frame.
      await run(`window.benchUntil = (change, test) => new Promise(resolve => {
        const start = performance.now(); change();
        const tick = () => test() ? resolve(performance.now() - start) : performance.now() - start > 10000 ? resolve(-1) : requestAnimationFrame(tick);
        requestAnimationFrame(tick);
      }); window.benchSettle = (change, quiet = 400) => new Promise(resolve => {
        // Until the list has stopped changing for \`quiet\` ms: the time of its last change.
        let rows = benchRows(), last = null; const start = performance.now(); change();
        const tick = () => { const now = benchRows(); if (now !== rows) { rows = now; last = performance.now(); }
          const t = performance.now(); if (t - start > 10000) return resolve(-1);
          if ((last ?? start) + quiet < t) return resolve(last == null ? -2 : last - start); requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      }); window.benchRows = () => [...document.querySelectorAll('button.library-card')].map(e => e.textContent.slice(0, 30)).join('|'); 0`);
      async function focusSearch() {
        if (await run('!!document.querySelector("input.chrome-search")')) return;
        page.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['meta', 'alt'] });
        page.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['meta', 'alt'] });
        await waitFor('Boolean(document.querySelector("input.chrome-search"))', 'the search field');
      }
      const searches = [];
      for (const term of ['memory', 'Card 4217', 'loci archive', '#nothing-here', 'thought']) {
        await focusSearch();
        searches.push(await run(`(() => { const field = document.querySelector('input.chrome-search');
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          return benchSettle(() => { set.call(field, ${JSON.stringify(term)}); field.dispatchEvent(new Event('input', { bubbles: true })); });
        })()`));
        await focusSearch();
        await run(`(() => { const field = document.querySelector('input.chrome-search'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(field, ''); field.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
        await wait(400);
      }
      // Until the results stop changing; includes the 55 ms the search field waits for typing to pause.
      // unchanged: the list looked the same before and after (an empty search box and a search with no matches both show no cards).
      results.searchMs = { ...stats(searches.filter(t => t >= 0)), timeouts: searches.filter(t => t === -1).length,
        unchanged: searches.filter(t => t === -2).length, includesDebounceMs: 55 };
      await run(`(() => { const field = document.querySelector('input.chrome-search'); field.focus(); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })(); 0`);
      await wait(300);
      const folders = [];
      for (const folder of ['Zettel', 'Research', 'Quick', 'Zettel', 'Research', 'Quick']) {
        folders.push(await run(`(() => { const target = document.querySelector('li[data-path=${JSON.stringify(folder)}]'); const before = benchRows();
          return target ? benchUntil(() => target.click(), () => benchRows() !== before) : -2; })()`));
        await wait(300);
      }
      results.folderSwitchMs = { ...stats(folders.filter(t => t >= 0)), failed: folders.filter(t => t < 0).length };
      await run(`(() => { const all = [...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('Unfiled')); all?.click(); })(); 0`);
      await wait(500);
      // Everyday clicks: from the click until the new screen is painted. `blocked` is the longest the window was frozen meanwhile.
      await run(`window.benchClick = (find, test) => new Promise(resolve => {
        let last = performance.now(), blocked = 0, seen = null; const start = last; find().click();
        const tick = () => { const now = performance.now(); blocked = Math.max(blocked, now - last); last = now;
          if (seen === null && test()) seen = now - start;
          if (now - start > 10000) return resolve({ ms: -1, blocked });
          if (seen !== null && now - start > seen + 300) return resolve({ ms: seen, blocked });
          requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      }); 0`);
      const clicks = {};
      const time = async (name, find, test) => { const got = await run(`benchClick(() => ${find}, () => ${test})`); (clicks[name] ??= []).push(got); await wait(250); };
      const place = name => `document.querySelector('.chrome-types [aria-label="${name}"]')`;
      const row = n => `[...document.querySelectorAll('button.library-card')][${n}]`;
      await run(`document.querySelector('li[data-path="Quick"]')?.click(); 0`); await wait(500);
      for (let i = 0; i < 6; i++) {
        const title = await run(`${row(i + 1)}.innerText.trim().split('\\n')[0]`);
        await time('openCard', row(i + 1), `document.querySelector('#live-editor .cm-content')?.textContent.includes(${JSON.stringify(title)})`);
      }
      for (let i = 0; i < 4; i++) {
        await time('toFlashcards', place('Flashcards'), `!!document.querySelector('.flash-year')`);
        await time('startStudy', `document.querySelector('.flash-home .flash-primary')`, `!!document.querySelector('.flash-question')`);
        await time('showAnswer', `[...document.querySelectorAll('.flash-study button')].find(b => b.innerText.startsWith('Show Answer'))`, `!!document.querySelector('.flash-answer')`);
        const question = await run(`document.querySelector('.flash-question').innerText`);
        await time('rate', `document.querySelector('.flash-rate[data-rating="3"]')`, `document.querySelector('.flash-question')?.innerText !== ${JSON.stringify(question)}`);
        await time('home', `[...document.querySelectorAll('.flash-bar button')].find(b => b.innerText === 'Home')`, `!!document.querySelector('.flash-year')`);
        await time('toCards', place('Cards'), `!document.querySelector('.flash-view') && document.querySelectorAll('button.library-card').length > 0`);
        await time('toExposition', place('Exposition'), `document.querySelector('#live-editor .cm-content')?.textContent.includes('Bench Essay')`);
        await time('backToCards', place('Cards'), `!document.querySelector('.exposition-workspace') && document.querySelectorAll('button.library-card').length > 0`);
      }
      results.clicks = Object.fromEntries(Object.entries(clicks).map(([name, list]) => [name, { ...stats(list.map(item => item.ms)), blocked: Math.round(Math.max(...list.map(item => item.blocked))) }]));
      if (process.env.NOTEBAUER_BENCH_CLICKS) { console.log(JSON.stringify(results, null, 1)); app.exit(0); return; }
      const open = async title => {
        await run(`(() => { const all = [...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('Unfiled')); all?.click(); })(); 0`);
        // Long lists draw a page of rows at a time (card-library.jsx): scroll down until the card's row is drawn.
        await waitFor(`(() => { const hit = [...document.querySelectorAll('button.library-card')].some(e => e.textContent.trim().startsWith(${JSON.stringify(title)}));
          const cards = document.querySelector('#cards'); const viewport = cards?.closest('.library-results') ?? cards?.parentElement;
          if (!hit && viewport) viewport.scrollTop += 3000; return hit; })()`, title);
        await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith(${JSON.stringify(title)})).click(); 0`);
        // Scrolled to the top first: CodeMirror only draws what's in view, and a long card may open scrolled down.
        await waitFor(`(() => { const scroller = document.querySelector('.cm-scroller'); if (scroller) scroller.scrollTop = 0; return document.querySelector('.cm-content')?.textContent.includes(${JSON.stringify(title)}); })()`, `${title} to open`);
        await waitFor('[...document.querySelectorAll(".preview-stage canvas")].some(c => c.width > 100)', 'the first preview');
        await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })(); 0`);
        await wait(500);
      };
      // In the page: insert one character and wait until CodeMirror's state has it.
      await run(`window.benchKey = async character => {
        const view = document.querySelector('.cm-content');
        const before = view.textContent.length;
        const start = performance.now();
        document.execCommand('insertText', false, character);
        for (let i = 0; i < 50 && view.textContent.length === before; i++) await Promise.resolve();
        await Promise.resolve();
        return performance.now() - start;
      }; 0`);
      const keystrokes = async count => {
        const times = [];
        for (let i = 0; i < count; i++) {
          times.push(await run(`window.benchKey(${JSON.stringify(i % 12 === 11 ? ' ' : 'abcdefghijk'[i % 11])})`));
          await wait(i % 10 === 9 ? 120 : 30); // typing rhythm, with pauses where autosave and preview run
        }
        return stats(times);
      };
      const previews = async count => {
        const times = [];
        for (let i = 0; i < count; i++) {
          const time = await run(`new Promise(resolve => {
            const stage = document.querySelector('.preview-stage');
            const start = performance.now(); window.notebauerBench.edit = start;
            const observer = new MutationObserver(records => {
              if (records.some(record => [...record.addedNodes].some(node => node.nodeName === 'CANVAS'))) {
                observer.disconnect(); window.notebauerBench.added = performance.now();
                requestAnimationFrame(() => resolve(performance.now() - start));
              }
            });
            observer.observe(stage, { childList: true, subtree: true });
            document.execCommand('insertText', false, ${JSON.stringify(i % 5 === 4 ? ' ' : 'x')});
            setTimeout(() => { observer.disconnect(); resolve(-1); }, 5000);
          })`);
          times.push(time);
          await wait(300);
        }
        return { ...stats(times.filter(t => t >= 0)), timeouts: times.filter(t => t < 0).length };
      };
      await run('window.notebauerBench = { refreshes: [], phases: [] }; 0');
      const breakdown = async () => {
        const list = await run('window.notebauerBench.refreshes.splice(0)');
        const part = (from, to) => stats(list.map(item => item[to] - item[from]));
        const phases = await run('window.notebauerBench.phases.splice(0)');
        const phase = key => stats(phases.filter(item => item.kind !== 'snippet').map(item => item[key]));
        const edits = await run('window.notebauerBench.edits ?? []');
        return list.length ? { toTick: part('edit', 'tick'), queued: part('tick', 'start'), toPainted: part('edit', 'painted'), typeset: part('start', 'typeset'), prepare: phase('prep'), compile: phase('compile'), pdfLoad: part('typeset', 'parsed'), paint: part('parsed', 'painted') } : null;
      };
      await open('Card 2');
      results.keystrokeShortCard = await keystrokes(200);
      await run('window.notebauerBench.refreshes.length = 0; window.notebauerBench.phases.length = 0; 0');
      // NOTEBAUER_BENCH_PROFILE=file.cpuprofile records the renderer's CPU profile during the short-card previews.
      const profiling = process.env.NOTEBAUER_BENCH_PROFILE;
      if (profiling) { page.debugger.attach('1.3'); await page.debugger.sendCommand('Profiler.enable'); await page.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 100 }); await page.debugger.sendCommand('Profiler.start'); }
      results.previewShortCard = await previews(40);
      if (profiling) { const { profile } = await page.debugger.sendCommand('Profiler.stop'); writeFileSync(profiling, JSON.stringify(profile)); page.debugger.detach(); }
      // NOTEBAUER_BENCH_TRACE=file.json records a timeline trace (style, layout, paint) of 10 short-card previews.
      if (process.env.NOTEBAUER_BENCH_TRACE) {
        const events = [];
        if (!page.debugger.isAttached()) page.debugger.attach('1.3');
        const done = new Promise(resolve => page.debugger.on('message', (_, method, params) => {
          if (method === 'Tracing.dataCollected') events.push(...params.value);
          if (method === 'Tracing.tracingComplete') resolve();
        }));
        await page.debugger.sendCommand('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
        await previews(10);
        await page.debugger.sendCommand('Tracing.end');
        await done;
        writeFileSync(process.env.NOTEBAUER_BENCH_TRACE, JSON.stringify(events));
        page.debugger.detach();
      }
      results.previewShortCardStages = await breakdown();
      await open('Long card');
      results.keystrokeLongCard = await keystrokes(200);
      await run('window.notebauerBench.refreshes.length = 0; window.notebauerBench.phases.length = 0; 0');
      const profilingLong = process.env.NOTEBAUER_BENCH_PROFILE_LONG;
      if (profilingLong) { page.debugger.attach('1.3'); await page.debugger.sendCommand('Profiler.enable'); await page.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 100 }); await page.debugger.sendCommand('Profiler.start'); }
      results.previewLongCard = await previews(30);
      if (profilingLong) { const { profile } = await page.debugger.sendCommand('Profiler.stop'); writeFileSync(profilingLong, JSON.stringify(profile)); page.debugger.detach(); }
      results.previewLongCardStages = await breakdown();
      if (process.env.NOTEBAUER_BENCH_SHOT) {
        const box = await run('(() => { const b = document.querySelector(".preview-stage canvas").getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; })()');
        writeFileSync(process.env.NOTEBAUER_BENCH_SHOT, (await page.capturePage(box)).toPNG());
      }
      results.memoryMB = Math.round(app.getAppMetrics().reduce((sum, item) => sum + item.memory.workingSetSize, 0) / 1024);
      results.rendererHeapMB = Math.round(await run('performance.memory.usedJSHeapSize') / 1048576);
      results.targets = { keystrokeMedianMs: 2, previewMs: 60 };
      results.electron = process.versions.electron;
      results.platform = `${process.platform} ${process.arch}`;
      console.log(JSON.stringify(results, null, 1));
      app.exit(0);
    } catch (error) {
      console.error(error.stack ?? error.message);
      if (process.env.NOTEBAUER_BENCH_DEBUG) console.error(await page.executeJavaScript(`JSON.stringify({ rail: [...document.querySelectorAll('.chrome-rail-button')].map(e => e.getAttribute('aria-label')), paths: [...document.querySelectorAll('li[data-path]')].map(e => e.dataset.path), search: Boolean(document.querySelector('input.chrome-search')), z: String(document.querySelector('li[data-path="Zettel"] > button')), html: document.querySelector('li[data-path="Zettel"]')?.outerHTML.slice(0, 200) })`).catch(String));
      app.exit(1);
    }
  })();
}
