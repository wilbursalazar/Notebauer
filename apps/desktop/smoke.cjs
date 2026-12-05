// Opens the desktop interface on the shared core in a real Electron window with a temporary vault:
// an unsaved draft from the last session is recovered, the library lists the cards, a card opens,
// an edit saves to disk, and the preview typesets it.
// Run: npm run test:universal  (screenshot written to $NOTEBAUER_SMOKE_SHOT when set)
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-universal-smoke-'));
  try {
    const child = spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 60000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow } = require('electron');
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.basename(profile).startsWith('notebauer-universal-smoke-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Smoke Vault');
  mkdirSync(path.join(vault, 'Zettel'), { recursive: true });
  mkdirSync(path.join(vault, 'Research'), { recursive: true });
  mkdirSync(path.join(vault, 'Workspaces', 'Exposition'), { recursive: true });
  writeFileSync(path.join(vault, 'Zettel', '21 Memory palaces.md'), "---\ncard_id: '21'\ncolor: blue\n---\n# Memory palaces\n\n#memory Loci turn places into an index.\n");
  writeFileSync(path.join(vault, 'Research', 'Eco on reading cards.md'), '# Eco on reading cards\n\n## Quotation\n\n> Read slowly.\n');
  mkdirSync(path.join(vault, 'Quick'));
  writeFileSync(path.join(vault, 'Quick', 'Places.md'), '# Places\n\nSee [[21 Memory palaces]] for the method.\n');
  // A card copied in Finder carries its original's uid; the copy gets its own when the library loads.
  writeFileSync(path.join(vault, 'Quick', 'Canon.md'), '---\nuid: abc123\n---\n# Canon\n');
  writeFileSync(path.join(vault, 'Quick', 'Canon copy.md'), '---\nuid: abc123\n---\n# Canon\n');
  writeFileSync(path.join(vault, 'Workspaces', 'Exposition', 'Draft.md'), '# Draft\n\nManuscript content.\n');
  writeFileSync(path.join(vault, '.kaster-boards.json'), JSON.stringify([{ id: '980E3071-AF1F-43B4-80F9-4CB063FD2DB6', name: 'Smoke board',
    pins: [{ path: 'Zettel/21 Memory palaces', position: [40, 40] }], freeform: true, snap: false, sourceFolder: 'Zettel', groups: [], piles: [] }]));
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  // A draft left unsaved in the Research card by the previous session.
  const eco = '# Eco on reading cards\n\n## Quotation\n\n> Read slowly.\n';
  const key = createHash('sha256').update(realpathSync(vault)).digest('hex');
  mkdirSync(path.join(profile, 'recovery'));
  writeFileSync(path.join(profile, 'recovery', `${key}.json`), JSON.stringify({
    id: 'Research/Eco on reading cards.md', kind: null, baseline: eco, text: eco + '\nRecovered sentence.\n' }));
  const printFile = path.join(profile, 'printed.pdf');
  process.env.NOTEBAUER_PRINT_TO_PDF = printFile;
  require('./main.cjs');
  app.on('window-all-closed', () => {}); // keep running so the test can report after the window closes

  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const errors = [];
    const page = window.webContents;
    page.on('console-message', event => { if (event.level === 'error' || event.level === 'warning') errors.push(event.message); });
        const run = code => page.executeJavaScript(code);
    const progress = label => process.env.NOTEBAUER_SMOKE_PROGRESS && require('node:fs').appendFileSync(process.env.NOTEBAUER_SMOKE_PROGRESS, `${label}\n`);
    const waitFor = async (code, label) => {
      progress(label);
      for (let i = 0; i < 100; i++) { if (await run(code).catch(() => false)) return; await wait(100); }
      throw new Error(`Timed out waiting for ${label}`);
    };
    try {
      await waitFor('document.body.innerText.includes("Memory palaces")', 'the library to list cards');
      await waitFor('document.body.innerText.includes("Recovered unsaved writing")', 'the draft to be recovered');
      for (let i = 0; i < 100 && readFileSync(path.join(vault, 'Quick', 'Canon copy.md'), 'utf8').includes('uid: abc123'); i++) await wait(100);
      await wait(500);
      assert.ok(await run('document.querySelector(".cm-content").textContent.includes("Recovered sentence.")'), 'recovered text in the editor');
      const text = await run('document.body.innerText');
      assert.ok(text.includes('Eco on reading cards'), 'Research card listed');
      assert.ok(text.includes('Smoke Vault'), 'vault name shown');
      // Leaving the recovered draft asks before discarding it; answer yes so the test can go on.
      await run('window.confirm = message => { window.smokeAsked = message; return true; }; 0');
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Memory palaces')).click()`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'the card to open in the editor');
      await waitFor('document.body.innerText.includes("Backlinks (1)")', 'the backlink from Places');
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await page.insertText(' Added in the smoke test.');
      const file = path.join(vault, 'Zettel', '21 Memory palaces.md');
      for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('Added in the smoke test.'); i++) await wait(100);
      const saved = readFileSync(file, 'utf8');
      const savedOK = saved.includes('Added in the smoke test.');
      const ecoFile = path.join(vault, 'Research', 'Eco on reading cards.md');
      // Recovered writing waits for the user to save it; the original stays untouched until then.
      const recovered = readFileSync(ecoFile, 'utf8') === eco && /unsaved/.test(await run('window.smokeAsked ?? ""'));
      await waitFor('[...document.querySelectorAll("canvas")].some(c => c.width > 100 && c.closest(".preview, [class*=preview]"))', 'the preview to render');
      const previewProblem = await run('/isn.t available|error/i.test(document.querySelector("[class*=preview]")?.innerText ?? "")');
      // New Zettel card: Cmd+N, choose Zettel, title it, and autosave creates the file with an ID.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', metaKey: true, bubbles: true })); 0`);
      // With a card folder selected the app skips the type dialog; otherwise choose Zettel in it.
      await waitFor('Boolean(document.querySelector("dialog[open] #card-type")) || document.body.innerText.includes("Unsaved draft")', 'a new draft or the New Card dialog');
      if (await run('Boolean(document.querySelector("dialog[open] #card-type"))')) {
        await run(`(() => {
          const select = document.querySelector('#card-type');
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'zettel');
          select.dispatchEvent(new Event('change', { bubbles: true }));
        })(); 0`);
        await wait(100);
        await run(`(() => { const form = document.querySelector('dialog[open] form'); form.requestSubmit([...form.querySelectorAll('button')].find(b => b.value !== 'cancel')); })(); 0`);
      }
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Related cards")', 'the Zettel draft');
      await run(`(() => {
        // The title line; the live editor hides its '# ' marker while the cursor is elsewhere.
        const line = document.querySelector('.cm-line.nb-heading-1');
        const content = document.querySelector('.cm-content'); content.focus();
        const range = document.createRange(); range.selectNodeContents(line); range.collapse(false);
        const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
      })(); 0`);
      await page.insertText('Smoke idea');
      const zettelFolder = path.join(vault, 'Zettel');
      const findNew = () => require('node:fs').readdirSync(zettelFolder).find(name => name.endsWith('Smoke idea.md'));
      for (let i = 0; i < 60 && !findNew(); i++) await wait(100);
      const created = findNew();
      const createdOK = Boolean(created) && /card_id: "[^"]+"/.test(readFileSync(path.join(zettelFolder, created), 'utf8'));
      // Rename Memory palaces from the library menu: heading, filename and the link in Places follow.
      await run(`(() => {
        const row = [...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Memory palaces'));
        const box = row.getBoundingClientRect();
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 }));
      })(); 0`);
      await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Rename File…")', 'the card menu');
      await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Rename File…").click(); 0');
      await waitFor('Boolean(document.querySelector("dialog.library-name-dialog[open] input"))', 'the rename prompt');
      await run(`(() => {
        const input = document.querySelector('dialog.library-name-dialog[open] input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Mind palaces');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })(); 0`);
      await wait(100);
      await run('document.querySelector("dialog.library-name-dialog[open] button[type=submit]").click(); 0');
      const renamedFile = path.join(vault, 'Zettel', '21-Mind palaces.md');
      const places = path.join(vault, 'Quick', 'Places.md');
      for (let i = 0; i < 60 && !(require('node:fs').existsSync(renamedFile) && readFileSync(places, 'utf8').includes('[[21-Mind palaces]]')); i++) await wait(100);
      const renamed = require('node:fs').existsSync(renamedFile) && readFileSync(renamedFile, 'utf8').includes('# Mind palaces')
        && readFileSync(places, 'utf8').includes('[[21-Mind palaces]]') && !require('node:fs').existsSync(file);
      const uidRepaired = readFileSync(path.join(vault, 'Quick', 'Canon.md'), 'utf8').includes('uid: abc123')
        && !readFileSync(path.join(vault, 'Quick', 'Canon copy.md'), 'utf8').includes('uid: abc123');
      const boardsProblem = await run('document.body.innerText.includes("boards could not follow")');
      const boardsFile = path.join(vault, '.kaster-boards.json');
      const pinFollowed = readFileSync(boardsFile, 'utf8').includes('"Zettel/21-Mind palaces"');
      // Save As from Places: the native dialog is answered with a new name in the same folder.
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Places')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("for the method")', 'Places to open');
      const copy = path.join(vault, 'Quick', 'Places copy.md');
      require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: true, shiftKey: true, bubbles: true })); 0`);
      for (let i = 0; i < 60 && !require('node:fs').existsSync(copy); i++) await wait(100);
      const savedAs = require('node:fs').existsSync(copy) && readFileSync(copy, 'utf8').includes('kaster_filename: explicit')
        && readFileSync(copy, 'utf8').includes('for the method');
      // Print the open card: the job goes to a PDF instead of the system print dialog.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', metaKey: true, bubbles: true })); 0`);
      await waitFor('Boolean(document.querySelector("dialog.print-dialog[open]"))', 'the print dialog');
      await run(`(() => { const form = document.querySelector('dialog.print-dialog[open] form'); form.requestSubmit([...form.querySelectorAll('button')].find(b => b.classList.contains('primary') || (b.type === 'submit' && b.value !== 'cancel'))); })(); 0`);
      await waitFor('document.body.innerText.includes("Print job completed")', 'the print job');
      const printedPDF = readFileSync(printFile);
      const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(printedPDF.toString('latin1'));
      const printed = printedPDF.subarray(0, 5).toString() === '%PDF-' && Boolean(box) && printedPDF.length > 20000
        && Math.abs(Math.min(+box[1], +box[2]) - 216) < 2 && Math.abs(Math.max(+box[1], +box[2]) - 360) < 2;
      // Boards open in the main window (Option-B) and show the board from the vault.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', altKey: true, metaKey: true, bubbles: true })); 0`);
      await waitFor('document.body.innerText.includes("Smoke board")', 'the board to show');
      const boardsShown = true;
      // A card written by another app appears in the library without a refresh.
      writeFileSync(path.join(vault, 'Quick', 'Outside.md'), '# Written outside\n\nFrom another app.\n');
      await waitFor('document.body.innerText.includes("Written outside")', 'the outside card to appear');
      await wait(300);
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      // Closing asks the page first; with nothing unsaved it confirms and the window closes.
      let closeAttempts = 0;
      window.on('close', () => { closeAttempts++; });
      const closed = new Promise(resolve => window.once('closed', () => resolve(true)));
      window.close();
      const closedOK = await Promise.race([closed, wait(5000).then(() => false)]) && closeAttempts === 2;
      const ok = savedOK && recovered && !previewProblem && createdOK && renamed && !boardsProblem && pinFollowed && savedAs && printed && uidRepaired && boardsShown && closedOK;
      console.log(JSON.stringify({ listed: true, recovered, opened: true, saved: savedOK, previewed: !previewProblem, created: created ?? false, backlinks: true, renamed, boardsFollowed: !boardsProblem && pinFollowed, savedAs, printed, uidRepaired, boardsShown, watched: true, closed: closedOK, closeAttempts, errors }, null, 1));
      app.exit(ok ? 0 : 1);
    } catch (error) {
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      console.error(error.message, JSON.stringify({ errors, body: (await run('document.body.innerText').catch(() => '')).slice(0, 600) }));
      app.exit(1);
    }
  })();
}
