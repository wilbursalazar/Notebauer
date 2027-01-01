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
  // The smoke windows appear on the real screen and take focus, so someone typing or moving the mouse
  // during a run sends real input into them (a stray letter in a card, a hover in the wrong place).
  // On macOS, say so when a run fails after real input, so it isn't read as an app bug.
  const idleSeconds = () => {
    if (process.platform !== 'darwin') return Infinity;
    const out = spawnSync('ioreg', ['-c', 'IOHIDSystem'], { encoding: 'utf8' }).stdout ?? '';
    const match = out.match(/"HIDIdleTime" = (\d+)/);
    return match ? Number(match[1]) / 1e9 : Infinity;
  };
  const started = Date.now();
  try {
    const child = spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 150000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
    if (process.exitCode && idleSeconds() < (Date.now() - started) / 1000) {
      console.log('Note: the keyboard or mouse was used during this run; its windows take real input. Rerun without touching the Mac before treating this as an app bug.');
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow } = require('electron');
  // Keep real input out of the test windows, so someone working on the Mac during a run doesn't type into
  // them: they never become the key window and ignore the real mouse. The test drives them with
  // executeJavaScript, insertText and sendInputEvent, which don't need OS focus.
  // NOTEBAUER_SMOKE_FOCUS=1 restores normal windows.
  if (process.env.NOTEBAUER_SMOKE_FOCUS !== '1') app.on('browser-window-created', (_event, win) => {
    win.setFocusable(false);
    win.setIgnoreMouseEvents(true);
  });
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.basename(profile).startsWith('notebauer-universal-smoke-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Smoke Vault');
  mkdirSync(path.join(vault, 'Zettel'), { recursive: true });
  if (process.env.NOTEBAUER_MAP_DROP === 'isolate') writeFileSync(path.join(vault, 'Zettel', '21a Outside.md'), "---\ncard_id: '21a'\n---\n# Outside group");
  mkdirSync(path.join(vault, 'Research'), { recursive: true });
  mkdirSync(path.join(vault, 'Workspaces', 'Exposition'), { recursive: true });
  writeFileSync(path.join(vault, 'Zettel', '21 Memory palaces.md'), "---\ncard_id: '21'\ncolor: blue\n---\n# Memory palaces\n\n#memory Loci turn places into an index.\n");
  writeFileSync(path.join(vault, 'Zettel', 'Stacked note.md'), '# Stacked note\n\nIn a stack on the board.\n\n| Notes | Tasks |\n| --- | --- |\n|  | - [ ] Read |\n');
  writeFileSync(path.join(vault, 'Research', 'Eco on reading cards.md'), '# Eco on reading cards\n\n## Quotation\n\n> Read slowly.\n');
  if (process.env.NOTEBAUER_FOLDERS) {
    mkdirSync(path.join(vault, 'Project', 'Sources'), { recursive: true });
    writeFileSync(path.join(vault, 'Project', 'Sources', 'Interior.md'), '# Waypoint inside');
    writeFileSync(path.join(vault, 'Project', 'Sources', 'Waypoint.pdf'), '%PDF-1.4');
    writeFileSync(path.join(vault, 'Outside.md'), '# Waypoint outside');
  }
  if (process.env.NOTEBAUER_PRODUCTION) {
    mkdirSync(path.join(vault, 'Proofs'));
    writeFileSync(path.join(vault, 'Proofs', 'Long.md'), '# Long\n\n' + 'A paragraph for review. '.repeat(130));
    writeFileSync(path.join(vault, 'Proofs', 'Short.md'), '# Short\n\n![Absent](absent.png)');
    writeFileSync(path.join(vault, 'Proofs', 'Upright.md'), '---\norientation: portrait\n---\n# Upright');
  }
  mkdirSync(path.join(vault, 'Quick'));
  if (process.env.NOTEBAUER_SIDEBAR) {
    for (const name of ['One', 'Two']) mkdirSync(path.join(vault, 'Quick', name));
  }
  writeFileSync(path.join(vault, 'Quick', 'Diagram card.md'), '# Diagram card\n\nBefore the drawing.\n');
  writeFileSync(path.join(vault, 'Quick', 'Places.md'), '# Places\n\nSee [[21 Memory palaces]] for the method.\n');
  // A card copied in Finder carries its original's uid; the copy gets its own when the library loads.
  writeFileSync(path.join(vault, 'Quick', 'Canon.md'), '---\nuid: abc123\n---\n# Canon\n');
  writeFileSync(path.join(vault, 'Quick', 'Canon copy.md'), '---\nuid: abc123\n---\n# Canon\n');
  // An Index subject (cardify_index), listed in the Index sheet with the card it points to.
  mkdirSync(path.join(vault, 'Index'));
  writeFileSync(path.join(vault, 'Index', 'Memory.md'), '---\ncardify_index: true\n---\n# Memory\n\n[[21 Memory palaces]]\n');
  writeFileSync(path.join(vault, 'Workspaces', 'Exposition', 'Draft.md'), '# Draft\n\nManuscript content.\n\n## Opening\n\nThe first section.\n');
  if (process.env.NOTEBAUER_AUTHOR) {
    if (process.env.NOTEBAUER_BOOKS) {
      const folder = path.join(vault, 'Workspaces', 'Exposition', 'Volume');
      mkdirSync(folder);
      for (const name of ['Alpha', 'Beta']) writeFileSync(path.join(folder, name + '.md'), '# ' + name + '\n\nChapter text.');
      if (process.env.NOTEBAUER_BOOKS === 'duplicate') writeFileSync(path.join(folder, 'Notes.md'), '# Notes\n\nTop chapter.');
      mkdirSync(path.join(folder, 'Part'));
      writeFileSync(path.join(folder, 'Part', 'Sources.md'), '# Sources\n\nSources.');
      writeFileSync(path.join(folder, 'Part', 'Notes.md'), '# Notes\n\nNested chapter.');
      writeFileSync(path.join(folder, '.kaster-order'), 'Beta.md\nAlpha.md\nPart\n');
    }
    const root = process.env.NOTEBAUER_WORKSHOPS || path.join(__dirname, '../../packages/workshops');
    for (const id of ['writers-workshop', 'researchers-workshop', ...(process.env.NOTEBAUER_ZOTERO_HIGHLIGHTS ? ['zotero-highlights'] : [])]) {
      require('node:fs').cpSync(path.join(root, id), path.join(vault, 'Notebauer', 'Add-ons', id), { recursive: true });
    }
    mkdirSync(path.join(vault, 'Bibliography'));
    writeFileSync(path.join(vault, 'Bibliography', 'Augustine.md'), '# Augustine — Confessions\n\nSource: Augustine, *Confessions*.\n');
    writeFileSync(path.join(vault, 'Workspaces', 'Exposition', 'Translation.md'), '# Translation\n\nSecond chapter.\n');
  }
  writeFileSync(path.join(vault, '.kaster-boards.json'), JSON.stringify([{ id: '980E3071-AF1F-43B4-80F9-4CB063FD2DB6', name: 'Smoke board',
    pins: [{ path: 'Zettel/21 Memory palaces', position: [40, 40] }, { path: 'Zettel/Stacked note', position: [0, 0], pileID: 'A1B2C3D4-0000-4000-8000-000000000001' }],
    freeform: true, snap: false, sourceFolder: 'Zettel', groups: [], piles: [{ id: 'A1B2C3D4-0000-4000-8000-000000000001', title: 'Sources', position: [320, 40] }] }]));
  if (process.env.NOTEBAUER_SIDEBAR) {
    const file = path.join(vault, '.kaster-boards.json');
    const [board] = JSON.parse(readFileSync(file, 'utf8'));
    board.pins.push({ ...board.pins[1] }, { ...board.pins[1], path: 'Zettel/Missing' });
    const stale = 'A1B2C3D4-0000-4000-8000-000000000002';
    board.piles.push({ ...board.piles[0], id: stale, title: 'Departed' });
    board.pins.push({ ...board.pins[1], path: 'Zettel/Gone', pileID: stale });
    writeFileSync(file, JSON.stringify([board]));
  }
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  // A draft left unsaved in the Research card by the previous session.
  const eco = '# Eco on reading cards\n\n## Quotation\n\n> Read slowly.\n';
  const key = createHash('sha256').update(realpathSync(vault)).digest('hex');
  mkdirSync(path.join(profile, 'recovery'));
  writeFileSync(path.join(profile, 'recovery', `${key}.json`), JSON.stringify({
    id: 'Research/Eco on reading cards.md', kind: null, baseline: eco, text: eco + '\nRecovered sentence.\n' }));
  const printFile = path.join(profile, 'printed.pdf');
  process.env.NOTEBAUER_PRINT_TO_PDF = printFile;
  // A paired browser clipper, on a port of its own.
  writeFileSync(path.join(profile, 'clipper-pairing'), 'smoke-pairing-code');
  process.env.NOTEBAUER_CLIPPER_PORT = String(40000 + (process.pid % 20000));
  // Keep painting while the test window is covered by other apps: Chromium otherwise treats an
  // occluded window as hidden and stops animation frames, which stalled previews and menus.
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  process.env.NOTEBAUER_NO_GLOBALS = '1'; // no menu-bar item or system-wide shortcut during the test
  require('./main.cjs');
  app.on('window-all-closed', () => {}); // keep running so the test can report after the window closes
  // Windows and Linux quit when the last window closes (main.cjs); the test closes the main window
  // part way through, so it holds quitting until it reports (app.exit at the end isn't held).
  if (process.platform !== 'darwin') app.on('will-quit', event => event.preventDefault());

  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const errors = [];
    const page = window.webContents;
    page.on('console-message', event => { if (event.level === 'error' || event.level === 'warning') errors.push(event.message); });
    if (process.env.SMOKE_TRACE) page.on("console-message", event => { if (/is not a function|STACK/.test(event.message)) console.error("TRACE", event.message, event.sourceId, event.lineNumber, new Date().toISOString()); });
        const run = code => page.executeJavaScript(code);
    const progress = label => process.env.NOTEBAUER_SMOKE_PROGRESS && require('node:fs').appendFileSync(process.env.NOTEBAUER_SMOKE_PROGRESS, `${label}\n`);
    let traced = false;
    const waitFor = async (code, label, tries = 100) => {
      progress(label);
      if (process.env.SMOKE_TRACE) { console.error('STEP', label, new Date().toISOString()); if (!traced) traced = await run('window.onerror = (m, c, l, co, e) => { console.error("STACK " + c + " " + (e && e.stack)); return false; }; true').catch(() => false); }
      for (let i = 0; i < tries; i++) { if (await run(code).catch(() => false)) return; await wait(100); }
      if (process.env.SMOKE_DEBUG) writeFileSync(process.env.SMOKE_DEBUG, (await page.capturePage()).toPNG());
      throw new Error(`Timed out waiting for ${label}`);
    };
    // ⌘, opens Settings. A dialog closed with close() fires its close event a moment later, and a
    // reopen before it lands is shut again (Settings builds some tabs only while open): wait for the
    // close to settle, then press ⌘, until the dialog is really open.
    const openSettings = async () => {
      await waitFor('!document.querySelector("dialog.chrome-settings[open]")', 'Settings to close');
      await wait(150);
      for (let i = 0; i < 5 && !await run('Boolean(document.querySelector("dialog.chrome-settings[open]"))'); i++) {
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', metaKey: true, bubbles: true })); 0`);
        await wait(250);
      }
      await waitFor('Boolean(document.querySelector("dialog.chrome-settings[open]"))', 'Settings to open');
    };
    try {
      let railCustomized = false;
      await waitFor('document.body.innerText.includes("Memory palaces")', 'the library to list cards');
      // The card list is one Tab stop (arrow keys move inside), and Open Beside is not a Tab stop.
      const listTabStops = await run('[...document.querySelectorAll("#cards button")].filter(b => b.tabIndex >= 0).length');
      assert.equal(listTabStops, 1, 'the card list should be a single Tab stop');
      await waitFor('document.body.innerText.includes("Recovered unsaved writing")', 'the draft to be recovered');
      for (let i = 0; i < 100 && readFileSync(path.join(vault, 'Quick', 'Canon copy.md'), 'utf8').includes('uid: abc123'); i++) await wait(100);
      await wait(500);
      assert.ok(await run('document.querySelector(".cm-content").textContent.includes("Recovered sentence.")'), 'recovered text in the editor');
      const text = await run('document.body.innerText');
      assert.ok(text.includes('Eco on reading cards'), 'Research card listed');
      // The status bar names the open card's folder, as Swift's statusLocation does (the recovered card is in Research).
      assert.equal(await run('document.querySelector(".file-crumbs button:last-of-type")?.textContent.trim()'), 'Research', 'status bar shows the card\'s folder');
      // Leaving the recovered draft asks before discarding it; answer yes so the test can go on.
      await run('window.confirm = message => { window.smokeAsked = message; return true; }; 0');
      const openStoredTable = async () => {
        await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Stacked note')).click(); 0`);
        await waitFor('Boolean(document.querySelector(".nb-table-input")) && !document.querySelector(".cm-content").cmTile.view.state.readOnly', 'saved table unlocked');
      };
      await openStoredTable();
      const storedCell = 'document.querySelector(".nb-table td textarea")';
      assert.equal(await run(storedCell + '.readOnly'), false, 'saved cell should unlock with the editor');
      assert.equal(await run('document.querySelector(".nb-cell-line input").disabled'), false, 'saved task should unlock');
      await run(storedCell + '.focus(); 0');
      await page.insertText('Writable');
      await run('document.activeElement.blur(); 0');
      const storedPath = path.join(vault, 'Zettel', 'Stacked note.md');
      for (let i = 0; i < 60 && !readFileSync(storedPath, 'utf8').includes('Writable'); i++) await wait(100);
      assert.ok(readFileSync(storedPath, 'utf8').includes('Writable'), 'saved table edit reaches disk');
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Memory palaces')).click()`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'the card to open in the editor');
      if (process.env.NOTEBAUER_SETTINGS) {
        await openSettings();
        const find = 'document.querySelector(".settings-search input")';
        await waitFor(`!!${find}`, 'settings search');
        const tabs = 'document.querySelectorAll(".chrome-settings-tabs [role=tab]")';
        const shot = async name => {
          await wait(250);
          if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT + name + '.png', (await page.capturePage()).toPNG());
        };
        assert.equal(await run(tabs + '.length'), 11);
        await shot('general');
        await run(`document.querySelector('#settings-tab-general').dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true }));0`);
        await waitFor('document.activeElement.id === "settings-tab-library"', 'keyboard navigation');
        await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'f', metaKey:true, bubbles:true }));0`);
        await waitFor(`document.activeElement === ${find}`, 'settings search shortcut');
        for (const [term, label] of [['outline','Exposition'], ['margins','Printing'], ['Zotero','Reader'], ['snapshots','Vault'], ['shortcut','Capture'], ['writing history','Add-ons']]) {
          await run(find + '.focus();0');
          await page.insertText(term);
          await waitFor(`${tabs}.length === 1 && ${tabs}[0].textContent.includes("${label}")`, term + ' category');
          await run(`${find}.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', bubbles:true }));0`);
          await waitFor(`document.querySelector("#settings-panel h2")?.textContent.includes("${label}")`, term + ' panel');
          if (term === 'outline') await shot('manuscripts');
        }
        window.setBounds({ x: 0, y: 0, width: 740, height: 540 });
        await wait(300);
        for (const index of [0,1,2,3,4,5,6,7,8,9,10]) {
          await run(`${tabs}[${index}].click();0`);
          await wait(130);
          assert.ok(await run(`(() => {
            const panel = document.querySelector('#settings-panel');
            const dialog = document.querySelector('.chrome-settings');
            return panel.scrollWidth <= panel.clientWidth + 1 && dialog.querySelector('footer button').getBoundingClientRect().bottom <= innerHeight;
          })()`), 'settings fit in a small window, tab ' + index);
        }
        await shot('compact');
        console.log('Settings search, category selection and layout passed');
        app.exit(0);
        return;
      }
      if (process.env.NOTEBAUER_FOLDERS) {
        const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click();0');
        const key = letter => run(`window.dispatchEvent(new KeyboardEvent("keydown",{key:"${letter}",code:"Key${letter.toUpperCase()}",metaKey:true,altKey:true,bubbles:true}));0`);
        assert.ok(await run(`!!document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]')`));
        assert.ok(!await run('document.querySelector("#cards").innerText.includes("Waypoint inside")'));
        await click('[data-path="Project"] .library-disclosure');
        await click('[data-path="Project/Sources"]');
        await waitFor('!!document.querySelector(".folder-media li")', 'project PDF beside notes');
        await click('.library-card[title="Project/Sources/Interior.md"]');
        await waitFor('document.querySelector(".file-crumbs button:last-of-type")?.title === "Project/Sources"', 'nested breadcrumbs');
        await key('f');
        await waitFor('document.activeElement.id === "search"', 'folder search');
        await page.insertText('Waypoint');
        await waitFor('document.querySelector("#cards").innerText.includes("Waypoint inside")', 'local match');
        assert.ok(!await run('document.querySelector("#cards").innerText.includes("Waypoint outside")'));
        await click('.search-scope button:last-child');
        await waitFor('document.querySelector("#cards").innerText.includes("Waypoint outside")', 'vault match');
        await run('document.querySelector("#search").select();0');
        await page.insertText('outsdie waypoint'); // any order, and a slip
        await waitFor('document.querySelector("#cards").innerText.includes("Waypoint outside") && !document.querySelector("#cards").innerText.includes("Waypoint inside")', 'words in any order, one mistyped');
        await click('.file-crumbs button[title="Project"]');
        await waitFor(`!!document.querySelector('[data-path="Project"][aria-selected="true"]')`, 'parent folder');
        await key('n');
        await waitFor('document.querySelector(".cm-content").cmTile.view.state.doc.length === 0', 'new project exposition');
        await page.insertText('# Project chapter');
        await waitFor('document.querySelector("#cards").innerText.includes("Project chapter")', 'project exposition listed');
        const chapter = path.join(vault, 'Project', 'Project chapter.md');
        assert.match(readFileSync(chapter, 'utf8'), /notebauer_kind: manuscript/);
        await click('.chrome-rail-button[aria-label^="Unfiled"]');
        await waitFor('document.querySelector("#cards").innerText.includes("Waypoint outside")', 'unfiled notes');
        assert.ok(!await run('document.querySelector("#cards").innerText.includes("Project chapter")'));
        await click('[data-path="Research"]');
        await run(`localStorage.setItem('new-card-type','quick'); window.dispatchEvent(new KeyboardEvent('keydown',{key:'n',code:'KeyN',metaKey:true,bubbles:true}));0`);
        const editor = 'document.querySelector(".cm-content").cmTile.view';
        await waitFor(`${editor}.state.doc.toString().trim().endsWith("#")`, 'quick draft in research');
        await page.insertText('Filed quick');
        await waitFor('document.querySelector("#cards").innerText.includes("Filed quick")', 'saved quick card');
        const quick = path.join(vault, 'Research', 'Filed quick.md');
        assert.match(readFileSync(quick, 'utf8'), /notebauer_kind: quick/);
        await click('[data-path="Project"]');
        await click('.library-card[title="Project/Project chapter.md"]');
        await waitFor('document.querySelector("#exposition-research")?.innerText.includes("Project chapter")', 'project exposition reopened with its Research outline');
        if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
        assert.equal(await run('!!document.querySelector(".media-kinds")'), false);
        const source = path.join(profile, 'Project source.pdf');
        const paper = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
        await paper.loadURL('data:text/html,' + encodeURIComponent('<p>Local project source</p>'));
        writeFileSync(source, await paper.webContents.printToPDF({}));
        paper.destroy();
        const dropPdf = async selector => {
          await run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block:'nearest', behavior:'instant' });0`);
          await wait(200);
          const spot = await run(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            const box = el.getBoundingClientRect();
            return { x: Math.round(box.x + 35), y: Math.round(box.y + 12) };
          })()`);
          assert.ok(await run(`!!document.elementFromPoint(${spot.x},${spot.y})?.closest(${JSON.stringify(selector)})`), selector);
          page.debugger.attach('1.3');
          try {
            const data = { items: [], files: [source], dragOperationsMask: 1 };
            for (const type of ['dragEnter', 'dragOver', 'drop']) await page.debugger.sendCommand('Input.dispatchDragEvent', { type, ...spot, data });
          } finally { page.debugger.detach(); }
        };
        await dropPdf('#cards');
        await waitFor(`!!document.querySelector('.folder-media [title="Project/Project source.pdf"]')`, 'PDF dropped in project list');
        await dropPdf('[data-path="Research"]');
        for (let i = 0; i < 50 && !require('node:fs').existsSync(path.join(vault, 'Research', 'Project source.pdf')); i++) await wait(100);
        assert.deepEqual(readFileSync(path.join(vault, 'Research', 'Project source.pdf')), readFileSync(source));
        await click('.folder-media [title="Project/Project source.pdf"]');
        await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Local project source"))', 'project PDF opened');
        assert.deepEqual(readFileSync(path.join(vault, 'Project', 'Project source.pdf')), readFileSync(source));
        assert.ok(!await run('!!document.querySelector(".reader-highlights")'), 'beside the writing the page has the room');
        await click('.reader [aria-label="Highlights"]');
        const panel = await run(`(() => {
          const r = document.querySelector('.reader-highlights').getBoundingClientRect();
          return {x:Math.floor(r.left+20),y:Math.floor(r.top+30)};
        })()`);
        for (const deltaY of [-160,160]) {
          page.sendInputEvent({ type:'mouseWheel', ...panel, deltaX:0, deltaY, canScroll:true });
          await wait(200);
          assert.equal(await run('window.scrollY'),0,'window stays put');
        }
        assert.ok(await run('document.scrollingElement.scrollHeight<=innerHeight'),'no outer scrollbar');
        await run('document.querySelector(".reader-highlights").scrollTop = 0;0');

        const clipBody = JSON.stringify({ title: 'Smoke article', text: 'Smoke heading\nA clipped sentence.\nThe rest of the page.', selection: false, source: "https://example.com/smoke",
          author: 'Clip Author', published: '2026-12-05', headings: [{ text: 'Smoke heading', level: 2 }] });
        const clipStatus = await new Promise((resolve, reject) => {
          const request = require('node:http').request({ host: '127.0.0.1', port: Number(process.env.NOTEBAUER_CLIPPER_PORT), path: '/clip', method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(clipBody), Origin: 'chrome-extension://smoke', 'X-Notebauer-Clipper': 'smoke-pairing-code' } },
            response => { response.resume(); resolve(response.statusCode); });
          request.on('error', reject);
          request.end(clipBody);
        });
        assert.equal(clipStatus,202);
        await waitFor('document.querySelector(".capture-dialog .primary")?.textContent==="Save Source"', 'full text capture');
        await click('.capture-dialog .primary');
        await waitFor('!!document.querySelector(".web-study article h2")','study source opened');
        assert.equal(await run('document.querySelector(".web-study h2").textContent'),'Smoke heading');
        const clips = path.join(vault,'Attachments','Web Clips');
        assert.deepEqual(require('node:fs').readdirSync(clips),['Smoke article.webclip']);
        const research = path.join(vault,'Research');
        const prior = require('node:fs').readdirSync(research);
        await run(`(() => {
          const p=document.querySelector('.web-study p');
          const r=document.createRange(); r.selectNodeContents(p);
          window.getSelection().removeAllRanges(); window.getSelection().addRange(r);
          p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
        })()`);
        await waitFor('!!document.querySelector(".web-study .primary:enabled")','quote selection');
        await click('.web-study .primary');
        await waitFor('document.querySelector(".web-study footer").textContent.includes("saved with citation")','card saved');
        const files = require('node:fs').readdirSync(research).filter(f=>!prior.includes(f));
        assert.equal(files.length,1);
        const quote = readFileSync(path.join(research,files[0]),'utf8');
        for (const part of ['Clip Author','example.com/smoke','A clipped sentence.', '.webclip#page=2']) assert.ok(quote.includes(part),quote);
        console.log('Web source capture, passage and citation passed');

        console.log('Mixed project, breadcrumbs, scoped search, draft destinations, reopening, PDF import and Unfiled passed');
        app.exit(0);
        return;
      }
      if (process.env.NOTEBAUER_RESEARCH) {
        await run(`(() => {
          Object.defineProperty(navigator, 'clipboard', { value: { writeText: async link => { window.copied = link; } } });
          const view = document.querySelector('.cm-content').cmTile.view;
          const anchor = view.state.doc.toString().indexOf('Loci turn');
          view.focus();
          view.dispatch({ selection: { anchor, head: anchor + 9 } });
        })()`);
        await wait(180);
        await run(`(() => {
          const view = document.querySelector('.cm-content').cmTile.view;
          const box = view.coordsAtPos(view.state.selection.main.from + 2);
          view.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, button:2, clientX:box.left, clientY:box.top+4 }));
        })()`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(b => b.textContent === "Copy Passage Link")', 'copy passage command');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(b => b.textContent === "Copy Passage Link").click(); 0');
        await waitFor('window.copied?.includes("#^nb-")', 'copied passage');
        const anchor = (await run('window.copied')).split('#')[1].slice(0, -2);
        assert.ok(readFileSync(path.join(vault, 'Zettel', '21 Memory palaces.md'), 'utf8').includes(anchor));
        console.log('Passage link saved and copied');
        app.exit(0);
        return;
      }
      const toggleSource = () => run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', altKey: true, metaKey: true })); 0`);
      const metadataButton = 'document.querySelector(".editor-metadata-bar button")';
      const rawCard = 'document.querySelector(".cm-content").cmTile.view.state.doc.toString()';
      const originalCard = await run(rawCard);
      await toggleSource();
      await waitFor('!!document.querySelector(".nb-source-mode")', 'source mode');
      assert.equal(await run(metadataButton + '?.textContent'), 'Show Metadata');
      assert.equal(await run('document.querySelector(".cm-content").textContent.includes("card_id:")'), false);
      await run(metadataButton + '.click()');
      await waitFor('document.querySelector(".cm-content").textContent.includes("card_id:")', 'visible source metadata');
      await run(metadataButton + '.click()');
      await waitFor('!document.querySelector(".cm-content").textContent.includes("card_id:")', 'hidden source metadata');
      await toggleSource();
      await waitFor('!!document.querySelector(".nb-live-mode")', 'return to live mode');
      assert.equal(await run(rawCard), originalCard, 'metadata visibility preserves the full card');
      if (process.env.NOTEBAUER_TOOLBAR) await run(`localStorage.setItem('addon-on:writing-history', '1'); window.dispatchEvent(new Event('notebauer-official-addons')); 0`);
      const bounds = window.getBounds();
      window.setBounds({ x: 0, y: 0, width: 850, height: bounds.height });
      if (process.env.NOTEBAUER_SIDEBAR) {
        for (const folder of ['Quick', 'Zettel', 'Quick']) {
          await run(`document.querySelector('.library-folder[data-path="${folder}"]').click(); 0`);
          await waitFor(`!!document.querySelector('.library-folder[data-path="${folder}"][aria-selected=true]')`, 'selected folder');
          await run(`document.querySelector('.chrome-places [aria-label="Exposition"]').click(); 0`);
          await waitFor(`!!document.querySelector('.expo-list') && !!document.querySelector('.chrome-places [aria-label="Exposition"][aria-pressed=true]')`, 'writing list');
          assert.equal(await run('document.querySelectorAll(".library-results .folder-browser").length'), 0, 'Cards folders left in Exposition');
          await run(`document.querySelector('.chrome-places [aria-label="Cards"]').click(); 0`);
          await waitFor(`!document.querySelector('.expo-list') && !!document.querySelector('#cards') && !!document.querySelector('.chrome-places [aria-label="Cards"][aria-pressed=true]')`, 'back to cards');
          assert.equal(await run('document.querySelectorAll(".library-results .folder-browser").length'), 1, 'exactly one folder list');
        }
        const folderKey = (key, parent = false) => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
          key:${JSON.stringify(key)}, bubbles:true, cancelable:true, ${process.platform === 'darwin' ? 'metaKey' : 'ctrlKey'}:${parent}
        }));0`);
        await run(`document.querySelector('.library-folder[data-path="Quick"]').focus();0`);
        await folderKey('ArrowRight');
        await waitFor(`!!document.querySelector('.library-folder[data-path="Quick/Two"]')`, 'expanded Quick');
        await folderKey('ArrowRight');
        await waitFor('document.activeElement.dataset.path === "Quick/One"', 'first child');
        await folderKey('ArrowDown');
        await waitFor('document.activeElement.dataset.path === "Quick/Two"', 'second child');
        await folderKey('ArrowUp', true);
        await waitFor(`!!document.querySelector('.library-folder[data-path="Quick"][aria-selected=true]')`, 'selected parent');
        assert.equal(await run('document.activeElement.dataset.path'), 'Quick', 'parent shortcut keeps focus on the selected folder');
        await folderKey('Enter');
        assert.equal(await run('document.querySelector(".library-folder[aria-selected=true]").dataset.path'), 'Quick');
        await run(`document.querySelector('.library-folder[data-path="Zettel"] .library-disclosure').click();0`);
        await waitFor(`!!document.querySelector('.library-folder[data-path^=":stack:"]')`, 'stack visible');
        assert.deepEqual(await run(`[...document.querySelectorAll('.library-folder[data-path^=":stack:"]')].map(row=>row.textContent)`), ['Sources1'], 'only available, unique cards count toward folder stacks');
        await run(`document.querySelector('.library-folder[data-path^=":stack:"]').click();0`);
        await waitFor(`!!document.querySelector('.library-folder[data-path^=":stack:"][aria-selected=true]')`, 'selected stack');
        const focusTarget = process.env.NOTEBAUER_SIDEBAR === 'away' ? '.chrome-places [aria-label="Cards"]' : '.library-folder[data-path^=":stack:"]';
        await run(`document.querySelector('${focusTarget}').focus();0`);
        const boardFile = path.join(vault, '.kaster-boards.json');
        const [currentBoard] = JSON.parse(readFileSync(boardFile, 'utf8'));
        currentBoard.pins = currentBoard.pins.filter(pin => pin.path !== 'Zettel/Stacked note');
        writeFileSync(boardFile, JSON.stringify([currentBoard]));
        await run(`window.dispatchEvent(new Event('notebauer-boards-changed'));0`);
        await waitFor(`!document.querySelector('.library-folder[data-path^=":stack:"]')`, 'empty stack hidden');
        await waitFor(`document.querySelector('.library-folder[aria-selected=true]')?.dataset.path === 'Zettel'`, 'return to parent when selected stack empties');
        await waitFor(`document.querySelector('#cards')?.textContent.includes('Memory palaces')`, 'parent cards visible');
        if (process.env.NOTEBAUER_SIDEBAR === 'away') {
          assert.ok(await run(`document.activeElement.matches('${focusTarget}')`), 'background refresh must leave focus outside the tree');
        } else {
          assert.equal(await run('document.activeElement.dataset.path'), 'Zettel', 'keyboard focus follows the removed stack');
          await folderKey('ArrowUp');
          await waitFor('document.activeElement.dataset.path === "Research"', 'continue navigating after stack removal');
        }
        console.log('Repeated sidebar switches passed');
        app.exit(0); return;
      }
      // The workspace switch (Cards, Manuscripts, Flashcards) stays in the ribbon; a manuscript keeps the same layout.
      await run('document.querySelector(".chrome-places [aria-label=\\"Exposition\\"]").click()');
      await waitFor('!!document.querySelector(\'.chrome-ribbon [aria-label="Exposition actions"]\') && !!document.querySelector(".expo-list, .expo-empty")', 'exposition toolbar and writing sidebar');
      assert.ok(await run(`(() => {
        const bar = document.querySelector('.chrome-ribbon');
        const rect = bar.getBoundingClientRect();
        const fits = [...bar.querySelectorAll('button')].every(button => {
          const box = button.getBoundingClientRect();
          return box.top >= rect.top && box.bottom <= rect.bottom && box.right <= rect.right;
        });
        return fits && !bar.querySelector('.manuscript-chooser') && bar.querySelectorAll('.chrome-places .chrome-type').length === 3 &&
          bar.querySelector('.chrome-places [aria-label="Exposition"]').getAttribute('aria-pressed') === 'true' &&
          !document.querySelector('.exposition-titlebar');
      })()`), 'exposition toolbar controls fit at 850px');
      await run(`document.querySelector('[aria-label="Exposition actions"]').click()`);
      await waitFor('!!document.querySelector(".chrome-menu-list")', 'exposition actions');
      assert.ok(await run('document.querySelector(".chrome-menu-list").getBoundingClientRect().right <= innerWidth'), 'exposition menu fits window');
      await run(`document.querySelector('[aria-label="Exposition actions"]').click()`);
      if (process.env.NOTEBAUER_SWITCH) {
        const old = path.join(vault, 'Zettel', '21 Memory palaces.md');
        require('node:fs').renameSync(old, old + '.gone');
        await run(`document.querySelector('.chrome-places [aria-label="Cards"]').click()`);
        await waitFor('!document.querySelector(".expo-list")', 'return to Cards with stale previous tab');
        console.log('Stale Cards switch passed');
        app.exit(0);
        return;
      }
      if (process.env.NOTEBAUER_TOOLBAR || process.env.NOTEBAUER_PRODUCTION) {
        assert.equal(await run('!!document.querySelector(".manuscript-chapter-tabs")'), false);
        const toggleOutline = async enabled => {
          await openSettings();
          await run('document.querySelector("#settings-tab-manuscripts").click();0');
          await waitFor('!!document.querySelector("#settings-panel input[role=switch]")', 'outline preference');
          await run('document.querySelector("#settings-panel input[role=switch]").click();0');
          await waitFor(`!!document.querySelector(".section-nav") === ${enabled}`, 'outline preference applied');
          await run('document.querySelector("dialog.chrome-settings").close();0');
        };
        await toggleOutline(true);
        if (process.env.NOTEBAUER_TOOLBAR) {
          await run('document.querySelector(".section-nav .toggle-fold").click();0');
          await waitFor('!!document.querySelector(".cm-foldPlaceholder")', 'fold before hiding outline');
          await toggleOutline(false);
          await waitFor('!document.querySelector(".cm-foldPlaceholder")', 'hidden outline leaves no folded prose');
          await waitFor('document.querySelector("#exposition-research")?.innerText.includes("Opening")', 'Research outline kept');
          await openSettings();
          await run(`document.querySelector("#settings-tab-general").click();0`);
          await run(`(() => {
            const select = [...document.querySelectorAll("#settings-panel select")].find(el => el.parentElement.textContent.includes("Interface zoom"));
            select.value = "1.5";
            select.dispatchEvent(new Event("change", { bubbles:true }));
          })()`);
          await run('document.querySelector("dialog.chrome-settings").close();0');
          await waitFor('localStorage.getItem("interface-zoom") === "1.5"', '150% interface zoom');
          for (const width of [1564, 1050, 850]) {
            window.setBounds({ x: 0, y: 0, width, height: bounds.height });
            await wait(450);
            const layout = await run(`(() => {
              const bar = document.querySelector('.chrome-ribbon');
              const rect = bar.getBoundingClientRect();
              const modes = bar.querySelector('.chrome-types').getBoundingClientRect();
              const buttons = [...bar.querySelectorAll('button')].map(b => b.getBoundingClientRect());
              return { width: rect.width, inset: Math.min(modes.top - rect.top, rect.bottom - modes.bottom),
                fits: buttons.every(b => b.left >= 0 && b.right <= rect.right && b.bottom <= rect.bottom && b.top >= rect.top) };
            })()`);
            console.log(width, layout);
            if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT + width + '.png', (await page.capturePage()).toPNG());
            assert.ok(layout.inset >= 2 && layout.fits, 'button margins at ' + width);
          }
          app.exit(0);
          return;
        }
      }
      window.setBounds(bounds);
      const press = async keyCode => { page.sendInputEvent({ type: 'keyDown', keyCode }); page.sendInputEvent({ type: 'keyUp', keyCode }); await wait(80); };
      if (process.env.NOTEBAUER_PRODUCTION) {
        const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click(); 0');
        const view = 'document.querySelector(".cm-content").cmTile.view';
        const draft = '# Book\n' + Array.from({ length: 100 }, (_, i) => '## Section ' + i + '\n\n' + 'Body text. '.repeat(100) + '\n').join('');
        await run(`${view}.dispatch({changes:{from:0,to:${view}.state.doc.length,insert:${JSON.stringify(draft)}},selection:{anchor:0}});0`);
        const picker = 'document.querySelector(".section-nav select")';
        await waitFor(`${picker}?.options.length === 101`, 'long draft outline');
        await click('.section-nav .toggle-fold');
        await waitFor('!!document.querySelector(".cm-foldPlaceholder")', 'folded book');
        assert.equal(await run(view + '.state.doc.toString()'), draft);
        await run(`${picker}.selectedIndex=99; ${picker}.dispatchEvent(new Event("change",{bubbles:true}));0`);
        await waitFor(`${view}.state.doc.lineAt(${view}.state.selection.main.head).text === "## Section 98" && !document.querySelector(".cm-foldPlaceholder")`, 'jump into folded text');
        await click('.section-nav .next-section');
        await page.insertText(' revised');
        await waitFor(`${view}.state.doc.toString().includes("## Section 99 revised")`, 'edit final heading');
        const review = async () => {
          await run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'p',code:'KeyP',metaKey:true,bubbles:true}));0");
          await waitFor('!!document.querySelector("dialog.print-dialog[open]")', 'print choices');
          await click('dialog.print-dialog fieldset label:nth-of-type(3) input');
          await waitFor('!!document.querySelector(".print-folder select")', 'folder selection');
          await run(`var f = document.querySelector(".print-folder select"); f.value="Proofs"; f.dispatchEvent(new Event("change",{bubbles:true}));0`);
          await click('dialog.print-dialog button.primary');
          await waitFor('!!document.querySelector(".print-review button.primary:enabled")', 'batch review');
        };
        await review();
        const proof = await run('document.querySelector(".print-review").innerText');
        assert.match(proof, /absent.png/);
        assert.match(proof, /Long.md.*pages/);
        assert.match(proof, /2 print jobs/);
        await click('.print-review .cancel');
        await waitFor('document.body.innerText.includes("Batch print cancelled")', 'review cancellation');
        assert.ok(!require('node:fs').existsSync(printFile));
        await review();
        await click('.print-review .next');
        await waitFor('document.querySelector(".print-review canvas")?.dataset.page === "2"', 'second page rendered');
        await run(`var list = document.querySelector(".proof-controls select"); list.selectedIndex = list.options.length - 1; list.dispatchEvent(new Event("change",{ bubbles:true }));0`);
        await waitFor('document.querySelector(".print-review canvas")?.dataset.page && document.querySelector(".print-review .actions").innerText.includes("3.00 × 5.00")', 'portrait proof');
        await click('.print-review button.primary');
        await waitFor('document.body.innerText.includes("Printed 3 cards")', 'both jobs printed');
        assert.match(readFileSync(printFile).toString('latin1'), /FontFile/);
        app.exit(0);
        return;
      }
      if (process.env.NOTEBAUER_AUTHOR) {
        const switchAddon = async (name, on) => {
          await openSettings();
          await click('#settings-tab-addons');
          const selector = 'input[aria-label="Use ' + name + '"]';
          const field = 'document.querySelector(' + JSON.stringify(selector) + ')';
          await waitFor('!!' + field, name);
          if (await run(field + '.disabled')) {
            await click('input[aria-label="Run community add-ons"]');
            await waitFor('!' + field + '.disabled', 'allow workshops');
          }
          assert.equal(await run(field + '.checked'), !on);
          await click(selector);
          await waitFor(field + '.checked === ' + on, name + ' toggled');
          await run('document.querySelector("dialog.chrome-settings").close(); 0');
          await wait(120);
        };
        const historyIcon = '.chrome-titlebar [aria-label="Writing History"]';
        assert.equal(await run('!!document.querySelector(' + JSON.stringify(historyIcon) + ')'), false);
        const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click(); 0');
        const menu = async label => {
          await click('[aria-label="Exposition actions"]');
          const item = '[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent.includes(' + JSON.stringify(label) + '))';
          await waitFor('!!' + item, label, 25);
          await run(item + '.click(); 0');
          await wait(150);
        };
        const view = 'document.querySelector(".cm-content").cmTile.view';
        const append = async text => {
          await run('(() => {const v = ' + view + '; v.focus(); v.dispatch({ selection: {anchor:v.state.doc.length} }); })()');
          await page.insertText(text);
        };
        const ok = '.author-dialog .primary', cancel = '.author-dialog .library-name-actions button';
        const checkTools = async (writer, researcher) => {
          await click('[aria-label="Exposition actions"]');
          await waitFor('!!document.querySelector(".chrome-menu-list")', 'exposition actions');
          const labels = await run('document.querySelector(".chrome-menu-list").textContent');
          for (const label of ['Writer’s Workshop', 'Compile', 'Compare Drafts', 'Cross-reference']) assert.equal(labels.includes(label), writer, label);
          assert.ok(labels.includes('Update Bibliography'));
          await click('[aria-label="Exposition actions"]');
        };
        if (process.env.NOTEBAUER_ZOTERO_HIGHLIGHTS) {
          const link = { events: [], results: [], cards: null };
          const server = require('node:http').createServer((req, res) => {
            const book = { key: 'ECO1', data: { title: 'Thesis', itemType: 'book' }, citation: 'Eco, Thesis' };
            const routes = {
              'items/top': [book], 'items/ECO1': book, 'items/PDF1': { key: 'PDF1', data: { itemType: 'attachment', contentType: 'application/pdf', parentItem: 'ECO1' } },
              'items/ECO1/children': [{ key: 'PDF1', data: { itemType: 'attachment', contentType: 'application/pdf' } }],
              'items/PDF1/children': [{ key: 'ANN1', data: { key: 'ANN1', itemType: 'annotation', parentItem: 'PDF1',
                annotationType: 'highlight', annotationText: 'A passage', annotationPageLabel: 'iii', annotationColor: '#ffd400', annotationPosition: '{"pageIndex":4,"rects":[[72,600,300,612]]}' } }],
            };
            const url = new URL(req.url, 'http://localhost'), route = url.pathname.slice('/api/users/0/'.length);
            // The Notebauer plugin in Zotero: events stay queued until answered.
            if (url.pathname.startsWith('/notebauer/')) {
              let body = '';
              req.on('data', chunk => { body += chunk; });
              req.on('end', () => {
                const data = body ? JSON.parse(body) : null;
                if (url.pathname.endsWith('/cards')) link.cards = data;
                if (url.pathname.endsWith('/result')) { link.results.push(data); link.events = link.events.filter(event => event.id !== data.id); }
                const answer = () => res.end(JSON.stringify(url.pathname.endsWith('/events') ? { version: 1, session: 'S1', cards: Boolean(link.cards), events: link.events } : { ok: true }));
                if (url.pathname.endsWith('/events') && !link.events.length) setTimeout(answer, 300); else answer();
              });
              return;
            }
            // As Zotero 10 does: a file's annotations come only when asked for by type.
            res.end(JSON.stringify(route === 'items/PDF1/children' && url.searchParams.get('itemType') !== 'annotation' ? [] : routes[route] || []));
          });
          await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
          process.env.NOTEBAUER_ZOTERO_PORT = String(server.address().port);
          await switchAddon('Zotero Highlights', true);
          await append('Before');
          const pick = async () => {
            await menu('Import Zotero Highlights');
            await waitFor('!!document.querySelector(".zotero-results button")', 'Zotero book');
            await click('.zotero-results button');
            await click('.zotero-form .primary');
            await waitFor('!!document.querySelector(".zh-list input")', 'passages');
          };
          await pick();
          await click('.zh-list input');
          await run(view + '.dispatch({changes:{from:0,insert:"Changed "}});0');
          await click('.zh-picker .primary');
          await waitFor('!!document.querySelector(".zh-picker [role=alert]")', 'reject stale target');
          assert.ok(!(await run(view + '.state.doc.toString()')).includes('A passage'));
          await click('.zh-picker .actions button:nth-child(2)');
          await pick();
          await click('.zh-list input');
          await click('.zh-picker .primary');
          await waitFor('!document.querySelector(".zh-picker")', 'insert');
          const doc = await run(view + '.state.doc.toString()');
          assert.ok(doc.includes('Before') && doc.includes('> A passage') && doc.includes('[iii](zotero://open/library/items/PDF1?page=5&annotation=ANN1)'), doc);
          await pick();
          assert.ok(await run('document.querySelector(".zh-list input").disabled'));
          await click('.zh-picker .actions button:nth-child(2)');
          // From Zotero: a highlight becomes a card once, the source is cited, and its cards are listed there.
          const answered = async (count, what) => { for (let i = 0; i < 80 && link.results.length < count; i++) await wait(100); assert.equal(link.results.length, count, what); return link.results.at(-1); };
          link.events.push({ id: 1, type: 'card', library: 'personal', attachment: 'PDF1', annotations: ['ANN1'], images: {} });
          const made = await answered(1, 'card from Zotero');
          assert.ok(made.ok && made.message.startsWith('Made “A passage'), JSON.stringify(made));
          const madeFile = path.join(vault, 'Quick', 'A passage.md');
          assert.match(readFileSync(madeFile, 'utf8'), /> A passage\[\^1\][\s\S]*annotation=ANN1/);
          link.events.push({ id: 2, type: 'card', library: 'personal', attachment: 'PDF1', annotations: ['ANN1'], images: {} });
          assert.match((await answered(2, 'the same highlight again')).message, /^Already a card/);
          assert.equal(require('node:fs').existsSync(path.join(vault, 'Quick', 'A passage 2.md')), false);
          link.events.push({ id: 3, type: 'cite', library: 'personal', item: 'ECO1' });
          const cited = await answered(3, 'cite from Zotero');
          assert.ok(cited.ok && cited.message.startsWith('Cited in'), JSON.stringify(cited));
          assert.ok((await run(view + '.state.doc.toString()')).includes('zotero://select/library/items/ECO1'));
          for (let i = 0; i < 60 && link.cards?.annotations?.ANN1?.title !== 'A passage'; i++) await wait(100);
          assert.match(link.cards.annotations.ANN1.link, /^notebauer:\/\/card/);
          assert.ok(link.cards.items['personal/PDF1'].some(card => card.title === 'A passage'));
          await switchAddon('Zotero Highlights', false);
          await wait(700);
          link.events.push({ id: 4, type: 'cite', library: 'personal', item: 'ECO1' });
          await wait(900);
          assert.equal(link.results.length, 3, 'switched off, nothing is taken from Zotero');
          server.close();
          console.log('Zotero highlight import passed');
          app.exit(0); return;
        }
        if (process.env.NOTEBAUER_MAP_DROP) {
          await waitFor('!!document.querySelector("#exposition-research .chrome-stack")', 'exposition Research');
          await run(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',code:'KeyB',altKey:true,metaKey:true,bubbles:true}));0`);
          await waitFor('!!document.querySelector(".map-view") && !document.querySelector(".map-empty")?.textContent.includes("Loading")', 'Maps');
          const mapTool = label => run(`[...document.querySelectorAll(".map-view button")].find(el=>el.textContent.trim()==='${label}').click();0`);
          await mapTool('Zettelkasten');
          await waitFor('document.querySelectorAll(".map-card").length >= 2','Zettel cards');
          if (['close', 'retry', 'conflict'].includes(process.env.NOTEBAUER_MAP_DROP)) {
            await run(`(() => { const canvas = document.querySelector('.map-canvas');
              const r = canvas.getBoundingClientRect();
              canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.x + 80, clientY: r.y + 80 })); })(); 0`);
            await waitFor('document.activeElement?.classList.contains("map-idea-input")', 'editable idea');
            await page.insertText('Keep this unfinished idea');
            assert.equal(await run('document.querySelector(".map-idea-input").value'), 'Keep this unfinished idea');
            if (process.env.NOTEBAUER_MAP_DROP === 'conflict') {
              await run(`document.querySelector('.map-idea-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));0`);
              const file = path.join(vault, '.notebauer-maps.json');
              for (let i = 0; i < 60; i++) {
                if (require('node:fs').existsSync(file) && readFileSync(file,'utf8').includes('Keep this unfinished idea')) break;
                await wait(50);
              }
              const external = readFileSync(file,'utf8').replace('Keep this unfinished idea', 'Newer external idea');
              assert.ok(external.includes('Newer external idea'));
              writeFileSync(file, external);
              await mapTool('Remove');
              await waitFor('document.querySelector(".map-idea-text")?.textContent === "Newer external idea"', 'reload external idea');
              await run(`const canvas=document.querySelector('.map-canvas'); canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}));0`);
              await wait(700);
              assert.equal(readFileSync(file,'utf8'), external, 'Undo must not overwrite newer map data');
              console.log('Map conflict and Undo passed');
              app.exit(0); return;
            }
            if (process.env.NOTEBAUER_MAP_DROP === 'retry') {
              const { chmodSync, statSync } = require('node:fs');
              const mode = statSync(vault).mode & 0o777;
              try {
                chmodSync(vault, 0o500);
                await run(`document.querySelector('.map-idea-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));0`);
                await waitFor('!!document.querySelector(".map-problem:not(.map-notice)")', 'failed map save');
                assert.equal(await run(`document.querySelector('.map-idea-text')?.textContent`), 'Keep this unfinished idea', 'retain unsaved text');
                await mapTool('Done');
                await wait(400);
                assert.ok(await run('!!document.querySelector(".map-view")'), 'stay open after failed retry');
              } finally { chmodSync(vault, mode); }
              await mapTool('Done');
              await waitFor('!document.querySelector(".map-view")', 'close after retry');
              assert.ok(readFileSync(path.join(vault, '.notebauer-maps.json'), 'utf8').includes('Keep this unfinished idea'));
              console.log('Map save retry passed');
              app.exit(0); return;
            }
            const closed = new Promise(resolve => window.once('closed', () => resolve(true)));
            window.close();
            assert.ok(await Promise.race([closed, wait(5000).then(() => false)]));
            const data = JSON.parse(readFileSync(path.join(vault, '.notebauer-maps.json'), 'utf8'));
            assert.ok(Object.values(data.maps).some(map => map.ideas.some(idea => idea.text === 'Keep this unfinished idea')));
            console.log('Closing with an active map idea saved the text');
            app.exit(0); return;
          }
          if (process.env.NOTEBAUER_MAP_DROP === 'undo') {
            // ⌘Z as it is really pressed: wherever the last step on the map was made from.
            const command = process.platform === 'darwin' ? 'meta' : 'control';
            const undo = async (...more) => { for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'Z', modifiers: [command, ...more] }); await wait(150); };
            const cards = () => run('document.querySelectorAll(".map-card").length'), idea = () => run('document.querySelectorAll(".map-idea-text").length');
            const spot = await run(`(() => { const r = document.querySelector('.map-canvas').getBoundingClientRect(); return [Math.round(r.right - 60), Math.round(r.bottom - 60)]; })()`);
            const click = async ([x, y], clickCount = 1) => { for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x, y, button: 'left', clickCount }); await wait(60); };
            const count = await cards();
            await click(spot); await click(spot, 2);
            await waitFor('document.activeElement?.classList.contains("map-idea-input")', 'a new idea');
            await page.insertText('An idea');
            await press('Return'); // clicking away needs a window with the focus, which this one may not have
            assert.equal(await idea(), 1, 'an idea');
            await undo(); assert.equal(await idea(), 0, 'undo an idea');
            await undo('shift'); assert.equal(await idea(), 1, 'redo an idea');
            await undo();
            await run(`(() => { const field = document.createElement('input'); field.id = 'elsewhere'; document.body.append(field); field.focus();
              const data = new DataTransfer(), canvas = document.querySelector('.map-canvas'), r = canvas.getBoundingClientRect();
              data.setData('application/x-notebauer-stack-cards', JSON.stringify({ cards: ['Research/Eco on reading cards.md'] }));
              for (const type of ['dragover', 'drop']) canvas.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.x + 300, clientY: r.y + 300 })); })(); 0`);
            await wait(200);
            assert.equal(await cards(), count + 1, 'a card dropped from the list');
            await undo(); assert.equal(await cards(), count, 'undo a card dropped while typing in the list');
            const node = await run(`(() => { const r = document.querySelector('.map-card').getBoundingClientRect(); return [Math.round(r.x + 30), Math.round(r.y + 12)]; })()`);
            await run(`document.querySelector('#elsewhere').focus(); 0`);
            const at = () => run(`Math.round(document.querySelector('.map-card').getBoundingClientRect().x)`), was = await at();
            page.sendInputEvent({ type: 'mouseDown', x: node[0], y: node[1], button: 'left', clickCount: 1 });
            for (const by of [10, 40, 60]) { page.sendInputEvent({ type: 'mouseMove', x: node[0] + by, y: node[1], button: 'left', modifiers: ['leftButtonDown'] }); await wait(30); }
            page.sendInputEvent({ type: 'mouseUp', x: node[0] + 60, y: node[1], button: 'left', clickCount: 1 }); await wait(150);
            assert.ok(Math.abs(await at() - was - 60) < 3, 'moved a card');
            await undo(); assert.ok(Math.abs(await at() - was) < 3, 'undo a move');
            await click(node);
            await mapTool('Remove'); assert.equal(await cards(), count - 1);
            await run(`document.querySelector('.chrome-rail-button').focus(); 0`);
            await undo(); assert.equal(await cards(), count, 'undo Remove with a button outside the map focused');
            console.log('Map undo passed');
            app.exit(0); return;
          }
          await run(`const canvas=document.querySelector('.map-canvas'); canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true}));0`);
          if (process.env.NOTEBAUER_MAP_DROP === 'isolate') {
            assert.equal(await run('document.querySelectorAll(".map-link").length'), 1);
            const excludeOutside = () => run(`[...document.querySelectorAll('.map-card')].find(el=>el.textContent.includes('Outside')).dispatchEvent(new PointerEvent('pointerdown',{button:0,shiftKey:true,bubbles:true}));0`);
            await excludeOutside();
            await run(`const transfer = new DataTransfer();
              for (const type of ['copy','paste']) canvas.dispatchEvent(new ClipboardEvent(type,{bubbles:true,cancelable:true,clipboardData:transfer}));0`);
            await waitFor('document.querySelectorAll(".map-card").length === 5', 'two pasted map cards');
            await mapTool('Zettelkasten');
            await waitFor('document.body.innerText.includes("The map has every Zettel card.")', 'refresh with pasted cards');
            assert.equal(await run('document.querySelectorAll(".map-link").length'), 1, 'refresh keeps pasted cards detached');
            await run(`canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true}));0`);
            await waitFor('document.querySelectorAll(".map-card").length === 3', 'undo paste');
            await run(`canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true}));0`);
            await excludeOutside();
            await waitFor('document.querySelectorAll(".map-card.selected").length === 2', 'selected group after undo');
          }
          await mapTool('Group…');
          await waitFor('!!document.querySelector("[name=groupName]")','name');
          await page.insertText('Evidence');
          await mapTool('Group Cards');
          await waitFor('!!document.querySelector(".map-cluster button")','cluster');
          if (['refresh', 'isolate'].includes(process.env.NOTEBAUER_MAP_DROP)) {
            const count = await run('document.querySelectorAll(".map-card").length');
            const keys = shiftKey => run(`canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,shiftKey:${shiftKey},bubbles:true}));0`);
            const isolateGroup = async () => {
              await run(`document.querySelector('.map-cluster button').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:250,clientY:200}));0`);
              await waitFor(`[...document.querySelectorAll('[role=menuitem]')].some(el=>el.textContent.includes('Isolate Group'))`, 'group menu');
              await run(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.includes('Isolate Group')).click();0`);
            };
            await isolateGroup();
            if (process.env.NOTEBAUER_MAP_DROP === 'isolate') {
              await run(`canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));0`);
              await run(`[...document.querySelectorAll('.map-card')].find(el=>el.textContent.includes('Memory')).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:250,clientY:200}));0`);
              await run(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent==='Select').click();0`);
              const neighborsDisabled = await run(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent==='Immediate Neighbors').disabled`);
              await run(`[...document.querySelectorAll('.library-context-submenu button')].find(el=>el.textContent==='Branch').click();0`);
              await mapTool('Remove');
              await mapTool('Show All');
              assert.equal(await run(`document.querySelector('.map-canvas').textContent.includes('Outside')`), true, 'removing a visible branch protects hidden descendants');
              assert.equal(neighborsDisabled, true, 'hidden neighbors cannot be selected');
              await keys(false);
              await isolateGroup();
            }
            await run(`canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true}));0`);
            await mapTool('Remove');
            await waitFor('!document.querySelector(".map-card")', 'empty map');
            const remaining = process.env.NOTEBAUER_MAP_DROP === 'isolate' ? 1 : 0;
            if (remaining) {
              await mapTool('Show All');
              assert.equal(await run('document.querySelectorAll(".map-card").length'), remaining, 'Select All must protect hidden cards');
            }
            await mapTool('Zettelkasten');
            await waitFor('document.querySelectorAll(".map-card").length === ' + count, 'refreshed cards visible');
            await keys(false);
            await waitFor('document.querySelectorAll(".map-card").length === ' + remaining, 'undo just the refresh');
            await keys(true);
            await waitFor('document.querySelectorAll(".map-card").length === ' + count, 'redo refresh');
            console.log('Isolated map refresh, undo and redo passed');
            app.exit(0); return;
          }
          const xy = await run(`(() => {const r=document.querySelector('.chrome-stack-header').getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()`);
          await run(`document.querySelector('.map-cluster button').dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,bubbles:true,button:0,clientX:100,clientY:100}));0`);
          for (const type of ['pointermove','pointerup']) {
            await wait(100);
            await run(`document.querySelector('.map-canvas').dispatchEvent(new PointerEvent('${type}',{bubbles:true,pointerId:1,clientX:${xy[0]},clientY:${xy[1]}}));0`);
          }
          await waitFor('document.querySelector("#exposition-research").textContent.includes("Stacked note")','map cards in exposition');
          console.log('Direct group drag from Maps to Research passed');
          await run(`document.querySelector('.map-cluster button').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:250,clientY:200}));0`);
          const command = process.env.NOTEBAUER_MAP_DROP === 'section' ? 'New Section from Group' : 'New Chapter from Group';
          const action = `[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.includes('${command}'))`;
          await waitFor(action + ' != null', command);
          await run(action + '.click();0');
          await waitFor('!document.querySelector(".map-view") && document.querySelector("#exposition-research").textContent.includes("Evidence")', 'linked heading');
          const draftPath = require('node:fs').readdirSync(vault, { recursive: true }).find(file => path.basename(file) === 'Draft.md');
          const draft = readFileSync(path.join(vault, draftPath), 'utf8');
          assert.match(draft, process.env.NOTEBAUER_MAP_DROP === 'section' ? /^## Evidence$/m : /^# Evidence$/m);
          const savedBoards = JSON.parse(readFileSync(path.join(vault, '.kaster-boards.json'), 'utf8'));
          assert.ok(savedBoards.some(board => board.manuscript && board.piles.some(pile =>
            pile.boardGroups?.some(group => group.title === 'Evidence'))));
          console.log(command + ' passed');
          app.exit(0); return;
        }
        await checkTools(false, false);
        await switchAddon('Writer’s Workshop', true);
        await checkTools(true, false);
        if (process.env.NOTEBAUER_BOOKS) {
          const context = async (selector, label) => {
            await run(`document.querySelector('${selector}').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:200}));0`);
            const item = `[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.includes('${label}'))`;
            await waitFor('!!' + item, label);
            assert.equal(await run(item + '.disabled'), false, label + ' should be enabled');
            await run(item + '.click();0');
          };
          // Every folder in the writing folder is a manuscript, listed under Manuscripts with its chapters.
          const volume = '.expo-list [aria-label="Volume"]';
          await waitFor('!!document.querySelector(\'' + volume + '\')', 'Volume listed as a manuscript');
          await click('.expo-heading [aria-label="New Manuscript"]');
          await waitFor('!!document.querySelector(".manuscript-library input")', 'Manuscript title');
          await page.insertText('My book');
          await click('.manuscript-library button.primary');
          await waitFor('document.querySelector(\'.expo-list [aria-label="My book"]\')?.getAttribute("aria-expanded") === "true"', 'new manuscript opened out');
          // A chapter not saved yet is in its place in the book: numbered, above New Chapter, on the same columns.
          await waitFor('!!document.querySelector(".expo-list [aria-selected=true]")', 'its first chapter, open');
          const place = await run(`(() => { const row = document.querySelector('.expo-list [aria-selected=true]'), book = document.querySelector('.expo-list [aria-label="My book"]');
            const left = (at, name) => Math.round(at.querySelector(name).getBoundingClientRect().left);
            return { label: row.getAttribute('aria-label'), above: row.previousElementSibling === book, below: row.nextElementSibling.textContent,
              names: left(row, '.expo-name') === left(book, '.expo-name'), leads: left(row, '.expo-number') === left(book, '.expo-icon') }; })()`);
          assert.deepEqual(place, { label: 'Chapter 1: Untitled', above: true, below: 'New Chapter', names: true, leads: true });
          await click(volume);
          await waitFor('!!document.querySelector(".expo-list [aria-selected=true][aria-label=\\"Chapter 1: Beta\\"]")', 'open chapter');
          const chapters = () => run('[...document.querySelectorAll(".expo-number")].map(n => n.parentElement.querySelector(".expo-name").textContent)');
          if (process.env.NOTEBAUER_BOOKS === 'duplicate') {
            assert.deepEqual(await chapters(), ['Beta', 'Alpha', 'Notes', 'Sources', 'Notes']);
            await click('.expo-row[aria-label="Chapter 3: Notes"]');
            await waitFor('document.querySelector(".expo-row[aria-selected=true] .expo-number")?.textContent === "3"', 'nested Notes');
            await click('.expo-row[aria-label="Chapter 5: Notes"]');
            await waitFor('document.querySelector(".expo-row[aria-selected=true] .expo-number")?.textContent === "5"', 'top Notes');
            await context('.expo-row[aria-label="Chapter 5: Notes"]', 'Move Up');
            await waitFor('document.querySelector(".expo-row[aria-selected=true] .expo-number")?.textContent === "3"', 'move above nested chapters');
            assert.deepEqual(await chapters(), ['Beta', 'Alpha', 'Notes', 'Notes', 'Sources']);
            await context('.expo-row[aria-label="Chapter 3: Notes"]', 'Move Down');
            await waitFor('document.querySelector(".expo-row[aria-selected=true] .expo-number")?.textContent === "5"', 'move below nested chapters');
            const volumePath = path.join(vault, 'Manuscripts', 'Volume');
            assert.match(readFileSync(path.join(volumePath, 'Notes.md'), 'utf8'), /Top chapter/);
            assert.match(readFileSync(path.join(volumePath, 'Part', 'Notes.md'), 'utf8'), /Nested chapter/);
            assert.deepEqual(readFileSync(path.join(volumePath, '.kaster-order'), 'utf8').trim().split('\n'), ['Beta.md', 'Alpha.md', 'Part', 'Notes.md']);
            console.log('Duplicate chapter selection and moves passed');
            app.exit(0); return;
          }
          assert.deepEqual(await chapters(), ['Beta', 'Alpha', 'Notes', 'Sources']);
          assert.equal(await run('document.querySelector(".expo-row[aria-selected=true] .expo-name").textContent'), 'Beta');
          await context('.expo-row[aria-label="Chapter 4: Sources"]', 'Move Up');
          await waitFor('document.querySelectorAll(".expo-number")[2]?.parentElement.textContent.includes("Sources")', 'nested move');
          await click(volume + ' .expo-disclosure');
          await waitFor('!document.querySelector(".expo-number")', 'fold active manuscript');
          await click(volume + ' .expo-disclosure');
          await waitFor('document.querySelectorAll(".expo-number").length===4', 'reopen manuscript');
          assert.deepEqual(await chapters(), ['Beta', 'Alpha', 'Sources', 'Notes']);
          if (process.env.NOTEBAUER_BOOKS === 'rename') {
            await context('.expo-row[aria-label="Chapter 3: Sources"]', 'Rename Chapter');
            await waitFor('!!document.querySelector(".manuscript-library input")', 'chapter title');
            assert.ok(await run('document.querySelector(".manuscript-library").textContent.includes("Rename Chapter")'), 'nested chapter identified as a chapter');
            await run('document.querySelector(".manuscript-library input").select();0');
            await page.insertText('Zulu');
            await click('.manuscript-library button.primary');
            await waitFor('document.querySelectorAll(".expo-number")[2]?.parentElement.textContent.includes("Zulu")', 'renamed chapter in place');
          }
          // Colour: a manuscript's and a chapter's, from their menus; the chapter's is in its file, and both can be taken off.
          const sources = '.expo-row[aria-label="Chapter 2: Alpha"]', colourOf = selector => run(`document.querySelector('${selector}').dataset.color ?? null`);
          const pick = async (selector, name) => {
            await context(selector, 'Colour');
            const item = `[...document.querySelectorAll('.library-context-submenu [role=menuitem]')].find(el=>el.textContent.startsWith('${name}'))`;
            await waitFor('!!' + item, name); await run(item + '.click();0');
          };
          const alpha = path.join(vault, 'Manuscripts', 'Volume', 'Alpha.md');
          const alphaBefore = readFileSync(alpha, 'utf8');
          await pick(volume, 'Purple');
          await waitFor(`document.querySelector('${volume}').dataset.color === 'purple'`, 'coloured manuscript');
          await pick(sources, 'Green');
          await waitFor(`document.querySelector('${sources}').dataset.color === 'green'`, 'coloured chapter');
          assert.match(readFileSync(alpha, 'utf8'), /^---\r?\n(?:.*\r?\n)*?color: green\r?\n/);
          const draft = '.expo-row[aria-label="Draft"]';
          await pick(draft, 'Orange');
          await waitFor(`document.querySelector('${draft}').dataset.color === 'orange'`, 'coloured document');
          await wait(300);
          if (process.env.NOTEBAUER_SHOT) require('node:fs').writeFileSync(process.env.NOTEBAUER_SHOT, (await page.capturePage()).toPNG());
          await pick(sources, 'No Colour');
          await waitFor(`!document.querySelector('${sources}').dataset.color`, 'chapter colour removed');
          assert.ok(!/color:/.test(readFileSync(alpha, 'utf8')) && readFileSync(alpha, 'utf8').endsWith(alphaBefore.slice(-20)));
          assert.equal(await colourOf(volume), 'purple');
          await context(volume, 'Compile Manuscript');
          await waitFor('document.querySelectorAll(".author-chapter").length===4', 'four chapters');
          const compiled = await run('[...document.querySelectorAll(".author-chapter")].map(row => row.textContent)');
          assert.deepEqual(compiled.map(label => label.match(/Beta|Alpha|Sources|Notes|Zulu/)?.[0]), await chapters());
          const file = path.join(profile, 'Volume.pdf');
          require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
          await click('.author-dialog button.primary');
          for (let i = 0; i < 100 && !require('node:fs').existsSync(file); i++) await wait(100);
          assert.equal(readFileSync(file).slice(0, 5).toString(), '%PDF-');
          console.log('Book creation, icons, folder conversion, chapter order and PDF passed');
          app.exit(0); return;
        }
        if (process.env.NOTEBAUER_WORKSHOP) {
          const workshop = async () => {
            await menu('Writer’s Workshop');
            await waitFor('!!document.querySelector("dialog.ww[open]")','Workshop');
          };
          const button = async label => {
            const item = '[...document.querySelectorAll(".ww button")].find(el=>el.textContent.trim()===' + JSON.stringify(label) + ')';
            await waitFor('!!' + item + ' && !' + item + '.disabled',label,40);
            await run(item + '.click();0'); await wait(120);
          };
          const select = async label => {
            await run(`(() => { const el=document.querySelector('.ww select[aria-label="${label}"]');el.selectedIndex=1;el.dispatchEvent(new Event('change',{bubbles:true})); })()`);
            await wait(120);
          };
          await click('[aria-label="Research actions"]');
          await waitFor('document.querySelector(".exposition-research .chrome-menu-list")?.textContent.includes("Show Preview")', 'empty Research menu');
          await run(`[...document.querySelectorAll('.exposition-research [role=menuitem]')].find(el=>el.textContent.includes('Writer’s Workshop')).click();0`);
          await waitFor('!!document.querySelector("dialog.ww[open]")', 'Workshop via Research');
          await select('Add chapter');
          await click('.ww-row:nth-of-type(3) button[aria-label^="Move up"]');
          await button('Save *');
          await button('Done');
          await workshop();
          assert.equal(await run('document.querySelectorAll(".ww-row").length'),2);
          await button('Read');
          await waitFor('document.querySelectorAll(".ww article").length===2','continuous reading');
          await button('References');
          await waitFor('!!document.querySelector(".ww-target")','book targets');
          await button('Proof');
          await waitFor('!!document.querySelector(".ww canvas")','book proof');
          const file = path.join(profile,'checked-proof.pdf');
          require('electron').dialog.showSaveDialog = async () => ({ canceled:false, filePath:file });
          await button('Export PDF…');
          await waitFor('document.querySelector(".ww [role=status]")?.textContent.includes("exported")','proof exported');
          assert.equal(readFileSync(file).slice(0,5).toString(),'%PDF-');
          await button('Revise');
          await run('document.querySelector(".ww input").focus()');
          await page.insertText('First edit');
          await button('Save checkpoint');
          await button('Done');
          await append(' Changed passage.');
          await workshop();
          await button('Revise');
          await select('Earlier version');
          await button('Compare');
          await waitFor('!!document.querySelector(".ww-diff .selected")','selected change');
          await run('window.confirm=()=>true;0');
          await button(await run('document.querySelector(".ww .primary").textContent'));
          await waitFor('!document.querySelector("dialog.ww")','revision closed');
          assert.ok(!(await run(rawCard)).includes('Changed passage.'));
          await switchAddon('Writer’s Workshop',false);
          await checkTools(false,false);
          console.log('Workshop save, reorder, read, references, proof, export and selective restore passed');
          app.exit(0); return;
        }

        await append('@Augustine');
        await wait(300);
        assert.equal(await run('!!document.querySelector(".cm-tooltip-autocomplete")'), false);
        await run(view + '.dispatch({changes:{from:' + view + '.state.doc.length-10,to:' + view + '.state.doc.length}});0');
        // Quote a Card (⇧⌘K): words from inside a card find it, Return puts its passage in, and the cursor is back.
        const quotedId = 'Research/Quotable by its words.md';
        writeFileSync(path.join(vault, quotedId), '---\ntype: research\n---\n# Quotable by its words\n\n## Quotation\n\n> A marmoset remembers the ledger.[^1]\n\n[^1]: Smoke Author, *Smoke Book*, 7.\n');
        await waitFor(`!!document.querySelector('.library-folder[data-path="Research"], .exposition-list, .chrome-library')`, 'the library');
        await wait(2500);
        const beforeQuote = await run(view + '.state.doc.toString()');
        await append('\n\nThe marmoset keeps a ledger ');
        await run(view + '.focus();' + view + '.contentDOM.dispatchEvent(new KeyboardEvent("keydown",{key:"K",code:"KeyK",keyCode:75,shiftKey:true,metaKey:process_mac,ctrlKey:!process_mac,bubbles:true,cancelable:true}));0'.replace(/process_mac/g, String(process.platform === 'darwin')));
        await waitFor(`document.querySelector('.quote-card [role=option]')?.textContent.includes('Quotable by its words')`, 'a card that fits the sentence');
        await page.insertText('marmsoet'); // a slip: the nearest word is looked for, and marked
        await waitFor(`document.querySelector('.quote-card mark')?.textContent === 'marmoset'`, 'a mistyped word finds the card');
        await run(`document.querySelector('.quote-card input').select();0`);
        await page.insertText('marmoset remembers');
        await waitFor(`document.querySelector('.quote-card mark')?.textContent === 'marmoset remembers'`, 'the words found inside the card');
        await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));0`);
        await waitFor(rawCard + '.includes("> A marmoset remembers the ledger.[^") && !document.querySelector(".quote-card") && document.activeElement?.classList.contains("cm-content")', 'the passage in the writing');
        assert.match(await run(view + '.state.doc.toString()'), /Smoke Author, \*Smoke Book\*, 7\./);
        // Reordering: ⌥↑ carries the whole quotation past the paragraph above; deleting it takes its note, and undo brings both back.
        const writing = () => run(view + '.state.doc.toString()');
        const keyDown = (key, keyCode, mods) => run(view + `.contentDOM.dispatchEvent(new KeyboardEvent('keydown',{key:'${key}',code:'${key}',keyCode:${keyCode},bubbles:true,cancelable:true,${mods}}));0`);
        await run(`(()=>{const v=${view};v.dispatch({selection:{anchor:v.state.doc.toString().indexOf('marmoset remembers')}})})();0`);
        await keyDown('ArrowUp', 38, 'altKey:true');
        await waitFor(rawCard + `.match(/> A marmoset remembers[^\\n]*\\n\\n+The marmoset keeps/) !== null`, 'the passage above the paragraph');
        const withQuote = await writing();
        await run(`(()=>{const v=${view};const l=v.state.doc.lineAt(v.state.selection.main.head);v.dispatch({changes:{from:l.from,to:l.to},userEvent:'delete.selection'})})();0`);
        assert.doesNotMatch(await writing(), /Smoke Author, \*Smoke Book\*, 7\./, 'the note went with its passage');
        await keyDown('z', 90, process.platform === 'darwin' ? 'metaKey:true' : 'ctrlKey:true');
        assert.equal(await writing(), withQuote, 'one undo brings back the passage and its note');
        await run(view + '.dispatch({changes:{from:0,to:' + view + '.state.doc.length,insert:' + JSON.stringify(beforeQuote) + '}});0');
        // A bibliography needs neither Zotero nor an add-on: any source in a footnote will do.
        const beforeSources = await run(view + '.state.doc.toString()');
        await append('\n\nRead slowly.[^bacon]\n\n[^bacon]: Francis Bacon, *Essays*, [3](/Attachments/Essays.pdf#page=3&highlight=AB).\n');
        await menu('Update Bibliography');
        await waitFor(rawCard + '.includes("# Bibliography\\n\\nFrancis Bacon, *Essays*.\\n")', 'a bibliography without Zotero');
        await run(view + '.dispatch({changes:{from:0,to:' + view + '.state.doc.length,insert:' + JSON.stringify(beforeSources) + '}});0');
        await switchAddon('Researcher’s Workshop', true);
        await checkTools(true, true);
        await switchAddon('Writing History', true);
        await append('Quoted by @Augustine');
        await waitFor('document.querySelector(".cm-tooltip-autocomplete li")?.textContent.includes("Augustine")', 'source lookup');
        page.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); page.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
        await waitFor('!!document.querySelector(".author-dialog input")', 'page prompt');
        await page.insertText('22–24');
        await click(ok);
        await waitFor(rawCard + '.includes("pp. 22–24")', 'cited range');
        await menu('Update Bibliography');
        await waitFor(rawCard + '.includes("# Bibliography")', 'manual bibliography');
        await menu('Cross-reference');
        await click(ok);
        await waitFor(rawCard + '.includes("Chapter 1<!--nb-ref:")', 'insert reference');
        await run(view + '.dispatch({changes:{from:0,insert:"# Prior chapter\\n\\n"}});0');
        await waitFor(rawCard + '.includes("Chapter 2<!--nb-ref:")', 'renumber reference');
        await run(view + '.dispatch({changes:{from:0,insert:"Another[^c]\\n\\n[^c]: Source: Alice, *Example*, p. 9.\\n\\n"}});0');
        await waitFor(rawCard + '.includes("Alice, *Example*.")', 'automatic bibliography refresh');
        // Research Desk reads the open exposition as a project: its chapters, and the source just cited with its pages.
        await click('[aria-label="Research Desk"]');
        await waitFor('document.querySelector(".desk-table tbody")?.innerText.includes("Prior chapter")', 'the desk\'s chapters');
        await run(`[...document.querySelectorAll('.desk-tabs button')].at(-1).click();0`);
        await waitFor('/Augustine[^]*pp\\. 22–24/.test(document.querySelector(".desk-body")?.innerText ?? "")', 'the desk\'s sources');
        await click('.desk-view .flash-done');
        await waitFor('!document.querySelector(".desk-view")', 'back to writing');
        await click(historyIcon);
        await waitFor('!!document.querySelector(".author-heat")', 'history from exposition title bar');
        assert.equal(await run('document.querySelectorAll(".author-heat button").length'), 365 + new Date().getDay());
        assert.ok(await run('document.querySelector(".author-dialog").textContent.includes("1 active day")'));
        await click(cancel);
        await menu('Compare Drafts');
        await click(ok);
        await waitFor('document.querySelectorAll(".author-panes pre").length === 2', 'comparison');
        await run('for (const p of document.querySelectorAll(".author-panes pre")) p.style.height="22px"; document.querySelector(".author-panes pre").scrollTop=10000; 0');
        await waitFor('document.querySelectorAll(".author-panes pre")[1].scrollTop > 0', 'synchronized comparison');
        await click(cancel);
        const publication = path.join(profile, 'Publication.pdf');
        require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: publication });
        await menu('Compile');
        await run('const pick = document.querySelector(".author-dialog select"); pick.selectedIndex=1; pick.dispatchEvent(new Event("change",{bubbles:true}));0');
        assert.equal(await run('document.querySelectorAll(".author-chapter").length'), 2);
        await run('document.querySelectorAll(".author-dialog textarea")[0].focus()');
        await page.insertText('Foreword test');
        await run('document.querySelectorAll(".author-dialog textarea")[1].focus()');
        await page.insertText('Afterword test');
        await click(ok);
        for (let i = 0; i < 100 && !require('node:fs').existsSync(publication); i++) await wait(100);
        if (!require('node:fs').existsSync(publication)) throw new Error(await run('document.querySelector(".author-dialog")?.innerText'));
        if (process.env.NOTEBAUER_AUTHOR_PDF) require('node:fs').copyFileSync(publication, process.env.NOTEBAUER_AUTHOR_PDF);
        assert.equal(readFileSync(publication).slice(0,5).toString(), '%PDF-');
        await switchAddon('Writer’s Workshop', false);
        await checkTools(false, true);
        await append(' /citation');
        await waitFor('document.querySelector(".cm-tooltip-autocomplete li")?.textContent.includes("Citation")', 'Citation first');
        await press('Enter');
        await waitFor('!!document.querySelector(".source-dialog[open]")', 'New Source from /citation');
        assert.ok(!await run('document.querySelector(".cm-content").textContent.includes("/citation")'));
        await press('Escape');
        await waitFor('!document.querySelector(".source-dialog[open]")', 'close New Source');
        await waitFor('!document.querySelector(".source-dialog") && document.activeElement?.classList.contains("cm-content")', 'editor focus after New Source');
        await switchAddon('Researcher’s Workshop', false);
        await checkTools(false, false);
        await run(view + '.dispatch({changes:{from:0,insert:"# Earlier chapter\\nSource: Manual test.\\n"}});0');
        await wait(1200);
        assert.ok(await run(rawCard + '.includes("Chapter 2<!--nb-ref:")'));
        assert.equal(await run(rawCard + '.split("Manual test.").length'), 2);
        await click('.chrome-places [aria-label="Cards"]');
        await waitFor('document.querySelector(".chrome-places [aria-label=\\"Cards\\"]")?.getAttribute("aria-pressed") === "true"', 'back in Cards');
        await click(historyIcon);
        await waitFor('!!document.querySelector(".author-heat")', 'history from cards');
        await click(cancel);
        await switchAddon('Writing History', false);
        assert.equal(await run('!!document.querySelector(' + JSON.stringify(historyIcon) + ')'), false);
        // New Source belongs to the app: with the workshops off it looks an ISBN up, keeps it on the card, and knows a source it already has.
        const { net } = require('electron');
        const realFetch = net.fetch;
        net.fetch = async (url, options) => String(url).startsWith('https://openlibrary.org/') ? new Response(JSON.stringify({ 'ISBN:9780262527132': {
          title: 'How to Write a Thesis', authors: [{ name: 'Umberto Eco' }], publishers: [{ name: 'MIT Press' }], publish_date: '2015' } })) : realFetch(url, options);
        const lookUp = async () => {
          await click('.chrome-list-header [aria-label="New Source"]');
          await waitFor('!!document.querySelector(".source-dialog[open]")', 'New Source from the Bibliography folder');
          await run('document.querySelector(".source-dialog .source-lookup input").focus()');
          await page.insertText('978-0-262-52713-2');
          await press('Enter');
          await waitFor('document.querySelector(".source-preview").textContent.includes("Umberto Eco, How to Write a Thesis (MIT Press, 2015)")', 'the looked-up source');
          await click('.source-dialog button[value="save"]');
        };
        await click('.library-folder[data-path="Bibliography"]');
        await waitFor('!!document.querySelector(\'.chrome-list-header [aria-label="New Source"]\')', 'New Source in the Bibliography folder');
        await lookUp();
        await waitFor('!document.querySelector(".source-dialog")', 'the saved source');
        const thesis = path.join(vault, 'Bibliography', 'Umberto Eco — How to Write a Thesis.md');
        assert.match(readFileSync(thesis, 'utf8'), /^---\n(?:.*\n)*isbn: 9780262527132\n(?:.*\n)*---\n[^]*Source: Umberto Eco, \*How to Write a Thesis\* \(MIT Press, 2015\)/);
        await lookUp();
        await waitFor('document.querySelector(".source-duplicate")?.textContent.includes("Already in your library")', 'the duplicate source');
        await click('.source-duplicate button');
        await waitFor('!document.querySelector(".source-dialog") && document.querySelector(".cm-content")?.textContent.includes("How to Write a Thesis")', 'the source it already had');
        assert.equal(require('node:fs').readdirSync(path.join(vault, 'Bibliography')).filter(name => name.includes('Thesis')).length, 1);
        await append(' @Augustine');
        await wait(400);
        assert.ok(!await run('document.querySelector(".cm-tooltip-autocomplete")?.textContent.includes("Source Library") ?? false'));
        await append(' /citation');
        await waitFor('document.querySelector(".cm-tooltip-autocomplete li")?.textContent.includes("Citation")', '/citation without the workshop');
        await press('Enter');
        await waitFor('!!document.querySelector(".source-dialog[open]")', 'New Source from /citation without the workshop');
        await press('Escape');
        net.fetch = realFetch;
        console.log('Author workflows passed');
        app.exit(0);
        return;
      }
      const mouseHistory = button => run(`['mousedown', 'mouseup', 'auxclick'].forEach(type =>
        document.body.dispatchEvent(new MouseEvent(type, { button: ${button}, bubbles: true, cancelable: true })))`);
      await mouseHistory(3);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'mouse Back from exposition');
      await mouseHistory(3);
      await waitFor(storedCell + '?.value.includes("Writable")', 'mouse Back to edited table');
      await mouseHistory(4);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'mouse Forward to card');
      await waitFor('[...document.querySelectorAll(".inspector-tab")].some(e => /^Backlinks\\s*2$/.test(e.textContent.trim()))', 'the backlinks from Places and the Index subject');
      if (process.env.NOTEBAUER_TRUST) {
        await openSettings();
        await run('document.querySelector("#settings-tab-vault").click(); 0');
        await waitFor('[...document.querySelectorAll("button")].some(b => b.textContent === "Take Snapshot Now")', 'snapshot controls');
        await run('[...document.querySelectorAll("button")].find(b => b.textContent === "Take Snapshot Now").click(); 0');
        await waitFor('document.querySelector(".chrome-snapshot-message")?.textContent === "Snapshot saved."', 'saved the old version');
        await run('document.querySelector("dialog.chrome-settings").close(); 0');
        await wait(200);
      }
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await page.insertText(' Added in the smoke test.');
      const file = path.join(vault, 'Zettel', '21 Memory palaces.md');
      for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('Added in the smoke test.'); i++) await wait(100);
      const saved = readFileSync(file, 'utf8');
      const savedOK = saved.includes('Added in the smoke test.');
      if (process.env.NOTEBAUER_TRUST) {
        assert.ok(savedOK);
        await run(`document.querySelector('button[aria-label="Card actions"]').click(); 0`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "File History…")', 'file history command');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "File History…").click(); 0');
        await waitFor('document.querySelector(".history-columns pre")?.textContent.includes("Loci turn places")', 'snapshot text preview');
        assert.ok(!await run('document.querySelector(".history-columns pre").textContent.includes("Added in the smoke test.")'));
        await run('window.confirm = () => true; document.querySelector(".file-history button.primary").click(); 0');
        await waitFor('!document.querySelector(".file-history")', 'single file restored');
        assert.ok(!readFileSync(file, 'utf8').includes('Added in the smoke test.'));
        assert.equal(readFileSync(path.join(vault, 'Research', 'Eco on reading cards.md'), 'utf8'), eco);
        await run('document.querySelector(".cm-content").focus(); 0');
        page.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
        page.sendInputEvent({ type: 'keyUp', keyCode: 'Z' });
        await waitFor('document.querySelector(".cm-content").textContent.includes("Added in the smoke test.")', 'undo file restore');
        await waitFor('document.querySelector(".chrome-status")?.textContent.includes("Autosaved") || document.querySelector(".chrome-status")?.textContent.includes("Saved")', 'restored edit saved');
        const caretView = 'document.querySelector(".cm-content").cmTile.view';
        await run(`document.querySelector('button[aria-label="Card actions"]').click(); 0`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Reveal in Library")', 'reveal command');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Reveal in Library").click(); 0');
        const zettelSelected = `!!document.querySelector('li[data-path="Zettel"][aria-selected="true"]')`;
        await waitFor(zettelSelected, 'Zettel folder selected');
        const tabCount = await run('document.querySelectorAll(".editor-tab-title").length');
        assert.ok(tabCount > 1);
        await run('document.querySelector(".editor-tab[data-current] .editor-tab-close").click(); 0');
        await waitFor('document.querySelectorAll(".editor-tab-title").length === ' + (tabCount - 1), 'closed a tab');
        await run('window.dispatchEvent(new KeyboardEvent("keydown", { key: "T", metaKey: true, shiftKey: true })); 0');
        await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'reopened a tab');
        const caret = await run(caretView + '.state.doc.toString().indexOf("Loci turn places") + 4');
        await run(caretView + '.dispatch({selection: {anchor:' + caret + '}}); 0');
        await wait(650);
        page.reload();
        await new Promise(resolve => page.once('did-finish-load', resolve));
        await waitFor(zettelSelected, 'restored folder');
        await waitFor('document.querySelectorAll(".editor-tab-title").length === ' + tabCount, 'restored tabs');
        await waitFor(caretView + '.state.selection.main.head === ' + caret, 'restored cursor');
        console.log('File history, undo and workspace restoration passed');
        app.exit(0);
        return;
      }
      // Blocks (new): "/" opens the block menu; To-do inserts "- [ ] "; the box ticks with a click;
      // the handle's menu duplicates a block. The card stays Markdown on disk.
      await press('Enter'); await press('Enter');
      // The whole menu, grouped, each row with its description (Diagram, the 17th, used to be cut off).
      await page.insertText('/');
      await waitFor('document.querySelectorAll(".cm-tooltip-autocomplete .nb-slash-description").length > 10', 'the grouped block menu');
      const slashMenu = await run(`(() => { const rows = [...document.querySelectorAll('.cm-tooltip-autocomplete li')]; return { rows: rows.length, diagram: rows.some(row => row.textContent.startsWith('Diagram')), citation: rows.some(row => row.textContent.includes('Citation')), groups: document.querySelectorAll('.cm-tooltip-autocomplete completion-section').length }; })()`);
      await press('Escape'); await press('Backspace');
      await page.insertText('/heading 2');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].length === 1', 'one match for /heading 2');
      await press('Escape');
      for (let i = 0; i < 10; i++) await press('Backspace');
      const slashMenuOK = slashMenu.rows === 18 && slashMenu.diagram && slashMenu.citation && slashMenu.groups === 4;
      if (!slashMenuOK) console.log('slash menu:', slashMenu);
      await page.insertText('/to');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e => e.textContent.startsWith("To-do"))', 'the block menu after /');
      await press('Enter');
      await page.insertText('Smoke task');
      await press('Enter'); await press('Enter');
      await page.insertText('Smoke end');
      await waitFor('Boolean(document.querySelector(".nb-todo-box"))', 'the to-do box');
      await run('[...document.querySelectorAll(".nb-todo-box")].at(-1).click(); 0');
      const handlePoint = await run(`(() => { const line = [...document.querySelectorAll('.cm-line')].find(e => e.textContent === 'Smoke end'); if (!line) return document.querySelector('.cm-content').innerText.slice(-200); const box = line.getBoundingClientRect(); return [Math.round(box.left + 40), Math.round(box.top + box.height / 2)]; })()`);
      if (!Array.isArray(handlePoint)) console.log('blocks editor:', JSON.stringify(handlePoint));
      page.sendInputEvent({ type: 'mouseMove', x: handlePoint[0], y: handlePoint[1] });
      await waitFor('!document.querySelector(".nb-block-handle")?.hidden', 'the block handle on hover');
      const grip = await run('(() => { const box = document.querySelector(".nb-block-grip").getBoundingClientRect(); return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)]; })()');
      page.sendInputEvent({ type: 'mouseDown', x: grip[0], y: grip[1], button: 'left', clickCount: 1 });
      page.sendInputEvent({ type: 'mouseUp', x: grip[0], y: grip[1], button: 'left', clickCount: 1 });
      await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Duplicate")', 'the block menu');
      await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Duplicate").click(); 0');
      const blocksWanted = /\n ?- \[x\] Smoke task\n\n ?Smoke end\n\n ?Smoke end\n?$/;
      for (let i = 0; i < 60 && !blocksWanted.test(readFileSync(file, 'utf8')); i++) await wait(100);
      const listBlocksOK = blocksWanted.test(readFileSync(file, 'utf8'));
      if (!listBlocksOK) console.log('blocks:', JSON.stringify(readFileSync(file, 'utf8').slice(-160)));
      // Written with real keys, then put back as it was: ⌘I ends the italics it began, ⌥↑ keeps a list's numbers in order, the
      // caret before an item's first letter is drawn there from either side, a misspelled word offers its fix, and
      // Turn Into ▸ Card moves a chunk to a card and leaves a link.
      {
        const kept = await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view, text = view.state.doc.toString(), end = text.length;
          view.focus(); view.dispatch({ changes: { from: end, insert: '\\n\\n1. Uno\\n2. Dos\\n\\nSmoke chunk I recieve\\n\\nSee ' } });
          view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true }); return text; })()`);
        const note = () => run("document.querySelector('.cm-content').cmTile.view.state.doc.toString()");
        const tail = async () => (await note()).slice(kept.length);
        const italic = async () => { page.sendInputEvent({ type: 'keyDown', keyCode: 'i', modifiers: ['meta'] }); page.sendInputEvent({ type: 'keyUp', keyCode: 'i', modifiers: ['meta'] }); await wait(80); };
        await italic(); await page.insertText('Guard'); await italic(); await page.insertText(', on');
        assert.match(await tail(), /See \*Guard\*, on$/, 'the key that began the italics ends them');
        await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.dispatch({ selection: { anchor: view.state.doc.toString().lastIndexOf('Dos') } }); })()`);
        await wait(150);
        const [before, after] = await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view, at = view.state.selection.main.head; return [view.coordsAtPos(at, -1).left, view.coordsAtPos(at, 1).left]; })()`);
        assert.ok(Math.abs(before - after) < 1, `one place for the caret before an item, not ${before} and ${after}`);
        for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'Up', modifiers: ['alt'] });
        await wait(150);
        assert.match(await tail(), /^\n\n1\. Dos\n2\. Uno\n\n/, 'the numbers stay in order');
        const point = word => run(`(() => { const view = document.querySelector('.cm-content').cmTile.view, at = view.state.doc.toString().lastIndexOf(${JSON.stringify(word)}) + 2, c = view.coordsAtPos(at); return [Math.round(c.left), Math.round((c.top + c.bottom) / 2)]; })()`);
        const pick = (label, where = '[role=menuitem]') => run(`[...document.querySelectorAll('${where}')].find(e => e.textContent === ${JSON.stringify(label)}).click(); 0`);
        if (process.platform === 'darwin') {
          const [x, y] = await point('recieve');
          for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x, y, button: 'right', clickCount: 1 });
          await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "receive")', 'a fix for the misspelled word');
          await pick('receive');
          assert.match(await tail(), /Smoke chunk I receive\n/);
        }
        const [x, y] = await point('Smoke chunk');
        page.sendInputEvent({ type: 'mouseMove', x, y });
        await wait(150);
        const at = await run('(() => { const box = document.querySelector(".nb-block-grip").getBoundingClientRect(); return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)]; })()');
        for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({ type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Turn Into")', 'the block menu for Turn Into');
        await pick('Turn Into');
        await waitFor('[...document.querySelectorAll(".library-context-submenu [role=menuitem]")].some(e => e.textContent === "Card")', 'Card in Turn Into');
        await pick('Card', '.library-context-submenu [role=menuitem]');
        await waitFor("/\\n\\n\\[\\[Smoke chunk I rec[a-z]+\\]\\]\\n/.test(document.querySelector('.cm-content').cmTile.view.state.doc.toString())", 'a link where the chunk was');
        const made = require('node:fs').readdirSync(path.join(vault, 'Quick')).filter(name => name.startsWith('Smoke chunk'));
        assert.equal(made.length, 1);
        assert.match(readFileSync(path.join(vault, 'Quick', made[0]), 'utf8'), /# Smoke chunk I rec[a-z]+\n\nFrom \[\[/);
        rmSync(path.join(vault, 'Quick', made[0]));
        const body = kept.slice(kept.indexOf('# '));
        await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view, text = view.state.doc.toString(), from = text.indexOf('# '); view.dispatch({ changes: { from, to: text.length, insert: ${JSON.stringify(body)} } }); })()`);
        for (let i = 0; i < 60 && !blocksWanted.test(readFileSync(file, 'utf8')); i++) await wait(100);
      }
      // A table from "/" opens with the caret in its first heading; typing there and Tab writes the
      // Markdown table. An equation is drawn by Typst (no error) and its source stays in the file.
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); })()`);
      await press('Enter'); await press('Enter');
      await page.insertText('/table');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e => e.textContent.startsWith("Table"))', 'Table in the block menu');
      await press('Enter');
      await waitFor('document.activeElement?.classList.contains("nb-table-input")', 'the caret in the new table');
      await page.insertText('Item'); await press('Tab'); await page.insertText('Count'); await press('Tab'); await page.insertText('Cards');
      await run('document.activeElement.blur(); 0');
      const tableWanted = /\n\| Item +\| Count +\|\n\| -+ \| -+ \|\n\| Cards +\| +\|/;
      for (let i = 0; i < 60 && !tableWanted.test(readFileSync(file, 'utf8')); i++) await wait(100);
      const tableOK = tableWanted.test(readFileSync(file, 'utf8')) && Boolean(await run('Boolean(document.querySelector(".nb-table"))'));
      // Pick a wiki link in a cell and follow a Markdown link without opening a browser.
      await run("document.querySelector('.nb-table-input[data-row=\"0\"][data-col=\"1\"]').focus(); 0");
      await page.insertText('[[Plac');
      await waitFor("Boolean(document.querySelector('.nb-cell-picker .selected'))", 'table link picker');
      await press('Enter');
      await page.insertText(' [Site](https://example.org/)');
      await run('document.activeElement.blur(); 0');
      await waitFor("document.querySelectorAll('.nb-cell-preview button').length >= 3", 'table links');
      const { shell } = require('electron');
      const openExternal = shell.openExternal;
      let opened;
      shell.openExternal = async url => { opened = url; };
      try {
        await run("document.querySelector('.nb-cell-preview button[title=\"https://example.org/\"]').click(); 0");
        for (let i = 0; !opened && i < 30; i++) await wait(100);
        assert.equal(opened, 'https://example.org/');
      } finally { shell.openExternal = openExternal; }
      await run("document.querySelector('.nb-cell-preview > button').click(); 0");
      // The cell's text box opens and takes focus a moment after the click; typing before then is lost.
      await waitFor('document.activeElement?.tagName === "TEXTAREA"', 'the cell editor');
      await run('document.activeElement.setSelectionRange(0, 0); 0');
      await page.insertText('- [ ] ');
      await run('const area = document.activeElement; area.setSelectionRange(area.value.length, area.value.length); 0');
      await press('Enter');
      await page.insertText('Review evidence');
      await run('document.activeElement.blur(); 0');
      await waitFor('document.querySelectorAll(".nb-cell-line input").length === 2', 'two tasks in one cell');
      await run('document.querySelector(".nb-cell-line input").click(); 0');
      for (let i = 0; i < 50 && !readFileSync(file, 'utf8').includes('<br>- [ ] Review evidence'); i++) await wait(100);
      assert.ok(readFileSync(file, 'utf8').includes('- [x] [[Places]] [Site](https://example.org/)<br>- [ ] Review evidence'));
      if (!tableOK) console.log('table:', JSON.stringify(readFileSync(file, 'utf8').slice(-200)));
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; view.dispatch({ changes: { from: end, insert: '\\n\\n$$\\n\\\\frac{1}{2}\\n$$\\n\\nAfter math' }, selection: { anchor: end + 22 } }); })()`);
      await waitFor('Boolean(document.querySelector(".nb-math-block .nb-math-image[style*=mask]")) || Boolean(document.querySelector(".nb-math-error"))', 'the equation drawn', 150);
      const mathOK = !(await run('Boolean(document.querySelector(".nb-math-error"))'));
      for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('$$\n\\frac{1}{2}\n$$'); i++) await wait(100);
      // An image beside the card shows as the picture itself, not its Markdown.
      writeFileSync(path.join(path.dirname(file), 'Smoke dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGNgYGD4z8DAwMDAwAAADgIBAKOUjKkAAAAASUVORK5CYII=', 'base64'));
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; const insert = '\\n\\n![Dot](Smoke%20dot.png)\\n\\nAfter image'; view.dispatch({ changes: { from: end, insert }, selection: { anchor: end + insert.length } }); })()`);
      await waitFor('document.querySelector(".nb-image-block img")?.naturalWidth > 0 || Boolean(document.querySelector(".nb-image-missing"))', 'the image drawn', 100);
      const inlineImageOK = Boolean(await run('document.querySelector(".nb-image-block img")?.naturalWidth > 0'));
      if (!inlineImageOK) console.log('inline image:', await run('document.querySelector(".nb-image-block")?.outerHTML ?? "no image block"'));
      // "/" then Image: the chosen file (handed to the page's file box, as a choice in the dialog
      // would be) is copied into Attachments and its Markdown written into the card.
      await run(`HTMLInputElement.prototype.click = function () { if (!this.classList.contains('nb-image-picker')) HTMLElement.prototype.click.call(this); }; 0`);
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); })()`);
      await press('Enter'); await press('Enter');
      await page.insertText('/image');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e => e.textContent.startsWith("Image"))', 'Image in the block menu');
      await press('Enter');
      await waitFor('Boolean(document.querySelector("input.nb-image-picker"))', 'the image picker');
      await run(`(() => { const input = document.querySelector('input.nb-image-picker'); const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGNgYGD4z8DAwMDAwAAADgIBAKOUjKkAAAAASUVORK5CYII='), c => c.charCodeAt(0)); const data = new DataTransfer(); data.items.add(new File([bytes], 'Smoke pick.png', { type: 'image/png' })); input.files = data.files; input.dispatchEvent(new Event('change')); })()`);
      const pickedWanted = /\n!\[Smoke pick\]\((?:\.\.\/)?Attachments\/Smoke%20pick\.png\)\n?$/;
      for (let i = 0; i < 60 && !pickedWanted.test(readFileSync(file, 'utf8')); i++) await wait(100);
      let pickedImageOK = pickedWanted.test(readFileSync(file, 'utf8')) && readFileSync(path.join(vault, 'Attachments', 'Smoke pick.png')).length > 0;
      if (pickedImageOK) {
        await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; view.dispatch({ changes: { from: end, insert: '\\n\\nAfter pick' }, selection: { anchor: end + 12 } }); })()`);
        await waitFor('[...document.querySelectorAll(".nb-image-block img")].some(img => img.alt === "Smoke pick" && img.naturalWidth > 0)', 'the picked image drawn', 100);
        pickedImageOK = Boolean(await run('[...document.querySelectorAll(".nb-image-block img")].some(img => img.alt === "Smoke pick" && img.naturalWidth > 0)'));
      }
      if (!pickedImageOK) console.log('picked image:', JSON.stringify(readFileSync(file, 'utf8').slice(-120)));
      // "/" then Toggle: a title and a line inside, then a click on the triangle folds it (the "-" is
      // written to the file, as Obsidian does) and hides the line inside.
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); })()`);
      await press('Enter'); await press('Enter');
      await page.insertText('/toggle');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e => e.textContent.startsWith("Toggle"))', 'Toggle in the block menu');
      await press('Enter');
      await page.insertText('Smoke toggle'); await press('Enter'); await page.insertText('Inside the toggle');
      const openWanted = /\n> \[!toggle\]\+ Smoke toggle\n> Inside the toggle$/;
      for (let i = 0; i < 60 && !openWanted.test(readFileSync(file, 'utf8').trimEnd()); i++) await wait(100);
      let toggleOK = openWanted.test(readFileSync(file, 'utf8').trimEnd());
      if (toggleOK) {
        await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; view.dispatch({ changes: { from: end, insert: '\\n\\nAfter toggle' }, selection: { anchor: end + 14 } }); })()`);
        await waitFor('[...document.querySelectorAll(".nb-fold")].some(e => e.closest(".cm-line")?.textContent.includes("Smoke toggle"))', 'the toggle triangle');
        const triangle = await run('(() => { const box = [...document.querySelectorAll(".nb-fold")].find(e => e.closest(".cm-line").textContent.includes("Smoke toggle")).getBoundingClientRect(); return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)]; })()');
        page.sendInputEvent({ type: 'mouseDown', x: triangle[0], y: triangle[1], button: 'left', clickCount: 1 });
        page.sendInputEvent({ type: 'mouseUp', x: triangle[0], y: triangle[1], button: 'left', clickCount: 1 });
        for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('> [!toggle]- Smoke toggle\n> Inside the toggle'); i++) await wait(100);
        toggleOK = readFileSync(file, 'utf8').includes('> [!toggle]- Smoke toggle\n> Inside the toggle')
          && !(await run('document.querySelector(".cm-content").textContent.includes("Inside the toggle")'));
      }
      if (!toggleOK) console.log('toggle:', JSON.stringify(readFileSync(file, 'utf8').slice(-120)));
      // A habit tracker is drawn as a grid whose buttons carry their own text (12 Dec: every button read
      // "undefined" after the block handle's icons came in), and a click on Monday ticks it in the file.
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; const insert = '\\n\\n| Habit | Mon | Tue | Wed | Thu | Fri | Sat | Sun |\\n| --- | --- | --- | --- | --- | --- | --- | --- |\\n| Smoke habit |  |  |  |  |  |  |  |\\n\\nAfter habits'; view.dispatch({ changes: { from: end, insert }, selection: { anchor: end + insert.length } }); })()`);
      await waitFor('Boolean(document.querySelector(".nb-habits .nb-habit-day"))', 'the habit grid');
      const habitButtons = await run('[...document.querySelectorAll(".nb-habits button")].map(b => b.textContent)');
      const habitFits = Boolean(await run('(() => { const remove = document.querySelector(".nb-habits .nb-habit-remove").getBoundingClientRect(); const pane = document.querySelector(".nb-habits").closest(".cm-scroller").getBoundingClientRect(); return remove.right <= pane.right; })()'));
      await run('document.querySelector(".nb-habits .nb-habit-day").click(); 0');
      for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('| Smoke habit | X |'); i++) await wait(100);
      const habitsOK = habitButtons.length === 9 && !habitButtons.some(text => /undefined/.test(text)) && habitButtons.at(-1) === '+ Add habit' && habitFits
        && readFileSync(file, 'utf8').includes('| Smoke habit | X |');
      if (!habitsOK) console.log('habits:', JSON.stringify(habitButtons), habitFits, JSON.stringify(readFileSync(file, 'utf8').slice(-160)));
      const blocksOK = slashMenuOK && listBlocksOK && tableOK && mathOK && inlineImageOK && pickedImageOK && toggleOK && habitsOK && readFileSync(file, 'utf8').includes('$$\n\\frac{1}{2}\n$$');
      if (!mathOK) console.log('math:', await run('document.querySelector(".nb-math-error")?.title'));
      const ecoFile = path.join(vault, 'Research', 'Eco on reading cards.md');
      // Recovered writing waits for the user to save it; the original stays untouched until then.
      const recovered = readFileSync(ecoFile, 'utf8') === eco && /unsaved/.test(await run('window.smokeAsked ?? ""'));
      await waitFor('[...document.querySelectorAll("canvas")].some(c => c.width > 100 && c.closest(".preview, [class*=preview]"))', 'the preview to render', 200);
      const previewProblem = await run('/isn.t available|error/i.test(document.querySelector("[class*=preview]")?.innerText ?? "")');
      // A narrow window (under 930 px) keeps its preview: a too-strong mobile CSS rule once hid it (1.0.4).
      const wideBounds = window.getBounds();
      window.setBounds({ ...wideBounds, width: 760 });
      await wait(600);
      const narrowPreview = await run('(() => { const p = document.querySelector(".workspace-split > .print-preview"); return innerWidth < 930 && Boolean(p) && getComputedStyle(p).display !== "none" && p.getBoundingClientRect().width > 100; })()');
      window.setBounds(wideBounds);
      await wait(300);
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
      // The new draft opens with the cursor in its title (Swift's new-card focus).
      const focusTrace = [];
      for (let i = 0; i < 10; i++) {
        focusTrace.push(await run(`(() => { const a = document.activeElement; const s = getSelection(); const node = s.anchorNode?.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
          return (a?.className || a?.tagName) + ' / ' + (node?.closest?.('.cm-line')?.className ?? 'none'); })()`));
        await wait(100);
      }
      if (process.env.SMOKE_DEBUG) console.error('focus', focusTrace);
      const draftFocused = focusTrace.slice(-3).every(entry => /cm-content/.test(entry) && /nb-heading-1/.test(entry));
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
      const hasNumber = () => Boolean(findNew()) && /card_id: "[^"]+"/.test(readFileSync(path.join(zettelFolder, findNew()), 'utf8'));
      for (let i = 0; i < 60 && !hasNumber(); i++) await wait(100);
      const created = findNew();
      const createdOK = Boolean(created) && /card_id: "[^"]+"/.test(readFileSync(path.join(zettelFolder, created), 'utf8'));
      // The new card's name follows its title (kaster_filename: automatic, Swift's followSavedTitle):
      // a longer title renames the file, keeping its number, and then nothing keeps saving.
      let titleFollows = false;
      if (createdOK) {
        const createdText = readFileSync(path.join(zettelFolder, created), 'utf8');
        await run(`(() => { const line = document.querySelector('.cm-line.nb-heading-1'); const content = document.querySelector('.cm-content'); content.focus();
          const range = document.createRange(); range.selectNodeContents(line); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); })(); 0`);
        await page.insertText(' grows');
        const grown = path.join(zettelFolder, created.replace('Smoke idea.md', 'Smoke idea grows.md'));
        for (let i = 0; i < 60 && !require('node:fs').existsSync(grown); i++) await wait(100);
        const settled = require('node:fs').existsSync(grown) && require('node:fs').statSync(grown).mtimeMs;
        await wait(2000);
        titleFollows = /kaster_filename: automatic\n/.test(createdText) && Boolean(settled) && !require('node:fs').existsSync(path.join(zettelFolder, created))
          && require('node:fs').statSync(grown).mtimeMs === settled && /\nkaster_filename: automatic\n---\n# Smoke idea grows\n/.test(readFileSync(grown, 'utf8'));
        if (!titleFollows) console.log('title follow:', require('node:fs').readdirSync(zettelFolder), JSON.stringify(createdText));
      }
      // Rename Memory palaces from the library menu: heading, filename and the link in Places follow.
      const showItem = shell.showItemInFolder;
      let revealed;
      shell.showItemInFolder = value => { revealed = value; };
      try {
        await run(`(() => {
          const row = [...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Memory palaces'));
          const box = row.getBoundingClientRect();
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 }));
        })(); 0`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Rename File…")', 'the card menu');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(e => /^Show in (Finder|Explorer|File Manager)$/.test(e.textContent)).click(); 0');
        for (let i = 0; !revealed && i < 30; i++) await wait(100);
        assert.equal(realpathSync(revealed), realpathSync(file));
      } finally { shell.showItemInFolder = showItem; }
      // Move to Trash from the card menu, on the open card: asks first, then the file goes to the system Trash
      // (stood in for here, so test runs don't fill the real Trash) and the card leaves the list.
      const trashFile = path.join(vault, 'Quick', 'Trash smoke.md');
      writeFileSync(trashFile, '# Trash smoke\n\nGoing to the Trash.\n');
      const trashItem = shell.trashItem;
      let trashed = null;
      shell.trashItem = async value => { trashed = value; require('node:fs').rmSync(value); };
      try {
        await waitFor('[...document.querySelectorAll("button.library-card")].some(e => e.textContent.trim().startsWith("Trash smoke"))', 'the card to trash');
        await run('[...document.querySelectorAll("button.library-card")].find(e => e.textContent.trim().startsWith("Trash smoke")).click(); 0');
        await waitFor('document.querySelector(".cm-content")?.textContent.includes("Going to the Trash")', 'the card to trash to open');
        await run(`(() => {
          const row = [...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Trash smoke'));
          const box = row.getBoundingClientRect();
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 }));
        })(); 0`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Move to Trash" && !e.disabled)', 'Move to Trash in the card menu');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Move to Trash").click(); 0');
        await waitFor('/Move this card to the Trash\\?/.test(document.querySelector("dialog[open]")?.textContent ?? "")', 'the Move to Trash question');
        await run('[...document.querySelectorAll("dialog[open] button")].find(b => b.textContent === "Move to Trash").click(); 0');
        await waitFor('/Moved the card “Trash smoke” to the Trash/.test(document.querySelector(".chrome-status")?.textContent ?? "")', 'the card to be trashed');
        await waitFor('![...document.querySelectorAll("button.library-card")].some(e => e.textContent.trim().startsWith("Trash smoke"))', 'the trashed card to leave the list');
        assert.equal(realpathSync(path.dirname(trashed)) + '/' + path.basename(trashed), realpathSync(path.dirname(trashFile)) + '/Trash smoke.md');
        assert.ok(!require('node:fs').existsSync(trashFile));
      } finally { shell.trashItem = trashItem; }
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
      await waitFor('!!document.querySelector(".print-review button.primary:enabled")', 'single card review');
      await run('document.querySelector(".print-review button.primary").click();0');
      await waitFor('document.body.innerText.includes("Print job completed")', 'the print job');
      const printedPDF = readFileSync(printFile);
      const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(printedPDF.toString('latin1'));
      // Vector, not page images: the printed job carries embedded fonts and no images.
      const printedText = printedPDF.toString('latin1');
      const printedVector = /\/FontFile[23]?\b/.test(printedText) && !/\/Subtype\s*\/Image/.test(printedText);
      const printed = printedPDF.subarray(0, 5).toString() === '%PDF-' && Boolean(box) && printedVector
        && Math.abs(Math.min(+box[1], +box[2]) - 216) < 2 && Math.abs(Math.max(+box[1], +box[2]) - 360) < 2;
      // The default printer's paper for document printing: points, or null without a printer (Letter then).
      const paper = await run('window.notebauer.universal.defaultPaper()');
      const paperOK = paper === null || (Array.isArray(paper) && paper.length === 2 && paper.every(side => side > 100 && side < 2000));
      // Files dragged in from Finder onto the open card (the Places copy, in Quick), a real drag through Chromium's
      // input layer: the note moves in and is linked, the image is copied in and shown, the program stays; then the image
      // shows in the preview.
      const outside = path.join(profile, 'Desktop drop');
      mkdirSync(outside);
      const { deflateSync, crc32 } = require('node:zlib');
      const chunk = (type, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), body]))); return Buffer.concat([head, body, crc]); };
      const header = Buffer.alloc(13); header.writeUInt32BE(240, 0); header.writeUInt32BE(120, 4); header[8] = 8; header[9] = 0;
      writeFileSync(path.join(outside, 'figure.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
        chunk('IDAT', deflateSync(Buffer.alloc(120 * 241, 0))), chunk('IEND', Buffer.alloc(0))]));
      writeFileSync(path.join(outside, 'Dropped note.txt'), 'Plain text from the Desktop.\n');
      writeFileSync(path.join(outside, 'tool.exe'), 'x');
      const spot = await run(`(() => { const line = [...document.querySelectorAll('#live-editor .cm-line')].at(-1); if (!line) return null;
        const box = line.getBoundingClientRect(); return { x: Math.round(box.x + box.width - 4), y: Math.round(box.y + box.height / 2) }; })()`);
      assert.ok(spot, 'the open card in the editor');
      page.debugger.attach('1.3');
      const dragData = { items: [], files: ['figure.png', 'Dropped note.txt', 'tool.exe'].map(name => path.join(outside, name)), dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await page.debugger.sendCommand('Input.dispatchDragEvent', { type, ...spot, data: dragData });
      page.debugger.detach();
      await waitFor('document.body.innerText.includes("Moved 1 note into Notebauer.")', 'the drop to move in');
      const dropped = require('node:fs').existsSync(path.join(vault, 'Attachments', 'figure.png'))
        && readFileSync(path.join(vault, 'Quick', 'Dropped note.md'), 'utf8').includes('Plain text')
        && require('node:fs').existsSync(path.join(outside, 'figure.png')) && require('node:fs').existsSync(path.join(outside, 'tool.exe'))
        && await run('document.body.innerText.includes("Left in place (only notes, folders, PDFs and images can be dropped in): tool.exe.")');
      // The preview of a card showing the dropped (black) image is mostly dark; text alone is not.
      writeFileSync(path.join(vault, 'Quick', 'Figure.md'), '# Figure\n\n![](../Attachments/figure.png)\n');
      await waitFor(`[...document.querySelectorAll('button.library-card')].some(e => e.textContent.trim().startsWith('Figure'))`, 'the figure card');
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Figure')).click(); 0`);
      // The card before it shows the dropped picture too, so wait for this one to be the open card.
      await waitFor(`/Figure/.test(document.querySelector('#live-editor .cm-content')?.textContent ?? '') && !document.querySelector('button.library-card:disabled')`, 'the figure card to open');
      const darkness = `(() => { const canvas = [...document.querySelectorAll('canvas')].find(c => c.width > 100 && c.closest('.preview, [class*=preview]'));
        if (!canvas) return 0; const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        let dark = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] < 60) dark++; return dark / (data.length / 4); })()`;
      let imageShown = false;
      for (let i = 0; i < 80 && !imageShown; i++) { imageShown = (await run(darkness)) > 0.15; if (!imageShown) await wait(100); }
      // External card (Open Markdown File, Shift-Cmd-O): a file outside the vault opens, its edit
      // saves to that file, its image shows in the preview, and Save As keeps it outside.
      const elsewhere = path.join(profile, 'Elsewhere');
      mkdirSync(elsewhere);
      const outsideNote = path.join(elsewhere, 'Outside note.md');
      writeFileSync(outsideNote, '# Outside note\n\nKept outside the vault.\n\n![](figure.png)\n');
      writeFileSync(path.join(elsewhere, 'figure.png'), readFileSync(path.join(vault, 'Attachments', 'figure.png')));
      require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [outsideNote] });
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', metaKey: true, shiftKey: true, bubbles: true })); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Kept outside the vault")', 'the external card to open');
      await run(`(() => { const line = [...document.querySelectorAll('.cm-content .cm-line')].find(e => e.textContent.includes('Kept outside')); const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(line); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await page.insertText(' Edited here.');
      for (let i = 0; i < 60 && !readFileSync(outsideNote, 'utf8').includes('Edited here.'); i++) await wait(100);
      let externalImage = false;
      for (let i = 0; i < 80 && !externalImage; i++) { externalImage = (await run(darkness)) > 0.15; if (!externalImage) await wait(100); }
      const outsideCopy = path.join(elsewhere, 'Outside copy.md');
      require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: outsideCopy });
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: true, shiftKey: true, bubbles: true })); 0`);
      for (let i = 0; i < 60 && !require('node:fs').existsSync(outsideCopy); i++) await wait(100);
      const externalCard = readFileSync(outsideNote, 'utf8').includes('Edited here.') && externalImage
        && require('node:fs').existsSync(outsideCopy) && readFileSync(outsideCopy, 'utf8').includes('kaster_filename: explicit')
        && !require('node:fs').existsSync(path.join(vault, 'Outside note.md'));
      if (!externalCard) console.log('external:', { note: readFileSync(outsideNote, 'utf8'), externalImage, copy: require('node:fs').existsSync(outsideCopy), body: await run('document.body.innerText.slice(-300)') });
      // Move to New Window: the card opens in its own window, which edits through the main page's
      // shared core; closing it saves, and the main page hears that it closed.
      const appWindows = require('./windows.cjs').windows;
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Mind palaces')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'Mind palaces to open');
      await run(`(() => { const tab = document.querySelector('.editor-tab[data-current] .editor-tab-title'); const box = tab.getBoundingClientRect();
        tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 })); })(); 0`);
      await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Move to New Window")', 'the tab menu');
      await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Move to New Window").click(); 0');
      let detached = null;
      for (let i = 0; i < 100 && !(detached = [...appWindows].find(([label]) => label.startsWith('editor-'))?.[1]); i++) await wait(100);
      assert.ok(detached, 'the detached card window');
      const child = detached.webContents;
      const childRun = code => child.executeJavaScript(code);
      for (let i = 0; i < 100 && !(await childRun('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")').catch(() => false)); i++) await wait(100);
      await childRun(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await child.insertText(' Written in its own window.');
      const mindFile = path.join(vault, 'Zettel', '21-Mind palaces.md');
      for (let i = 0; i < 60 && !readFileSync(mindFile, 'utf8').includes('Written in its own window.'); i++) await wait(100);
      // File hand-offs (editor_windows.rs): renaming the card in the main library while its window
      // is open moves the window to the new file; writing there saves to the new name, and renaming
      // it back hands it back again.
      const renameFromLibrary = async (from, to) => {
        await run(`(() => {
          const row = [...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith(${JSON.stringify(from)}));
          const box = row.getBoundingClientRect();
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 }));
        })(); 0`);
        await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Rename File…")', 'the card menu');
        await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Rename File…").click(); 0');
        await waitFor(`document.querySelector("dialog.library-name-dialog[open] input")?.value === ${JSON.stringify(from)}`, 'the rename prompt');
        await run(`(() => {
          const input = document.querySelector('dialog.library-name-dialog[open] input');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(to)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
        })(); 0`);
        await wait(100);
        await run('document.querySelector("dialog.library-name-dialog[open] button[type=submit]").click(); 0');
      };
      const hallsFile = path.join(vault, 'Zettel', '21-Memory halls.md');
      const handoffTrace = { before: { file: readFileSync(mindFile, 'utf8').slice(-60), editor: await childRun('document.querySelector(".cm-content").textContent.slice(-60)') } };
      await renameFromLibrary('Mind palaces', 'Memory halls');
      for (let i = 0; i < 60 && !require('node:fs').existsSync(hallsFile); i++) await wait(100);
      let handedTitle = '';
      handoffTrace.after = { file: require('node:fs').existsSync(hallsFile) ? readFileSync(hallsFile, 'utf8').slice(-60) : null, editor: await childRun('document.querySelector(".cm-content").textContent.slice(-60)') };
      for (let i = 0; i < 60 && (handedTitle = detached.getTitle()) !== 'Memory halls'; i++) await wait(100);
      await childRun(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await child.insertText(' After the rename.');
      for (let i = 0; i < 60 && !(require('node:fs').existsSync(hallsFile) && readFileSync(hallsFile, 'utf8').includes('After the rename.')); i++) await wait(100);
      const handedOver = require('node:fs').existsSync(hallsFile) && readFileSync(hallsFile, 'utf8').includes('After the rename.')
        && !require('node:fs').existsSync(mindFile) && handedTitle === 'Memory halls';
      // Writing in the card window while it isn't painted (hidden), then renaming at once: the hand-off
      // must take the typed text, not the last frame's.
      detached.hide();
      await childRun(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await child.insertText(' Typed unseen.');
      await renameFromLibrary('Memory halls', 'Mind palaces');
      detached.showInactive();
      for (let i = 0; i < 60 && !require('node:fs').existsSync(mindFile); i++) await wait(100);
      for (let i = 0; i < 60 && detached.getTitle() !== 'Mind palaces'; i++) await wait(100);
      const fileHandoff = handedOver && require('node:fs').existsSync(mindFile) && !require('node:fs').existsSync(hallsFile)
        && readFileSync(mindFile, 'utf8').includes('Written in its own window. After the rename. Typed unseen.');
      if (!fileHandoff) console.log('file hand-off:', { handoffTrace, handedTitle, handedOver, files: require('node:fs').readdirSync(path.join(vault, 'Zettel')), title: detached.getTitle() });
      // Blocks in the card window work as in the main editor: an equation is drawn, and the handle's
      // click opens the app's menu (not the editor's plain fallback).
      await childRun(`(() => { const view = document.querySelector('.cm-content').cmTile.view; const end = view.state.doc.length; view.dispatch({ changes: { from: end, insert: '\\n\\n$$\\n\\\\frac{1}{3}\\n$$\\n\\nWindow end' }, selection: { anchor: end + 25 } }); })()`);
      let windowMath = false;
      for (let i = 0; i < 150 && !windowMath; i++) { windowMath = await childRun('Boolean(document.querySelector(".nb-math-block .nb-math-image[style*=mask]")) && !document.querySelector(".nb-math-error")'); if (!windowMath) await wait(100); }
      const windowLine = await childRun(`(() => { const line = [...document.querySelectorAll('.cm-line')].find(e => e.textContent === 'Window end'); line.scrollIntoView({ block: 'center' }); const box = line.getBoundingClientRect(); return [Math.round(box.left + 40), Math.round(box.top + box.height / 2)]; })()`);
      // Real pointer events only reach a focusable window: let this one take focus for the hover and click.
      detached.setFocusable(true); detached.setIgnoreMouseEvents(false);
      detached.show(); detached.focus();
      await wait(200);
      child.sendInputEvent({ type: 'mouseMove', x: windowLine[0] + 2, y: windowLine[1] });
      child.sendInputEvent({ type: 'mouseMove', x: windowLine[0], y: windowLine[1] });
      for (let i = 0; i < 50 && await childRun('Boolean(document.querySelector(".nb-block-handle")?.hidden ?? true)'); i++) await wait(100);
      const windowGrip = await childRun('(() => { const box = document.querySelector(".nb-block-grip").getBoundingClientRect(); return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)]; })()');
      child.sendInputEvent({ type: 'mouseDown', x: windowGrip[0], y: windowGrip[1], button: 'left', clickCount: 1 });
      child.sendInputEvent({ type: 'mouseUp', x: windowGrip[0], y: windowGrip[1], button: 'left', clickCount: 1 });
      let windowMenu = false;
      for (let i = 0; i < 50 && !windowMenu; i++) { windowMenu = await childRun('[...document.querySelectorAll(".library-context-menu [role=menuitem]")].some(e => e.textContent === "Duplicate") && !document.querySelector(".nb-block-menu")'); if (!windowMenu) await wait(100); }
      await childRun('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 0');
      if (process.env.NOTEBAUER_SMOKE_FOCUS !== '1') { detached.setFocusable(false); detached.setIgnoreMouseEvents(true); }
      const windowBlocks = windowMath && windowMenu;
      if (!windowBlocks) console.log('card window blocks:', { windowMath, windowMenu, windowGrip, windowLine,
        under: await childRun(`(() => { const e = document.elementFromPoint(${windowLine[0]}, ${windowLine[1]}); return e ? e.className + ' / ' + e.parentElement?.className : null; })()`),
        size: await childRun('[innerWidth, innerHeight]'), // with the display asleep no frames are drawn and hover never arrives
        synthetic: await childRun(`(() => { const e = document.elementFromPoint(${windowLine[0]}, ${windowLine[1]}); e.dispatchEvent(new PointerEvent('pointermove', { clientX: ${windowLine[0]}, clientY: ${windowLine[1]}, bubbles: true })); const h = document.querySelector('.nb-block-handle'); return { handles: document.querySelectorAll('.nb-block-handle').length, hidden: h?.hidden, live: document.querySelector('.cm-editor')?.classList.contains('nb-live-mode'), readOnly: document.querySelector('.cm-content')?.getAttribute('contenteditable') }; })()`), visible: detached.isVisible(), focused: detached.isFocused() });
      const childTitle = detached.getTitle();
      const childClosed = new Promise(resolve => detached.once('closed', () => resolve(true)));
      // Move to Main Window: the card window closes and the card is back in the main editor.
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Places')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("for the method")', 'Places in the main window');
      await childRun('document.querySelector("button.detached-return").click(); 0');
      const returned = await Promise.race([childClosed, wait(5000).then(() => false)]);
      let backInMain = false;
      for (let i = 0; returned && i < 60 && !backInMain; i++) {
        backInMain = await run('document.querySelector(".cm-content")?.textContent.includes("Written in its own window.")');
        if (!backInMain) await wait(100);
      }
      const cardWindow = windowBlocks && readFileSync(mindFile, 'utf8').includes('Written in its own window.') && childTitle === 'Mind palaces'
        && returned && backInMain;
      if (!cardWindow) console.log('card window:', { file: readFileSync(mindFile, 'utf8'), childTitle, returned, backInMain });
      // Zotero: a stand-in for Zotero's local API answers the citation picker on a Research card; the
      // chosen source is inserted as a footnote citation and saved.
      const zoteroServer = require('node:http').createServer((request, response) => {
        const url = new URL(request.url, 'http://127.0.0.1');
        const routes = {
          '/api/users/0/groups': [], '/api/users/0/collections': [],
          '/api/users/0/items/top': [{ key: 'ECO1', data: { title: 'How to Write a Thesis', date: '1977', itemType: 'book', creators: [{ lastName: 'Eco' }] } }],
          '/api/users/0/items/ECO1': { key: 'ECO1', data: { title: 'How to Write a Thesis', date: '1977', itemType: 'book', creators: [{ lastName: 'Eco' }] },
            citation: '<span>Umberto Eco, <i>How to Write a Thesis</i> (1977).</span>' },
          '/api/users/0/items/ECO1/children': [],
        };
        const body = routes[url.pathname];
        response.writeHead(body && request.headers['zotero-api-version'] === '3' ? 200 : 404, { 'Content-Type': 'application/json' });
        response.end(body ? JSON.stringify(body) : '');
      });
      await new Promise(resolve => zoteroServer.listen(0, '127.0.0.1', resolve));
      process.env.NOTEBAUER_ZOTERO_PORT = String(zoteroServer.address().port);
      await run(`[...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('Unfiled')).click(); 0`);
      await waitFor(`[...document.querySelectorAll('button.library-card')].some(e => e.textContent.trim().startsWith('Eco on reading cards'))`, 'the Eco card in the library');
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Eco on reading cards')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Read slowly")', 'the Research card to open');
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await wait(200);
      await waitFor('[...document.querySelectorAll("button.chrome-menu-button")].some(e => e.textContent === "Cite Zotero…")', 'Cite Zotero');
      await run('[...document.querySelectorAll("button.chrome-menu-button")].find(e => e.textContent === "Cite Zotero…").click(); 0');
      await waitFor('[...document.querySelectorAll(".zotero-results button")].some(e => e.textContent.includes("How to Write a Thesis"))', 'the Zotero results');
      await run('[...document.querySelectorAll(".zotero-results button")].find(e => e.textContent.includes("How to Write a Thesis")).click(); 0');
      await wait(100);
      await run('document.querySelector(".zotero-form").requestSubmit(); 0');
      const ecoPath = path.join(vault, 'Research', 'Eco on reading cards.md');
      for (let i = 0; i < 80 && !readFileSync(ecoPath, 'utf8').includes('How to Write a Thesis'); i++) await wait(100);
      const ecoText = readFileSync(ecoPath, 'utf8');
      const zotero = /\[\^1\]/.test(ecoText) && ecoText.includes('How to Write a Thesis') && ecoText.includes('zotero://select/library/items/ECO1');
      if (!zotero) console.log('zotero:', JSON.stringify(ecoText), await run('document.querySelector(".zotero-form")?.innerText ?? document.body.innerText.slice(-200)'));
      zoteroServer.close();
      // Reader: Add Files copies a PDF into Attachments and opens it; selecting a passage and Make Card
      // writes a Quick card citing the page and the highlight to .kaster-reader.json as Swift writes it.
      const sheet = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
      await sheet.loadURL('data:text/html,' + encodeURIComponent('<p style="font: 18px serif">Smoke passage for the reader.</p><p>Another passage here.</p>'));
      const readerSource = path.join(profile, 'Reading list.pdf');
      writeFileSync(readerSource, await sheet.webContents.printToPDF({}));
      sheet.destroy();
      require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [readerSource] });
      await run(`[...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('Attachments')).click(); 0`);
      await waitFor('Boolean(document.querySelector("button[aria-label=\\"Add Files\\"]"))', 'the Add Files button');
      await run('document.querySelector("button[aria-label=\\"Add Files\\"]").click(); 0');
      await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Smoke passage"))', 'the PDF text in the reader', 250);
      assert.deepEqual(readFileSync(path.join(vault, 'Attachments', 'Reading list.pdf')), readFileSync(readerSource));
      assert.ok(await run(`Promise.all(['cmaps/78-H.bcmap', 'standard_fonts/LiberationSans-Regular.ttf', 'wasm/openjpeg.wasm']
        .map(async file => (await fetch('./typst-mobile/pdfjs/' + file)).ok)).then(results => results.every(Boolean))`), 'offline PDF resources');
      assert.ok(!await run('!!document.querySelector(".reader-citation")'), 'reading starts without a citation prompt');
      await run(`document.querySelector('.reader-stage').focus(); document.querySelector('.reader-stage').dispatchEvent(new KeyboardEvent('keydown', {key:'f',metaKey:true,bubbles:true,cancelable:true}));0`);
      await waitFor('document.activeElement?.getAttribute("aria-label") === "Find text in PDF"', 'PDF find shortcut');
      await page.insertText('passage');
      await waitFor('CSS.highlights.get("pdf-current")?.size === 1', 'highlighted PDF match');
      assert.equal(await run('[...CSS.highlights.get("pdf-current")][0].toString()'), 'passage');
      await run(`document.querySelector('[aria-label="Next match"]').click();0`);
      await waitFor('document.querySelector(".pdf-find")?.textContent.includes("2 / 2")', 'next PDF match');
      await run(`document.querySelector('[aria-label="Previous match"]').click();0`);
      await waitFor('document.querySelector(".pdf-find")?.textContent.includes("1 / 2")', 'previous PDF match');
      await run(`document.querySelector('[aria-label="Close PDF search"]').click(); 0`);
      const readerMenu = async name => {
        await run(`document.querySelector('.reader [aria-label="Reader options"]').click(); 0`);
        await waitFor('!!document.querySelector(".reader [role=menuitem]")', 'the reader menu');
        await run(`[...document.querySelectorAll('.reader [role=menuitem]')].find(e => e.textContent === ${JSON.stringify(name)}).click(); 0`);
      };
      await readerMenu('Bookmark This Page');
      await waitFor('!!document.querySelector(".pdf-sections option[value=p1]")', 'PDF bookmark');
      for (const zoom of ['150','page','width']) {
        await readerMenu({ 150: '150%', page: 'Fit Page', width: 'Fit Width' }[zoom]);
        await wait(150);
        await waitFor('!!document.querySelector(".reader-sheet[aria-busy=false] .textLayer span")', 'PDF zoom ' + zoom);
        if (zoom === '150') assert.ok(await run('document.querySelector(".reader-stage").scrollWidth > document.querySelector(".reader-stage").clientWidth'));
      }
      for (const width of ['320px', '']) {
        await run(`document.querySelector('.reader').style.width = '${width}'; 0`);
        await wait(150);
        await waitFor(`!!document.querySelector('.reader-sheet[aria-busy="false"] .textLayer span')`, 'PDF redrawn after resize');
        assert.ok(await run(`(() => {
          const reader = document.querySelector('.reader');
          const bounds = reader.getBoundingClientRect();
          return [...reader.querySelectorAll('.reader-toolbar button, .reader-toolbar input, .reader-sheet canvas')].every(el => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.left >= bounds.left - 1 && box.right <= Math.min(innerWidth, bounds.right) + 1;
          });
        })()`), 'PDF controls and page fit ' + width);
      }
      await run(`(() => { const span = [...document.querySelectorAll('.textLayer span')].find(e => e.textContent.includes('Smoke passage'));
        const range = document.createRange(); range.selectNodeContents(span); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })(); 0`);
      await waitFor('[...document.querySelectorAll("button")].some(e => e.textContent === "Make Card" && !e.disabled)', 'Make Card to be offered');
      await run('[...document.querySelectorAll("button")].find(e => e.textContent === "Make Card" && !e.disabled).click(); 0');
      await waitFor('Boolean(document.querySelector("form.reader-citation input"))', 'the citation form');
      await run(`(() => { const [author, , year] = document.querySelectorAll('form.reader-citation input');
        const set = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); };
        set(author, 'Smoke Author'); set(year, '2026'); })(); 0`);
      await wait(100);
      await run('document.querySelector("form.reader-citation").requestSubmit(); 0');
      const readerFile = path.join(vault, '.kaster-reader.json');
      for (let i = 0; i < 80 && !(require('node:fs').existsSync(readerFile) && readFileSync(readerFile, 'utf8').includes('"cards" : {')); i++) await wait(100);
      const readerNotes = require('node:fs').existsSync(readerFile) ? readFileSync(readerFile, 'utf8') : '';
      const quickCards = require('node:fs').readdirSync(path.join(vault, 'Quick')).filter(name => name.startsWith('Smoke passage'));
      const readerCard = quickCards.length ? readFileSync(path.join(vault, 'Quick', quickCards[0]), 'utf8') : '';
      const reader = require('node:fs').existsSync(path.join(vault, 'Attachments', 'Reading list.pdf'))
        && readerNotes.startsWith('{\n  "pdfs" : {\n    "Attachments\\/Reading list.pdf" : {')
        && /"created" : "\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"/.test(readerNotes)
        && readerCard.includes('> Smoke passage for the reader.[^1]') && readerCard.includes('[^1]: Smoke Author, *Reading list* (2026), [1](') && /\[1\]\(\/Attachments\/Reading%20list\.pdf#page=1&highlight=[0-9A-F-]{36}\)/.test(readerCard);
      if (!reader) console.log('reader:', { readerNotes: readerNotes.slice(0, 300), quickCards, readerCard });
      // The keyboard is already in the new card, where the thought goes; once written, the thought names the card.
      await waitFor('document.activeElement?.classList.contains("cm-content")', 'the keyboard in the new card');
      await page.insertText('A thought of my own. And why.');
      page.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); page.sendInputEvent({ type: 'char', keyCode: '\r' }); page.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
      const thoughtCard = path.join(vault, 'Quick', 'A thought of my own.md');
      for (let i = 0; i < 80 && !require('node:fs').existsSync(thoughtCard); i++) await wait(100);
      assert.match(readFileSync(thoughtCard, 'utf8'), /# A thought of my own\n\n> Smoke passage for the reader\.\[\^1\]\n\nA thought of my own\. And why\.\n[^]*\[\^1\]: Smoke Author/, 'the thought names its card');
      await run(`document.querySelector('[aria-label="Close Reader"]').click(); 0`);
      await waitFor(`!document.querySelector('.reader') && !!document.querySelector('[data-live-destination*="highlight="]')`, 'source link in captured card');
      await run(`document.querySelector('[data-live-destination*="highlight="]').dispatchEvent(new MouseEvent('mousedown',{button:0,detail:1,bubbles:true,cancelable:true}));0`);
      await waitFor('!!document.querySelector(".reader-mark.active")', 'return to original PDF highlight');
      assert.ok(await run('!!document.querySelector(".pdf-sections option[value=p1]")'), 'bookmark persisted after reopening');
      // Figure Tool: a box dragged on the page (real mouse input) becomes a figure card, its picture
      // saved in Attachments as "<title> p<page> figure.png".
      await waitFor('[...document.querySelectorAll("button")].some(e => e.getAttribute("aria-label") === "Figure Tool" && !e.disabled)', 'the Figure Tool');
      await run('[...document.querySelectorAll("button")].find(e => e.getAttribute("aria-label") === "Figure Tool").click(); 0');
      await waitFor('Boolean(document.querySelector(".reader-sheet.reader-figure"))', 'figure mode');
      const sheetBox = await run('(() => { const b = document.querySelector(".reader-sheet.reader-figure").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()');
      const at = (fx, fy) => ({ x: Math.round(sheetBox[0] + sheetBox[2] * fx), y: Math.round(sheetBox[1] + sheetBox[3] * fy) });
      const start = at(0.1, 0.05), end = at(0.6, 0.2);
      page.sendInputEvent({ type: 'mouseMove', ...start });
      page.sendInputEvent({ type: 'mouseDown', ...start, button: 'left', clickCount: 1 });
      for (let step = 1; step <= 8; step++) {
        page.sendInputEvent({ type: 'mouseMove', x: Math.round(start.x + (end.x - start.x) * step / 8), y: Math.round(start.y + (end.y - start.y) * step / 8), button: 'left', modifiers: ['leftButtonDown'] });
        await wait(20);
      }
      page.sendInputEvent({ type: 'mouseUp', ...end, button: 'left', clickCount: 1 });
      const figurePath = path.join(vault, 'Attachments', 'Reading list p1 figure.png');
      for (let i = 0; i < 100 && !require('node:fs').existsSync(figurePath); i++) await wait(100);
      await wait(500);
      const figureCards = require('node:fs').readdirSync(path.join(vault, 'Quick')).map(name => readFileSync(path.join(vault, 'Quick', name), 'utf8'))
        .filter(text => text.includes('![Reading list p1 figure.png](../Attachments/Reading%20list%20p1%20figure.png)[^1]'));
      const figure = require('node:fs').existsSync(figurePath) && readFileSync(figurePath).subarray(1, 4).toString() === 'PNG'
        && figureCards.length === 1 && /"kind" : "area"/.test(readFileSync(readerFile, 'utf8'));
      if (!figure) console.log('figure:', { file: require('node:fs').existsSync(figurePath), figureCards: figureCards.length, notes: readFileSync(readerFile, 'utf8').slice(0, 500) });
      // The same box as a picture flashcard: covers are dragged over it, and it links back to the page.
      const dragOn = async (selector, from, to) => {
        const [x, y, w, h] = await run(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
        const spot = (fx, fy) => ({ x: Math.round(x + w * fx), y: Math.round(y + h * fy) }), a = spot(...from), b = spot(...to);
        page.sendInputEvent({ type: 'mouseMove', ...a }); page.sendInputEvent({ type: 'mouseDown', ...a, button: 'left', clickCount: 1 });
        for (let step = 1; step <= 6; step++) { page.sendInputEvent({ type: 'mouseMove', x: Math.round(a.x + (b.x - a.x) * step / 6), y: Math.round(a.y + (b.y - a.y) * step / 6), button: 'left', modifiers: ['leftButtonDown'] }); await wait(20); }
        page.sendInputEvent({ type: 'mouseUp', ...b, button: 'left', clickCount: 1 });
      };
      await run('[...document.querySelectorAll("button")].find(e => e.getAttribute("aria-label") === "Figure Tool").click(); 0');
      await waitFor('Boolean(document.querySelector(".reader-figure-choice"))', 'Card or Flashcard');
      await run('[...document.querySelectorAll(".reader-figure-choice button")].find(e => e.textContent === "Flashcard").click(); 0');
      await dragOn('.reader-sheet.reader-figure', [0.1, 0.05], [0.6, 0.2]);
      await waitFor('Boolean(document.querySelector(".flash-stage img")?.naturalWidth)', 'the figure in the flashcard box');
      await dragOn('.flash-stage', [0.1, 0.2], [0.5, 0.6]);
      await waitFor('document.querySelectorAll(".flash-stage .flash-cover").length === 1', 'a cover');
      await run('document.querySelector(".flash-box-save").click(); 0');
      await waitFor('!document.querySelector(".flash-box")', 'the flashcard saved');
      const pictureCard = require('node:fs').readdirSync(vault, { recursive: true }).filter(name => name.endsWith('.md')).map(name => readFileSync(path.join(vault, name), 'utf8')).find(text => /%% cover 1:/.test(text));
      assert.match(pictureCard ?? '', /!\[Reading list p1 flashcard\]\([^\n]*\)\n\n%% cover 1: [^\n]*%%\n\n%% source %%\n\n\[Reading list, p\. 1\]\(\/[^\n]*#page=1\)/, 'a picture flashcard from the page');
      await run('localStorage.removeItem("reader-figure"); 0');
      // A numbered Zettel from a highlight: the Reader asks once for the parent card ID, files the
      // card under it (21/1, Swift's first child of a top-level card), and remembers the parent for this PDF.
      const chooseIn = (selector, value) => `(() => { const select = [...document.querySelectorAll('label')].find(l => l.textContent.startsWith(${JSON.stringify(selector)}))?.querySelector('select');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(value)});
        select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
      const zettelBefore = new Set(require('node:fs').readdirSync(path.join(vault, 'Zettel')));
      await readerMenu('New Cards: Numbered Zettel');
      await run(`(() => { const span = [...document.querySelectorAll('.textLayer span')].find(e => e.textContent.includes('Smoke passage'));
        const range = document.createRange(); range.selectNodeContents(span); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })(); 0`);
      await waitFor('[...document.querySelectorAll("button")].some(e => e.textContent === "Make Card" && !e.disabled)', 'Make Card for a Zettel');
      await run('[...document.querySelectorAll("button")].find(e => e.textContent === "Make Card" && !e.disabled).click(); 0');
      await waitFor('Boolean(document.querySelector(".reader-card-prompt input[placeholder^=\'Card ID\']"))', 'the parent card prompt');
      await run('document.querySelector(".reader-card-prompt input[placeholder^=\'Card ID\']").focus(); 0');
      await page.insertText('21');
      await run('document.querySelector(".reader-card-prompt").requestSubmit(); 0');
      const newZettel = () => require('node:fs').readdirSync(path.join(vault, 'Zettel')).filter(name => !zettelBefore.has(name) && name.endsWith('.md'));
      for (let i = 0; i < 80 && !newZettel().length; i++) await wait(100);
      const zettelFromHighlight = newZettel()[0] ?? null;
      const zettelText = zettelFromHighlight ? readFileSync(path.join(vault, 'Zettel', zettelFromHighlight), 'utf8') : '';
      const highlightZettel = zettelFromHighlight === '21-1-Smoke passage for the reader.md' && /card_id: "21\/1"/.test(zettelText)
        && zettelText.includes('> Smoke passage for the reader.[^1]') && /"zettelParent" : "21"/.test(readFileSync(readerFile, 'utf8'));
      if (!highlightZettel) console.log('highlight zettel:', { zettelFromHighlight, zettelText, prompt: await run('document.querySelector(".reader-card-prompt")?.innerText ?? null'), status: await run('document.querySelector(".reader [role=status]")?.textContent ?? null') });
      await readerMenu('New Cards: Quick');
      // Open in New Window: the PDF moves to a Reader window of its own (reading through the main
      // page's core), then Move to Main Window brings it back to the main Reader.
      await readerMenu('Open in New Window');
      let readerChild = null;
      for (let i = 0; i < 100 && !(readerChild = [...appWindows].find(([label]) => label.startsWith('reader-'))?.[1]); i++) await wait(100);
      let readerChildText = false;
      for (let i = 0; readerChild && i < 250 && !readerChildText; i++) {
        readerChildText = await readerChild.webContents.executeJavaScript('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Smoke passage"))').catch(() => false);
        if (!readerChildText) await wait(100);
      }
      const readerChildClosed = readerChild ? new Promise(resolve => readerChild.once('closed', () => resolve(true))) : Promise.resolve(false);
      await readerChild?.webContents.executeJavaScript('[...document.querySelectorAll("button")].find(e => e.getAttribute("aria-label") === "Move to Main Window").click(); 0').catch(() => {});
      const readerReturned = await Promise.race([readerChildClosed, wait(5000).then(() => false)]);
      let readerBack = false;
      for (let i = 0; readerReturned && i < 250 && !readerBack; i++) {
        readerBack = await run('[...document.querySelectorAll(".reader .textLayer span")].some(e => e.textContent.includes("Smoke passage"))');
        if (!readerBack) await wait(100);
      }
      const readerWindow = Boolean(readerChild) && readerChildText && readerReturned && readerBack;
      if (!readerWindow) console.log('reader window:', { child: Boolean(readerChild), readerChildText, readerReturned, readerBack });
      await run('[...document.querySelectorAll("button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      // Rename the PDF from the Attachments list: the file moves, the card's highlight link and the Reader
      // record follow (Swift's renameReadable).
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Attachments"]').click(); 0`);
      await waitFor('Boolean(document.querySelector(\'.media-list button[title="Attachments/Reading list.pdf"]\'))', 'the PDF in the Attachments list');
      await run(`(() => { const row = document.querySelector('.media-list button[title="Attachments/Reading list.pdf"]'); const box = row.getBoundingClientRect();
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 })); })(); 0`);
      await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Rename…")', 'the attachment row menu');
      await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Rename…").click(); 0');
      await waitFor('(field => field?.closest?.("dialog.library-name-dialog") && field.value === "Reading list" && field.selectionStart === 0 && field.selectionEnd === field.value.length)(document.activeElement)', 'the rename field, its name selected');
      await page.insertText('Reading notes');
      await run('document.querySelector("dialog.library-name-dialog form").requestSubmit(); 0');
      const renamedPdf = path.join(vault, 'Attachments', 'Reading notes.pdf');
      for (let i = 0; i < 80 && !require('node:fs').existsSync(renamedPdf); i++) await wait(100);
      await wait(300);
      const renamedCard = quickCards.length ? readFileSync(path.join(vault, 'Quick', path.basename(thoughtCard)), 'utf8') : '';
      const attachmentRenamed = require('node:fs').existsSync(renamedPdf) && !require('node:fs').existsSync(path.join(vault, 'Attachments', 'Reading list.pdf'))
        && /\(\/Attachments\/Reading%20notes\.pdf#page=1&highlight=[0-9A-F-]{36}\)/.test(renamedCard)
        && readFileSync(readerFile, 'utf8').includes('"Attachments\\/Reading notes.pdf" : {') && !readFileSync(readerFile, 'utf8').includes('Reading list.pdf');
      if (!attachmentRenamed) console.log('attachment rename:', { renamedCard, notes: readFileSync(readerFile, 'utf8').slice(0, 200) });
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]').click(); 0`);
      // A folder of PDFs lists them straight under the folders, not a pane further down
      // (12 Dec: the empty card list kept its full height above them).
      mkdirSync(path.join(vault, 'Papers'));
      writeFileSync(path.join(vault, 'Papers', 'Loose paper.pdf'), readFileSync(renamedPdf));
      await waitFor(`!!document.querySelector('[data-path="Papers"]')`, 'the folder of PDFs');
      const attachmentsHidden = await run(`!document.querySelector('[data-path="Attachments"]')`); // the paperclip shows those
      await run(`document.querySelector('[data-path="Papers"]').click(); 0`);
      await waitFor('Boolean(document.querySelector(".folder-media li"))', 'the folder PDFs').catch(() => {});
      const folderPdfGap = await run('(() => { const list = document.querySelector("#cards")?.getBoundingClientRect(); const row = document.querySelector(".folder-media li")?.getBoundingClientRect(); return list && row ? Math.round(row.top - list.top) : null; })()');
      const folderPdfs = attachmentsHidden && folderPdfGap != null && folderPdfGap < 120;
      require('node:fs').rmSync(path.join(vault, 'Papers'), { recursive: true });
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]').click(); 0`);
      if (!folderPdfs) console.log('folder PDFs:', folderPdfGap);
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Unfiled"]').click(); 0`);
      // Web capture: the paired extension posts a clip; the capture dialog saves a Research card
      // with a PDF snapshot of the page in Attachments/Web Clips, cited in the Reader.
      const clipBody = JSON.stringify({ title: 'Smoke article', text: 'A clipped sentence.', selection: true, source: 'https://example.com/smoke',
        author: 'Clip Author', published: '2026-12-05', pageText: 'Smoke heading\nA clipped sentence.\nThe rest of the page.', headings: [{ text: 'Smoke heading', level: 2 }] });
      const clipStatus = await new Promise((resolve, reject) => {
        const request = require('node:http').request({ host: '127.0.0.1', port: Number(process.env.NOTEBAUER_CLIPPER_PORT), path: '/clip', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(clipBody), Origin: 'chrome-extension://smoke', 'X-Notebauer-Clipper': 'smoke-pairing-code' } },
          response => { response.resume(); resolve(response.statusCode); });
        request.on('error', reject);
        request.end(clipBody);
      });
      await waitFor('[...document.querySelectorAll("button.primary")].some(e => e.textContent === "Save Card" && !e.disabled)', 'the capture dialog');
      await run('[...document.querySelectorAll("button.primary")].find(e => e.textContent === "Save Card").click(); 0');
      const clipsFolder = path.join(vault, 'Attachments', 'Web Clips');
      for (let i = 0; i < 100 && !(require('node:fs').existsSync(clipsFolder) && require('node:fs').readdirSync(clipsFolder).length); i++) await wait(100);
      const snapshots = require('node:fs').existsSync(clipsFolder) ? require('node:fs').readdirSync(clipsFolder) : [];
      const clipCards = require('node:fs').readdirSync(path.join(vault, 'Research')).filter(name => name !== 'Eco on reading cards.md');
      const clipCard = clipCards.length ? readFileSync(path.join(vault, 'Research', clipCards[0]), 'utf8') : '';
      const capture = clipStatus === 202 && snapshots[0] === 'Smoke article.pdf'
        && readFileSync(path.join(clipsFolder, snapshots[0])).subarray(0, 5).toString() === '%PDF-'
        && clipCard.includes('[Read web snapshot](/Attachments/Web%20Clips/Smoke%20article%2Epdf)')
        && readFileSync(path.join(vault, '.kaster-reader.json'), 'utf8').includes('"url" : "https:\\/\\/example.com\\/smoke"');
      if (!capture) console.log('capture:', { clipStatus, snapshots, clipCards, clipCard });
      // Print Bibliography Cards: the Bibliography sheet lists the sources cited on cards (the Zotero
      // and Reader citations above) and prints them as cards, vector, at card size.
      require('node:fs').rmSync(printFile, { force: true });
      // The Source Library (Bibliography) isn't among the default icons: right-click the icons and add it.
      const railDefault = await run('[...document.querySelectorAll(".chrome-rail-button")].map(e => e.getAttribute("aria-label").split(",")[0]).join("|")');
      const dragIcon = async (from, to, expected) => {
        await run(`(() => {
          const icons = document.querySelectorAll('.chrome-rail-button');
          const dataTransfer = new DataTransfer();
          for (const [index, type] of [[${from}, 'dragstart'], [${to}, 'dragover'], [${to}, 'drop'], [${from}, 'dragend']])
            icons[index].dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
        })(); 0`);
        assert.deepEqual(await run('JSON.parse(localStorage.getItem("rail-icons")).slice(0, 2)'), expected);
      };
      await dragIcon(0, 1, ['inbox', 'all']);
      await dragIcon(1, 0, ['all', 'inbox']);
      await dragIcon(0, 1, ['inbox', 'all']);
      await run(`(() => { const rail = document.querySelector('.chrome-rail'); const box = rail.getBoundingClientRect(); rail.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 20 })); })(); 0`);
      await waitFor('[...document.querySelectorAll(".library-context-menu [role=menuitem]")].some(e => e.textContent.includes("Source Library"))', 'the icon menu');
      await run('[...document.querySelectorAll(".library-context-menu [role=menuitem]")].find(e => e.textContent.includes("Source Library")).click(); 0');
      await waitFor('Boolean(document.querySelector(\'.chrome-rail-button[aria-label^="Source Library"]\'))', 'the Source Library icon');
      railCustomized = railDefault === 'Unfiled|Inbox|Favorites|Maps|Attachments|Index|Settings' && JSON.parse(await run('localStorage.getItem("rail-icons")')).at(-1) === 'bibliography';
      if (!railCustomized) console.log('rail icons:', railDefault);
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Source Library"]').click(); 0`);
      await waitFor('[...document.querySelectorAll("dialog.reference-sheet[open] button")].some(b => b.textContent === "Print Bibliography Cards" && !b.disabled)', 'the Bibliography sheet');
      const bibliographyRows = await run('document.querySelector("dialog.reference-sheet[open] .reference-rows").innerText');
      await run(`[...document.querySelectorAll('dialog.reference-sheet[open] button')].find(b => b.textContent === 'Print Bibliography Cards').click(); 0`);
      await waitFor('document.body.innerText.includes("Bibliography print job completed")', 'the bibliography print job');
      const bibliographyPDF = require('node:fs').existsSync(printFile) ? readFileSync(printFile) : Buffer.alloc(0);
      const bibliographyBox = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(bibliographyPDF.toString('latin1'));
      const bibliography = /Eco/.test(bibliographyRows) && /Smoke Author/.test(bibliographyRows) && Boolean(bibliographyBox)
        && Math.abs(Math.min(+bibliographyBox[1], +bibliographyBox[2]) - 216) < 2 && /\/FontFile[23]?\b/.test(bibliographyPDF.toString('latin1'));
      if (!bibliography) console.log('bibliography:', { bibliographyRows, box: bibliographyBox?.slice(1) });
      // The Index sheet lists the subject with the card it points to (followed through the rename).
      await run(`document.querySelector('.chrome-rail-button[aria-label^="Index"]').click(); 0`);
      await waitFor('/Memory/.test(document.querySelector("dialog.reference-sheet[open] .reference-rows")?.innerText ?? "")', 'the Index sheet');
      const indexRows = await run('document.querySelector("dialog.reference-sheet[open] .reference-rows").innerText');
      const indexSheet = /Mind palaces \(21\)/.test(indexRows);
      if (!indexSheet) console.log('index sheet:', indexRows);
      await run(`document.querySelector('dialog.reference-sheet[open]').dispatchEvent(new Event('cancel')); document.querySelector('dialog.reference-sheet[open]')?.close(); 0`);
      // Swift's register conversion: an old Register.md becomes index cards from the Index sheet's Review….
      writeFileSync(path.join(vault, 'Register.md'), '---\nkaster_register: true\n---\n# Register\n\n- Mnemonics: [[Mind palaces]]\n');
      await run(`window.confirm = () => true; document.querySelector('.chrome-rail-button[aria-label^="Index"]').click(); 0`);
      await waitFor('Boolean(document.querySelector("dialog.reference-sheet[open] .reference-register button"))', 'the register row in the Index');
      await run(`document.querySelector('dialog.reference-sheet[open] .reference-register button').click(); 0`);
      await waitFor('document.body.innerText.includes("The register is now 1 index card.")', 'the register conversion');
      const mnemonics = path.join(vault, 'Index', 'Mnemonics.md');
      const registerConverted = require('node:fs').existsSync(mnemonics) && !require('node:fs').existsSync(path.join(vault, 'Register.md'))
        && /^---\ncardify_index: true\nuid: \w+\n---\n# Mnemonics\n\n- \[\[Mind palaces\]\]\n$/.test(readFileSync(mnemonics, 'utf8'));
      if (!registerConverted) console.log('register:', require('node:fs').existsSync(mnemonics) && readFileSync(mnemonics, 'utf8'));
      await wait(200);
      // Settings ▸ Printing ▸ Card size: 4 × 6 stock. The export below is made on it (the print job above was 3 × 5).
      const chooseCardSize = async value => {
        await openSettings();
        await waitFor('Boolean(document.querySelector("#settings-tab-printing"))', 'Settings for printing');
        await run('document.querySelector("#settings-tab-printing").click(); 0');
        await waitFor('[...document.querySelectorAll(".chrome-settings-panel select")].some(e => [...e.options].some(o => o.value === "4x6"))', 'the card stock setting');
        await run(`(() => { const select = [...document.querySelectorAll('.chrome-settings-panel select')].find(e => [...e.options].some(o => o.value === '4x6'));
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '${value}'); select.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
        await wait(100);
        await run('document.querySelector("dialog[open]")?.close(); 0');
      };
      await chooseCardSize('4x6');
      // Export PDF… from the card actions menu: the card typeset at card size, saved where chosen.
      const exported = path.join(profile, 'Exported card.pdf');
      require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported });
      await run(`document.querySelector('button[aria-label="Card actions"]').click(); 0`);
      await waitFor('[...document.querySelectorAll("[role=menuitem]")].some(e => e.textContent === "Export PDF…")', 'the card actions menu');
      await run('[...document.querySelectorAll("[role=menuitem]")].find(e => e.textContent === "Export PDF…").click(); 0');
      for (let i = 0; i < 80 && !require('node:fs').existsSync(exported); i++) await wait(100);
      const exportedPDF = require('node:fs').existsSync(exported) ? readFileSync(exported) : Buffer.alloc(0);
      const exportedBox = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(exportedPDF.toString('latin1'));
      const exportPdf = exportedPDF.subarray(0, 5).toString() === '%PDF-' && Boolean(exportedBox)
        && Math.abs(Math.min(+exportedBox[1], +exportedBox[2]) - 288) < 2 && Math.abs(Math.max(+exportedBox[1], +exportedBox[2]) - 432) < 2;
      await chooseCardSize('3x5');
      if (!exportPdf) console.log('export pdf:', { size: exportedPDF.length, box: exportedBox?.slice(1) });
      // Maps owns the former board shortcut. Generate, group and send in the same workspace.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', altKey: true, metaKey: true, bubbles: true })); 0`);
      const mapButton = label => run(`[...document.querySelectorAll('.map-view button')].find(b => b.textContent.trim() === '${label}').click(); 0`);
      await waitFor('!!document.querySelector(".map-view") && !document.querySelector(".map-empty")?.textContent.includes("Loading")', 'Maps shortcut');
      const mapsInline = !appWindows.has('boards');
      await mapButton('Zettelkasten');
      await waitFor('document.querySelectorAll(".map-card").length >= 2', 'Zettel layout');
      await run(`document.querySelector('.map-canvas').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true}));0`);
      await waitFor('document.querySelectorAll(".map-card.selected").length >= 2', 'Zettel selection');
      await mapButton('Group…');
      await waitFor('!!document.querySelector("[name=groupName]")','group title');
      await page.insertText('Sources');
      await mapButton('Group Cards');
      await waitFor('document.querySelector(".map-cluster button")?.textContent === "Sources"', 'map group');
      await mapButton('Send to Exposition…');
      const choose = (selector, value) => `(() => { const select = document.querySelector(${JSON.stringify(selector)});
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(value)});
        select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
      await waitFor('!!document.querySelector(".map-destination select")','map destination');
      await run(choose('.map-destination select','Manuscripts/Draft.md'));
      await waitFor('document.querySelectorAll(".map-destination select:nth-of-type(1) option").length > 2 && !!document.querySelector(".map-destination label:nth-of-type(2) option[value=Opening]")','sections');
      await run(choose('.map-destination label:nth-of-type(2) select','Opening'));
      await mapButton('Add Cards to Section');
      await waitFor('document.querySelector(".map-problem")?.textContent.includes("added to")', 'research delivery');
      await mapButton('Remove');
      await wait(700);
      const boardsAfter = JSON.parse(readFileSync(path.join(vault, '.kaster-boards.json'), 'utf8'));
      const draftBoard = boardsAfter.find(item => item.manuscript && /Draft/.test(String(item.manuscript)));
      const mapSent = Boolean(draftBoard?.pins?.some(pin => pin.path === 'Zettel/Stacked note' && pin.pileID))
        && boardsAfter.some(b => b.name === 'Zettelkasten' && !b.pins.length);
      await mapButton('Done');
      await waitFor('!document.querySelector(".map-view")','return to writing');
      // Maps (map-view.jsx) in the main window: a new map, an idea typed on the canvas, Tab branches a
      // connected idea, a card added from the picker and connected; the board keeps the card (Swift sees it),
      // the ideas and their connections go to .notebauer-maps.json.
      let mapsOK = false;
      let mapPrinted = false, mapExported = false;
      try {
        await run(`[...document.querySelectorAll('button')].find(b => (b.title || '').startsWith('Maps')).click(); 0`);
        // With no maps yet, New Map is the empty state's button (the bar shows none until there is a map).
        await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent === 'New Map' && !b.disabled)`, 'the map view');
        await run(`[...document.querySelectorAll('button')].find(b => b.textContent === 'New Map' && !b.disabled).click(); 0`);
        await waitFor('document.activeElement?.classList.contains("map-name-input")', 'the map name field');
        await page.insertText('Smoke map');
        await press('Return');
        await waitFor(`document.querySelector('.map-picker')?.selectedOptions[0]?.text === 'Smoke map'`, 'the map name');
        await run(`(() => { const r = document.querySelector('.map-canvas').getBoundingClientRect();
          document.querySelector('.map-canvas').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + 200, clientY: r.top + 150 })); })(); 0`);
        await waitFor('document.activeElement?.classList.contains("map-idea-input")', 'a new idea');
        await page.insertText('Smoke idea');
        await press('Tab');
        await waitFor('document.querySelectorAll(".map-idea").length === 2 && document.activeElement?.classList.contains("map-idea-input")', 'a branched idea');
        await page.insertText('Branch idea');
        await press('Return');
        await run(`[...document.querySelectorAll('.map-bar button')].find(b => b.textContent === 'Add Card…').click(); 0`);
        await waitFor('Boolean(document.querySelector(".map-card-picker input"))', 'the card picker');
        await page.insertText('Places');
        await wait(150);
        await press('Return');
        await waitFor('document.querySelectorAll(".map-card").length === 1', 'the card on the map');
        // Connect the card to the first idea with the connector, as a person drags it.
        const ends = await run(`(() => { const box = e => e.getBoundingClientRect(); const card = box(document.querySelector('.map-card'));
          const idea = box([...document.querySelectorAll('.map-idea')].find(e => e.textContent === 'Smoke idea'));
          return [card.right - 3, card.top + card.height / 2, idea.left + idea.width / 2, idea.top + idea.height / 2].map(Math.round); })()`);
        await run(`(() => { const [x, y, tx, ty] = ${JSON.stringify(ends)}; const dot = document.querySelector('.map-card .map-connector');
          const canvas = document.querySelector('.map-canvas');
          dot.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 })); })(); 0`);
        await wait(100);
        await run(`(() => { const [x, y, tx, ty] = ${JSON.stringify(ends)};
          document.querySelector('.map-canvas').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: tx, clientY: ty, pointerId: 1 })); })(); 0`);
        await wait(100);
        await run(`(() => { const [x, y, tx, ty] = ${JSON.stringify(ends)};
          document.querySelector('.map-canvas').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: tx, clientY: ty, pointerId: 1 })); })(); 0`);
        await waitFor('document.querySelectorAll(".map-link").length === 2', 'the connection');
        const mapAction = async (selector, ...labels) => {
          await run(`(() => {
            const target = document.querySelector(${JSON.stringify(selector)});
            const r = target.getBoundingClientRect();
            target.dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
          })(); 0`);
          for (const [depth, label] of labels.entries()) {
            const menu = depth ? '.library-context-submenu' : '.library-context-menu';
            const find = `[...document.querySelectorAll('${menu} [role=menuitem]')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`;
            await waitFor(`Boolean(${find})`, 'map menu ' + label, 25);
            await run(`${find}.click(); 0`);
          }
          await wait(80);
        };
        await mapAction('.map-idea', 'Idea Color', 'Blue');
        await waitFor('Boolean(document.querySelector(".map-idea[data-color=blue]"))', 'idea color');
        await mapAction('.map-idea', 'Text Alignment', 'Center');
        assert.equal(await run('getComputedStyle(document.querySelector(".map-idea-text")).textAlign'), 'center');
        await mapAction('.map-idea', 'Font Size', '22');
        await mapAction('.map-link-hit', 'Line', 'Elbow');
        await mapAction('.map-link-hit', 'Add Arrow');
        await mapAction('.map-link-hit', 'Dotted Line');
        await waitFor('document.querySelectorAll(".map-link path[stroke-dasharray]").length === 1 && document.querySelectorAll(".map-link path").length === 5', 'styled map route');
        await mapAction('.map-link-hit', 'Add Label…');
        await waitFor('document.activeElement?.classList.contains("map-link-label")', 'connection label');
        await page.insertText('Supports');
        await press('Return');
        await waitFor('document.querySelector("button.map-link-label")?.textContent === "Supports"', 'saved label');
        await mapAction('.map-card', 'Branch', 'Arrange as Tree');
        await waitFor('document.querySelectorAll(".map-node.selected").length === 3', 'tree selection');
        assert.equal(await run('new Set([...document.querySelectorAll(".map-node")].map(n => n.style.left)).size'), 3);
        await mapAction('.map-canvas', 'Undo');
        await mapAction('.map-card', 'Select', 'Branch');
        await waitFor('document.querySelectorAll(".map-node.selected").length === 3', 'card branch');
        await mapAction('.map-card', 'Arrange', 'Column');
        assert.equal(await run('new Set([...document.querySelectorAll(".map-node")].map(n => n.style.left)).size'), 1);
        await mapAction('.map-canvas', 'Undo');
        assert.ok(await run('new Set([...document.querySelectorAll(".map-node")].map(n => n.style.left)).size') > 1);
        const mapsFile = path.join(vault, '.notebauer-maps.json');
        let maps = null, boardsSaved = null;
        for (let i = 0; i < 60; i++) {
          try {
            maps = JSON.parse(readFileSync(mapsFile, 'utf8'));
            boardsSaved = JSON.parse(readFileSync(path.join(vault, '.kaster-boards.json'), 'utf8')).find(b => b.name === 'Smoke map');
          } catch { maps = null; }
          const extras = maps && boardsSaved && maps.maps[boardsSaved.id];
          if (extras?.ideas.length === 2 && extras.links.length === 2 && boardsSaved.pins.length === 1) break;
          await wait(100);
        }
        const extras = maps?.maps[boardsSaved?.id];
        mapsOK = Boolean(boardsSaved?.freeform && boardsSaved.pins.length === 1 && /Places/.test(boardsSaved.pins[0].path)
          && extras?.ideas.map(idea => idea.text).sort().join('|') === 'Branch idea|Smoke idea' && extras.links.length === 2
          && extras.ideas.some(idea => idea.fontSize === 22)
          && extras.links.some(link => link.route === 'elbow' && link.arrow && link.dotted)
          && extras.links.some(link => link.fromSide === 'right' && link.toSide)
          && extras.links.some(link => link.from === boardsSaved.pins[0].id || link.to === boardsSaved.pins[0].id));
        if (!mapsOK) console.log('maps:', JSON.stringify({ board: boardsSaved, extras }));
        // Print Map…: the whole map goes to the printer as one vector page (text as fonts, no page images).
        require('node:fs').rmSync(printFile, { force: true });
        await run(`document.querySelector('[aria-label="More map actions"]').click(); 0`);
        await waitFor(`[...document.querySelectorAll('.map-menu button')].some(b => b.textContent === 'Print Map…' && !b.disabled)`, 'Print Map…');
        await run(`[...document.querySelectorAll('.map-menu button')].find(b => b.textContent === 'Print Map…').click(); 0`);
        for (let i = 0; i < 100 && !require('node:fs').existsSync(printFile); i++) await wait(100);
        const mapPDF = require('node:fs').existsSync(printFile) ? readFileSync(printFile).toString('latin1') : '';
        const isVectorPage = pdf => pdf.startsWith('%PDF-') && /\/FontFile[23]?\b/.test(pdf) && !/\/Subtype\s*\/Image/.test(pdf) && (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length === 1;
        mapPrinted = isVectorPage(mapPDF);
        if (!mapPrinted) console.log('map print:', mapPDF.length, await run(`document.querySelector('.map-problem')?.textContent ?? ''`));
        const mapFile = path.join(profile, 'Exported map.pdf');
        let suggestedName;
        require('electron').dialog.showSaveDialog = async (_, options) => {
          suggestedName = options.defaultPath;
          return { canceled: false, filePath: mapFile };
        };
        await mapAction('.map-canvas', 'Map', 'Export PDF…');
        for (let i = 0; i < 100 && !require('node:fs').existsSync(mapFile); i++) await wait(100);
        await mapAction('.map-canvas', 'Select All');
        await run('document.querySelector(".map-canvas").focus(); 0');
        page.copy();
        await wait(150);
        page.paste();
        await waitFor('document.querySelectorAll(".map-node").length === 6 && document.querySelectorAll(".map-link").length === 4 && [...document.querySelectorAll(".map-idea.selected")].some(n => n.textContent === "Smoke idea")', 'paste connected nodes');
        await mapAction('.map-idea.selected', 'Font Size', 'Auto');
        const corner = await run(`(() => {
          const grip = document.querySelector('.map-idea.selected .map-resize');
          const r = grip.parentElement.getBoundingClientRect();
          grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, pointerId:1, clientX:r.right, clientY:r.bottom }));
          return [r.right+r.width, r.bottom+r.height];
        })()`);
        for (const type of ['pointermove', 'pointerup']) {
          await wait(100);
          await run(`document.querySelector('.map-canvas').dispatchEvent(new PointerEvent('${type}', { bubbles:true, pointerId:1, clientX:${corner[0]}, clientY:${corner[1]} })); 0`);
        }
        await waitFor('parseFloat(getComputedStyle(document.querySelector(".map-idea.selected .map-idea-text")).fontSize) > 14', 'resizing scales automatic text');
        mapExported = suggestedName === 'Smoke map.pdf' && isVectorPage(readFileSync(mapFile, 'latin1'));
      } catch (error) { console.log('maps:', String(error), await run(`[[...document.querySelectorAll('.map-picker option')].map(o => o.text), document.querySelector('.map-name-input')?.value, document.activeElement?.className, document.querySelector('.map-problem')?.textContent]`).catch(() => null)); }
      // Every icon sits in the middle of its button; a book opened while the map is up reads beside it.
      const offCentre = await run(`[...document.querySelectorAll('button')].filter(b => b.offsetWidth && b.children.length === 1 && b.firstElementChild.tagName === 'svg' && !b.textContent.trim())
        .filter(b => { const a = b.getBoundingClientRect(), i = b.firstElementChild.getBoundingClientRect();
          return Math.abs(i.x + i.width / 2 - a.x - a.width / 2) > .6 || Math.abs(i.y + i.height / 2 - a.y - a.height / 2) > .6; }).map(b => b.getAttribute('aria-label') || b.className)`);
      assert.deepEqual(offCentre, [], 'icons centred in their buttons');
      await run(`document.querySelector('.reader [aria-label="Close Reader"]')?.click(); 0`);
      if (!await run('!!document.querySelector(".media-list")')) await run(`document.querySelector('.chrome-rail-button[aria-label^="Attachments"]').click(); 0`);
      await waitFor(`!!document.querySelector('.media-list button[title$=".pdf"]')`, 'the attachments beside the map');
      await run(`document.querySelector('.media-list button[title$=".pdf"]').click(); 0`);
      await waitFor(`document.querySelector('.map-view')?.offsetWidth > 200 && document.querySelector('.reader')?.offsetWidth > 200`, 'the book beside the map');
      await run(`document.querySelector('.reader [aria-label="Close Reader"]').click(); 0`);
      await run(`document.querySelector('.map-close')?.click(); 0`);
      await waitFor('!document.querySelector(".map-view")', 'the map to close');
      // Debate add-on: switched on, its icon appears; a resolution, an AFF point and an objection under it
      // are made from the map and filed as Swift does (Debate/AFF-01-OB-01 Title.md, linked by plain lines).
      // Send to notebauer: Finder hands the app a Markdown and an HTML file from outside the vault (as
      // the Quick Action or Open With does); both are copied in as cards (HTML as Markdown), the
      // originals stay, and the first opens.
      let sentOK = false;
      try {
        const outside = mkdtempSync(path.join(tmpdir(), 'notebauer-sent-'));
        const sentNote = path.join(outside, 'Sent note.md'), sentPage = path.join(outside, 'page.html');
        writeFileSync(sentNote, '# Sent note\n\nFrom Finder.\n');
        writeFileSync(sentPage, '<html><head><title>Evening Prayer</title><script>x()</script></head><body><h2>Vespers</h2><p>Sung at <em>lamp-lighting</em>.</p><ul><li>Psalms</li></ul></body></html>');
        app.emit('open-file', { preventDefault() {} }, sentNote);
        app.emit('open-file', { preventDefault() {} }, sentPage);
        for (let i = 0; i < 80 && !require('node:fs').existsSync(path.join(vault, 'Evening Prayer.md')); i++) await wait(100);
        await waitFor(`document.querySelector('#live-editor')?.innerText.includes('From Finder.')`, 'the sent note to open');
        const page = readFileSync(path.join(vault, 'Evening Prayer.md'), 'utf8');
        sentOK = readFileSync(path.join(vault, 'Sent note.md'), 'utf8') === '# Sent note\n\nFrom Finder.\n'
          && page === '# Evening Prayer\n\n## Vespers\n\nSung at *lamp-lighting*.\n\n- Psalms\n'
          && require('node:fs').existsSync(sentNote) && require('node:fs').existsSync(sentPage);
        if (!sentOK) console.log('sent:', JSON.stringify(page));
        rmSync(outside, { recursive: true, force: true });
      } catch (error) { console.log('sent:', String(error)); }
      // Flashcards: a card is added from the form, studied (Show Answer, Good), the
      // answer saved in .notebauer/flashcards.json, and the deck printed question/answer on facing pages.
      let flashcardsOK = false;
      try {
        // Opened from its switch in the top bar, beside Zettel and Manuscripts (Wilbur, 12 Dec); the switch shows it pressed.
        await waitFor(`Boolean(document.querySelector('.chrome-types [aria-label="Flashcards"]'))`, 'the Flashcards switch');
        await run(`document.querySelector('.chrome-types [aria-label="Flashcards"]').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-view [aria-label="More"]:not(:disabled)')) && document.querySelector('.chrome-types [aria-label="Flashcards"]')?.getAttribute('aria-pressed') === 'true'`, 'the Flashcards view');
        // An Anki export with mixed note types: each comes in as its own kind, the picture-only note is left out and named.
        const { dialog } = require('electron'), openDialog = dialog.showOpenDialog;
        const ankiFile = path.join(tmpdir(), `notebauer-smoke-${process.pid}.txt`);
        writeFileSync(ankiFile, '#separator:tab\n#html:true\n#notetype column:1\n#deck column:2\nBasic\tSmoke Deck\tSmoke question\tSmoke answer\n'
          + 'Cloze\tSmoke Cloze\tNicaea met in {{c1::325}}\t\nBasic (type in the answer)\tSmoke Cloze\tTyped?\tYes\nBasic\tSmoke Cloze\t<img src="gone.png">\tLost\n');
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [ankiFile] });
        await run(`document.querySelector('.flash-view [aria-label="More"]').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-deck-menu'))`, 'the More menu');
        await run(`[...document.querySelectorAll('.flash-deck-menu button')].find(b => b.textContent.startsWith('Import')).click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-import .flash-primary'))`, 'the import preview');
        const preview = await run(`document.querySelector('.flash-import').innerText`);
        dialog.showOpenDialog = openDialog;
        await run(`document.querySelector('.flash-import').requestSubmit(); 0`);
        await waitFor(`document.querySelector('.flash-problem.good')?.innerText.includes('Added 3 cards')`, 'the import to finish');
        rmSync(ankiFile, { force: true });
        const imported = require('node:fs').readdirSync(path.join(vault, 'Smoke Cloze')).map(name => readFileSync(path.join(vault, 'Smoke Cloze', name), 'utf8')).join('\n');
        const importOK = /3 new cards/.test(preview) && /1 note left out/.test(preview) && /\{\{c1::325\}\}/.test(imported) && /flashcard: typed/.test(imported);
        await waitFor(`[...document.querySelectorAll('.flash-deck-name')].some(b => b.textContent === 'Smoke Deck')`, 'the deck');
        await run(`[...document.querySelectorAll('.flash-decks tr')].find(row => row.textContent.includes('Smoke Deck')).querySelector('.flash-deck-name').click(); 0`);
        await waitFor(`document.querySelector('.flash-question')?.innerText.includes('Smoke question')`, 'the question');
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); 0`);
        await waitFor(`document.querySelector('.flash-answer')?.innerText.includes('Smoke answer')`, 'the answer');
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true })); 0`);
        const reviews = path.join(vault, '.notebauer', 'flashcards.json');
        let saved = null;
        for (let i = 0; i < 60 && !saved?.log?.length; i++) { try { saved = JSON.parse(readFileSync(reviews, 'utf8')); } catch { saved = null; } await wait(100); }
        const card = readFileSync(path.join(vault, 'Smoke Deck', 'Smoke question.md'), 'utf8');
        const uid = /^uid: (.+)$/m.exec(card)?.[1];
        require('node:fs').rmSync(printFile, { force: true });
        await waitFor(`[...document.querySelectorAll('.flash-decks tr')].some(row => row.textContent.includes('Smoke Deck'))`, 'the deck list');
        await run(`[...document.querySelectorAll('.flash-decks tr')].find(row => row.textContent.includes('Smoke Deck')).querySelector('.flash-deck-more').click(); 0`);
        await run(`[...document.querySelectorAll('.flash-deck-menu button')].find(b => b.textContent.trim() === 'Print…').click(); 0`);
        for (let i = 0; i < 100 && !require('node:fs').existsSync(printFile); i++) await wait(100);
        const deckPDF = require('node:fs').existsSync(printFile) ? readFileSync(printFile).toString('latin1') : '';
        // New Deck: saved in the review file and listed with no cards yet.
        await run(`document.querySelector('.flash-side [aria-label="New Deck"]').click(); 0`);
        await waitFor('Boolean(document.querySelector(".flash-new-deck input"))', 'the New Deck field');
        await run(`(() => { const input = document.querySelector('.flash-new-deck input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ' Smoke / Empty '); input.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
        await run(`document.querySelector('.flash-new-deck').requestSubmit(); 0`);
        await waitFor(`[...document.querySelectorAll('.flash-decks tr')].some(row => row.querySelector('.flash-deck-name')?.textContent === 'Empty' && parseInt(row.cells[0].style.paddingLeft) > 10)`, 'the new subdeck in the tree');
        let decks = null;
        for (let i = 0; i < 40 && !decks?.includes('Smoke/Empty'); i++) { try { decks = JSON.parse(readFileSync(reviews, 'utf8')).decks; } catch { decks = null; } await wait(100); }
        // Renaming a deck by double-clicking its name renames its folder; the card and its history follow.
        await run(`[...document.querySelectorAll('.flash-deck-name')].find(b => b.textContent === 'Smoke Deck').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); 0`);
        await waitFor('Boolean(document.querySelector(".flash-rename input"))', 'the rename field');
        await run(`(() => { const input = document.querySelector('.flash-rename input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Smoke Renamed'); input.dispatchEvent(new Event('input', { bubbles: true })); input.form.requestSubmit(); })(); 0`);
        await waitFor(`[...document.querySelectorAll('.flash-deck-name')].some(b => b.textContent === 'Smoke Renamed')`, 'the renamed deck');
        const renamed = readFileSync(path.join(vault, 'Smoke Renamed', 'Smoke question.md'), 'utf8');
        // A deck's cards: the name opens the list with the card, its answer and its state.
        await run(`[...document.querySelectorAll('.flash-deck-name')].find(b => b.textContent === 'Smoke Renamed').click(); 0`);
        await run(`[...document.querySelectorAll('.flash-bar button')].find(b => b.textContent.trim() === 'Browse').click(); 0`);
        await waitFor('Boolean(document.querySelector(".flash-card-list"))', 'the deck\'s cards');
        const listed = await run(`document.querySelector('.flash-card-list').innerText`);
        // The Flashcard card type is offered in New Card while the add-on is on.
        const offered = await run(`[...document.querySelectorAll('select#card-type option')].some(o => o.value === 'flashcard' && o.parentElement.label === 'Card types')`);
        // Add Card opens the small box on that deck, and Flashcards stays (flashcards-check.cjs saves from it).
        await run(`[...document.querySelectorAll('.flash-browse button')].find(b => /Add Card/.test(b.textContent)).click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-view') && document.querySelector('.flash-box select'))`, 'the flashcard box');
        const addOK = await run(`/Smoke Renamed/.test(document.querySelector('.flash-box select').value)`);
        await run(`document.querySelector('.flash-box-close').click(); 0`);
        flashcardsOK = /\n%% back %%\n\nSmoke answer\n$/.test(card) && Boolean(uid) && saved?.log.length === 1 && saved.items[`${uid}#forward`]?.state === 'learning'
          && deckPDF.startsWith('%PDF-') && (deckPDF.match(/\/Type\s*\/Page\b/g) ?? []).length === 2
          && Boolean(decks?.includes('Smoke/Empty')) && /Smoke question/.test(listed) && /→ Smoke answer/.test(listed) && /learning/i.test(listed) && offered === true
          && renamed === card && importOK && addOK;
        if (!flashcardsOK) console.log('flashcards:', JSON.stringify({ importOK, addOK, preview, imported, card, saved, decks, listed, offered, renamed, pages: (deckPDF.match(/\/Type\s*\/Page\b/g) ?? []).length }));
      } catch (error) { console.log('flashcards:', String(error), await run(`(document.querySelector('.flash-problem') ?? document.querySelector('.flash-view') ?? document.querySelector('main') ?? document.body).innerText.slice(0, 600)`).catch(() => null)); }
      await run(`document.querySelector('.flash-done')?.click(); 0`);
      let debateOK = false;
      try {
        await run(`localStorage.setItem('addon-on:debate', '1'); window.dispatchEvent(new Event('notebauer-official-addons')); 0`);
        await waitFor(`[...document.querySelectorAll('.chrome-rail-button')].some(b => b.title === 'Debate')`, 'the Debate icon');
        await run(`[...document.querySelectorAll('.chrome-rail-button')].find(b => b.title === 'Debate').click(); 0`);
        const prompt = async text => {
          await waitFor('Boolean(document.querySelector(".debate-prompt input"))', 'a title field');
          await run('document.querySelector(".debate-prompt input").focus(); 0');
          await page.insertText(text);
          await press('Return');
        };
        await prompt('Smoke resolution');
        await waitFor('Boolean(document.querySelector(".debate-resolution-card"))', 'the resolution');
        await run(`document.querySelector('[aria-label="New affirmative point"]').click(); 0`);
        await prompt('Smoke point');
        await waitFor('document.querySelectorAll(".debate-node[data-side=aff]").length === 1', 'the AFF point');
        await run(`document.querySelector('[aria-label="Add to Smoke point"]').click(); 0`);
        await prompt('Smoke objection');
        await waitFor('document.querySelectorAll(".debate-node[data-side=aff]").length === 2', 'the objection');
        const folder = path.join(vault, 'Debate');
        const names = require('node:fs').readdirSync(folder).sort();
        const objection = readFileSync(path.join(folder, 'AFF-01-OB-01 Smoke objection.md'), 'utf8');
        debateOK = names.join('|') === 'AFF-01 Smoke point.md|AFF-01-OB-01 Smoke objection.md|Smoke resolution.md'
          && objection.includes('card_id: "AFF-01-OB-01"') && objection.includes('<!-- cardify:debate=objection -->')
          && objection.includes('Primary parent: [[Debate/AFF-01 Smoke point]]') && objection.includes('<!-- cardify:stance=challenges -->');
        if (!debateOK) console.log('debate:', names, JSON.stringify(objection));
        // Coloured by who is speaking: the objection under an affirmative point is the negative's.
        const voices = await run(`[...document.querySelectorAll('.debate-node[data-side]')].map(e => [e.querySelector('.debate-node-kind').textContent, e.dataset.voice, getComputedStyle(e.querySelector('.debate-node-kind')).color])`);
        if (voices.map(v => v.slice(0, 2).join()).join('|') !== 'Affirmative,aff|Objection,neg' || voices[0][2] === voices[1][2]) { debateOK = false; console.log('debate voices:', JSON.stringify(voices)); }
        // ⌘Z takes back the last step, a card or a change, and ⇧⌘Z does it again; a card changed since is left alone.
        const undo = async (...more) => { for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'Z', modifiers: [process.platform === 'darwin' ? 'meta' : 'control', ...more] }); };
        const onDisk = async (check, what) => { for (let i = 0; i < 60; i++) { if (check()) return; await wait(50); } throw new Error(what); };
        const file = path.join(folder, 'AFF-01-OB-01 Smoke objection.md'), there = () => require('node:fs').existsSync(file);
        await run(`[...document.querySelectorAll('.debate-node')].find(e => e.textContent.includes('Smoke objection')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 400, clientY: 300 })); 0`);
        await run(`(() => { const r = [...document.querySelectorAll('.debate-node')].find(e => e.textContent.includes('Smoke objection')).getBoundingClientRect();
          [...document.querySelectorAll('.debate-node')].find(e => e.textContent.includes('Smoke objection')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.x + 20, clientY: r.y + 20 })); })(); 0`);
        await waitFor(`[...document.querySelectorAll('[role=menuitem]')].some(e => e.textContent.includes('Mark as Supporting'))`, 'the debate menu');
        await run(`[...document.querySelectorAll('[role=menuitem]')].find(e => e.textContent.includes('Mark as Supporting')).click(); 0`);
        await onDisk(() => readFileSync(file, 'utf8').includes('cardify:stance=supports'), 'marked as supporting');
        await wait(300);
        await undo(); await onDisk(() => readFileSync(file, 'utf8') === objection, 'undo the stance');
        await undo(); await onDisk(() => !there(), 'undo the card');
        await waitFor('document.querySelectorAll(".debate-node[data-side=aff]").length === 1', 'the card gone from the map');
        await undo('shift'); await onDisk(() => there() && readFileSync(file, 'utf8') === objection, 'redo the card');
        await undo('shift'); await onDisk(() => readFileSync(file, 'utf8').includes('cardify:stance=supports'), 'redo the stance');
        await undo(); await onDisk(() => readFileSync(file, 'utf8') === objection, 'undo it again');
        writeFileSync(file, `${objection}\nWritten since.\n`);
        await undo(); await waitFor(`document.querySelector('.debate-problem')?.textContent.includes('changed since')`, 'left alone');
        if (!there()) throw new Error('a changed card must stay');
        writeFileSync(file, objection);
      } catch (error) { debateOK = false; console.log('debate:', String(error), await run(`[document.activeElement?.tagName, document.activeElement?.className, Boolean(document.querySelector('.debate-prompt input')), document.querySelector('.debate-view')?.innerText.slice(0, 200)]`).catch(() => null)); }
      await run(`document.querySelector('.debate-done')?.click(); localStorage.removeItem('addon-on:debate'); window.dispatchEvent(new Event('notebauer-official-addons')); 0`);
      // Quick capture (the panel the global shortcut opens): a title and a thought typed there and
      // Return save a Quick card with a uid; the panel closes and the library lists the card.
      const capturePanel = require('./quick-capture.cjs').show();
      const panelPage = capturePanel.webContents;
      for (let i = 0; i < 100 && !(await panelPage.executeJavaScript('document.activeElement?.classList.contains("quick-capture-title")').catch(() => false)); i++) await wait(100);
      await panelPage.insertText('Captured from anywhere');
      await panelPage.executeJavaScript('document.querySelector(".quick-capture-thought").focus(); 0');
      await panelPage.insertText('A passing thought.');
      await panelPage.executeJavaScript('document.querySelector(".quick-capture-title").focus(); 0');
      if (process.env.NOTEBAUER_CAPTURE_SHOT) writeFileSync(process.env.NOTEBAUER_CAPTURE_SHOT, (await panelPage.capturePage()).toPNG());
      const panelClosed = new Promise(resolve => capturePanel.once('closed', () => resolve(true)));
      panelPage.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
      panelPage.sendInputEvent({ type: 'char', keyCode: '\r' });
      panelPage.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
      const capturedFile = path.join(vault, 'Quick', 'Captured from anywhere.md');
      for (let i = 0; i < 60 && !require('node:fs').existsSync(capturedFile); i++) await wait(100);
      const captureClosed = await Promise.race([panelClosed, wait(3000).then(() => false)]);
      let captureListed = false;
      for (let i = 0; i < 60 && !captureListed; i++) { captureListed = await run('document.body.innerText.includes("Captured from anywhere")'); if (!captureListed) await wait(100); }
      const quickCapture = require('node:fs').existsSync(capturedFile)
        && /^---\nuid: [a-z2-9]{8}\n---\n# Captured from anywhere\n\nA passing thought\.\n$/.test(readFileSync(capturedFile, 'utf8'))
        && captureClosed && captureListed;
      if (!quickCapture) console.log('quick capture:', { exists: require('node:fs').existsSync(capturedFile), text: require('node:fs').existsSync(capturedFile) && readFileSync(capturedFile, 'utf8'), captureClosed, captureListed });
      // Go to Card (⌘K) matches every word anywhere, as Swift's QuickOpen does: "index loci" finds
      // the card whose text says "Loci turn places into an index" (renamed Mind palaces above).
      // On the Mac it is opened from the menu bar (laid out as Swift's), which replays ⌘O in the window.
      let menuBar = null;
      if (process.platform === 'darwin') {
        const { Menu } = require('electron');
        const bar = Menu.getApplicationMenu();
        const find = (items, label) => { for (const item of items) { if (item.label === label) return item; const found = item.submenu && find(item.submenu.items, label); if (found) return found; } return null; };
        menuBar = bar.items.map(item => item.label);
        window.focus();
        find(bar.items, 'Go to Card…').click();
      } else {
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, bubbles: true })); 0`);
      }
      await waitFor('document.activeElement?.matches("dialog.quick-open[open] input")', 'Go to Card');
      await page.insertText('index loci');
      let goToCard = false;
      for (let i = 0; i < 50 && !goToCard; i++) { goToCard = await run('/palaces/.test(document.querySelector("#quick-open-results [role=option]")?.textContent ?? "")'); if (!goToCard) await wait(100); }
      if (process.platform === 'darwin') goToCard = goToCard && ['File', 'Edit', 'Format', 'Card', 'View', 'Window'].every(name => menuBar.includes(name));
      if (!goToCard) console.log('go to card:', menuBar, await run('document.querySelector("#quick-open-results")?.innerText ?? null'));
      await run('document.querySelector("dialog.quick-open[open]")?.close(); 0');
      // Insert or Edit Diagram… (Swift's DiagramEditor and CardDiagram): from the menu bar, a Venn
      // diagram is filled in, previewed and applied at the cursor; then, with the cursor inside the
      // block, the sheet reopens with its values and Apply replaces the block in place.
      const diagramFile = path.join(vault, 'Quick', 'Diagram card.md');
      const openDiagram = async () => {
        if (process.platform === 'darwin') {
          const { Menu } = require('electron');
          const find = (items, label) => { for (const item of items) { if (item.label === label) return item; const found = item.submenu && find(item.submenu.items, label); if (found) return found; } return null; };
          window.focus();
          find(Menu.getApplicationMenu().items, 'Insert or Edit Diagram…').click();
        } else {
          await run(`window.dispatchEvent(new CustomEvent('notebauer-menu-action', { detail: 'action:diagram' })); 0`);
        }
        await waitFor('Boolean(document.querySelector("dialog.diagram-editor[open]"))', 'the diagram sheet');
      };
      const fillDiagram = values => run(`(() => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        const fields = [...document.querySelectorAll('dialog.diagram-editor textarea')];
        ${JSON.stringify(values)}.forEach((value, i) => { if (value == null) return; set.call(fields[i], value); fields[i].dispatchEvent(new Event('input', { bubbles: true })); }); return fields.length; })()`);
      const diagramBlocks = () => [...readFileSync(diagramFile, 'utf8').matchAll(/^~~~typst\n\/\/ kaster-diagram (\S+)\n[\s\S]*?^~~~$/gm)]
        .map(match => ({ data: JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')), block: match[0] }));
      const saveDiagramCard = async expected => {
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', metaKey: true, bubbles: true })); 0`);
        for (let i = 0; i < 60 && !expected(); i++) await wait(100);
        return expected();
      };
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Diagram card')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Before the drawing.")', 'the diagram card');
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); })(); 0`);
      await wait(200);
      await openDiagram();
      const diagramStart = await run('document.querySelector("dialog.diagram-editor select").value');
      await run(choose('dialog.diagram-editor select', 'Venn diagram'));
      await waitFor('[...document.querySelectorAll("dialog.diagram-editor label span")].map(e => e.textContent).join() === "Left circle,Overlap,Right circle"', 'the Venn fields');
      await fillDiagram(['Faith', 'History', 'Reason']);
      await waitFor('Boolean(document.querySelector("dialog.diagram-editor .diagram-sheet:not([hidden]) canvas"))', 'the diagram preview', 150);
      if (process.env.NOTEBAUER_DIAGRAM_SHOT) { await wait(300); writeFileSync(process.env.NOTEBAUER_DIAGRAM_SHOT, (await page.capturePage()).toPNG()); }
      await run('document.querySelector("dialog.diagram-editor button[type=submit]").click(); 0');
      const inserted = await saveDiagramCard(() => diagramBlocks().length === 1);
      const first = inserted ? diagramBlocks()[0] : null;
      // Put the cursor inside the block and edit it.
      // The caret sits just after the block (Apply put it there); arrow keys move it into the block.
      window.focus();
      await run('document.querySelector(".cm-content").focus(); 0');
      for (let i = 0; i < 4; i++) {
        page.sendInputEvent({ type: 'keyDown', keyCode: 'Up' });
        page.sendInputEvent({ type: 'keyUp', keyCode: 'Up' });
        await wait(40);
      }
      await wait(200);
      await openDiagram();
      const reopened = await run(`JSON.stringify([document.querySelector('dialog.diagram-editor select').value, ...[...document.querySelectorAll('dialog.diagram-editor textarea')].map(e => e.value)])`);
      await fillDiagram([null, 'Tradition']);
      await run('document.querySelector("dialog.diagram-editor button[type=submit]").click(); 0');
      const replaced = await saveDiagramCard(() => diagramBlocks()[0]?.data.values[1] === 'Tradition');
      const diagramText = readFileSync(diagramFile, 'utf8');
      const diagram = diagramStart === 'Flowchart' && inserted && first.data.kind === 'Venn diagram' && first.data.values.join() === 'Faith,History,Reason'
        && first.block.includes('text("History")') && diagramText.startsWith('---\nkaster_filename: automatic\n---\n# Diagram card\n\nBefore the drawing.')
        && reopened === JSON.stringify(['Venn diagram', 'Faith', 'History', 'Reason']) && replaced && diagramBlocks().length === 1
        && diagramBlocks()[0].block.includes('text("Tradition")');
      if (!diagram) console.log('diagram:', { diagramStart, inserted, first, reopened, replaced, diagramText });
      // "/" then Diagram opens the same sheet at that line, and the "/diagram" typed goes.
      await run(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); })()`);
      await press('Enter'); await press('Enter');
      await page.insertText('/diagram');
      await waitFor('[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e => e.textContent.startsWith("Diagram"))', 'Diagram in the block menu');
      await press('Enter');
      await waitFor('Boolean(document.querySelector("dialog.diagram-editor[open]"))', 'the diagram sheet from /');
      const slashDiagram = await run(`!document.querySelector('.cm-content').cmTile.view.state.doc.toString().includes('/diagram')`);
      await run('document.querySelector("dialog.diagram-editor[open]")?.close(); 0');
      if (!slashDiagram) console.log('slash diagram: the /diagram text stayed');
      // Books (Swift's EPUBBook and BookReaderView): Add… copies an EPUB into Attachments and opens it
      // with the citation suggested from the book; a passage selected in the chapter becomes a Quick
      // card citing the printed page with a #chapter link; the CFI goes to .kaster-reader.json and finds
      // the passage again; the contents move between chapters.
      const zipOf = files => {
        const { crc32, deflateRawSync } = require('node:zlib');
        const locals = [], centrals = []; let offset = 0;
        for (const [name, text] of Object.entries(files)) {
          const data = Buffer.from(text), stored = name === 'mimetype', body = stored ? data : deflateRawSync(data), nameBytes = Buffer.from(name);
          const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(stored ? 0 : 8, 8);
          local.writeUInt32LE(crc32(data) >>> 0, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26);
          const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(stored ? 0 : 8, 10);
          central.writeUInt32LE(crc32(data) >>> 0, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
          locals.push(local, nameBytes, body); centrals.push(central, nameBytes); offset += 30 + nameBytes.length + body.length;
        }
        const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
        return Buffer.concat([...locals, directory, end]);
      };
      const bookSource = path.join(profile, 'Smart Notes.epub');
      writeFileSync(bookSource, zipOf({
        mimetype: 'application/epub+zip',
        'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'OEBPS/content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>How to Take Smart Notes</dc:title><dc:creator>Sönke Ahrens</dc:creator><dc:date>2017-02-24</dc:date></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
        'OEBPS/nav.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="text/one.xhtml">Introduction</a><ol><li><a href="text/one.xhtml#slip">The Slip Box</a></li></ol></li><li><a href="text/two%20b.xhtml">Everything You Need to Know</a></li></ol></nav><nav epub:type="page-list"><ol><li><a href="text/one.xhtml#p1">1</a></li><li><a href="text/one.xhtml#p2">2</a></li><li><a href="text/two%20b.xhtml#p3">3</a></li></ol></nav></body></html>',
        'OEBPS/text/one.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><span id="p1"/><h1>Introduction</h1><p>Writing is thinking.</p><span id="p2"/><h2 id="slip">The Slip Box</h2><p>Luhmann kept two boxes.</p></body></html>',
        'OEBPS/text/two b.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Two</title></head><body><span id="p3"/><h1>Everything</h1><p>Notes.</p></body></html>',
      }));
      require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [bookSource] });
      await run(`[...document.querySelectorAll('.chrome-rail-button')].find(e => e.getAttribute('aria-label')?.startsWith('Attachments')).click(); 0`);
      await waitFor('Boolean(document.querySelector("button[aria-label=\\"Add Files\\"]"))', 'the Add Files button for a book');
      await run('document.querySelector("button[aria-label=\\"Add Files\\"]").click(); 0');
      await waitFor('Boolean(document.querySelector("form.reader-citation input"))', 'the book citation form');
      const bookCitation = await run(`JSON.stringify([document.querySelector('form.reader-citation h2').textContent, ...[...document.querySelectorAll('form.reader-citation input')].map(e => e.value)])`);
      await run('document.querySelector("form.reader-citation").requestSubmit(); 0');
      await waitFor('[...document.querySelectorAll(".book-contents button")].some(e => e.textContent === "The Slip Box")', 'the book contents');
      const bookFrame = async () => {
        for (let i = 0; i < 100; i++) {
          const frame = page.mainFrame.framesInSubtree.find(item => item.url.startsWith('notebauer://book/'));
          if (frame && await frame.executeJavaScript('Boolean(window.notebauer) && document.readyState === "complete"').catch(() => false)) return frame;
          await wait(100);
        }
        return null;
      };
      let frame = await bookFrame();
      // Select "kept two boxes" the way a reader would, and let the page report it.
      await frame?.executeJavaScript(`(() => { const p = [...document.querySelectorAll('p')].find(e => e.textContent.includes('Luhmann')); const text = p.firstChild;
        const range = document.createRange(); range.setStart(text, 8); range.setEnd(text, 22); getSelection().removeAllRanges(); getSelection().addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 5, clientY: 5 })); })(); 0`);
      await waitFor('[...document.querySelectorAll(".reader-highlight-menu button")].some(e => e.textContent === "Card" && !e.disabled)', 'Card for the book passage');
      await run('[...document.querySelectorAll(".reader-highlight-menu button")].find(e => e.textContent === "Card").click(); 0');
      const bookCardPath = path.join(vault, 'Quick', 'kept two boxes.md');
      for (let i = 0; i < 80 && !require('node:fs').existsSync(bookCardPath); i++) await wait(100);
      const bookCard = require('node:fs').existsSync(bookCardPath) ? readFileSync(bookCardPath, 'utf8') : '';
      const bookNotes = readFileSync(readerFile, 'utf8');
      const bookCfi = /"Attachments\\\/Smart Notes\.epub"[\s\S]*?"cfi" : "([^"]+)"/.exec(bookNotes)?.[1]?.replaceAll('\\/', '/');
      // The saved CFI finds the same words again in the page (Swift's BookScreen test).
      const refound = bookCfi && await frame?.executeJavaScript(`notebauer.rangeFor(${JSON.stringify(bookCfi)})?.toString() ?? null`);
      if (process.env.NOTEBAUER_BOOK_SHOT) { await wait(500); writeFileSync(process.env.NOTEBAUER_BOOK_SHOT, (await page.capturePage()).toPNG()); }
      await run(`[...document.querySelectorAll('.book-contents button')].find(e => e.textContent === 'Everything You Need to Know').click(); 0`);
      await waitFor('document.querySelector(".book-chapter-bar span")?.textContent === "Everything You Need to Know"', 'the second chapter');
      for (let i = 0; i < 50 && !page.mainFrame.framesInSubtree.some(item => item.url.includes('two%20b.xhtml')); i++) await wait(100);
      frame = await bookFrame();
      const secondChapter = frame ? await frame.executeJavaScript('document.body.textContent.includes("Notes.")') : false;
      const books = bookCitation === JSON.stringify(['How should cards cite this book?', 'Ahrens', 'How to Take Smart Notes', '2017'])
        && require('node:fs').existsSync(path.join(vault, 'Attachments', 'Smart Notes.epub'))
        && bookCard.includes('> kept two boxes[^1]') && /\[\^1\]: Ahrens, \*How to Take Smart Notes\* \(2017\), \[2\]\(\/Attachments\/Smart%20Notes\.epub#chapter=1&highlight=[0-9A-F-]{36}\)\.\n$/.test(bookCard)
        && /^epubcfi\(\/6\/2!/.test(bookCfi ?? '') && refound === 'kept two boxes' && secondChapter;
      if (!books) console.log('books:', { bookCitation, bookCard, bookCfi, refound, secondChapter, status: await run('document.querySelector(".reader-status")?.textContent ?? null') });
      await run('[...document.querySelectorAll(".reader button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      // Zotero reader (Swift's openZoteroReader): Read from Zotero opens the attachment from Zotero's
      // storage folder in the Reader; a highlight is saved into Zotero (after Zotero allows Notebauer),
      // the card cites the annotation itself, and that link opens the Reader again.
      const zoteroData = path.join(profile, 'Zotero');
      require('node:fs').mkdirSync(path.join(zoteroData, 'storage', 'ATT56789'), { recursive: true });
      require('node:fs').copyFileSync(readerSource, path.join(zoteroData, 'storage', 'ATT56789', 'Notecards.pdf'));
      process.env.NOTEBAUER_ZOTERO_DATA = zoteroData;
      const annotations = [];
      const posts = [];
      require('node:fs').mkdirSync(path.join(zoteroData, 'storage', 'ATTBOOK1'), { recursive: true });
      require('node:fs').copyFileSync(bookSource, path.join(zoteroData, 'storage', 'ATTBOOK1', 'Ahrens.epub'));
      const ahrensBook = { key: 'BOOK0001', data: { title: 'How to Take Smart Notes', date: '2017', itemType: 'book', creators: [{ lastName: 'Ahrens' }] },
        citation: '<span>Ahrens, <i>How to Take Smart Notes</i>.</span>' };
      const zoteroLog = [];
      const notecard = { key: 'ITEM1234', data: { title: 'The Notecard System', date: '2020', itemType: 'book', creators: [{ lastName: 'Lim' }] },
        citation: '<span>Lim, <i>The Notecard System</i>.</span>' };
      const zoteroReaderServer = require('node:http').createServer((request, response) => {
        const url = new URL(request.url, 'http://127.0.0.1');
        let body = '';
        request.on('data', chunk => { body += chunk; });
        request.on('end', () => {
          zoteroLog.push({ method: request.method, path: url.pathname, key: request.headers['zotero-api-key'] ?? null, server: request.headers['zotero-server-id'] ?? null, body });
          const send = (status, value, headers = {}) => { response.writeHead(status, { 'Content-Type': 'application/json', ...headers }); response.end(value == null ? '' : JSON.stringify(value)); };
          const route = `${request.method} ${url.pathname}`;
          if (route === 'GET /api/users/0/groups' || route === 'GET /api/users/0/collections') return send(200, []);
          if (route === 'GET /api/users/0/items/top' || route === 'GET /api/users/0/items') return send(200, [notecard, ahrensBook]);
          if (route === 'GET /api/users/0/items/ITEM1234') return send(200, notecard);
          if (route === 'GET /api/users/0/items/ITEM1234/children') return send(200, [{ key: 'ATT56789', data: { itemType: 'attachment', linkMode: 'imported_file', contentType: 'application/pdf', filename: 'Notecards.pdf' } }]);
          if (route === 'GET /api/users/0/items/ATT56789') return send(200, { key: 'ATT56789', data: { itemType: 'attachment', parentItem: 'ITEM1234' } });
          if (route === 'GET /api/users/0/items/ATT56789/children') return send(200, !request.url.includes('itemType=annotation') ? [] : annotations, { 'Zotero-Server-ID': 'SERVER-1' });
          if (route === 'POST /api/local/authorize') return send(200, { key: 'LOCALKEY1', remember: true });
          const annotation = /^\/api\/users\/0\/items\/(ANNO\d+)$/.exec(url.pathname)?.[1];
          const stored = annotations.find(item => item.key === annotation);
          if (annotation && request.method === 'GET') return stored ? send(200, stored) : send(404, null);
          if (annotation && request.method === 'PATCH') {
            if (!stored || request.headers['if-unmodified-since-version'] !== String(stored.version)) return send(412, null);
            Object.assign(stored.data, JSON.parse(body)); stored.version += 1; return send(204, null);
          }
          if (annotation && request.method === 'DELETE') { if (stored) annotations.splice(annotations.indexOf(stored), 1); return send(204, null); }
          if (route === 'GET /api/users/0/items/BOOK0001') return send(200, ahrensBook);
          if (route === 'GET /api/users/0/items/BOOK0001/children') return send(200, [{ key: 'ATTBOOK1', data: { itemType: 'attachment', linkMode: 'imported_file', contentType: 'application/epub+zip', filename: 'Ahrens.epub' } }]);
          if (route === 'GET /api/users/0/items/ATTBOOK1') return send(200, { key: 'ATTBOOK1', data: { itemType: 'attachment', parentItem: 'BOOK0001' } });
          if (route === 'GET /api/users/0/items/ATTBOOK1/children') return send(200, !request.url.includes('itemType=annotation') ? [] : annotations.filter(item => item.data.parentItem === 'ATTBOOK1'), { 'Zotero-Server-ID': 'SERVER-1' });
          if (route === 'POST /api/users/0/items') {
            if (request.headers['zotero-api-key'] !== 'LOCALKEY1' || request.headers['zotero-server-id'] !== 'SERVER-1') return send(401, null);
            const [item] = JSON.parse(body);
            const key = `ANNO000${annotations.length + posts.length + 1}`;
            posts.push(key);
            annotations.push({ key, version: 1, data: { ...item, key, dateAdded: '2026-12-06T10:00:00Z' } });
            return send(200, { successful: { 0: { key } } });
          }
          send(404, null);
        });
      });
      await new Promise(resolve => zoteroReaderServer.listen(0, '127.0.0.1', resolve));
      process.env.NOTEBAUER_ZOTERO_PORT = String(zoteroReaderServer.address().port);
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', metaKey: true, altKey: true, bubbles: true })); 0`);
      await waitFor('[...document.querySelectorAll(".zotero-results button")].some(e => e.textContent.includes("The Notecard System"))', 'the Zotero item to read');
      await run('[...document.querySelectorAll(".zotero-results button")].find(e => e.textContent.includes("The Notecard System")).click(); 0');
      await wait(100);
      await run('document.querySelector(".zotero-form").requestSubmit(); 0');
      await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Smoke passage"))', 'the Zotero PDF in the reader', 250);
      await run(`(() => { const span = [...document.querySelectorAll('.textLayer span')].find(e => e.textContent.includes('Smoke passage'));
        const range = document.createRange(); range.selectNodeContents(span); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })(); 0`);
      await waitFor('[...document.querySelectorAll("button")].some(e => e.textContent === "Make Card" && !e.disabled)', 'Make Card for the Zotero passage');
      await run('[...document.querySelectorAll("button")].find(e => e.textContent === "Make Card" && !e.disabled).click(); 0');
      const zoteroCardLink = 'zotero://open-pdf/library/items/ATT56789?annotation=ANNO0001&page=1';
      let zoteroCard = '';
      for (let i = 0; i < 80 && !zoteroCard; i++) {
        zoteroCard = require('node:fs').readdirSync(path.join(vault, 'Quick')).map(name => readFileSync(path.join(vault, 'Quick', name), 'utf8')).find(text => text.includes(zoteroCardLink)) ?? '';
        if (!zoteroCard) await wait(100);
      }
      const zoteroNotes = readFileSync(readerFile, 'utf8');
      const posted = zoteroLog.find(entry => entry.method === 'POST' && entry.path === '/api/users/0/items');
      const postedItem = posted ? JSON.parse(posted.body)[0] : {};
      const keyFile = path.join(profile, 'zotero-local-key.json');
      await run('[...document.querySelectorAll(".reader button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      // The card's page link opens the Reader again, at the annotation.
      await waitFor(`Boolean(document.querySelector('.cm-content [data-live-destination^="zotero://open-pdf"]'))`, 'the Zotero link in the card');
      const listsBefore = zoteroLog.filter(entry => entry.path === '/api/users/0/items/ATT56789/children').length;
      await run(`(() => { const link = document.querySelector('.cm-content [data-live-destination^="zotero://open-pdf"]'); link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 1 })); })(); 0`);
      await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Smoke passage"))', 'the Reader from the Zotero link', 250);
      const zoteroReopened = zoteroLog.filter(entry => entry.path === '/api/users/0/items/ATT56789/children').length > listsBefore;
      // Editing the highlight's note and colour in the Reader changes the annotation in Zotero; Delete removes it.
      await run(`document.querySelector('.reader [aria-label="Highlights"][aria-pressed="false"]')?.click(); 0`);
      await waitFor('Boolean(document.querySelector("input[aria-label=\'Edit highlight note\']"))', 'the Zotero highlight to be focused');
      await run(`(() => { const input = document.querySelector("input[aria-label='Edit highlight note']"); input.value = 'Checked in Zotero.';
        const select = document.querySelector("select[aria-label='Edit highlight color']"); select.value = select.options[2].value;
        input.closest('form').requestSubmit(); })(); 0`);
      for (let i = 0; i < 50 && !zoteroLog.some(entry => entry.method === 'PATCH'); i++) await wait(100);
      await waitFor('[...document.querySelectorAll(".reader li p")].some(e => e.textContent === "Checked in Zotero.")', 'the edited Zotero note');
      const patched = zoteroLog.find(entry => entry.method === 'PATCH');
      const patchedFields = patched ? JSON.parse(patched.body) : {};
      await run('[...document.querySelectorAll(".reader li button")].find(e => e.textContent === "Delete").click(); 0');
      for (let i = 0; i < 50 && !zoteroLog.some(entry => entry.method === 'DELETE'); i++) await wait(100);
      await waitFor('![...document.querySelectorAll(".reader li span")].some(e => e.textContent.includes("Smoke passage"))', 'the deleted Zotero highlight to go');
      const zoteroEdited = patched?.path === '/api/users/0/items/ANNO0001' && patchedFields.annotationComment === 'Checked in Zotero.' && /^#[0-9a-f]{6}$/i.test(patchedFields.annotationColor ?? '')
        && zoteroLog.some(entry => entry.method === 'DELETE' && entry.path === '/api/users/0/items/ANNO0001' && entry.key === 'LOCALKEY1') && !annotations.some(item => item.key === 'ANNO0001');
      await run('[...document.querySelectorAll(".reader button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      // An EPUB in Zotero: read in the book view, a passage saved to Zotero with its CFI.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', metaKey: true, altKey: true, bubbles: true })); 0`);
      await waitFor('[...document.querySelectorAll(".zotero-results button")].some(e => e.textContent.includes("How to Take Smart Notes"))', 'the Zotero book to read');
      await run('[...document.querySelectorAll(".zotero-results button")].find(e => e.textContent.includes("How to Take Smart Notes")).click(); 0');
      await wait(100);
      await run('document.querySelector(".zotero-form").requestSubmit(); 0');
      await waitFor('[...document.querySelectorAll(".book-contents button")].some(e => e.textContent === "The Slip Box")', 'the Zotero book contents');
      frame = await bookFrame();
      await frame?.executeJavaScript(`(() => { const p = [...document.querySelectorAll('p')].find(e => e.textContent.includes('Luhmann')); const text = p.firstChild;
        const range = document.createRange(); range.setStart(text, 8); range.setEnd(text, 22); getSelection().removeAllRanges(); getSelection().addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 5, clientY: 5 })); })(); 0`);
      await waitFor('!!document.querySelector(".reader-highlight-colors button:not(:disabled)")', 'a colour for the Zotero book passage');
      await run('document.querySelector(".reader-highlight-colors button").click(); 0');
      let bookPost = null;
      for (let i = 0; i < 50 && !bookPost; i++) { bookPost = zoteroLog.find(entry => entry.method === 'POST' && entry.body.includes('ATTBOOK1')); if (!bookPost) await wait(100); }
      const bookItem = bookPost ? JSON.parse(bookPost.body)[0] : {};
      const zoteroBook = bookItem.annotationType === 'highlight' && bookItem.annotationText === 'kept two boxes' && bookItem.annotationPageLabel === '2'
        && /^00000\|\d{8}$/.test(bookItem.annotationSortIndex ?? '') && /epubcfi\(\/6\/2!/.test(JSON.parse(bookItem.annotationPosition ?? '{}').value ?? '');
      await run('[...document.querySelectorAll(".reader button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      const zoteroReader = /^> Smoke passage for the reader\.\[\^1\]$/m.test(zoteroCard)
        && zoteroCard.includes(`[^1]: [Lim, *The Notecard System*](zotero://select/library/items/ITEM1234), [1](${zoteroCardLink}).`)
        && zoteroLog.filter(entry => entry.path === '/api/local/authorize').length === 1
        && postedItem.parentItem === 'ATT56789' && postedItem.annotationType === 'highlight' && postedItem.annotationText?.includes('Smoke passage')
        && /^00000\|000000\|\d{5}$/.test(postedItem.annotationSortIndex ?? '')
        && /"zotero:ATT56789" : \{\n\s*"cards" : \{\n\s*"ANNO0001" : "Quick\\\/Smoke passage/.test(zoteroNotes)
        && require('node:fs').existsSync(keyFile) && JSON.parse(readFileSync(keyFile, 'utf8')).key === 'LOCALKEY1' && zoteroReopened && zoteroEdited && zoteroBook;
      if (!zoteroReader) console.log('zotero reader:', { zoteroCard, postedItem, log: zoteroLog.map(entry => `${entry.method} ${entry.path}`), notes: zoteroNotes.slice(0, 600), zoteroReopened, zoteroEdited, patchedFields, zoteroBook, bookItem, status: await run('document.querySelector(".reader-status")?.textContent ?? document.querySelector(".status")?.textContent ?? null') });
      await run('[...document.querySelectorAll(".reader button")].find(e => e.getAttribute("aria-label") === "Close Reader")?.click(); 0');
      zoteroReaderServer.close();
      // Themes (Settings ▸ Themes, Swift's ThemesLibraryTab): a .notebauer-theme file installs, Use
      // applies its colours, Export writes the file as Swift does; the live notebauer Library lists its
      // themes and one installs from it (skipped, and said so, when offline).
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-themes"))', 'Settings for themes');
      await run('document.querySelector("#settings-tab-themes").click(); 0');
      await waitFor('[...document.querySelectorAll("button")].some(b => b.textContent === "Install from File…")', 'the Themes tab');
      const oliveTheme = '{ "format": 1, "id": "olive-paper", "name": "Olive Paper", "author": "Someone", "description": "Warm paper, olive links", "version": "1.0.0", "license": "CC-BY-4.0", "appearance": "light", "colors": { "background": "#F3F0E6", "gradientEnd": "#ECE7DA", "text": "#2E2D22", "accent": "#5F6A1E", "onAccent": "#F7F5EE" } }';
      await run(`(() => { const input = [...document.querySelectorAll('input[type=file]')].find(e => e.accept.includes('notebauer-theme'));
        const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(oliveTheme)}], 'Olive Paper.notebauer-theme'));
        input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
      await waitFor('[...document.querySelectorAll(".theme-row strong")].some(e => e.textContent === "Olive Paper")', 'the installed theme');
      await run('[...document.querySelectorAll(".theme-row")].find(e => e.textContent.includes("Olive Paper")).querySelector("button").click(); 0');
      await waitFor('document.documentElement.dataset.appearance === "olive-paper"', 'the theme in use');
      const themeApplied = await run('document.documentElement.style.getPropertyValue("--paper") === "#F3F0E6" && document.documentElement.style.getPropertyValue("--accent") === "#5F6A1E"');
      const exportedTheme = path.join(profile, 'Exported.notebauer-theme');
      require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: exportedTheme });
      await run('[...document.querySelectorAll("button")].find(b => b.textContent === "Export Current…").click(); 0');
      for (let i = 0; i < 40 && !require('node:fs').existsSync(exportedTheme); i++) await wait(100);
      const themeExported = require('node:fs').existsSync(exportedTheme) && readFileSync(exportedTheme, 'utf8').startsWith('{\n  "appearance" : "light",\n  "author" : "Someone",\n  "colors" : {\n    "accent" : "#5F6A1E",')
        && readFileSync(exportedTheme, 'utf8').endsWith('"version" : "1.0.0"\n}\n');
      let libraryTheme = 'offline';
      try {
        // The Library lists only themes to add (built-ins are in General ▸ Appearance since 12 Dec).
        await waitFor('[...document.querySelectorAll(".theme-row-actions")].some(e => e.textContent === "Install") || /⚠︎/.test(document.querySelector(".chrome-settings-panel [role=status]")?.textContent ?? "")', 'the Library', 150);
        const listed = await run('JSON.stringify([...document.querySelectorAll(".theme-row")].map(e => [e.querySelector("strong").textContent, e.querySelector(".theme-row-actions")?.textContent ?? ""]))');
        const rows = JSON.parse(listed);
        const install = rows.find(([, action]) => action === 'Install');
        if (!rows.some(([, action]) => action === 'Included') && install) {
          await run(`[...document.querySelectorAll(".theme-row")].find(e => e.querySelector("strong").textContent === ${JSON.stringify(install[0])} && e.textContent.includes("Install")).querySelector(".theme-row-actions button").click(); 0`);
          await waitFor(`[...document.querySelectorAll(".theme-row")].filter(e => e.querySelector("strong").textContent === ${JSON.stringify(install[0])}).some(e => e.querySelector(".theme-row-actions")?.textContent === "Installed")`, 'the Library theme to install', 150);
          libraryTheme = install[0];
        } else console.log('library rows:', listed, await run('document.querySelector(".chrome-settings-panel [role=status]")?.textContent'));
      } catch (error) { console.log('library:', error.message); }
      // CSS snippets (Obsidian's): a .css file in Notebauer/Snippets is listed; switched on, it styles
      // the window at once and is recorded in .notebauer/appearance.json.
      require('node:fs').mkdirSync(path.join(vault, 'Notebauer', 'Snippets'), { recursive: true });
      writeFileSync(path.join(vault, 'Notebauer', 'Snippets', 'Smoke snippet.css'), ':root { --smoke-snippet: 7px; }');
      await run('[...document.querySelectorAll(".theme-library-heading button")].find(b => b.textContent === "Reload").click(); 0');
      await waitFor('Boolean(document.querySelector("input[aria-label=\'Use Smoke snippet\']"))', 'the snippet in Settings');
      await run('document.querySelector("input[aria-label=\'Use Smoke snippet\']").click(); 0');
      await waitFor('getComputedStyle(document.documentElement).getPropertyValue("--smoke-snippet").trim() === "7px"', 'the snippet to apply');
      const appearanceFile = path.join(vault, '.notebauer', 'appearance.json');
      let snippets = require('node:fs').existsSync(appearanceFile) && JSON.parse(readFileSync(appearanceFile, 'utf8')).enabledCssSnippets?.join() === 'Smoke snippet'
        && !(await run('document.body.innerText.includes(".notebauer")'));
      // Maps shares the main window's active snippets.
      await run('document.querySelector("dialog[open]")?.close(); 0');
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', altKey: true, metaKey: true, bubbles: true })); 0`);
      await waitFor('!!document.querySelector(".map-view")','Maps with snippets');
      const snippetVar = () => run('getComputedStyle(document.querySelector(".map-view")).getPropertyValue("--smoke-snippet").trim()');
      let windowSnippet = null;
      for (let i = 0; i < 100 && (windowSnippet = await snippetVar()) !== '7px'; i++) await wait(100);
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-themes"))', 'Settings for themes again');
      await run('document.querySelector("#settings-tab-themes").click(); 0');
      await waitFor('Boolean(document.querySelector("input[aria-label=\'Use Smoke snippet\']"))', 'the snippet in Settings again');
      await run('document.querySelector("input[aria-label=\'Use Smoke snippet\']").click(); 0');
      let windowCleared = null;
      for (let i = 0; i < 100 && (windowCleared = await snippetVar()) !== ''; i++) await wait(100);
      await run('document.querySelector(".map-close")?.click();0');
      const snippetsInWindows = windowSnippet === '7px' && windowCleared === '';
      if (!snippetsInWindows) console.log('snippets in windows:', { windowSnippet, windowCleared });
      snippets = snippets && snippetsInWindows;
      if (!snippets) console.log('snippets:', require('node:fs').existsSync(appearanceFile) && readFileSync(appearanceFile, 'utf8'));
      if (process.env.NOTEBAUER_SMOKE_THEME_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_THEME_SHOT, (await page.capturePage()).toPNG());
      await run('document.querySelector("#settings-tab-general").click(); 0');
      // Settings ▸ General ▸ Updates: the version, and the automatic-check switch kept by the main process.
      await waitFor('[...document.querySelectorAll(".chrome-settings-panel h3")].some(h => h.textContent === "Updates")', 'the Updates setting');
      const updatesBox = 'document.querySelector(".chrome-settings-panel section:has(> h3) input[type=checkbox]") && [...document.querySelectorAll(".chrome-settings-panel section")].find(e => e.querySelector("h3")?.textContent === "Updates")';
      const versionShown = await run(`${updatesBox}?.textContent.includes('Version ${require('./package.json').version}')`);
      await run(`${updatesBox}.querySelector('input[type=checkbox]').click(); 0`);
      await waitFor(`${updatesBox}.querySelector('input[type=checkbox]').checked === false`, 'automatic checks off');
      await run(`${updatesBox}.querySelector('input[type=checkbox]').click(); 0`);
      await waitFor(`${updatesBox}.querySelector('input[type=checkbox]').checked === true`, 'automatic checks on');
      const updatesSetting = Boolean(versionShown);
      if (!updatesSetting) console.log('updates setting:', await run(`${updatesBox}?.textContent`));
      await run(`(() => { const select = [...document.querySelectorAll('.chrome-settings-panel select')].find(e => [...e.options].some(o => o.value === 'olive-paper'));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'system'); select.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
      await waitFor('document.documentElement.dataset.appearance === "system" && !document.documentElement.style.getPropertyValue("--paper")', 'System again');
      const themes = themeApplied && themeExported && libraryTheme !== null;
      if (!themes || libraryTheme === 'offline') console.log('themes:', { themeApplied, themeExported, libraryTheme, exported: require('node:fs').existsSync(exportedTheme) ? JSON.stringify(readFileSync(exportedTheme, 'utf8').slice(0, 120)) : 'missing' });
      await run('document.querySelector("dialog[open]")?.close(); 0');
      // Community add-ons (Obsidian's model, run in a worker): an add-on in Notebauer/Add-ons is listed;
      // once add-ons are turned on and it is switched on, its command (from ⌘⇧P) writes a card through
      // the add-on API, it adds a card template and shows a notice, and its worker has no network,
      // no Node and no DOM.
      const addonFolder = path.join(vault, 'Notebauer', 'Add-ons', 'smoke-addon');
      require('node:fs').mkdirSync(addonFolder, { recursive: true });
      writeFileSync(path.join(addonFolder, 'manifest.json'), JSON.stringify({ id: 'smoke-addon', name: 'Smoke Add-on', version: '1.0.0', author: 'Smoke', description: 'Writes a stamp.' }));
      writeFileSync(path.join(addonFolder, 'main.js'), `module.exports.onload = async nb => {
        await nb.commands.add({ id: 'stamp', name: 'Write Stamp', callback: async () => {
          let net = 'reached';
          try { await fetch('https://example.com/'); } catch { net = 'blocked'; }
          const cards = await nb.vault.list();
          await nb.vault.create('Addon stamp.md', '# Addon stamp\\n\\nnet: ' + net + '\\nrequire: ' + typeof require + '\\ndocument: ' + typeof document + '\\ncards: ' + (cards.length > 0) + '\\n');
          await nb.ui.notice('stamped');
        } });
        await nb.templates.add({ id: 'smoke-template', name: 'Smoke Template', kind: 'quick', markdown: '# Smoke template\\n' });
      };`);
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-addons"))', 'Settings for add-ons');
      await run('document.querySelector("#settings-tab-addons").click(); 0');
      await waitFor('Boolean(document.querySelector("input[aria-label=\'Use Smoke Add-on\']"))', 'the add-on in Settings');
      const addonLockedFirst = await run('document.querySelector("input[aria-label=\'Use Smoke Add-on\']").disabled');
      await run('document.querySelector("input[aria-label=\'Run community add-ons\']").click(); 0');
      await waitFor('!document.querySelector("input[aria-label=\'Use Smoke Add-on\']").disabled', 'add-ons to be allowed');
      await run('document.querySelector("input[aria-label=\'Use Smoke Add-on\']").click(); 0');
      await waitFor('document.querySelector("input[aria-label=\'Use Smoke Add-on\']").checked', 'the add-on to switch on', 150);
      await run('document.querySelector("dialog[open]")?.close(); 0');
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', code: 'KeyP', metaKey: true, shiftKey: true, bubbles: true })); 0`);
      await waitFor('Boolean(document.querySelector("dialog.addon-commands[open]"))', 'the add-on commands');
      assert.equal(await run('document.activeElement.getAttribute("role")'), 'combobox');
      await page.insertText('stamp');
      await waitFor('document.querySelector(".addon-command-list [aria-selected=true] span")?.textContent === "Write Stamp"', 'filtered command');
      await press('Enter');
      const stampFile = path.join(vault, 'Addon stamp.md');
      for (let i = 0; i < 100 && !require('node:fs').existsSync(stampFile); i++) await wait(100);
      const stamp = require('node:fs').existsSync(stampFile) ? readFileSync(stampFile, 'utf8') : null;
      await waitFor('document.body.innerText.includes("Smoke Add-on: stamped")', 'the add-on notice', 50).catch(() => {});
      const addonNotice = await run('document.body.innerText.includes("Smoke Add-on: stamped")');
      const addonTemplate = await run('[...document.querySelectorAll("option, button, [role=menuitem]")].some(e => e.textContent.trim() === "Smoke Template")');
      const enabledAddons = JSON.parse(readFileSync(path.join(vault, '.notebauer', 'community-addons.json'), 'utf8'));
      const addons = addonLockedFirst && stamp === '# Addon stamp\n\nnet: blocked\nrequire: undefined\ndocument: undefined\ncards: true\n'
        && addonNotice && addonTemplate && enabledAddons.join() === 'smoke-addon';
      if (!addons) console.log('addons:', { addonLockedFirst, stamp, addonNotice, addonTemplate, enabledAddons });
      require('node:fs').rmSync(stampFile, { force: true });
      // Turn add-ons off again so later checks see the app as it ships.
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-addons"))', 'Settings for add-ons');
      await run('document.querySelector("#settings-tab-addons").click(); 0');
      await waitFor('document.querySelector("input[aria-label=\'Run community add-ons\']")?.checked === true', 'the add-ons switch');
      await run('document.querySelector("input[aria-label=\'Run community add-ons\']").click(); 0');
      await waitFor('!document.querySelector("input[aria-label=\'Use Smoke Add-on\']").checked', 'the add-on to stop');
      await run('document.querySelector("dialog[open]")?.close(); 0');
      // Switched off, its command leaves the palette.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', code: 'KeyP', metaKey: true, shiftKey: true, bubbles: true })); 0`);
      await waitFor('Boolean(document.querySelector("dialog.addon-commands[open]"))', 'the add-on commands');
      await waitFor('![...document.querySelectorAll(".addon-command-list span")].some(e => e.textContent === "Write Stamp")', 'the add-on to stop');
      await run('document.querySelector("dialog.addon-commands[open]")?.close(); 0');
      // A folder that isn't an add-on (Swift-era leftovers) is one quiet notice, not a red row; the Library's
      // add-ons are listed to install (GitHub; a ⚠︎ note when offline).
      const staleFolder = path.join(vault, 'Notebauer', 'Add-ons', 'Old-Study');
      require('node:fs').mkdirSync(staleFolder, { recursive: true });
      writeFileSync(path.join(staleFolder, 'install.py'), 'print(1)\n');
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-addons"))', 'Settings for add-ons');
      await run('document.querySelector("#settings-tab-addons").click(); 0');
      await waitFor('Boolean(document.querySelector(".addon-stale"))', 'the stale-folder notice', 100).catch(() => {});
      await waitFor('[...document.querySelectorAll(".addons-community button")].some(b => b.textContent === "Install") || /Library couldn/.test(document.querySelector(".addons-community")?.textContent ?? "")', 'the Library add-ons', 150).catch(() => {});
      const addonLibrary = await run(`(() => {
        const box = document.querySelector('.addons-community');
        return {
          stale: /One folder in Notebauer ▸ Add-ons isn't an add-on/.test(box?.querySelector('.addon-stale')?.textContent ?? '') && (box?.querySelector('.addon-stale')?.textContent ?? '').includes('Old-Study'),
          noRedRow: ![...(box?.querySelectorAll('.addon-entry') ?? [])].some(e => e.textContent.includes('Old-Study')),
          library: [...(box?.querySelectorAll('button') ?? [])].filter(b => b.textContent === 'Install').length,
          offline: /Library couldn/.test(box?.textContent ?? ''),
        };
      })()`);
      const addonsTab = addonLibrary.stale && addonLibrary.noRedRow && (addonLibrary.library >= 10 || addonLibrary.offline);
      if (!addonsTab) console.log('addonsTab:', addonLibrary);
      else if (addonLibrary.offline) console.log('addonsTab: the Library was not reachable; listed nothing (as designed).');
      await run('document.querySelector("dialog[open]")?.close(); 0');
      require('node:fs').rmSync(staleFolder, { recursive: true, force: true });
      // Snapshots (Settings ▸ Vault & Backups): Take Snapshot Now zips the vault into the app's data folder;
      // Restore brings it back after setting the current vault aside, and the library reopens.
      const fsm = require('node:fs');
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-vault"))', 'Settings');
      await run('document.querySelector("#settings-tab-vault").click(); 0');
      await waitFor('[...document.querySelectorAll("button")].some(b => b.textContent === "Take Snapshot Now")', 'the Snapshots section');
      await run('[...document.querySelectorAll("button")].find(b => b.textContent === "Take Snapshot Now").click(); 0');
      await waitFor('document.querySelector(".chrome-snapshot-message")?.textContent === "Snapshot saved." && Boolean(document.querySelector(".chrome-snapshot"))', 'the snapshot');
      const snapshotRoot = path.join(profile, 'Snapshots');
      const snapshotFolders = fsm.existsSync(snapshotRoot) ? fsm.readdirSync(snapshotRoot) : [];
      const snapshotFiles = snapshotFolders.flatMap(folder => fsm.readdirSync(path.join(snapshotRoot, folder)));
      const vaultParent = path.dirname(vault);
      writeFileSync(path.join(vault, 'Quick', 'After snapshot.md'), '# After snapshot\n');
      await run('window.confirm = message => { window.smokeAsked = message; return true; }; [...document.querySelectorAll(".chrome-snapshot button")].find(b => b.textContent === "Restore…").click(); 0');
      await waitFor('/^Restored\\./.test(document.querySelector(".chrome-snapshot-message")?.textContent ?? "") || /fail|error/i.test(document.querySelector(".chrome-snapshot-message")?.textContent ?? "")', 'the restore');
      const asides = fsm.readdirSync(vaultParent).filter(name => name.startsWith(`${path.basename(vault)} (before restore `));
      const restoredClean = !fsm.existsSync(path.join(vault, 'Quick', 'After snapshot.md')) && fsm.existsSync(capturedFile)
        && asides.length === 1 && fsm.existsSync(path.join(vaultParent, asides[0], 'Quick', 'After snapshot.md'));
      const restoreAsked = await run('window.smokeAsked');
      await run('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); document.querySelector("dialog[open]")?.close(); 0');
      let restoredListed = false;
      for (let i = 0; i < 60 && !restoredListed; i++) { restoredListed = await run('(t => t.includes("Captured from anywhere") && !t.includes("After snapshot"))(document.querySelector("#cards")?.textContent ?? "")'); if (!restoredListed) await wait(100); }
      const vaultSnapshots = snapshotFolders.length === 1 && snapshotFiles.length === 1 && /^Vault \d{4}-\d{2}-\d{2}\.zip$/.test(snapshotFiles[0])
        && /^Restore the vault as it was on /.test(restoreAsked) && restoredClean && restoredListed;
      if (!vaultSnapshots) console.log('snapshots:', { snapshotFolders, snapshotFiles, asides, restoredClean, restoredListed, restoreAsked, message: await run('document.querySelector(".chrome-snapshot-message")?.textContent ?? null') });
      // A card written by another app appears in the library without a refresh.
      writeFileSync(path.join(vault, 'Outside.md'), '# Written outside\n\nFrom another app.\n');
      await waitFor('document.body.innerText.includes("Written outside")', 'the outside card to appear');
      await wait(300);
      // Card size (Settings ▸ Editor): with "Stop at the card's edge", text that runs past one printed
      // card shows the notice with a New linked card offer, and further typing is refused.
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.trim().startsWith('Written outside')).click(); 0`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("From another app.")', 'the outside card to open');
      await openSettings();
      await waitFor('Boolean(document.querySelector("#settings-tab-cards"))', 'Settings for the editor');
      await run('document.querySelector("#settings-tab-cards").click(); 0');
      await waitFor('[...document.querySelectorAll(".chrome-settings-panel select")].some(e => [...e.options].some(o => o.value === "stop"))', 'the card-size setting');
      await run(`(() => { const select = [...document.querySelectorAll('.chrome-settings-panel select')].find(e => [...e.options].some(o => o.value === 'stop'));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'stop'); select.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
      await run('document.querySelector("dialog[open]")?.close(); 0');
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await page.insertText(' ' + 'Words keep coming until the card can hold no more of them. '.repeat(60));
      let overflowNotice = false;
      for (let i = 0; i < 80 && !overflowNotice; i++) { overflowNotice = await run('Boolean(document.querySelector(".card-overflow-notice"))'); if (!overflowNotice) await wait(100); }
      const fullLength = await run('document.querySelector(".cm-content").textContent.length');
      await page.insertText('REFUSED');
      await wait(300);
      const cardSize = overflowNotice && /card is full/.test(await run('document.querySelector(".card-overflow-notice")?.textContent ?? ""'))
        && await run('document.querySelector(".card-overflow-notice button")?.textContent') === 'New linked card'
        && await run('document.querySelector(".cm-content").textContent.length') === fullLength
        && !(await run('document.querySelector(".cm-content").textContent.includes("REFUSED")'));
      if (!cardSize) console.log('card size:', { overflowNotice, notice: await run('document.querySelector(".card-overflow-notice")?.textContent ?? null') });
      await run('localStorage.setItem("card-overflow", "warn"); 0');
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      // Unsaved writing keeps the window open: a new card that can't be saved (its folders are
      // read-only) asks before closing, and declining keeps the window and the text.
      const cardFolders = ['Quick', 'Zettel', 'Research'].map(name => path.join(vault, name));
      cardFolders.forEach(folder => require('node:fs').chmodSync(folder, 0o555));
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', metaKey: true, bubbles: true })); 0`);
      await waitFor('Boolean(document.querySelector("dialog[open] #card-type")) || document.body.innerText.includes("Unsaved draft")', 'another draft');
      if (await run('Boolean(document.querySelector("dialog[open] #card-type"))')) {
        await run(`(() => { const form = document.querySelector('dialog[open] form'); form.requestSubmit([...form.querySelectorAll('button')].find(b => b.value !== 'cancel')); })(); 0`);
      }
      await waitFor('document.activeElement?.classList.contains("cm-content")', 'the draft to take the cursor');
      await page.insertText('Cannot be saved');
      progress('typed the unsaveable draft');
      await wait(2500);
      await run('window.smokeAsked = ""; window.confirm = message => { window.smokeAsked = message; return false; }; 0');
      require('./bridge.cjs').requestQuit();
      await wait(2000);
      const keptOpen = !window.isDestroyed() && /unsaved/i.test(await run('window.smokeAsked'))
        && await run('document.querySelector(".cm-content").textContent.includes("Cannot be saved")');
      cardFolders.forEach(folder => require('node:fs').chmodSync(folder, 0o755));
      await run('window.confirm = message => { window.smokeAsked = message; return true; }; 0');
      const unsavedLeft = cardFolders.some(folder => require('node:fs').readdirSync(folder).some(name => name.includes('Cannot be saved')));
      const closePrompt = keptOpen && !unsavedLeft;
      if (!closePrompt) console.log('close prompt:', { keptOpen, unsavedLeft, asked: await run('window.smokeAsked') });
      // Closing asks the page first; with nothing unsaved it confirms and the window closes.
      let closeAttempts = 0;
      window.on('close', () => { closeAttempts++; });
      const closed = new Promise(resolve => window.once('closed', () => resolve(true)));
      window.close();
      progress('closing the window');
      const closedOK = await Promise.race([closed, wait(5000).then(() => false)]) && closeAttempts === 2;
      // After a restart, unsaved writing in a card outside the vault comes back in that card: the
      // recovery journal names the outside file, which reopens; the file itself waits for a save.
      const outsideBefore = readFileSync(outsideNote, 'utf8');
      writeFileSync(path.join(profile, 'recovery', `${key}.json`), JSON.stringify({
        id: outsideNote, kind: null, external: true, baseline: outsideBefore, text: `${outsideBefore}\nRecovered outside.\n` }));
      writeFileSync(path.join(profile, 'universal-external.json'), JSON.stringify({ path: outsideNote }));
      progress('restarted');
      const restarted = require('./windows.cjs').create('main');
      const again = restarted.webContents;
      const runAgain = code => again.executeJavaScript(code);
      let externalRecovered = false;
      for (let i = 0; i < 150 && !externalRecovered; i++) {
        externalRecovered = await runAgain('document.body.innerText.includes("Recovered unsaved writing") && document.querySelector(".cm-content")?.textContent.includes("Recovered outside.")').catch(() => false);
        if (!externalRecovered) await wait(100);
      }
      const externalTitle = await runAgain('document.querySelector(".editor-tab[data-current]")?.textContent ?? ""').catch(() => '');
      externalRecovered = externalRecovered && readFileSync(outsideNote, 'utf8') === outsideBefore && /Outside note/.test(externalTitle);
      if (!externalRecovered) console.log('external recovery:', { externalTitle, body: (await runAgain('document.body.innerText').catch(() => '')).slice(0, 300) });
      if (!restarted.isDestroyed()) restarted.destroy();
      // Swift reopens the card that was open at the last close: with no draft to recover, the last
      // vault card opened ("Written outside", from the card-size check) comes back on its own.
      require('node:fs').rmSync(path.join(profile, 'recovery', `${key}.json`), { force: true });
      require('node:fs').rmSync(path.join(profile, 'universal-external.json'), { force: true });
      progress('third launch');
      const third = require('./windows.cjs').create('main');
      let lastReopened = false;
      for (let i = 0; i < 150 && !lastReopened; i++) {
        if (third.isDestroyed()) break;
        lastReopened = await Promise.race([third.webContents.executeJavaScript('document.body.innerText.includes("Reopened Outside.md.") && Boolean(document.querySelector(".cm-content")?.textContent.includes("From another app."))').catch(() => false), wait(1000).then(() => false)]);
        if (!lastReopened) await wait(100);
      }
      if (!lastReopened) console.log('reopen:', third.isDestroyed() ? 'window closed' : (await Promise.race([third.webContents.executeJavaScript('document.body.innerText').catch(() => ''), wait(1000).then(() => '(page not answering)')])).slice(0, 300));
      assert.ok(await third.webContents.executeJavaScript('document.querySelector(".chrome-rail-button").title.startsWith("Inbox")'));
      // Quit (⌘Q) quits the app once the main window agrees to close (nothing unsaved there).
      const quitWanted = new Promise(resolve => app.once('will-quit', event => { event.preventDefault(); resolve(true); }));
      await third.webContents.executeJavaScript('window.confirm = () => true; 0').catch(() => {});
      app.quit();
      progress('quit requested');
      const quits = await Promise.race([quitWanted, wait(8000).then(() => false)]) && third.isDestroyed();
      if (!quits) console.log('quit:', { destroyed: third.isDestroyed() });
      if (!third.isDestroyed()) third.destroy();
      // Dropping on the open card (the Save As copy of Places) linked what moved in, and it saved.
      progress('reporting');
      const dropLinked = /^!\[figure\]\(\.\.\/Attachments\/figure\.png\)$/m.test(readFileSync(copy, 'utf8')) && readFileSync(copy, 'utf8').includes('[[Dropped note]]');
      if (!dropLinked) console.log('Places copy on disk:', JSON.stringify(readFileSync(copy, 'utf8')));
      const ok = flashcardsOK && sentOK && debateOK && mapsOK && mapPrinted && mapExported && savedOK && blocksOK && railCustomized && cardSize && lastReopened && recovered && !previewProblem && narrowPreview && createdOK && titleFollows && themes && snippets && addons && addonsTab && renamed && !boardsProblem && pinFollowed && draftFocused && savedAs && printed && paperOK && dropped && dropLinked && imageShown && externalCard && cardWindow && fileHandoff && zotero && reader && figure && highlightZettel && readerWindow && attachmentRenamed && folderPdfs && capture && bibliography && indexSheet && registerConverted && updatesSetting && exportPdf && uidRepaired && mapsInline && mapSent && quickCapture && goToCard && diagram && slashDiagram && books && zoteroReader && vaultSnapshots && closePrompt && closedOK && quits && externalRecovered;
      if (!ok) console.log('failed checks:', Object.entries({ savedOK, blocksOK, railCustomized, cardSize, lastReopened, recovered, previewProblem, narrowPreview, createdOK, titleFollows, themes, snippets, addons, addonsTab, renamed, boardsProblem, pinFollowed, draftFocused, savedAs, printed, paperOK, dropped, dropLinked, imageShown, externalCard, cardWindow, fileHandoff, zotero, reader, figure, highlightZettel, readerWindow, attachmentRenamed, folderPdfs, capture, bibliography, indexSheet, registerConverted, updatesSetting, exportPdf, uidRepaired, mapsInline, mapSent, mapsOK, mapPrinted, mapExported, debateOK, sentOK, flashcardsOK, quickCapture, goToCard, diagram, slashDiagram, books, zoteroReader, vaultSnapshots, closePrompt, closedOK, quits, externalRecovered }).filter(([name, value]) => name === 'previewProblem' || name === 'boardsProblem' ? value : !value).map(([name]) => name));
      console.log(JSON.stringify({ listed: true, recovered, opened: true, saved: savedOK, blocks: blocksOK, previewed: !previewProblem, narrowPreview, created: created ?? false, draftFocused, backlinks: true, renamed, boardsFollowed: !boardsProblem && pinFollowed, savedAs, printed, paper, dropped, dropLinked, imageShown, externalCard, cardWindow, fileHandoff, zotero, reader, figure, highlightZettel, readerWindow, attachmentRenamed, capture, bibliography, indexSheet, registerConverted, exportPdf, uidRepaired, mapsInline, mapSent, mapsOK, mapPrinted, mapExported, debateOK, sentOK, flashcardsOK, quickCapture, goToCard, diagram, books, zoteroReader, snapshots: vaultSnapshots, closePrompt, watched: true, closed: closedOK, quits, closeAttempts, externalRecovered, errors }, null, 1));
      app.exit(ok ? 0 : 1);
    } catch (error) {
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      console.error(error.message, JSON.stringify({ errors, body: (await run('document.body.innerText').catch(() => '')).slice(0, 600) }));
      app.exit(1);
    }
  })();
}
