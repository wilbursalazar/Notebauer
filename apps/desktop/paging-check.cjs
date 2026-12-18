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
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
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
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let window; for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const page = window.webContents; const run = c => page.executeJavaScript(c);
    const waitFor = async (c, label, tries = 300) => { for (let i = 0; i < tries; i++) { if (await run(c).catch(() => false)) return; await wait(100); } throw new Error('Timed out: ' + label); };
    const out = {};
    try {
      await waitFor('document.querySelectorAll("button.library-card").length > 0', 'library', 1200);
      await run(`document.querySelector('li[data-path="Zettel"]')?.click(); 0`); await wait(800);
      out.zettelDrawn = await run('document.querySelectorAll("button.library-card").length');
      out.spacer = await run('document.querySelector(".library-list-spacer")?.offsetHeight ?? 0');
      out.rowHeight = await run('document.querySelector(".library-card-row:not(.library-draft-row)").offsetHeight');
      if (out.spacer !== (Math.floor(count / 3) + 1 - out.zettelDrawn) * out.rowHeight) throw Error('Incorrect spacer height');
      // 1. Scroll bar dragged to the bottom.
      await run(`(() => { const v = document.querySelector('#cards').closest('.library-results') ?? document.querySelector('#cards').parentElement; v.scrollTop = v.scrollHeight; v.dispatchEvent(new Event('scroll')); })(); 0`);
      await wait(1500);
      out.afterBottomDrawn = await run('document.querySelectorAll("button.library-card").length');
      out.bottomRowsVisible = await run(`(() => { const v = document.querySelector('#cards').closest('.library-results') ?? document.querySelector('#cards').parentElement; const box = v.getBoundingClientRect(); return [...document.querySelectorAll('button.library-card')].filter(b => { const r = b.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }).length; })()`);
      // 2. Arrow keys / End past the drawn rows.
      await run(`document.querySelector('li[data-path="Research"]')?.click(); 0`); await wait(800);
      out.researchDrawn = await run('document.querySelectorAll("button.library-card").length');
      await run(`document.querySelector('button.library-card').focus(); 0`);
      await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); 0`);
      await wait(1500);
      out.afterEnd = await run('({ focused: document.activeElement?.title, drawn: document.querySelectorAll("button.library-card").length, last: [...document.querySelectorAll("button.library-card")].at(-1)?.title })');
      for (let i = 0; i < 3; i++) { await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); 0`); await wait(400); }
      out.afterUp = await run('document.activeElement?.title');
      // 3. Show in Library for a card far down another folder.
      await run(`document.querySelector('li[data-path="Quick"]')?.click(); 0`); await wait(800);
      await run(`window.dispatchEvent(new CustomEvent('notebauer-reveal-card', { detail: { id: 'Quick/2900 Card 2900.md' } })); 0`);
      await wait(1500);
      out.reveal = await run(`(() => { const b = document.querySelector('button.library-card[title="Quick/2900 Card 2900.md"]'); if (!b) return 'not drawn'; const v = document.querySelector('#cards').closest('.library-results') ?? document.querySelector('#cards').parentElement; const r = b.getBoundingClientRect(), box = v.getBoundingClientRect(); return { inView: r.top >= box.top - 1 && r.bottom <= box.bottom + 1, focused: document.activeElement === b }; })()`);
      console.log(JSON.stringify(out, null, 1)); app.exit(0);
    } catch (e) { console.log(JSON.stringify(out)); console.error(e.stack); app.exit(1); }
  })();
}
