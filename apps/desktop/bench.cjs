// Speed benchmark (Area 2 targets: keystroke under 2 ms median, preview under 60 ms), measured the
// way the Tauri beta measured it (docs/TAURI-PARITY.md): a generated 501-card vault, synthetic input in
// the edited pane, and the time from an edit until the preview shows it.
//   keystroke: one character inserted through the browser's editing path (execCommand insertText),
//              timed until CodeMirror has read it into its state (DOM observer flushed), median of 200.
//   preview:   from the edit until the preview's new canvas is on screen, edits paced 300 ms apart.
// Run: node bench.cjs (after npm run build:bridge and the UI build). Prints JSON.
const { app, BrowserWindow } = require('electron');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const path = require('node:path');

if (!process.versions.electron) {
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-bench-'));
  try {
    const child = spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 300000 });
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
  for (let i = 1; i <= 500; i++) {
    const folder = ['Zettel', 'Research', 'Quick'][i % 3];
    const id = folder === 'Zettel' ? `card_id: '${i}'\n` : '';
    const body = Array.from({ length: 3 }, (_, p) => paragraph(i + p, 40)).join('\n\n');
    writeFileSync(path.join(vault, folder, `${i} Card ${i}.md`), `---\n${id}---\n# Card ${i}\n\n${body}\n\nSee [[${(i % 500) + 1} Card ${(i % 500) + 1}]].\n`);
  }
  // The long card: about 5,000 words in 100 paragraphs, with headings, lists and blocks.
  // Blocks through it, as a real card has them: a table, to-dos, a callout, a toggle, an equation and
  // inline math in every section, so the editor's block parsing and widgets are part of each keystroke.
  const blocks = n => `| Item | Count |\n| --- | --- |\n| Cards ${n} | ${n} |\n\n- [ ] Task ${n}\n- [x] Done ${n}\n\n> [!tip] Note ${n}\n> ${paragraph(n, 10)}\n\n> [!toggle]- More ${n}\n> ${paragraph(n + 2, 10)}\n\n$$\n\\frac{${n}}{2}\n$$\n\nInline $x^${n % 9}$ math.`;
  const long = Array.from({ length: 100 }, (_, p) => (p % 10 === 0 ? `## Section ${p / 10 + 1}\n\n${blocks(p)}\n\n` : '') + (p % 7 === 3 ? `- ${paragraph(p, 12)}\n- ${paragraph(p + 1, 12)}` : paragraph(p, 50))).join('\n\n');
  writeFileSync(path.join(vault, 'Zettel', '0 Long card.md'), `---\ncard_id: '0'\n---\n# Long card\n\n${long}\n`);
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  process.env.NOTEBAUER_NO_GLOBALS = '1';
  require('./main.cjs');

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stats = values => {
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
      await waitFor('document.querySelectorAll("button.library-card").length > 0', 'the library');
      const open = async title => {
        await run(`(() => { const all = [...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('All')); all?.click(); })(); 0`);
        await waitFor(`[...document.querySelectorAll('button.library-card')].some(e => e.textContent.trim().startsWith(${JSON.stringify(title)}))`, title);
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
            const start = performance.now();
            const observer = new MutationObserver(records => {
              if (records.some(record => [...record.addedNodes].some(node => node.nodeName === 'CANVAS'))) {
                observer.disconnect();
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
        const phase = key => stats(phases.map(item => item[key]));
        return list.length ? { typeset: part('start', 'typeset'), prepare: phase('prep'), compile: phase('compile'), pdfLoad: part('typeset', 'parsed'), paint: part('parsed', 'painted') } : null;
      };
      const results = {};
      await open('Card 2');
      results.keystrokeShortCard = await keystrokes(200);
      await run('window.notebauerBench.refreshes.length = 0; 0');
      results.previewShortCard = await previews(40);
      results.previewShortCardStages = await breakdown();
      await open('Long card');
      results.keystrokeLongCard = await keystrokes(200);
      await run('window.notebauerBench.refreshes.length = 0; 0');
      results.previewLongCard = await previews(30);
      results.previewLongCardStages = await breakdown();
      if (process.env.NOTEBAUER_BENCH_SHOT) {
        const box = await run('(() => { const b = document.querySelector(".preview-stage canvas").getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; })()');
        writeFileSync(process.env.NOTEBAUER_BENCH_SHOT, (await page.capturePage(box)).toPNG());
      }
      results.targets = { keystrokeMedianMs: 2, previewMs: 60 };
      results.electron = process.versions.electron;
      results.platform = `${process.platform} ${process.arch}`;
      console.log(JSON.stringify(results, null, 1));
      app.exit(0);
    } catch (error) {
      console.error(error.message);
      app.exit(1);
    }
  })();
}
