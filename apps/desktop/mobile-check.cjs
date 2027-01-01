// The mobile interface (ui/src/mobile/app.jsx) end to end, in Electron at iPhone and iPad sizes on a
// temporary vault: the same interface and shared core the iOS app runs, with Electron's bridge in
// place of the NotebauerVault plugin. Touch gestures are sent as touch pointer events.
// Run: npm run mobile-check   (screenshots in $NOTEBAUER_MOBILE_SHOTS when set)
const assert = require('node:assert/strict');
// iOS never reports the app's own writes, so neither does this check: a list that waits for the Mac's watcher fails here.
// Only files the check itself drops in from outside are announced, with changedOutside.
let changedOutside = () => {};
require('node:fs').watch = (_place, _options, heard) => { changedOutside = name => heard('rename', name); return { on() { return this; }, close() {} }; };
const { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-mobile-check-'));
  try {
    const child = spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', env: { ...process.env, NOTEBAUER_UI: path.join(__dirname, '..', '..', 'packages', 'ui', 'dist-mobile') }, timeout: 300000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow } = require('electron');
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.basename(profile).startsWith('notebauer-mobile-check-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Mobile Vault');
  for (const folder of ['Zettel', 'Research', 'Quick', 'Workspaces/Exposition']) mkdirSync(path.join(vault, folder), { recursive: true });
  writeFileSync(path.join(vault, 'Zettel', '21 Memory palaces.md'), "---\ncard_id: '21'\n---\n# Memory palaces\n\nLoci turn places into an index.\n");
  writeFileSync(path.join(vault, 'Zettel', '3 Slip boxes.md'), "---\ncard_id: '3'\n---\n# Slip boxes\n\nTwo boxes.\n");
  writeFileSync(path.join(vault, 'Research', 'Eco on reading cards.md'), '# Eco on reading cards\n\n> Read slowly.\n');
  writeFileSync(path.join(vault, 'Quick', 'Places.md'), '# Places\n\nSee [[21 Memory palaces]] for the method.\n');
  writeFileSync(path.join(vault, 'Quick', 'Scrap.md'), '# Scrap\n\nTo be thrown away.\n');
  writeFileSync(path.join(vault, 'Workspaces', 'Exposition', 'Draft.md'), '# Draft\n');
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  const printFile = path.join(profile, 'printed.pdf');
  process.env.NOTEBAUER_PRINT_TO_PDF = printFile;
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  process.env.NOTEBAUER_NO_GLOBALS = '1';
  require('./main.cjs');
  app.on('window-all-closed', () => {});

  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const page = window.webContents;
    const errors = [];
    page.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
    const lastRun = { code: '' };
    const run = code => page.executeJavaScript(code);
    const waitFor = async (code, label, tries = 120) => {
      for (let i = 0; i < tries; i++) { if (await run(code).catch(() => false)) return true; await wait(100); }
      throw new Error(`Timed out waiting for ${label}`);
    };
    const shots = process.env.NOTEBAUER_MOBILE_SHOTS;
    // VoiceOver: on every screen passed, each control that can be seen has a name with a word (or number) in it.
    const unnamed = new Map(), slimBacks = [];
    const nameless = async screen => { for (const control of await run(`[...document.querySelectorAll('button, input, select, textarea, [role=button], [role=tab], [role=menuitem], [contenteditable=true]')]
      .filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[aria-hidden=true]') && e.type !== 'hidden')
      .filter(e => !/[\\p{L}\\p{N}]/u.test([e.getAttribute('aria-label'), (e.getAttribute('aria-labelledby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent).join(' '), e.title, e.placeholder,
        [...(e.labels ?? [])].map(l => l.textContent).join(' '), e.matches('input, select, textarea, [contenteditable=true]') ? '' : e.textContent].join(' ')))
      .map(e => e.tagName.toLowerCase() + '.' + (e.getAttribute('class') ?? '') + ' ' + e.outerHTML.slice(0, 110))`)) if (!unnamed.has(control)) unnamed.set(control, screen);
      // Back is never squeezed below a finger's width by a long title beside it.
      for (const width of await run(`[...document.querySelectorAll('.m-back')].filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden').map(e => Math.round(e.getBoundingClientRect().width)).filter(width => width && width < 44)`)) slimBacks.push(screen + ' ' + width); };
    const shot = async name => { await nameless(name); if (shots) { await wait(400); writeFileSync(path.join(shots, `${name}.png`), (await page.capturePage()).toPNG()); } };
    // A touch drag from one point to another, as pointer events (React hears them as a finger).
    const drag = (selector, from, to, steps = 8) => run(`(async () => {
      const target = ${selector}; const send = (type, x, y) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y }));
      send('pointerdown', ${from[0]}, ${from[1]});
      for (let i = 1; i <= ${steps}; i++) { send('pointermove', ${from[0]} + (${to[0] - from[0]}) * i / ${steps}, ${from[1]} + (${to[1] - from[1]}) * i / ${steps}); await new Promise(r => setTimeout(r, 16)); }
      send('pointerup', ${to[0]}, ${to[1]}); return true; })()`);
    // Synthetic typing needs the DOM selection where CodeMirror's is (as in smoke.cjs): the title line.
    const caretInTitle = scope => run(`(() => { const line = document.querySelector('${scope} .cm-line.nb-heading-1'); const content = line.closest('.cm-content'); content.focus();
      const range = document.createRange(); range.selectNodeContents(line); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); return true; })()`);
    const titleFocused = () => run(`(() => { const s = getSelection(); const node = s.anchorNode?.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
      return document.activeElement?.classList.contains('cm-content') && Boolean(node?.closest?.('.cm-line.nb-heading-1')); })()`);
    // Typing through the page's own input events (Electron's insertText stops reaching a new editor
    // in this hidden test window after a while; execCommand goes through beforeinput like a keyboard).
    const type = text => run(`document.execCommand('insertText', false, ${JSON.stringify(text)}); 0`);
    const row = title => `[...document.querySelectorAll('.m-row-main')].find(e => e.querySelector('.m-row-title')?.textContent === ${JSON.stringify(title)})`;
    const results = {};
    try {
      await page.session.clearStorageData({ storages: ['localstorage'] }).catch(() => {});
      // iPhone: 390 × 844 points.
      window.setMinimumSize(320, 480);
      window.setContentSize(390, 844);
      for (let i = 0; i < 100 && !(page.getURL() && !page.isLoading()); i++) await wait(100);
      page.reload();
      await wait(800);
      await waitFor(`Boolean(${row('Memory palaces')})`, 'the card list on iPhone');
      const phoneOrder = await run(`[...document.querySelectorAll('.m-row-title')].map(e => e.textContent)`);
      results.phoneWidth = await run('window.innerWidth');
      results.phoneList = await run(`document.querySelector('.m-app').classList.contains('m-compact') && !document.querySelector('.m-sidebar')`)
        && JSON.stringify(phoneOrder) === JSON.stringify(['Eco on reading cards', 'Places', 'Scrap', 'Slip boxes', 'Memory palaces']);
      if (!results.phoneList) console.log('phone list:', phoneOrder);
      await shot('phone-list');
      // Open a card, write in it, and it saves 0.9 s later (Swift's CardDetailView).
      await run(`${row('Memory palaces')}.click(); 0`);
      await waitFor(`document.querySelector('.cm-content')?.textContent.includes('Loci turn places')`, 'the card editor on iPhone');
      results.phoneCard = await run(`Boolean(document.querySelector('.m-card .m-chevron')) && document.querySelector('.m-card').getAttribute('aria-label') === 'Memory palaces' && !document.querySelector('.m-card .m-bar h1')`);
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); })()`);
      // The keyboard bar (Bear and Obsidian's): formatting tools while the card has the caret.
      await waitFor(`Boolean(document.querySelector('.m-keybar'))`, 'the keyboard bar');
      results.keyboardBar = await run(`['Undo', 'Bold', 'Italic', 'Heading', 'Bulleted List', 'Checkbox', 'Link to a Card', 'Hide Keyboard'].every(name => document.querySelector('.m-keybar [aria-label="' + name + '"]'))`);
      await page.insertText(' Written on the phone.');
      // Saved 0.9 s later. Its name ("21 Memory palaces") isn't the one its title gives, so, as on
      // the Mac, the save records the name as chosen and the file stays (Swift's filenamePolicy).
      const memory = path.join(vault, 'Zettel', '21 Memory palaces.md');
      for (let i = 0; i < 50 && !readFileSync(memory, 'utf8').includes('Written on the phone.'); i++) await wait(100);
      results.phoneSaved = readFileSync(memory, 'utf8').startsWith("---\ncard_id: '21'\nkaster_filename: explicit\n---\n# Memory palaces\n")
        && readFileSync(memory, 'utf8').includes('Written on the phone.') && readFileSync(path.join(vault, 'Quick', 'Places.md'), 'utf8').includes('[[21 Memory palaces]]');
      if (!results.phoneSaved) console.log('saved:', JSON.stringify(readFileSync(memory, 'utf8')));
      await shot('phone-card');
      // The phone editor lets the iOS keyboard help: capitals, autocorrect, predictions (CodeMirror turns them off by default).
      results.nativeTyping = await run(`(() => { const c = document.querySelector('.m-card .cm-content'); return c.getAttribute('autocorrect') === 'on' && c.getAttribute('autocapitalize') === 'sentences' && c.getAttribute('spellcheck') === 'true' && c.getAttribute('writingsuggestions') === 'true'; })()`);
      // The card preview on the phone: More ▸ Show Card Preview shows a typeset page below the card, then Hide takes it away.
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Show Card Preview').click(); 0`);
      await waitFor(`(() => { const canvas = document.querySelector('.m-preview canvas'); const box = canvas?.getBoundingClientRect();
        return Boolean(box && box.width > 120 && box.height > 60 && box.bottom <= innerHeight + 1); })()`, 'the phone preview with a visible page', 250)
        .catch(async error => { console.log('phone preview:', await run(`JSON.stringify([...document.querySelectorAll('.m-preview, .m-preview .print-preview, .m-preview .print-preview > *')].map(e => { const c = getComputedStyle(e); const b = e.getBoundingClientRect(); return [e.className, Math.round(b.width), Math.round(b.height), c.display, c.flexDirection, c.height, c.flex, c.overflow]; }))`)); throw error; });
      await shot('phone-preview');
      results.phonePreview = true;
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Hide Card Preview').click(); 0`);
      await waitFor(`!document.querySelector('.m-preview')`, 'the phone preview hidden');
      // File History: the text before the change comes back under the metadata the card has now; what it had is kept as well.
      const past = async (file, root) => {
        const all = () => readFileSync(file, 'utf8'), had = all();
        const sheet = async wanted => {
          await run(`document.querySelector('${root} [aria-label="More"]').click(); 0`);
          await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'File History…').click(); 0`);
          await waitFor(`Boolean(document.querySelector('.m-history button'))`, 'the versions');
          if (wanted === 0) await shot(root === '.m-card' ? 'phone-history' : 'pad-history');
          await run(`document.querySelector('.m-history button').click(); 0`);
          await waitFor(`Boolean(document.querySelector('.m-history-text'))`, 'one version');
          if (wanted === 0) await shot(root === '.m-card' ? 'phone-history-text' : 'pad-history-text');
          await run(`document.querySelector('.m-history-restore').click(); 0`);
          await waitFor(`!document.querySelector('.m-sheet')`, 'the version put back');
        };
        await sheet(0);
        const back = all();
        await sheet(1);
        return { had, back, again: all() };
      };
      const cardPast = await past(memory, '.m-card');
      results.historyCard = !cardPast.back.includes('Written on the phone.') && cardPast.back.startsWith("---\ncard_id: '21'\nkaster_filename: explicit\n---\n# Memory palaces\n") && cardPast.again === cardPast.had;
      if (!results.historyCard) console.log('history:', JSON.stringify(cardPast));
      // Find and Replace: every match marked and counted, the hidden header left out, the keyboard kept in the field; Replace saves, Undo takes it back.
      const fill = (label, value) => run(`(() => { const input = document.querySelector('.m-find [aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const finding = () => run(`JSON.stringify({ count: document.querySelector('.m-find-count')?.textContent, marks: [...document.querySelectorAll('.nb-found')].map(e => e.textContent), current: document.querySelector('.nb-found-current')?.textContent, field: document.activeElement?.closest('.m-find') != null })`).then(JSON.parse);
      const beforeFind = readFileSync(memory, 'utf8');
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Find and Replace…').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-find [aria-label="Replace with"]'))`, 'the find bar');
      await fill('Find in document', 'explicit');
      const headerFound = await finding();
      await fill('Find in document', 'IN');
      const firstFound = await finding();
      await run(`document.querySelector('.m-find [aria-label="Next match"]').click(); 0`);
      const secondFound = await finding();
      await shot('phone-find');
      await fill('Replace with', 'im');
      await run(`[...document.querySelectorAll('.m-find button')].find(e => e.textContent === 'Replace').click(); 0`);
      const afterReplace = await finding();
      for (let i = 0; i < 50 && !readFileSync(memory, 'utf8').includes('into an imdex.'); i++) await wait(100);
      const replacedText = readFileSync(memory, 'utf8');
      await run(`[...document.querySelectorAll('.m-find button')].find(e => e.textContent === 'Done').click(); 0`);
      const closedFind = await run(`!document.querySelector('.m-find, .nb-found') && document.activeElement.classList.contains('cm-content')`);
      await waitFor(`Boolean(document.querySelector('.m-keybar [aria-label="Undo"]'))`, 'the keyboard bar after finding');
      await run(`document.querySelector('.m-keybar [aria-label="Undo"]').click(); 0`);
      for (let i = 0; i < 50 && readFileSync(memory, 'utf8') !== beforeFind; i++) await wait(100);
      results.find = headerFound.count === 'None' && firstFound.count === '1 of 2' && firstFound.marks.join() === 'in,in' && firstFound.field && secondFound.count === '2 of 2'
        && afterReplace.count === '1 of 1' && replacedText === beforeFind.replace('index', 'imdex') && closedFind && readFileSync(memory, 'utf8') === beforeFind;
      if (!results.find) console.log('find:', JSON.stringify({ headerFound, firstFound, secondFound, afterReplace, replacedText, closedFind, now: readFileSync(memory, 'utf8'), beforeFind }));
      // ⌘F looks in the open card, ⌥⌘F in the library; ⌘K makes the chosen words a link, ⌘O goes to a card.
      const cardKey = (key, code, flags = {}) => run(`(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', code: '${code}', metaKey: ${!flags.ctrl}, ctrlKey: ${Boolean(flags.ctrl)}, shiftKey: ${Boolean(flags.shift)}, altKey: ${Boolean(flags.alt)}, bubbles: true, cancelable: true })); 0`);
      await cardKey('f', 'KeyF');
      await waitFor(`Boolean(document.querySelector('.m-find')) && !document.querySelector('.m-find [aria-label="Replace with"]')`, '⌘F in the card');
      await fill('Find in document', 'places');
      await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); 0`);
      await waitFor(`!document.querySelector('.m-find')`, 'Escape closing the find bar');
      await run(`window.prompt = () => 'example.com/loci'; 0`);
      await cardKey('k', 'KeyK');
      for (let i = 0; i < 50 && !readFileSync(memory, 'utf8').includes('](<'); i++) await wait(100);
      const linkedText = readFileSync(memory, 'utf8');
      await run(`document.querySelector('.m-keybar [aria-label="Undo"]').click(); 0`);
      for (let i = 0; i < 50 && readFileSync(memory, 'utf8') !== beforeFind; i++) await wait(100);
      await cardKey('o', 'KeyO');
      await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Find a card"]'))`, '⌘O, Go to Card');
      await run(`document.querySelector('.m-sheet header button, .m-sheet .m-bar button').click(); 0`);
      await waitFor(`!document.querySelector('.m-sheet')`, 'Go to Card closed');
      await cardKey('ArrowUp', 'ArrowUp', { ctrl: true }); // no parent: stays
      results.macKeys = linkedText === beforeFind.replace('Loci turn places', 'Loci turn [places](<https://example.com/loci>)') && readFileSync(memory, 'utf8') === beforeFind;
      if (!results.macKeys) console.log('keys:', JSON.stringify(linkedText));
      // A swipe from the left edge goes back to the list.
      await drag(`document.querySelector('.m-stack')`, [6, 400], [260, 410]);
      await waitFor(`Boolean(${row('Places')})`, 'the edge swipe back');
      results.edgeSwipe = true;
      // Search narrows the list.
      await run(`(() => { const input = document.querySelector('.m-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'slowly'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await waitFor(`document.querySelectorAll('.m-row-title').length === 1 && document.querySelector('.m-row-title').textContent === 'Eco on reading cards'`, 'search results');
      results.search = true;
      await run(`(() => { const input = document.querySelector('.m-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ''); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await waitFor(`Boolean(${row('Scrap')})`, 'the full list again');
      // Swipe a row left past its button: it goes to the Trash.
      const swipeAway = () => run(`(async () => { const target = ${row('Scrap')}; const box = target.getBoundingClientRect(); const y = box.top + box.height / 2;
        const send = (type, x) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 8, isPrimary: true, clientX: x, clientY: y }));
        send('pointerdown', 360); const seen = []; for (let i = 1; i <= 10; i++) { send('pointermove', 360 - 34 * i); await new Promise(r => setTimeout(r, 16)); seen.push(${row('Scrap')}?.style.transform); } send('pointerup', 20); window.swipeSeen = seen; })()`);
      await swipeAway();
      console.log('seen', await run('JSON.stringify(window.swipeSeen)'));
      for (let i = 0; i < 40 && existsSync(path.join(vault, 'Quick', 'Scrap.md')); i++) await wait(100);
      results.swipeTrash = !existsSync(path.join(vault, 'Quick', 'Scrap.md'));
      if (!results.swipeTrash) console.log('swipe:', await run(`JSON.stringify({ status: document.querySelector('.m-status')?.textContent ?? null, transform: ${row('Scrap')}?.style.transform ?? null })`));
      await waitFor(`!${row('Scrap')}`, 'the trashed row to go');
      // Undo, in the message: the card is back as it was. Then away again.
      const undo = () => run(`document.querySelector('.m-status-undo').click(); 0`);
      await shot('phone-undo');
      await undo();
      results.undoTrash = await waitFor(`Boolean(${row('Scrap')})`, 'the card back').catch(() => false)
        && readFileSync(path.join(vault, 'Quick', 'Scrap.md'), 'utf8') === '# Scrap\n\nTo be thrown away.\n';
      await wait(300);
      await swipeAway();
      await waitFor(`!${row('Scrap')}`, 'the row to go again');
      // Long-press a card: its menu.
      await run(`(() => { const target = ${row('Places')}; const box = target.getBoundingClientRect();
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 9, isPrimary: true, clientX: box.left + 60, clientY: box.top + 20 })); })()`);
      await waitFor(`Boolean(document.querySelector('.m-menu'))`, 'the long-press menu', 30);
      results.longPress = await run(`JSON.stringify([...document.querySelectorAll('.m-menu button')].map(e => e.textContent)) === JSON.stringify(['Open', 'Share PDF…', 'Add to Index…', 'Copy Deep Link', 'Move to Trash'])`);
      await shot('phone-menu');
      await run(`{ const scrim = document.querySelector('.m-scrim'); scrim.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); scrim.click(); } 0`);
      // A deep link (notebauer://card/…, as from another app or a link in a card) opens its card.
      await run(`window.notebauer.universal.openExternal('notebauer://card?path=Quick%2FPlaces.md'); 0`);
      await waitFor(`document.querySelector('.m-app')?.dataset.screen === 'card' && document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`, 'the linked card', 50).catch(() => {});
      results.deepLink = await run(`document.querySelector('.m-app')?.dataset.screen === 'card' && document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`);
      await drag(`document.querySelector('.m-stack')`, [6, 400], [260, 410]);
      await waitFor(`Boolean(${row('Places')})`, 'the card list again');
      // New Quick Card from the sheet: typed, then saved as a file in Quick.
      await run(`document.querySelector('.m-cards .m-icon[aria-label="New Card"]').click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.includes('New Quick Card'))`, 'the New Card sheet');
      await shot('phone-new');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent.includes('New Quick Card')).click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-card .cm-line.nb-heading-1'))`, 'the new card editor');
      await wait(300);
      results.newFocused = await titleFocused();
      await caretInTitle('.m-card');
      await type('Phone thought');
      // Wait for the settled file: a save can land while the title is still being typed, so an in-between name
      // ("Phone thoug.md") may exist for a moment before the rename to the full title.
      const newCardFile = () => readdirSync(path.join(vault, 'Quick')).find(name => name.endsWith('.md') && readFileSync(path.join(vault, 'Quick', name), 'utf8').startsWith('---') && readFileSync(path.join(vault, 'Quick', name), 'utf8').includes('# Phone thought'));
      const settled = name => name === 'Phone thought.md' && /^---\n(?:[^\n]*\n)*kaster_filename: automatic\n---\n# Phone thought\b/.test(readFileSync(path.join(vault, 'Quick', name), 'utf8'));
      let quick = null;
      for (let i = 0; i < 80; i++) {
        quick = newCardFile();
        if (quick && settled(quick)) break;
        await wait(100);
      }
      results.newCard = Boolean(quick) && settled(quick);
      if (!results.newCard) console.log('new card:', JSON.stringify(readdirSync(path.join(vault, 'Quick'))), quick && JSON.stringify(readFileSync(path.join(vault, 'Quick', quick), 'utf8').slice(0, 200)));
      // Its name follows its title (automatic): a longer title renames the file, and the editor took
      // the saved metadata, so nothing keeps saving afterwards.
      if (quick) {
        await caretInTitle('.m-card');
        await type(' today');
        const renamed = path.join(vault, 'Quick', 'Phone thought today.md');
        for (let i = 0; i < 60 && !existsSync(renamed); i++) await wait(100);
        const settled = existsSync(renamed) && statSync(renamed).mtimeMs;
        await wait(2200);
        results.titleFollows = Boolean(settled) && !existsSync(path.join(vault, 'Quick', quick)) && statSync(renamed).mtimeMs === settled
          && /^---\n(?:[^\n]*\n)*kaster_filename: automatic\n---\n# Phone thought today$/.test(readFileSync(renamed, 'utf8'));
        if (!results.titleFollows) console.log('follow:', readdirSync(path.join(vault, 'Quick')), existsSync(renamed) && JSON.stringify(readFileSync(renamed, 'utf8')));
      }
      if (!quick) console.log('new card:', readdirSync(path.join(vault, 'Quick')), await run(`JSON.stringify({ text: document.querySelector('.cm-content')?.textContent, n: document.querySelectorAll('.cm-content').length, status: document.querySelector('.m-status')?.textContent, screen: document.querySelector('.m-app').dataset.screen, title: document.querySelector('.m-card')?.getAttribute('aria-label') })`));
      await run(`(document.querySelector('.m-card .m-chevron') ?? document.querySelector('.m-back')).click(); 0`);
      // Reader on iPhone: Library ▸ Read a PDF… lists the vault's PDFs; the PDF opens as a screen of
      // its own; the citation is asked once, with the first card; a selected passage becomes a Quick card, as on the Mac.
      const sheet = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
      await sheet.loadURL('data:text/html,' + encodeURIComponent('<p style="font: 18px serif">Phone passage for the reader.</p>'));
      mkdirSync(path.join(vault, 'Attachments'), { recursive: true });
      writeFileSync(path.join(vault, 'Attachments', 'Reading list.pdf'), await sheet.webContents.printToPDF({}));
      changedOutside('Attachments'); changedOutside('Attachments/Reading list.pdf');
      sheet.destroy();
      await waitFor(`Boolean(document.querySelector('.m-cards .m-back'))`, 'the card list');
      await run(`document.querySelector('.m-cards .m-back').click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sidebar button')].some(e => e.textContent.endsWith('Books and PDFs'))`, 'Books and PDFs in the library');
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Books and PDFs')).click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.startsWith('Reading list.pdf'))`, 'the PDF list');
      await shot('phone-pdfs');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent.startsWith('Reading list.pdf')).click(); 0`);
      await waitFor(`document.querySelector('.m-app').dataset.screen === 'reader'`, 'the Reader');
      await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Phone passage"))', 'the PDF text', 250);
      await shot('phone-reader');
      await run(`(() => { const span = [...document.querySelectorAll('.textLayer span')].find(e => e.textContent.includes('Phone passage'));
        const range = document.createRange(); range.selectNodeContents(span); getSelection().removeAllRanges(); getSelection().addRange(range); })(); 0`);
      // Selected text brings its actions up at the foot of the page, and changing the selection changes what they act on.
      await waitFor(`Boolean(document.querySelector('.reader-highlight-docked .reader-highlight-card'))`, 'the passage actions');
      results.readerDocked = await run(`(() => { const bar = document.querySelector('.reader-highlight-docked').getBoundingClientRect();
        return Math.abs(bar.bottom - innerHeight) < 2 && bar.width === innerWidth && [...document.querySelectorAll('.reader-highlight-docked button')].every(e => e.getBoundingClientRect().height >= 44)
          && !document.querySelector('.reader-pages') && !document.querySelector('.reader-highlights'); })()`);
      await shot('phone-passage');
      await run('[...document.querySelectorAll(".reader-highlight-card")].find(e => e.textContent === "Card").click(); 0');
      await waitFor(`Boolean(document.querySelector('form.reader-citation input'))`, 'the citation form');
      await run(`(() => { const [author, , year] = document.querySelectorAll('form.reader-citation input');
        const set = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); };
        set(author, 'Phone Author'); set(year, '2026'); })(); 0`);
      await wait(100);
      await run('document.querySelector("form.reader-citation").requestSubmit(); 0');
      let passage = null;
      for (let i = 0; i < 80 && !passage; i++) {
        passage = readdirSync(path.join(vault, 'Quick')).find(name => name.startsWith('Phone passage'));
        if (!passage) await wait(100);
      }
      const passageText = passage ? readFileSync(path.join(vault, 'Quick', passage), 'utf8') : '';
      const readerNotes = existsSync(path.join(vault, '.kaster-reader.json')) ? readFileSync(path.join(vault, '.kaster-reader.json'), 'utf8') : '';
      results.phoneReader = passageText.includes('> Phone passage for the reader.[^1]') && passageText.includes('[^1]: Phone Author, *Reading list* (2026), [1](')
        && readerNotes.includes('"Attachments\\/Reading list.pdf" : {');
      if (!results.phoneReader) console.log('reader:', passage, readdirSync(path.join(vault, 'Quick')), JSON.stringify(passageText), readerNotes.slice(0, 600), await run(`JSON.stringify({ status: document.querySelector('.reader-status, .m-status')?.textContent, prompt: document.querySelector('.reader-card-prompt')?.textContent, screen: document.querySelector('.m-app').dataset.screen })`));
      // Highlights is a sheet: a row goes to the passage, and its actions come up with the card it has.
      await run(`document.querySelector('[aria-label="Highlights"]').click(); 0`);
      await waitFor(`document.querySelectorAll('.m-reader-marks li').length === 1`, 'the highlights sheet');
      await shot('phone-highlights');
      await run(`document.querySelector('.m-reader-marks button').click(); 0`);
      await waitFor(`document.querySelector('.reader-highlight-docked')?.textContent.includes('Open Card')`, 'the highlight\'s actions');
      results.readerMark = await run(`!document.querySelector('.m-sheet')`);
      // Pinch: the page grows about the fingers, up to 400%, and never below the width.
      const pinch = async (from, to) => {
        const at = await run(`(() => { const b = document.querySelector('.reader-stage').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 3]; })()`);
        const fingers = gap => [{ x: at[0] - gap / 2, y: at[1], id: 1 }, { x: at[0] + gap / 2, y: at[1], id: 2 }];
        await page.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(from) });
        for (let i = 1; i <= 5; i++) await page.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(from + (to - from) * i / 5) });
        await page.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await wait(400);
        return run(`document.querySelector('.reader-sheet').offsetWidth`);
      };
      page.debugger.attach();
      await page.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const fitted = await run(`document.querySelector('.reader-sheet').offsetWidth`), bigger = await pinch(80, 200), smaller = await pinch(260, 40);
      page.debugger.detach();
      results.readerPinch = Math.abs(bigger / fitted - 2.5) < 0.1 && smaller === fitted;
      if (!results.readerPinch) console.log('pinch:', fitted, bigger, smaller);
      await run(`document.querySelector('.m-detail .m-back').click(); 0`);
      await waitFor(`document.querySelector('.m-app').dataset.screen === 'library'`, 'back from the Reader to the library');
      results.readerBack = true;
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.includes('All Cards')).click(); 0`);
      // Books: added from Files, opened in the Reader with its own controls, a held passage becomes a card.
      try {
        const zipOf = files => {
          const { crc32 } = require('node:zlib'), locals = [], centrals = [];
          let offset = 0;
          for (const [name, text] of Object.entries(files)) {
            const data = Buffer.from(text), title = Buffer.from(name), local = Buffer.alloc(30), central = Buffer.alloc(46);
            local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc32(data) >>> 0, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(title.length, 26);
            central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc32(data) >>> 0, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(title.length, 28); central.writeUInt32LE(offset, 42);
            locals.push(local, title, data); centrals.push(central, title); offset += 30 + title.length + data.length;
          }
          const directory = Buffer.concat(centrals), end = Buffer.alloc(22), count = Object.keys(files).length;
          end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
          return Buffer.concat([...locals, directory, end]);
        };
        const xhtml = body => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;
        const book = zipOf({
          mimetype: 'application/epub+zip',
          'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
          'content.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Two Boxes</dc:title><dc:creator>Test Author</dc:creator><dc:date>2020</dc:date></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
          'nav.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">Before</a></li><li><a href="b%20c.xhtml">The Slip Box</a></li></ol></nav></body></html>',
          'a.xhtml': xhtml('<h1>Before</h1><p>First chapter.</p>'), 'b c.xhtml': xhtml('<h1>The Slip Box</h1><p>Luhmann kept two boxes for his notes.</p>'),
        });
        await waitFor(`Boolean(document.querySelector('.m-cards .m-back'))`, 'the list');
        await run(`document.querySelector('.m-cards .m-back').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the library');
        await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Books and PDFs')).click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sheet input[type=file]'))`, 'Add from Files');
        await shot('phone-books');
        await run(`(() => { const input = document.querySelector('.m-sheet input[type=file]'), data = new DataTransfer();
          data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(book.toString('base64'))}), c => c.charCodeAt(0))], 'Two Boxes.epub')); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
        await waitFor(`document.querySelector('form.reader-citation input')?.value === 'Author'`, 'the book, its citation filled in');
        await shot('phone-book-citation');
        await run(`document.querySelector('form.reader-citation').requestSubmit(); 0`);
        await waitFor(`Boolean(document.querySelector('.reader-touch-bar [aria-label="Contents"]')) && Boolean(document.querySelector('.book-frame'))`, 'the book');
        const frameWith = async words => { for (let i = 0; i < 80; i++) { const frame = page.mainFrame.framesInSubtree.find(item => item.url.startsWith('notebauer://book/'));
          if (frame && await frame.executeJavaScript(`Boolean(window.notebauer) && document.body.innerText.includes(${JSON.stringify(words)})`).catch(() => false)) return frame; await wait(100); } throw new Error(`No chapter with “${words}”`); };
        await frameWith('First chapter');
        await run(`document.querySelector('.reader-touch-bar [aria-label="Contents"]').click(); 0`);
        await run(`[...document.querySelectorAll('.m-sheet li button')].find(e => e.textContent === 'The Slip Box').click(); 0`);
        const frame = await frameWith('Luhmann');
        await wait(300);
        await frame.executeJavaScript(`(() => { const text = document.querySelector('p').firstChild, range = document.createRange(); range.setStart(text, 8); range.setEnd(text, 22); getSelection().removeAllRanges(); getSelection().addRange(range); })(); 0`);
        await waitFor(`[...document.querySelectorAll('.reader-highlight-docked button')].some(e => e.textContent === 'Card' && !e.disabled)`, 'the passage actions, with no mouse');
        await shot('phone-book');
        await run(`[...document.querySelectorAll('.reader-highlight-docked button')].find(e => e.textContent === 'Card').click(); 0`);
        const made = path.join(vault, 'Quick', 'kept two boxes.md');
        for (let i = 0; i < 80 && !existsSync(made); i++) await wait(100);
        results.phoneBook = existsSync(made) && /> kept two boxes\[\^1\]/.test(readFileSync(made, 'utf8')) && /Author, \*Two Boxes\*/.test(readFileSync(made, 'utf8')) && existsSync(path.join(vault, 'Attachments', 'Two Boxes.epub'));
        if (!results.phoneBook) console.log('book:', existsSync(made) && readFileSync(made, 'utf8'));
        await run(`document.querySelector('.reader-touch-bar [aria-label="Text Size and Font"]').click(); 0`);
        await wait(300); await shot('phone-book-text');
        await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        await run(`document.querySelector('.m-detail .m-back').click(); 0`);
        await waitFor(`document.querySelector('.m-app').dataset.screen === 'library'`, 'back to the library');
        rmSync(made); rmSync(path.join(vault, 'Attachments', 'Two Boxes.epub')); // later checks count what is there
        changedOutside('Quick/kept two boxes.md'); changedOutside('Attachments/Two Boxes.epub');
        await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.includes('All Cards')).click(); 0`);
      } catch (error) { console.log('book:', error.message, await run(`document.querySelector('.m-app').innerText.slice(0, 500)`)); results.phoneBook = false; }
      // The card just made opens where its thought goes, and the thought names it (its passage did until then).
      try {
        await waitFor(`Boolean(${row('Phone passage for the reader')})`, 'the passage card in the list');
        await run(`${row('Phone passage for the reader')}.click(); 0`);
        await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Phone passage') && document.activeElement?.className.includes('cm-content')`, 'the caret in the new card');
        await wait(200);
        await type('Readers mark what they mean to use.');
        await wait(200);
        await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`);
        const thought = () => readdirSync(path.join(vault, 'Quick')).map(name => readFileSync(path.join(vault, 'Quick', name), 'utf8')).find(text => text.includes('Readers mark what'));
        for (let i = 0; i < 60 && !/^# Readers mark/m.test(thought() ?? ''); i++) await wait(100);
        results.thoughtNames = /^# Readers mark what they mean to use/m.test(thought() ?? '') && /> Phone passage for the reader\.\[\^1\]\n\n(?:## .*\n\n)?Readers mark what they mean to use\.\n/.test(thought());
        if (!results.thoughtNames) console.log('thought:', JSON.stringify(thought()));
      } catch (error) { console.log('thought:', error.message, await run(`document.querySelector('.m-app').dataset.screen + document.querySelector('.m-app').innerText.slice(0, 600)`)); results.thoughtNames = false; }

      // iPad: one column on the left, the writing in the middle. ‹ Library swaps that column to the Library and back.
      const padLibrary = async () => { if (!(await run(`Boolean(document.querySelector('.m-sidebar'))`))) { await run(`document.querySelector('.m-cards .m-back').click(); 0`); await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the Library in the left column'); } };
      const middle = () => run(`(() => { const c = document.querySelector('.m-columns').children; const left = c[0].getBoundingClientRect(), writing = c[1].getBoundingClientRect(); return c.length === 2 && Math.round(left.width) === 300 && Math.round(writing.left) === 300; })()`);
      window.setContentSize(834, 1100);
      await waitFor(`document.querySelector('.m-app').classList.contains('m-regular')`, 'the iPad columns');
      await wait(300);
      results.padNarrow = await middle();
      await padLibrary();
      await shot('pad-narrow-library');
      window.setContentSize(1024, 768);
      await wait(300);
      results.padNarrow = results.padNarrow && await middle();
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Zettel')).click(); 0`);
      await waitFor(`JSON.stringify([...document.querySelectorAll('.m-row-title')].map(e => e.textContent)) === JSON.stringify(['Slip boxes', 'Memory palaces'])`, 'the Zettel folder list');
      results.padFolder = true;
      // A folder lists its PDFs after its cards (12 Dec: the iPad's Attachments folder looked empty); a tap opens the Reader.
      await padLibrary();
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Attachments')).click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-folder-pdfs button')].some(e => e.textContent.startsWith('Reading list'))`, 'the folder PDFs').catch(() => false);
      results.folderPdfs = await run(`[...document.querySelectorAll('.m-folder-pdfs button')].some(e => e.textContent.startsWith('Reading list'))`);
      if (results.folderPdfs) {
        await run(`[...document.querySelectorAll('.m-folder-pdfs button')].find(e => e.textContent.startsWith('Reading list')).click(); 0`);
        results.folderPdfs = await waitFor(`document.querySelector('.m-app').dataset.screen === 'reader'`, 'the Reader from the folder').then(() => true, () => false);
        await run(`document.querySelector('[aria-label="Close Reader"]')?.click(); 0`);
        await waitFor(`document.querySelector('.m-app').dataset.screen !== 'reader'`, 'the Reader closed');
      } else console.log('folder pdfs:', await run(`document.querySelector('.m-cards')?.innerText.slice(0, 300)`));
      await padLibrary();
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Zettel')).click(); 0`);
      await waitFor(`JSON.stringify([...document.querySelectorAll('.m-row-title')].map(e => e.textContent)) === JSON.stringify(['Slip boxes', 'Memory palaces'])`, 'the Zettel folder list again');
      await run(`${row('Slip boxes')}.click(); 0`);
      // The card preview is off until chosen (Bear-calm); More ▸ Show Card Preview turns it on and is remembered.
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Two boxes') && !document.querySelector('.m-preview')`, 'the card without its preview');
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Show Card Preview').click(); 0`);
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Two boxes') && Boolean(document.querySelector('.m-preview canvas'))`, 'the card with its preview beside it', 250);
      // Swift's CardDetailView puts the preview beside the card only when the card is wider than 760
      // points; with all three columns on a 1024-point iPad it goes below, as here.
      results.padPreview = await run(`(() => { const editor = document.querySelector('.m-editor').getBoundingClientRect(); const preview = document.querySelector('.m-preview').getBoundingClientRect();
        return document.querySelector('.m-card').getBoundingClientRect().width < 700 ? preview.top >= editor.bottom - 1 : preview.left >= editor.right - 1; })()`);
      await shot('pad-card');
      // Typing keeps the preview: it used to start over (blank, page 1) on every keystroke.
      await caretInTitle('.m-card');
      await run(`(() => { window.previewRestarted = false; const box = document.querySelector('.m-preview');
        window.previewWatch = new MutationObserver(() => { if (box.textContent.includes('Typesetting') || !box.querySelector('canvas')) window.previewRestarted = true; });
        window.previewWatch.observe(box, { subtree: true, childList: true, characterData: true }); return 0; })()`);
      await type('!');
      await wait(400);
      results.previewKept = await run(`(() => { window.previewWatch.disconnect(); return !window.previewRestarted && Boolean(document.querySelector('.m-preview canvas')); })()`);
      await run(`document.execCommand('delete'); 0`);
      await wait(1200);
      // Opening another card while the preview is showing typesets that card: the open preview used to typeset the
      // still-empty editor and stay blank until hidden and shown again (iPad Simulator, 12 Dec).
      await run(`${row('Memory palaces')}.click(); 0`);
      const inked = `(() => { const canvas = document.querySelector('.m-preview canvas'); if (!canvas || canvas.width < 50) return false;
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height); let ink = 0;
        for (let i = 0; i < data.length; i += 16) if (data[i + 3] > 0 && data[i] < 120) ink++; return ink > 5; })()`;
      results.previewOnOpen = await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Loci turn places') && ${inked}`, 'the preview of the card just opened', 250)
        .then(() => true, () => false);
      await run(`${row('Slip boxes')}.click(); 0`);
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Two boxes')`, 'Slip boxes again');
      // Long-press another card: Open Beside puts it next to this one.
      await run(`${row('Memory palaces')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 200 })); 0`);
      await waitFor(`[...document.querySelectorAll('.m-menu button')].some(e => e.textContent === 'Open Beside')`, 'Open Beside');
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Open Beside').click(); 0`);
      await waitFor(`document.querySelectorAll('.m-card').length === 2 && document.querySelector('.m-card-beside .cm-content')?.textContent.includes('Written on the phone')`, 'the card beside');
      await wait(400);
      results.besides = await run(`document.querySelector('.m-columns').classList.contains('m-card-only') && document.querySelector('.m-columns').firstElementChild.getBoundingClientRect().width === 0`);
      await shot('pad-beside');
      await run(`document.querySelector('.m-card-beside [aria-label="Close This Card"]').click(); 0`);
      await waitFor(`!document.querySelector('.m-columns').classList.contains('m-card-only')`, 'the columns again');
      // Continue: the next card at this level gets the next number (Swift's newZettel).
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Continue (next card)').click(); 0`);
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('continues this card')`, 'the continued card');
      await wait(300);
      await caretInTitle('.m-card');
      await type('Next box');
      let next = null;
      for (let i = 0; i < 50 && !next; i++) {
        next = readdirSync(path.join(vault, 'Zettel')).find(name => name.endsWith('.md') && readFileSync(path.join(vault, 'Zettel', name), 'utf8').includes('# Next box'));
        if (!next) await wait(100);
      }
      const nextText = next ? readFileSync(path.join(vault, 'Zettel', next), 'utf8') : '';
      results.continueCard = /\ncard_id: "4"\n/.test(nextText) && nextText.includes('Related: [[3 Slip boxes]] — continues this card.');
      if (!results.continueCard) console.log('continue:', next, JSON.stringify(nextText));
      // Split View or a turn of the device, straight after typing: the layout changes, the card stays open and its last words are kept.
      const nextFile = path.join(vault, 'Zettel', next ?? 'missing.md');
      const resized = async (width, height, layout, words) => {
        await run(`document.querySelector('.m-card .cm-content').focus(); 0`); await wait(150);
        for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: 'Down', modifiers: ['meta'] });
        await wait(150);
        await page.insertText(' ' + words);
        window.setContentSize(width, height);
        await waitFor(`document.querySelector('.${layout}') && document.querySelector('.m-card .cm-content')?.textContent.includes('${words}')`, 'the card after resizing to ' + width);
        for (let i = 0; i < 50 && !readFileSync(nextFile, 'utf8').includes(words); i++) await wait(100);
        return readFileSync(nextFile, 'utf8').includes(words);
      };
      const narrower = await resized(390, 844, 'm-compact', 'narrow words'), wider = await resized(1024, 768, 'm-regular', 'wide words');
      results.resizeKeeps = narrower && wider && readFileSync(nextFile, 'utf8').includes('narrow words');
      if (!results.resizeKeeps) console.log('resize:', narrower, wider, JSON.stringify(readFileSync(nextFile, 'utf8')));
      // Print Card through the shared print command.
      await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`);
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Print Card').click(); 0`);
      for (let i = 0; i < 80 && !existsSync(printFile); i++) await wait(100);
      results.printed = existsSync(printFile) && readFileSync(printFile).subarray(0, 5).toString() === '%PDF-';
      // iPad hardware keyboard: the native key commands (CapacitorView.swift) replay each shortcut as this keydown,
      // sent to the focused element. ⌃⌘S hides and shows the side columns; ⌘O (below) opens Go to Card.
      const nativeKey = (key, code, flags = {}) => run(`(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', code: '${code}', metaKey: true, shiftKey: ${Boolean(flags.shift)}, altKey: ${Boolean(flags.alt)}, ctrlKey: ${Boolean(flags.ctrl)}, bubbles: true, cancelable: true })); 0`);
      await nativeKey('s', 'KeyS', { ctrl: true });
      await waitFor(`document.querySelector('.m-columns').classList.contains('m-card-only')`, 'the sidebar hidden by ⌃⌘S');
      await nativeKey('s', 'KeyS', { ctrl: true });
      await waitFor(`!document.querySelector('.m-columns').classList.contains('m-card-only')`, 'the sidebar shown by ⌃⌘S');
      results.keyCommands = true;
      // Go to Card (⌘O).
      await nativeKey('o', 'KeyO');
      await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Find a card"]'))`, 'Quick Open');
      await run(`(() => { const input = document.querySelector('.m-sheet input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'eco'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.includes('Eco on reading cards'))`, 'the Quick Open result');
      await shot('pad-quick-open');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent.includes('Eco on reading cards')).click(); 0`);
      await waitFor(`document.querySelector('.m-card')?.getAttribute('aria-label') === 'Eco on reading cards'`, 'the card from Quick Open');
      results.quickOpen = true;
      // Reader on iPad (⌘⌥R): beside the open card; Expand Reader gives it the whole column.
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '®', code: 'KeyR', metaKey: true, altKey: true, bubbles: true })); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.startsWith('Reading list.pdf'))`, 'the PDF list on iPad');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent.startsWith('Reading list.pdf')).click(); 0`);
      await waitFor('[...document.querySelectorAll(".textLayer span")].some(e => e.textContent.includes("Phone passage"))', 'the PDF beside the card', 250);
      const besideCard = await run(`Boolean(document.querySelector('.m-detail > .m-card')) && Boolean(document.querySelector('.m-detail > .m-reader'))
        && document.querySelector('.m-card')?.getAttribute('aria-label') === 'Eco on reading cards' && document.querySelector('[aria-label="Highlights"] small')?.textContent >= '1'`);
      await shot('pad-reader-beside');
      await run(`document.querySelector('.reader [aria-label="Expand Reader"]').click(); 0`);
      await waitFor(`!document.querySelector('.m-detail > .m-card') && Boolean(document.querySelector('.reader.reader-expanded'))`, 'the expanded Reader');
      await shot('pad-reader');
      await run(`document.querySelector('.reader [aria-label="Close Reader"]').click(); 0`);
      await waitFor(`!document.querySelector('.m-reader') && document.querySelector('.m-card')?.getAttribute('aria-label') === 'Eco on reading cards'`, 'the card after the Reader closes');
      results.padReader = besideCard;
      // A CSS snippet and a community add-on in the vault, for the Settings check below.
      mkdirSync(path.join(vault, 'Notebauer', 'Snippets'), { recursive: true });
      writeFileSync(path.join(vault, 'Notebauer', 'Snippets', 'Pad snippet.css'), ':root { --pad-snippet: 9px; }');
      mkdirSync(path.join(vault, 'Notebauer', 'Add-ons', 'pad-addon'), { recursive: true });
      writeFileSync(path.join(vault, 'Notebauer', 'Add-ons', 'pad-addon', 'manifest.json'), JSON.stringify({ id: 'pad-addon', name: 'Pad Add-on', version: '1.0.0' }));
      writeFileSync(path.join(vault, 'Notebauer', 'Add-ons', 'pad-addon', 'main.js'),
        "notebauer.commands.add({ id: 'stamp', name: 'Write Pad Stamp', callback: async () => { await notebauer.vault.create('Pad stamp.md', '# Pad stamp\\n'); await notebauer.ui.notice('stamped'); } });");
      // Settings (Swift's PadSettings): the theme applies at once; card settings are stored as the desktop's.
      await run(`document.querySelector('.m-bar .m-icon[aria-label="Settings"]')?.click() ?? document.querySelector('.m-icon[aria-label="Show Sidebar"]')?.click(); 0`);
      await wait(300);
      await padLibrary();
      if (!(await run(`Boolean(document.querySelector('.m-sheet[aria-label="Settings"]'))`))) {
        await waitFor(`Boolean(document.querySelector('.m-icon[aria-label="Settings"]'))`, 'the Settings button');
        await run(`document.querySelector('.m-icon[aria-label="Settings"]').click(); 0`);
      }
      await waitFor(`Boolean(document.querySelector('.m-sheet select[aria-label="Theme"]'))`, 'Settings');
      const choose = (label, value) => run(`(() => { const select = document.querySelector('.m-sheet select[aria-label="${label}"]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '${value}'); select.dispatchEvent(new Event('change', { bubbles: true })); })(); 0`);
      await choose('Theme', 'notebauer-night');
      await choose('Orientation', 'portrait');
      await choose('Text size', '12');
      await run(`document.querySelector('.m-sheet input[aria-label="Dot grid"]').click(); 0`);
      await shot('pad-settings');
      const stored = JSON.parse(await run(`JSON.stringify({ appearance: document.documentElement.dataset.appearance, saved: localStorage.getItem('appearance'),
        orientation: localStorage.getItem('card-orientation'), size: localStorage.getItem('card-font-size'), layout: JSON.parse(localStorage.getItem('card-layout')) })`));
      results.settings = stored.appearance === 'notebauer-night' && stored.saved === 'notebauer-night' && stored.orientation === 'portrait' && stored.size === '12' && stored.layout?.dotGrid === true;
      if (!results.settings) console.log('settings:', stored);
      // CSS snippets and community add-ons, through the same core as the Mac.
      await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Use Pad snippet"]'))`, 'the snippet in Settings');
      await run(`document.querySelector('.m-sheet input[aria-label="Use Pad snippet"]').click(); 0`);
      await waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--pad-snippet').trim() === '9px'`, 'the snippet to apply').catch(() => {});
      const padSnippet = await run(`getComputedStyle(document.documentElement).getPropertyValue('--pad-snippet').trim() === '9px'`)
        && existsSync(path.join(vault, '.notebauer', 'appearance.json')) && JSON.parse(readFileSync(path.join(vault, '.notebauer', 'appearance.json'), 'utf8')).enabledCssSnippets?.join() === 'Pad snippet';
      await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Use Pad Add-on"]'))`, 'the add-on in Settings');
      // Add-ons are not bundled with the app (they live apart from it); ones installed on the Mac reach the iPad through the vault.
      const padLocked = await run(`document.querySelector('.m-sheet input[aria-label="Use Pad Add-on"]').disabled`);
      await run(`document.querySelector('.m-sheet input[aria-label="Turn on community add-ons"]').click(); 0`);
      await waitFor(`!document.querySelector('.m-sheet input[aria-label="Use Pad Add-on"]').disabled`, 'add-ons to be allowed');
      await run(`document.querySelector('.m-sheet input[aria-label="Use Pad Add-on"]').click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent === 'Write Pad Stamp')`, 'the add-on command');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent === 'Write Pad Stamp').click(); 0`);
      const padStampFile = path.join(vault, 'Pad stamp.md');
      for (let i = 0; i < 50 && !existsSync(padStampFile); i++) await wait(100);
      const padStamp = existsSync(padStampFile) && readFileSync(padStampFile, 'utf8') === '# Pad stamp\n';
      await run(`document.querySelector('.m-sheet input[aria-label="Use Pad snippet"]').click(); 0`);
      await run(`document.querySelector('.m-sheet input[aria-label="Turn on community add-ons"]').click(); 0`);
      results.extensions = padSnippet && padLocked && padStamp;
      if (!results.extensions) console.log('extensions:', { padSnippet, padLocked, padStamp });
      // Get Add-ons and Get Themes: the Library's files stand in here; the install, its checksum and the switch are the app's own.
      try {
        const { ipcMain } = require('electron');
        const sha = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
        const code = version => `notebauer.commands.add({ id: 'hello', name: 'Hello ${version}', callback: async () => {} });`;
        let version = '1.0.0', altered = false;
        ipcMain.removeHandler('universal:addon-download');
        ipcMain.handle('universal:addon-download', async (_event, id) => ({ value: id === null ? JSON.stringify({ format: 1, addons: [
          { manifest: { id: 'hello-pad', name: 'Hello Pad', version, apiVersion: 2, description: 'Says hello.' }, sha256: sha(code(version)) },
          { manifest: { id: 'zotero-highlights', name: 'Zotero Highlights', version: '1.0.0', apiVersion: 2, description: 'x' }, sha256: sha('x') }] }) : code(version) + (altered ? ' ' : '') }));
        const theme = { format: 1, id: 'pad-paper', name: 'Pad Paper', author: 'Test', version: '1.0.0', description: 'Cream', license: 'CC0-1.0', appearance: 'light',
          colors: { background: '#F6F2E6', gradientEnd: '#F7E0DE', text: '#302F1A', accent: '#837E31', onAccent: '#F6F2E6' } };
        const themeText = JSON.stringify(theme);
        ipcMain.removeHandler('universal:library');
        ipcMain.handle('universal:library', async (_event, file) => ({ value: file == null
          ? JSON.stringify({ format: 1, themes: [{ theme, file: 'themes/pad-paper.notebauer-theme', builtIn: false }], addons: [], decks: [] }) : themeText }));
        const sheet = `[...document.querySelectorAll('.m-sheet')].at(-1)`;
        const press = async label => { await waitFor(`[...${sheet}.querySelectorAll('button')].some(e => (e.getAttribute('aria-label') ?? e.textContent) === ${JSON.stringify(label)} && !e.disabled)`, label, 60);
          await run(`[...${sheet}.querySelectorAll('button')].find(e => (e.getAttribute('aria-label') ?? e.textContent) === ${JSON.stringify(label)}).click(); 0`); };
        const manifest = () => JSON.parse(readFileSync(path.join(vault, 'Notebauer', 'Add-ons', 'hello-pad', 'manifest.json'), 'utf8')).version;
        await press('Get Add-ons…');
        altered = true;
        await press('Install Hello Pad');
        await waitFor(`${sheet}.innerText.includes('does not match the catalog')`, 'an altered download refused', 60);
        const refused = !existsSync(path.join(vault, 'Notebauer', 'Add-ons', 'hello-pad'));
        altered = false;
        await press('Install Hello Pad');
        await waitFor(`${sheet}.innerText.includes("Installed Hello Pad. It's on.")`, 'the add-on installed', 60);
        const first = manifest();
        const macOnly = await run(`${sheet}.innerText.includes('Only on the Mac: Zotero Highlights')`);
        await shot('pad-addon-library');
        await press('Done');
        await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent === 'Hello 1.0.0')`, 'its command in Settings', 60);
        version = '1.1.0';
        await press('Get Add-ons…');
        await press('Update Hello Pad');
        await waitFor(`${sheet}.innerText.includes('Updated Hello Pad to 1.1.0.')`, 'the add-on updated', 60);
        await press('Done');
        await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent === 'Hello 1.1.0')`, 'the new command', 60);
        const second = manifest();
        await press('Get Themes…');
        await press('Get Pad Paper');
        await waitFor(`${sheet}.innerText.includes('In use')`, 'the theme in use', 60);
        const paper = await run(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`);
        await shot('pad-theme-library');
        await press('Remove Pad Paper');
        await press('Get Pad Paper'); // there to get again
        await waitFor(`${sheet}.innerText.includes('In use')`, 'the theme again', 60);
        await press('Remove Pad Paper');
        await waitFor(`localStorage.getItem('appearance') === 'system'`, 'the system theme', 60);
        await press('Done');
        await press('Remove Hello Pad'); await press('Move to Trash');
        for (let i = 0; i < 40 && existsSync(path.join(vault, 'Notebauer', 'Add-ons', 'hello-pad')); i++) await wait(100);
        const removed = !existsSync(path.join(vault, 'Notebauer', 'Add-ons', 'hello-pad'));
        await run(`{ const all = document.querySelector('.m-sheet input[aria-label="Turn on community add-ons"]'); if (all.checked) all.click(); } 0`);
        results.library = refused && first === '1.0.0' && second === '1.1.0' && macOnly && /837e31/i.test(paper) && removed;
        if (!results.library) console.log('library:', { refused, first, second, macOnly, paper, removed });
      } catch (error) { console.log('library:', error.message, await run(`[...document.querySelectorAll('.m-sheet')].map(e => e.innerText).join('\\n----\\n').slice(-1500)`)); results.library = false; }
      await choose('Theme', 'system');
      await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent === 'Done').click(); 0`);
      rmSync(padStampFile, { force: true });
      // Exposition (Swift's PadManuscriptList and PadExpositionEditor): the manuscripts, writing saved
      // as you go, a word count; a new manuscript is named from its first line when first saved.
      await run(`document.querySelector('.m-icon[aria-label="Show Sidebar"]')?.click(); 0`);
      await wait(300);
      await padLibrary();
      await waitFor(`[...document.querySelectorAll('.m-sidebar button')].some(e => e.textContent.includes('Exposition'))`, 'Exposition in the sidebar');
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.includes('Exposition')).click(); 0`);
      await waitFor(`JSON.stringify([...document.querySelectorAll('.m-cards .expo-name')].map(e => e.textContent)) === '["Draft"]'`, 'the exposition list');
      await run(`[...document.querySelectorAll('.m-cards .expo-row')].find(e => e.textContent.startsWith('Draft')).click(); 0`);
      await waitFor(`document.querySelector('.m-manuscript .cm-content')?.textContent.includes('Draft')`, 'the exposition');
      await run(`(() => { const content = document.querySelector('.m-manuscript .cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); })()`);
      await type(' and a few more words');
      const draftFile = path.join(vault, 'Manuscripts', 'Draft.md');
      for (let i = 0; i < 40 && !readFileSync(draftFile, 'utf8').includes('a few more words'); i++) await wait(100);
      await waitFor(`document.querySelector('.m-manuscript-footer')?.textContent.includes('6 words') && document.querySelector('.m-manuscript-footer').textContent.includes('Saved')`, 'the word count and Saved', 30).catch(async () => console.log('footer:', await run(`document.querySelector('.m-manuscript-footer')?.textContent`), JSON.stringify(readFileSync(draftFile, 'utf8'))));
      // Swift counts whitespace-separated words, the '#' included.
      const expositionSaved = readFileSync(draftFile, 'utf8') === '# Draft\n and a few more words';
      if (!expositionSaved) console.log('exposition:', JSON.stringify(readFileSync(draftFile, 'utf8')));
      await shot('pad-exposition');
      const writingPast = await past(draftFile, '.m-manuscript');
      results.historyExposition = !writingPast.back.includes('a few more words') && writingPast.back.startsWith('# Draft') && writingPast.again === writingPast.had;
      if (!results.historyExposition) console.log('history:', JSON.stringify(writingPast));
      // Writing comfort: room below the last line and the caret kept a quarter of the view off the bottom edge.
      results.writingRoom = await run(`(() => { const c = document.querySelector('.m-manuscript .cm-content'); const s = document.querySelector('.m-manuscript .cm-scroller');
        return parseFloat(getComputedStyle(c).paddingBottom) > innerHeight * 0.3 && parseFloat(getComputedStyle(s).fontSize) >= 17; })()`);
      // iPad Research pane (as on the Mac): add a card to the section (a reference in .kaster-boards.json; the card
      // file stays put), read its passage and insert it at the caret.
      try {
        await waitFor(`Boolean(document.querySelector('.m-research [aria-label="Add Cards to Draft"]'))`, 'the Research pane');
        await run(`document.querySelector('.m-research [aria-label="Add Cards to Draft"]').click(); 0`);
        await waitFor(`[...document.querySelectorAll('.m-research-add li button')].some(b => b.textContent.startsWith('Memory palaces'))`, 'the card picker');
        await run(`[...document.querySelectorAll('.m-research-add li button')].find(b => b.textContent.startsWith('Memory palaces')).click(); 0`);
        await waitFor(`[...document.querySelectorAll('.m-research-title')].some(b => b.textContent === 'Memory palaces')`, 'the card in the section');
        const boardsFile = readFileSync(path.join(vault, '.kaster-boards.json'), 'utf8');
        const pinned = JSON.parse(boardsFile).some(board => board.manuscript === 'Manuscripts/Draft.md' && board.pins.some(pin => /Memory palaces/.test(pin.path)));
        await run(`(() => { const c = document.querySelector('.m-manuscript .cm-content'); c.focus(); const r = document.createRange(); r.selectNodeContents(c); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
        await run(`[...document.querySelectorAll('.m-research-title')].find(b => b.textContent === 'Memory palaces').click(); 0`);
        await waitFor(`document.querySelector('.m-research-passage')?.textContent.includes('Loci turn places')`, 'the passage');
        await run(`[...document.querySelectorAll('.m-research-actions button')].find(b => b.textContent === 'Insert').click(); 0`);
        await waitFor(`document.querySelector('.m-manuscript .cm-content').textContent.includes('Loci turn places')`, 'the inserted passage');
        const stayed = existsSync(path.join(vault, 'Zettel', '21 Memory palaces.md'));
        // What is in the writing is marked, can be found there, and can be put out of the way.
        await waitFor(`document.querySelector('.m-research-card[data-used] .m-research-title')?.getAttribute('aria-label') === 'Memory palaces, in the writing'`, 'the used card marked');
        await shot('pad-research-used');
        await run(`[...document.querySelectorAll('.m-research-actions button')].find(b => b.textContent === 'Show in Writing').click(); 0`);
        await waitFor(`((getSelection().anchorNode?.nodeType === 3 ? getSelection().anchorNode.parentElement : getSelection().anchorNode)?.closest('.cm-line')?.textContent ?? '').includes('Loci turn places')`, 'the passage shown in the writing', 50).catch(() => {});
        const shownThere = await run(`(getSelection().anchorNode?.nodeType === 3 ? getSelection().anchorNode.parentElement : getSelection().anchorNode)?.closest('.cm-line')?.textContent ?? ''`);
        await run(`document.querySelector('.m-research-bar button').click(); 0`);
        await waitFor(`!document.querySelector('.m-research-card') && document.querySelector('.m-research-bar button').textContent === 'Show Used (1)'`, 'the used card hidden');
        await run(`document.querySelector('.m-research-bar button').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-research-card'))`, 'the used card back');
        results.padResearchUsed = shownThere.includes('Loci turn places');
        if (!results.padResearchUsed) console.log('used:', shownThere);
        results.padResearch = pinned && stayed;
        if (!results.padResearch) console.log('pad research:', { pinned, stayed });
        await run(`document.execCommand('undo'); 0`);
      } catch (error) { console.log('pad research:', error.message); results.padResearch = false; }
      // A book or PDF opens beside what is being written; closing it gives the list back.
      try {
        await run(`[...document.querySelectorAll('.m-back')].find(e => e.textContent.includes('Library')).click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the library');
        await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.endsWith('Books and PDFs')).click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sheet .m-two-line'))`, 'the books');
        await run(`document.querySelector('.m-sheet .m-two-line').click(); 0`);
        await waitFor(`document.querySelector('.m-reader')?.getBoundingClientRect().width > 350 && document.querySelector('.m-manuscript')?.getBoundingClientRect().width > 350`, 'the reader beside the writing');
        await wait(500); await shot('pad-read-and-write');
        await run(`document.querySelector('.m-reader [aria-label="Close Reader"]').click(); 0`);
        await waitFor(`!document.querySelector('.m-reader') && Boolean(document.querySelector('.m-manuscript'))`, 'the writing alone');
        results.padReadAndWrite = true;
      } catch (error) { console.log('read and write:', error.message, await run(`document.querySelector('.m-app').innerText.slice(0, 400)`)); results.padReadAndWrite = false; }
      if (!results.writingRoom) console.log('writing room:', await run(`(() => { const c = document.querySelector('.m-manuscript .cm-content'); const s = document.querySelector('.m-manuscript .cm-scroller'); return [getComputedStyle(c).paddingBottom, innerHeight, getComputedStyle(s).fontSize]; })()`));
      await run(`document.querySelector('.m-cards [aria-label="New Document"]').click(); 0`);
      await waitFor(`document.querySelector('.m-manuscript .m-bar h1')?.textContent === 'New Document'`, 'the new document');
      await wait(200);
      await run(`(() => { const content = document.querySelector('.m-manuscript .cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); })()`);
      await type('Second chapter');
      const second = path.join(vault, 'Manuscripts', 'Second chapter.md');
      for (let i = 0; i < 40 && !existsSync(second); i++) await wait(100);
      await waitFor(`JSON.stringify([...document.querySelectorAll('.m-cards .expo-name')].map(e => e.textContent)) === '["Draft","Second chapter"]'`, 'the new exposition in the list', 40).catch(() => {});
      results.exposition = expositionSaved && existsSync(second) && readFileSync(second, 'utf8') === '# Second chapter'
        && !/kaster_filename/.test(readFileSync(draftFile, 'utf8'))
        && await run(`document.querySelector('.m-manuscript .m-bar h1')?.textContent === 'Second chapter' && [...document.querySelectorAll('.m-cards .expo-name')].length === 2`);
      if (!results.exposition) console.log('exposition:', readdirSync(path.join(vault, 'Manuscripts')), existsSync(second) && JSON.stringify(readFileSync(second, 'utf8')));
      // Long-press a manuscript ▸ Move to Trash: the file goes, its row goes, and the editor it was open in closes.
      await run(`(() => { const target = [...document.querySelectorAll('.expo-row')].find(e => e.textContent.startsWith('Second chapter')); const box = target.getBoundingClientRect();
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 11, isPrimary: true, clientX: box.left + 40, clientY: box.top + 15 })); window.heldRow = target; })()`);
      await waitFor(`Boolean(document.querySelector('.m-menu'))`, 'the exposition menu', 30);
      await run(`window.heldRow.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 11 })); 0`);
      await wait(500);
      await run(`[...document.querySelectorAll('.m-menu button')].find(b => b.textContent === 'Move to Trash').click(); 0`);
      for (let i = 0; i < 40 && existsSync(second); i++) await wait(100);
      results.manuscriptTrash = !existsSync(second) && existsSync(draftFile)
        && await waitFor(`JSON.stringify([...document.querySelectorAll('.m-cards .expo-name')].map(e => e.textContent)) === '["Draft"]' && !document.querySelector('.m-manuscript .m-bar h1')`, 'the exposition gone', 30).catch(() => false);
      if (!results.manuscriptTrash) console.log('exposition trash:', existsSync(second), await run(`JSON.stringify({ status: document.querySelector('.m-status')?.textContent ?? null, rows: [...document.querySelectorAll('.m-cards .expo-name')].map(e => e.textContent), bar: document.querySelector('.m-manuscript .m-bar h1')?.textContent ?? null })`));
      // New Manuscript asks for its name, opens its first chapter, and the chapter steps lead between chapters.
      const setInput = (selector, value) => run(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
      const caretEnd = () => run(`(() => { const c = document.querySelector('.m-manuscript .cm-content'); c.focus(); const r = document.createRange(); r.selectNodeContents(c); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })(); 0`);
      await run(`document.querySelector('.m-cards [aria-label="New Manuscript"]').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-name input'))`, 'the name sheet');
      await setInput('.m-name input', 'Thesis');
      await wait(100);
      await run(`document.querySelector('.m-name').requestSubmit(); 0`);
      await waitFor(`document.querySelector('.m-manuscript .m-bar h1')?.textContent === 'New Chapter'`, 'the first chapter');
      for (const chapter of ['Opening', 'Middle']) {
        await wait(300);
        await caretEnd();
        await type(chapter);
        const file = path.join(vault, 'Manuscripts', 'Thesis', `${chapter}.md`);
        for (let i = 0; i < 60 && !existsSync(file); i++) await wait(100);
        await wait(600);
        if (chapter === 'Opening') await run(`[...document.querySelectorAll('.expo-add button')].find(e => e.textContent.includes('New Chapter')).click(); 0`);
      }
      results.chapters = existsSync(path.join(vault, 'Manuscripts', 'Thesis', 'Opening.md')) && existsSync(path.join(vault, 'Manuscripts', 'Thesis', 'Middle.md'))
        && await waitFor(`document.querySelector('.m-chapters')?.textContent.includes('2 of 2')`, 'the chapter steps', 40).catch(() => false);
      await shot('pad-manuscript');
      if (results.chapters) {
        await run(`document.querySelector('.m-chapters [aria-label="Previous Chapter"]').click(); 0`);
        results.chapters = await waitFor(`document.querySelector('.m-manuscript .m-bar h1')?.textContent === 'Opening'`, 'the previous chapter', 40).catch(() => false);
      } else console.log('chapters:', readdirSync(path.join(vault, 'Manuscripts')), await run(`document.querySelector('.m-app').innerText.slice(0, 900)`));
      // Word goals are kept in the document, as the Mac keeps them; emptied, they leave no trace.
      try {
        const openingFile = path.join(vault, 'Manuscripts', 'Thesis', 'Opening.md');
        const goals = async (whole, section) => {
          await run(`document.querySelector('.m-word-count').click(); 0`);
          await waitFor(`document.querySelectorAll('.m-goal').length === 3`, 'the goals sheet');
          await setInput('.m-goal[aria-label^="This chapter"]', whole);
          await setInput('.m-goal[aria-label^="Opening"]', section);
          await wait(100);
          if (whole) await shot('pad-word-goals');
          await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        };
        const kept = readFileSync(openingFile, 'utf8');
        await waitFor(`document.querySelector('.m-word-count')?.textContent.startsWith('1 word')`, 'the word count');
        await goals('800', '300');
        await waitFor(`document.querySelector('.m-word-count').textContent.startsWith('1 / 800 words')`, 'the goal below the writing');
        for (let i = 0; i < 30 && !readFileSync(openingFile, 'utf8').includes('section_goals'); i++) await wait(100);
        const set = readFileSync(openingFile, 'utf8');
        await goals('', '');
        for (let i = 0; i < 30 && readFileSync(openingFile, 'utf8') !== kept; i++) await wait(100);
        const cleared = readFileSync(openingFile, 'utf8');
        results.wordGoals = set.includes('word_goal: 800\n') && set.includes('section_goals: {"Opening":300}') && cleared === kept;
        if (!results.wordGoals) console.log('word goals:', JSON.stringify({ kept, set, cleared }));
      } catch (error) { console.log('word goals:', error.message); results.wordGoals = false; }
      // Colours, from a row's menu: the open chapter's goes in its file and its words stay; a manuscript's follows a rename.
      try {
        const openingFile = path.join(vault, 'Manuscripts', 'Thesis', 'Opening.md'), before = readFileSync(openingFile, 'utf8');
        const row = name => `[...document.querySelectorAll('.m-cards .expo-row')].find(e => e.querySelector('.expo-name').textContent === '${name}')`;
        const choose = async (name, ...labels) => {
          await run(`(() => { const box = ${row(name)}.getBoundingClientRect(); ${row(name)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.top + 15 })); })(); 0`);
          for (const label of labels) {
            const item = `[...document.querySelectorAll('.m-menu button')].find(b => b.textContent.startsWith('${label}'))`;
            await waitFor(`Boolean(${item})`, label, 30);
            if (label === 'Orange') await shot('pad-colours');
            await run(`${item}.click(); 0`);
          }
        };
        await choose('Opening', 'Colour', 'Green');
        await waitFor(`${row('Opening')}?.dataset.color === 'green'`, 'the coloured chapter', 40);
        const coloured = readFileSync(openingFile, 'utf8');
        await waitFor(`document.querySelector('.m-manuscript .m-bar h1')?.textContent === 'Opening' && document.querySelector('.m-manuscript .cm-content')?.textContent.includes('Opening')`, 'the chapter still open', 40);
        await choose('Thesis', 'Colour', 'Orange');
        await waitFor(`${row('Thesis')}?.dataset.color === 'orange'`, 'the coloured manuscript', 40);
        for (const [from, to] of [['Thesis', 'Thesis two'], ['Thesis two', 'Thesis']]) {
          await choose(from, 'Rename');
          await waitFor(`Boolean(document.querySelector('.m-name input'))`, 'the rename sheet');
          await setInput('.m-name input', to);
          await wait(100);
          await run(`document.querySelector('.m-name').requestSubmit(); 0`);
          await waitFor(`${row(to)}?.dataset.color === 'orange'`, `the colour on ${to}`, 50);
          await wait(300);
        }
        await shot('pad-coloured');
        await choose('Opening', 'Colour', 'No Colour');
        for (let i = 0; i < 30 && readFileSync(openingFile, 'utf8').includes('color:'); i++) await wait(100);
        const cleared = readFileSync(openingFile, 'utf8');
        results.expositionColours = coloured.includes('color: green') && coloured.endsWith(before.slice(-7)) && !cleared.includes('color:') && cleared.endsWith(before.slice(-7));
        if (!results.expositionColours) console.log('colours:', JSON.stringify({ before, coloured, cleared }));
      } catch (error) { console.log('colours:', error.message); results.expositionColours = false; }
      // Compile Manuscript: the opening page, then the chapters in their order; one left out stays out; printing takes the same pages.
      try {
        const { dialog } = require('electron'), bookFile = path.join(profile, 'Thesis.pdf');
        const asked = [], ask = dialog.showSaveDialog;
        dialog.showSaveDialog = async (...args) => { asked.push(args.at(-1).defaultPath); return { canceled: false, filePath: bookFile }; };
        const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const pagesOf = async file => {
          const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise, texts = [];
          for (let n = 1; n <= pdf.numPages; n++) texts.push((await (await pdf.getPage(n)).getTextContent()).items.map(item => item.str).join('').trim());
          return texts;
        };
        await run(`document.querySelector('.m-manuscript [aria-label="More"]').click(); 0`);
        await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Compile Manuscript…').click(); 0`);
        await waitFor(`document.querySelectorAll('.m-sheet input[role=switch]').length === 2`, 'the chapters to compile');
        await run(`(() => { const box = document.querySelector('.m-compile-ends textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'For the reader'); box.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
        await wait(100);
        await shot('pad-compile');
        const make = async (label, file) => {
          rmSync(file, { force: true });
          await run(`[...document.querySelectorAll('.m-compile-ends button')].find(e => e.textContent === ${JSON.stringify(label)}).click(); 0`);
          for (let i = 0; i < 200 && !existsSync(file); i++) await wait(100);
          await waitFor(`[...document.querySelectorAll('.m-compile-ends button')].every(e => !e.disabled)`, 'the PDF made');
          return pagesOf(file);
        };
        const whole = await make('Save PDF…', bookFile);
        await run(`document.querySelectorAll('.m-sheet input[role=switch]')[1].click(); 0`);
        await wait(100);
        const part = await make('Print…', printFile);
        dialog.showSaveDialog = ask;
        await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        const at = (pages, word) => pages.findIndex(text => text.includes(word));
        results.compile = at(whole, 'For the reader') === 0 && at(whole, 'Opening') > 0 && at(whole, 'Middle') > at(whole, 'Opening')
          && at(part, 'Opening') > 0 && at(part, 'Middle') < 0 && /Thesis/.test(asked[0]);
        if (!results.compile) console.log('compile:', JSON.stringify({ whole, part, asked }));
      } catch (error) { console.log('compile:', error.message); results.compile = false; }
      // The Workshops' tools: cite a source with @, name a section, and the Research Desk sees both.
      try {
        const openingFile = path.join(vault, 'Manuscripts', 'Thesis', 'Opening.md');
        const text = () => readFileSync(openingFile, 'utf8');
        mkdirSync(path.join(vault, 'Bibliography'), { recursive: true });
        writeFileSync(path.join(vault, 'Bibliography', 'Augustine Confessions.md'), '---\nkind: bibliography\n---\n# Augustine Confessions\n\nSource: Augustine, *Confessions*.\n');
        // The device's bridge says what changed; this test window has no watcher to.
        const changed = async paths => { for (let token = 1; token < 6; token++) page.send('universal:changed', { token, paths, full: false }); await wait(800); };
        await changed(['Bibliography/Augustine Confessions.md']);
        const menu = async label => {
          await run(`document.querySelector('.m-manuscript [aria-label="More"]').click(); 0`);
          await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === ${JSON.stringify(label)}).click(); 0`);
        };
        await menu('Cite Source…');
        await waitFor(`document.querySelector('.m-sheet')?.innerText.includes('Augustine')`, 'the source listed', 50);
        await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        await wait(300);
        await caretEnd();
        for (const key of ' memory @Aug') { await type(key); await wait(30); } // as fingers do it
        await waitFor(`[...document.querySelectorAll('.cm-tooltip-autocomplete li')].some(e => e.textContent.includes('Augustine'))`, 'the source offered');
        await run(`(() => { const li = [...document.querySelectorAll('.cm-tooltip-autocomplete li')].find(e => e.textContent.includes('Augustine')); li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); li.click(); })(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-name input[aria-label="Page or range"]'))`, 'the page asked for');
        await setInput('.m-name input', '12');
        await wait(100);
        await run(`document.querySelector('.m-name').requestSubmit(); 0`);
        for (let i = 0; i < 40 && !text().includes('[^cite-1]:'); i++) await wait(100);
        const cited = text();
        await wait(300);
        await menu('Cross-reference…');
        await waitFor(`document.querySelectorAll('.m-desk button').length === 1`, 'the things to refer to');
        await run(`document.querySelector('.m-desk button').click(); 0`);
        for (let i = 0; i < 40 && !text().includes('<!--nb-ref:'); i++) await wait(100);
        const referred = text();
        await wait(300);
        await menu('Research Desk');
        await waitFor(`document.querySelectorAll('.m-desk li').length === 2`, 'the chapters on the desk');
        await shot('pad-desk');
        const chapters = await run(`document.querySelector('.m-desk').innerText`);
        await run(`[...document.querySelectorAll('.m-tabs button')].at(-1).click(); 0`);
        await waitFor(`document.querySelector('.m-desk')?.innerText.includes('Confessions')`, 'the source on the desk');
        const source = await run(`document.querySelector('.m-desk').innerText`);
        await shot('pad-desk-sources');
        await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        results.workshops = /memory \[\^cite-1\]/.test(cited) && !cited.includes('@') && /\[\^cite-1\]: .*Confessions.*12/.test(cited)
          && /Chapter 1<!--nb-ref:([\w-]+)-->/.test(referred) && /# Opening.*<!--nb-target:/.test(referred)
          && chapters.includes('Opening') && chapters.includes('Middle') && /cited once/.test(source) && /p\. 12/.test(source);
        rmSync(path.join(vault, 'Bibliography', 'Augustine Confessions.md')); // a later check starts without one
        await changed(['Bibliography/Augustine Confessions.md']);
        if (!results.workshops) console.log('workshops:', JSON.stringify({ cited, referred, chapters, source }));
      } catch (error) { console.log('workshops:', error.message, await run(`JSON.stringify({ focus: document.hasFocus(), active: document.activeElement?.className, tips: [...document.querySelectorAll('.cm-tooltip')].map(e => e.outerHTML.slice(0, 300)) })`)); results.workshops = false; }
      // Quote a Card, from the bar over the keyboard: a slip is forgiven, the passage goes in with its footnote, Cite puts the footnote alone.
      // Then the bibliography, made once and kept current; and on iPhone, Research as a sheet.
      try {
        const openingFile = path.join(vault, 'Manuscripts', 'Thesis', 'Opening.md');
        const text = () => readFileSync(openingFile, 'utf8');
        const card = path.join(vault, 'Research', 'Yates on places.md'), other = path.join(vault, 'Research', 'Carruthers on craft.md');
        writeFileSync(card, '---\nkind: research\n---\n# Yates on places\n\n> The orator walks through his building and finds each image where he left it.[^1]\n\n[^1]: Yates, *The Art of Memory*, 18.\n');
        writeFileSync(other, '---\nkind: research\n---\n# Carruthers on craft\n\n> Memory was a craft of making new thoughts, not of storing old ones.[^1]\n\n[^1]: Carruthers, *The Book of Memory*, 5.\n');
        const paths = ['Research/Yates on places.md', 'Research/Carruthers on craft.md'];
        const changed = async () => { for (const name of paths) changedOutside(name); await wait(800); };
        await changed();
        const until = async done => { for (let i = 0; i < 60 && !done(text()); i++) await wait(100); return text(); };
        const caretAtMemory = () => run(`(() => { const line = [...document.querySelectorAll('.m-manuscript .cm-line')].find(l => l.textContent.includes(' memory')); line.closest('.cm-content').focus();
          const r = document.createRange(); r.selectNodeContents(line); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })(); 0`);
        const sheetFor = async query => {
          await caretAtMemory();
          await waitFor(`Boolean(document.querySelector('.m-keybar [aria-label="Quote a Card"]'))`, 'Quote a Card over the keyboard');
          await run(`document.querySelector('.m-keybar [aria-label="Quote a Card"]').click(); 0`);
          await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Quote a Card"]'))`, 'the Quote a Card sheet');
          await setInput('.m-sheet input[aria-label="Quote a Card"]', query);
        };
        await sheetFor('orator bulding');
        await waitFor(`document.querySelectorAll('.m-quote-card').length === 1 && document.querySelector('.m-quote-card').textContent.includes('Yates on places')`, 'the card found in spite of the slip');
        await shot('pad-quote');
        const hit = await run(`[...document.querySelectorAll('.m-quote-card mark')].map(e => e.textContent).join()`);
        await run(`document.querySelector('.m-quote-card').click(); 0`);
        const quoted = await until(t => /\]: Yates/.test(t));
        await wait(300);
        const more = async label => { await run(`document.querySelector('.m-manuscript [aria-label="More"]').click(); 0`); await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === ${JSON.stringify(label)}).click(); 0`); };
        await more('Update Bibliography');
        const listed = await until(t => t.includes('# Bibliography'));
        await sheetFor('storing craft');
        await waitFor(`document.querySelector('.m-quote-card')?.textContent.includes('Carruthers')`, 'the second card');
        await run(`document.querySelector('[aria-label="Cite Carruthers on craft"]').click(); 0`);
        const kept = await until(t => /Carruthers, \*The Book of Memory\*\.\n/.test(t));
        const block = t => /<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/.exec(t)?.[0] ?? '';
        results.quoteCard = hit === 'building,orator' || /orator/.test(hit) && /building/.test(hit);
        results.quoteCard = results.quoteCard && /> The orator walks through his building[^\n]*\[\^\d+\]/.test(quoted) && !/craft of making/.test(kept) && /Carruthers, \*The Book of Memory\*, 5\./.test(kept);
        results.bibliography = /Yates, \*The Art of Memory\*\./.test(block(listed)) && /Carruthers/.test(block(kept)) && block(kept).indexOf('Carruthers') < block(kept).indexOf('Yates');
        window.setContentSize(390, 844);
        await waitFor(`document.querySelector('.m-app').classList.contains('m-compact') && Boolean(document.querySelector('.m-manuscript [aria-label="More"]'))`, 'the chapter on iPhone');
        await wait(400);
        await more('Research');
        await waitFor(`Boolean(document.querySelector('.m-sheet .m-research [aria-label^="Add Cards to"]'))`, 'Research on iPhone');
        await run(`document.querySelector('.m-sheet .m-research [aria-label^="Add Cards to"]').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sheet .m-research-add input'))`, 'the card picker on iPhone');
        await setInput('.m-sheet .m-research-add input', 'orator');
        await waitFor(`document.querySelectorAll('.m-sheet .m-research-add li').length === 1`, 'the card found by its words');
        await run(`document.querySelector('.m-sheet .m-research-add li button').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sheet .m-research-card[data-used]'))`, 'the card added, and marked as used');
        await run(`document.querySelector('.m-sheet .m-research-title').click(); 0`);
        await shot('phone-research');
        results.phoneResearch = await run(`!document.querySelector('.m-sheet .m-research').innerText.includes('Bibliography')`);
        await run(`[...document.querySelectorAll('.m-sheet-bar button')].at(-1).click(); 0`);
        window.setContentSize(1024, 768);
        await waitFor(`!document.querySelector('.m-app').classList.contains('m-compact') && Boolean(document.querySelector('.m-manuscript'))`, 'back to iPad');
        rmSync(card); rmSync(other);
        await changed();
        if (!results.quoteCard || !results.bibliography) console.log('quote:', JSON.stringify({ hit, quoted, listed, kept }));
      } catch (error) { console.log('quote:', error.message, await run(`document.querySelector('.m-sheet, .m-menu')?.innerText ?? ''`)); results.quoteCard = false; }

      // Words chosen in a card become a flashcard, linked to it; the card itself is not changed. Then it is studied.
      window.setContentSize(390, 844);
      await waitFor(`document.querySelector('.m-app').classList.contains('m-compact')`, 'the phone again');
      for (let i = 0; i < 4 && !(await run(`document.querySelector('.m-app').dataset.screen === 'library'`)); i++) { await run(`document.querySelector('.m-back')?.click(); 0`); await wait(400); }
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.includes('All Cards')).click(); 0`);
      await waitFor(`Boolean(${row('Eco on reading cards')})`, 'the list');
      const ecoFile = path.join(vault, 'Research', 'Eco on reading cards.md'), ecoBefore = readFileSync(ecoFile, 'utf8');
      await run(`${row('Eco on reading cards')}.click(); 0`);
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Read slowly')`, 'Eco');
      // Through the editor itself: in this hidden window it takes back a selection made on the page.
      await run(`(() => { const c = document.querySelector('.m-card .cm-content'); c.focus(); let tile = c.cmTile ?? c.cmView; const view = (tile.root ?? tile).view ?? tile.view; const at = view.state.doc.toString().indexOf('> Read slowly.'); view.dispatch({ selection: { anchor: at + 2, head: at + 14 } }); })(); 0`);
      // The small menu over chosen words: with a trackpad or mouse yes, with a finger no (iOS has its own).
      // As a hand does it: press first, then the words are chosen. The menu must be on the screen, near them.
      const smallMenu = async (kind, picture) => {
        await run(`(() => { const c = document.querySelector('.m-card .cm-content'); let tile = c.cmTile ?? c.cmView; const view = (tile.root ?? tile).view ?? tile.view; const chosen = view.state.selection.main;
          view.dispatch({ selection: { anchor: chosen.from } });
          c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: '${kind}' }));
          view.dispatch({ selection: { anchor: chosen.from, head: chosen.to } }); })(); 0`);
        await wait(400);
        if (picture) await shot(picture);
        return run(`(() => { const menu = document.querySelector('.nb-format-tooltip'); if (!menu) return 'none'; const box = menu.getBoundingClientRect(); const style = getComputedStyle(menu);
          return style.display === 'none' ? 'hidden' : JSON.stringify([Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height), style.visibility, menu.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)), innerWidth]); })()`);
      };
      // The test's window is in the background; the menu shows only in the editor being written in.
      window.webContents.debugger.attach();
      await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
      const byCursor = await smallMenu('mouse', 'cursor-menu');
      // At the very top of the card there is no room above: the menu goes below, whole, inside the card's frame.
      const whole = `(() => { const menu = document.querySelector('.nb-format-tooltip')?.getBoundingClientRect(), frame = document.querySelector('.m-card .m-editor').getBoundingClientRect(), bar = document.querySelector('.m-keybar')?.getBoundingClientRect();
        const foot = Math.min(frame.bottom, bar?.top ?? innerHeight); return JSON.stringify([Boolean(menu) && menu.width > 80 && menu.top >= frame.top && menu.bottom <= foot && menu.left >= frame.left && menu.right <= frame.right, menu && [menu.left, menu.top, menu.right, menu.bottom], [frame.left, frame.top, frame.right, foot]]); })()`;
      const chooseWords = (from, to) => run(`(() => { const c = document.querySelector('.m-card .cm-content'); let tile = c.cmTile ?? c.cmView; const view = (tile.root ?? tile).view ?? tile.view; const text = view.state.doc.toString(); const before = [view.state.selection.main.from, view.state.selection.main.to]; view.dispatch({ selection: { anchor: ${from}, head: ${to} } }); return JSON.stringify(before); })()`);
      const [beforeFrom, beforeTo] = JSON.parse(await chooseWords(`text.indexOf('Eco on')`, `text.indexOf('Eco on') + 3`));
      await wait(400); await shot('cursor-menu-top');
      const atTop = JSON.parse(await run(whole));
      await chooseWords(`text.indexOf(' cards') + 1`, `text.indexOf(' cards') + 6`);
      await wait(400); await shot('cursor-menu-edge');
      const atEdge = JSON.parse(await run(whole));
      await chooseWords(beforeFrom, beforeTo); await wait(200);
      results.menuInside = atTop[0] && atEdge[0];
      if (!results.menuInside) console.log('menu inside the card:', JSON.stringify({ atTop, atEdge }));
      const byFinger = await smallMenu('touch');
      window.webContents.debugger.detach();
      const [left, , width, , visibility, onTop, room] = byCursor.startsWith('[') ? JSON.parse(byCursor) : [];
      results.cursorMenu = width > 80 && left >= 0 && left + width <= room && visibility === 'visible' && onTop === true && byFinger === 'hidden';
      if (!results.cursorMenu) console.log('cursor menu:', byCursor, byFinger, await run(`[...document.querySelectorAll('.cm-tooltip')].map(e => e.outerHTML.slice(0, 300)).join()`));
      await waitFor(`Boolean(document.querySelector('.m-key[aria-label="Flashcard"]'))`, 'Flashcard on the keyboard bar', 40).catch(async error => { console.log(await run(`JSON.stringify([getSelection().toString(), getSelection().isCollapsed, document.activeElement.className, Boolean(document.querySelector('.m-keybar')), document.querySelector('.m-card .cm-content').innerHTML.slice(0, 900)])`)); throw error; });
      await shot('phone-passage');
      await run(`document.querySelector('.m-key[aria-label="Flashcard"]').click(); 0`);
      await waitFor(`document.querySelector('.flash-box')?.textContent.includes('Read slowly')`, 'the flashcard box');
      await wait(200);
      await type('How to read?');
      await wait(200);
      await shot('phone-flashcard-box');
      await run(`document.querySelector('.flash-box-save').click(); 0`);
      const cardFiles = () => (existsSync(path.join(vault, 'Flashcards')) ? readdirSync(path.join(vault, 'Flashcards')).filter(name => name.endsWith('.md')) : []);
      for (let i = 0; i < 60 && !cardFiles().length; i++) await wait(100);
      const flashText = cardFiles().length ? readFileSync(path.join(vault, 'Flashcards', cardFiles()[0]), 'utf8') : '';
      results.flashcard = flashText.includes('How to read?') && flashText.includes('Read slowly') && flashText.includes('Eco on reading cards') && readFileSync(ecoFile, 'utf8') === ecoBefore;
      if (!results.flashcard) console.log('flashcard:', cardFiles(), JSON.stringify(flashText));
      await run(`document.querySelector('.m-card .m-back, .m-card .m-chevron').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-cards .m-back'))`, 'the list again');
      await run(`document.querySelector('.m-cards .m-back').click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sidebar button')].some(e => e.textContent.includes('Flashcards') && e.textContent.includes('1 due'))`, 'the due count', 60).catch(() => console.log('no due count'));
      await shot('phone-library');
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.startsWith('Flashcards') && e.querySelector('svg') && !e.closest('.m-folder-row')).click(); 0`);
      await waitFor(`Boolean(document.querySelector('.flash-study-deck'))`, 'the decks');
      await shot('phone-decks');
      results.deckName = await run(`(() => { const name = document.querySelector('.flash-deck-name'), cell = name.closest('td').getBoundingClientRect(), r = name.getBoundingClientRect(); return r.right <= cell.right + 1 && r.height < 48 && document.querySelector('.flash-decks').scrollWidth <= innerWidth; })()`);
      await run(`document.querySelector('.flash-study-deck').click(); 0`);
      await waitFor(`document.querySelector('.flash-card')?.textContent.includes('How to read?')`, 'the question');
      await run(`document.querySelector('.flash-card').click(); 0`);
      await waitFor(`document.querySelectorAll('.flash-rate').length === 4 && document.querySelector('.flash-card').textContent.includes('Read slowly')`, 'the answer after a tap');
      await shot('phone-study');
      results.study = await run(`[...document.querySelectorAll('.flash-rate')].every(b => { const r = b.getBoundingClientRect(); return r.height >= 56 && r.right <= innerWidth && r.bottom <= innerHeight; })`);
      await run(`document.querySelector('.flash-rate[data-rating="4"]').click(); 0`);
      await wait(500);

      // A picture flashcard: a photo chosen, a cover dragged with a finger's pointer, saved and asked.
      try {
        await run(`[...document.querySelectorAll('.flash-bar button')].find(b => b.textContent === 'Browse').click(); 0`);
        await waitFor(`[...document.querySelectorAll('.flash-view button')].some(b => b.textContent === 'Add Card')`, 'Add Card');
        await run(`[...document.querySelectorAll('.flash-view button')].find(b => b.textContent === 'Add Card').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-box'))`, 'the box');
        await run(`[...document.querySelectorAll('.flash-box button')].find(b => b.textContent === 'Picture').click(); 0`);
        await run(`(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const p = c.getContext('2d'); p.fillStyle = '#9cc4d8'; p.fillRect(0, 0, 400, 300); p.fillStyle = '#222'; p.font = '30px serif'; p.fillText('Hippo', 60, 90);
          const blob = await new Promise(done => c.toBlob(done, 'image/png')), data = new DataTransfer(); data.items.add(new File([blob], 'Africa.png', { type: 'image/png' }));
          const input = document.querySelector('.flash-box input[type=file]'); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await waitFor(`document.querySelector('.flash-stage img')?.naturalWidth === 400`, 'the photo');
        await wait(300);
        const [sx, sy, sw, sh] = await run(`(() => { const b = document.querySelector('.flash-stage').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
        await run(`(() => { const stage = document.querySelector('.flash-stage'); stage.setPointerCapture = () => {}; const send = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y }));
          send('pointerdown', ${sx + sw * 0.1}, ${sy + sh * 0.18}); send('pointermove', ${sx + sw * 0.3}, ${sy + sh * 0.3}); send('pointermove', ${sx + sw * 0.4}, ${sy + sh * 0.36}); send('pointerup', ${sx + sw * 0.4}, ${sy + sh * 0.36}); })(); 0`);
        await wait(250); await shot('phone-picture-box');
        const fits = await run(`(() => { const b = document.querySelector('.flash-box').getBoundingClientRect(), s = document.querySelector('.flash-box-save').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && s.bottom <= innerHeight && document.querySelectorAll('.flash-stage .flash-cover').length === 1; })()`);
        await run(`document.querySelector('.flash-box-save').click(); 0`);
        await waitFor(`document.querySelector('.flash-card-list')?.textContent.includes('Africa')`, 'the picture card in the list');
        await run(`document.querySelector('.flash-box-close')?.click(); 0`);
        await run(`[...document.querySelectorAll('.flash-view button')].find(b => b.textContent === 'Study').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-card .flash-cover.ask'))`, 'the covered picture');
        await wait(200); await shot('phone-picture-card');
        const inside = await run(`document.querySelector('.flash-picture').getBoundingClientRect().right <= innerWidth`);
        await run(`document.querySelector('.flash-card').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.flash-card .flash-cover.found'))`, 'the cover lifted');
        await run(`document.querySelector('.flash-rate[data-rating="4"]').click(); 0`);
        results.pictureCard = fits && inside;
        if (!results.pictureCard) console.log('pictureCard:', { fits, inside });
      } catch (error) { results.pictureCard = false; console.log('pictureCard:', error.message); }
      await wait(400);

      // New Source by hand, then the same work again: the second is recognised.
      await run(`document.querySelector('.flash-bar .m-back').click(); 0`);
      await waitFor(`document.querySelector('.m-app').dataset.screen === 'library'`, 'the library');
      await run(`[...document.querySelectorAll('.m-sidebar button')].find(e => e.textContent.includes('All Cards')).click(); 0`);
      const newSource = async () => {
        await run(`document.querySelector('.m-cards .m-icon[aria-label="New Card"]').click(); 0`);
        await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent === 'New Source')`, 'New Source');
        await run(`[...document.querySelectorAll('.m-sheet button')].find(e => e.textContent === 'New Source').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.source-dialog[open]'))`, 'the source form');
        await run(`(() => { const set = (label, value) => { const input = [...document.querySelectorAll('.source-fields label')].find(e => e.textContent.startsWith(label)).querySelector('input');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }; set('Title', 'On the Origin of Species'); set('Author', 'Charles Darwin'); })(); 0`);
        await wait(200);
        await shot('phone-source');
        await run(`[...document.querySelectorAll('.source-dialog .actions button')].find(e => e.textContent === 'Save Source').click(); 0`);
      };
      await newSource();
      results.source = await waitFor(`document.querySelector('.m-app').dataset.screen === 'card' && document.querySelector('.m-card .cm-content')?.textContent.includes('Origin of Species')`, 'the saved source', 60).catch(() => false);
      // New Idea: a Zettel of one's own from the source, linked back to it.
      try {
        await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`); await wait(150);
        await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'New Idea').click(); 0`);
        await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Related cards')`, 'the new idea');
        await wait(400);
        await type('Variation is raw material');
        const idea = () => readdirSync(path.join(vault, 'Zettel')).map(name => readFileSync(path.join(vault, 'Zettel', name), 'utf8')).find(text => text.includes('# Variation is raw material'));
        for (let i = 0; i < 60 && !idea(); i++) await wait(100);
        results.newIdea = /^card_id:/m.test(idea() ?? '') && /## Related cards\n\n- .*Origin of Species.* — develops this card\./.test(idea());
        if (!results.newIdea) console.log('idea:', JSON.stringify(idea()));
      } catch (error) { console.log('idea:', error.message); results.newIdea = false; }
      await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-cards .m-back'))`, 'the list');
      await newSource();
      results.sourceTwice = await waitFor(`document.querySelector('.source-duplicate')?.textContent.includes('Already in your library')`, 'the duplicate notice', 60).catch(() => false);
      if (!results.source || !results.sourceTwice) console.log('source:', await run(`document.querySelector('.source-dialog')?.innerText ?? document.querySelector('.m-app').innerText.slice(0, 500)`));
      await run(`[...document.querySelectorAll('.source-dialog .actions button')].find(e => e.textContent === 'Cancel').click(); 0`);

      // A card from a template, its type and orientation changed from its menu, then two quotes from the source just saved.
      {
        const files = folder => existsSync(path.join(vault, folder)) ? readdirSync(path.join(vault, folder)) : [];
        const click = (where, text) => run(`[...document.querySelectorAll(${JSON.stringify(where)})].find(e => e.textContent.startsWith(${JSON.stringify(text)})).click(); 0`);
        const until = async test => { for (let i = 0; i < 60; i++) { if (test()) return true; await wait(100); } return false; };
        const menu = async label => { await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`); await wait(150); await click('.m-menu button', label); await wait(250); };
        const sheet = async label => { await waitFor(`Boolean(document.querySelector('.m-cards .m-icon[aria-label="New Card"]'))`, 'the list'); await run(`document.querySelector('.m-cards .m-icon[aria-label="New Card"]').click(); 0`);
          await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent === ${JSON.stringify(label)})`, label); await click('.m-sheet button', label); };
        await sheet('From a Template…');
        await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.startsWith('Reading'))`, 'the templates');
        await click('.m-sheet button', 'Reading');
        await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Source')`, 'the Reading template');
        await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`); // looked at, nothing written
        await wait(1200);
        results.templateLeft = !['Research', 'Quick', 'Zettel'].some(folder => files(folder).some(name => name.startsWith('Reading note')));
        await sheet('From a Template…');
        await waitFor(`[...document.querySelectorAll('.m-sheet button')].some(e => e.textContent.startsWith('Reading'))`, 'the templates');
        await wait(300); await shot('phone-templates');
        await click('.m-sheet button', 'Reading');
        results.template = await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Source')`, 'the Reading template').catch(() => false);
        await wait(400);
        await type('Template trial');
        await until(() => files('Research').includes('Template trial.md')); // the title was selected, so typing replaced it
        const file = () => ['Research', 'Quick', 'Zettel'].flatMap(folder => files(folder).filter(name => name.includes('Template trial')).map(name => path.join(folder, name)));
        results.template &&= file()[0] === path.join('Research', 'Template trial.md');
        await menu('Turn to Landscape'); // portrait was chosen in Settings earlier
        const sideways = await until(() => /orientation: ["']?landscape/i.test(readFileSync(path.join(vault, file()[0]), 'utf8')));
        await menu('Turn to Portrait');
        results.turned = sideways && await until(() => /orientation: ["']?portrait/i.test(readFileSync(path.join(vault, file()[0]), 'utf8')));
        await run(`window.asked = []; window.confirm = text => { window.asked.push(text); return true; }; 0`);
        await menu('Card Type…'); await shot('phone-type');
        await click('.m-menu button', 'Quick');
        results.typeQuick = await until(() => file().length === 1 && file()[0].startsWith('Quick')) && await run(`window.asked[0]?.startsWith('Make this a Quick card?')`);
        await wait(500);
        await menu('Card Type…'); await click('.m-menu button', 'Zettel');
        results.typeZettel = await until(() => file().length === 1 && file()[0].startsWith('Zettel')) && /^card_id:/m.test(readFileSync(path.join(vault, file()[0]), 'utf8'))
          && await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Template trial')`, 'the same card').catch(() => false);
        if (!results.template || !results.turned || !results.typeQuick || !results.typeZettel) console.log('types:', file(), await run(`JSON.stringify([window.asked, document.querySelector('.m-status')?.textContent])`));
        await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`);
        await sheet('Quote from a Source…');
        await waitFor(`Boolean(document.querySelector('.capture-dialog[open] textarea'))`, 'Same Book');
        const fill = (what, value) => run(`(() => { const field = document.querySelector('.capture-dialog ' + ${JSON.stringify(what)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)}); field.dispatchEvent(new Event('input', { bubbles: true })); })(); 0`);
        await fill('textarea', 'Grandeur in this view'); await fill('input[maxlength="120"]', '490');
        await wait(200); await shot('phone-same-book');
        results.sameBookFits = await run(`[...document.querySelectorAll('.capture-dialog .actions button, .capture-dialog textarea')].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })`);
        await click('.capture-dialog .actions button', 'Save and Add Another');
        await until(() => files('Research').includes('Grandeur in this view.md'));
        const quote = files('Research').includes('Grandeur in this view.md') ? readFileSync(path.join(vault, 'Research', 'Grandeur in this view.md'), 'utf8') : '';
        results.sameBook = quote.includes('Origin of Species*, p. 490.') && quote.includes('Source card: [[') && await waitFor(`document.querySelector('.capture-dialog textarea')?.value === ''`, 'room for another').catch(() => false);
        if (!results.sameBook) console.log('same book:', quote, await run(`document.querySelector('.capture-dialog')?.innerText`));
        await click('.capture-dialog .actions button', 'Cancel');
      }

      // The Index: a card filed under a new subject from its menu, then found there; a subject made with +.
      {
        const tap = (where, text) => run(`[...document.querySelectorAll(${JSON.stringify(where)})].find(e => e.textContent.startsWith(${JSON.stringify(text)})).click(); 0`);
        const subject = path.join(vault, 'Index', 'Mnemonics.md');
        await waitFor(`Boolean(${row('Places')})`, 'the list');
        await run(`${row('Places')}.click(); 0`);
        await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`, 'Places');
        await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`); await wait(150);
        await tap('.m-menu button', 'Add to Index…');
        await waitFor(`Boolean(document.querySelector('.m-sheet input[aria-label="Subject"]'))`, 'Add to Index');
        await run(`document.querySelector('.m-sheet input[aria-label="Subject"]').focus(); 0`);
        await type('Mnemonics');
        await waitFor(`[...document.querySelectorAll('.m-sheet li button')].some(e => e.textContent.startsWith('New Subject'))`, 'the new subject');
        await tap('.m-sheet li button', 'New Subject');
        for (let i = 0; i < 60 && !existsSync(subject); i++) await wait(100);
        results.indexFiled = existsSync(subject) && /^cardify_index: true$/m.test(readFileSync(subject, 'utf8')) && readFileSync(subject, 'utf8').endsWith('- [[Places]]\n');
        await wait(300);
        await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-cards .m-back'))`, 'the list');
        await run(`document.querySelector('.m-cards .m-back').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the library');
        await tap('.m-sidebar li button', 'Index');
        results.indexListed = await waitFor(`[...document.querySelectorAll('.m-subject')].some(e => e.textContent.startsWith('Mnemonics') && e.querySelector('.m-subject-card')?.textContent.startsWith('Places'))`, 'the subject', 40).catch(() => false);
        await wait(400); await shot('phone-index');
        await tap('.m-subject-card', 'Places');
        results.indexOpens = await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`, 'the card from the Index', 40).catch(() => false);
        await run(`document.querySelector('.m-card .m-chevron, .m-card .m-back').click(); 0`);
        results.indexOpens &&= await waitFor(`Boolean(document.querySelector('.m-index'))`, 'the Index again', 40).catch(() => false);
        if (!results.indexFiled || !results.indexListed || !results.indexOpens) console.log('index:', existsSync(subject) && readFileSync(subject, 'utf8'), await run(`document.querySelector('.m-app').innerText.slice(0, 500)`));
        await run(`document.querySelector('.m-index .m-back').click(); 0`);
        await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the library');
        await tap('.m-sidebar li button', 'All Cards');
      }

      // More ▸ Colour Label… and Move to Folder…
      await waitFor(`Boolean(${row('Places')})`, 'the list');
      await run(`${row('Places')}.click(); 0`);
      await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`, 'Places');
      const more = async label => { await run(`document.querySelector('.m-card [aria-label="More"]').click(); 0`); await wait(150); await shot('phone-more');
        await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === ${JSON.stringify(label)}).click(); 0`); await wait(200); };
      await more('Colour Label…');
      await run(`[...document.querySelectorAll('.m-menu button')].find(e => e.textContent === 'Green').click(); 0`);
      for (let i = 0; i < 40 && !readFileSync(path.join(vault, 'Quick', 'Places.md'), 'utf8').includes('color: green'); i++) await wait(100);
      results.colour = readFileSync(path.join(vault, 'Quick', 'Places.md'), 'utf8').includes('color: green');
      await more('Move to Folder…');
      await run(`[...document.querySelectorAll('.m-sheet .m-inset button')].find(e => e.textContent === 'Research').click(); 0`);
      for (let i = 0; i < 40 && !existsSync(path.join(vault, 'Research', 'Places.md')); i++) await wait(100);
      results.move = existsSync(path.join(vault, 'Research', 'Places.md')) && !existsSync(path.join(vault, 'Quick', 'Places.md'))
        && await run(`document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`);
      await undo();
      for (let i = 0; i < 40 && !existsSync(path.join(vault, 'Quick', 'Places.md')); i++) await wait(100);
      results.undoMove = existsSync(path.join(vault, 'Quick', 'Places.md')) && !existsSync(path.join(vault, 'Research', 'Places.md'))
        && await waitFor(`document.querySelector('.m-status')?.textContent === 'Moved back.' && document.querySelector('.m-card .cm-content')?.textContent.startsWith('Places')`, 'the card moved back').catch(() => false);
      await more('Move to Folder…');
      await run(`[...document.querySelectorAll('.m-sheet .m-inset button')].find(e => e.textContent === 'Research').click(); 0`);
      for (let i = 0; i < 40 && !existsSync(path.join(vault, 'Research', 'Places.md')); i++) await wait(100);
      await wait(500);
      await more('Links…');
      results.links = await waitFor(`[...document.querySelectorAll('.m-sheet .m-section')].some(e => e.textContent === 'Links to') && document.querySelector('.m-sheet').textContent.includes('Memory palaces')`, 'the links', 40).catch(() => false);
      await shot('phone-links');
      await run(`document.querySelector('.m-sheet .m-sheet-bar button, .m-sheet header button')?.click(); 0`);
      // A pasted picture is copied into Attachments and shown. (Dropping is checked in the Simulator: the Mac shell
      // around this page takes file drops itself.)
      const give = (kind, mime, name, transfer) => run(`(async () => { const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }); canvas.getContext('2d').fillRect(0, 0, 40, 30);
        const blob = await new Promise(done => canvas.toBlob(done, 'image/png')); const data = new DataTransfer(); data.items.add(new File([blob], ${JSON.stringify(name)}, { type: '${mime}' }));
        const content = document.querySelector('.m-card .cm-content'), box = content.lastElementChild.getBoundingClientRect();
        content.dispatchEvent(new ${kind}('paste', { ${transfer}: data, bubbles: true, cancelable: true, clientX: box.left + 5, clientY: box.top + 5 })); return true; })()`);
      await give('ClipboardEvent', 'image/png', 'Pasted.png', 'clipboardData');
      const shownPictures = count => waitFor(`document.querySelectorAll('.m-card .cm-content img:not(.cm-widgetBuffer)').length === ${count} && [...document.querySelectorAll('.m-card .cm-content img:not(.cm-widgetBuffer)')].every(e => e.naturalWidth === 40)`, `${count} pictures in the card`).catch(error => { console.log(error.message); return false; });
      results.picturePasted = existsSync(path.join(vault, 'Attachments')) && await shownPictures(1) && existsSync(path.join(vault, 'Attachments', 'Pasted.png'));
      await wait(1200);
      results.pictureSaved = /!\[Pasted\]\(\.\.\/Attachments\/Pasted\.png\)/.test(readFileSync(path.join(vault, 'Research', 'Places.md'), 'utf8'));
      results.pictureButton = await run(`Boolean(document.querySelector('.m-keybar [aria-label="Picture"]'))`) || (await run(`document.querySelector('.m-card .cm-content').focus(); 0`), await waitFor(`Boolean(document.querySelector('.m-keybar [aria-label="Picture"]'))`, 'the Picture button').catch(() => false));
      await shot('phone-picture');
      if (!results.picturePasted || !results.pictureSaved) console.log('pictures:', await run(`document.querySelector('.m-app').innerText.slice(-200)`), readdirSync(path.join(vault, 'Attachments')), readFileSync(path.join(vault, 'Research', 'Places.md'), 'utf8'));
      // The same card changed elsewhere: with nothing unsaved here it is shown; with unsaved words both are kept.
      const places = path.join(vault, 'Research', 'Places.md');
      await wait(1500);
      writeFileSync(places, `${readFileSync(places, 'utf8').trimEnd()}\n\nWritten on the Mac.\n`);
      changedOutside('Research/Places.md'); // as when the app is come back to
      results.pulled = await waitFor(`document.querySelector('.m-card .cm-content')?.textContent.includes('Written on the Mac.')`, 'the change from elsewhere').catch(() => false);
      await run(`(() => { const content = document.querySelector('.m-card .cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(range); return true; })()`);
      await type(' Typed here.');
      writeFileSync(places, readFileSync(places, 'utf8').replace('Written on the Mac.', 'Changed again on the Mac.'));
      const other = path.join(vault, 'Research', 'Places (copy).md');
      for (let i = 0; i < 50 && !existsSync(other); i++) await wait(100);
      results.bothKept = existsSync(other) && readFileSync(other, 'utf8').includes('Typed here.') && readFileSync(other, 'utf8').includes('# Places (copy)')
        && readFileSync(places, 'utf8').includes('Changed again on the Mac.') && !readFileSync(places, 'utf8').includes('Typed here.');
      await type(' And more.');
      await wait(1600);
      results.keepsWriting = existsSync(other) && readFileSync(other, 'utf8').includes('And more.') && readdirSync(path.join(vault, 'Research')).filter(name => name.startsWith('Places')).length === 2;
      if (!results.pulled || !results.bothKept || !results.keepsWriting) console.log('two places:', readdirSync(path.join(vault, 'Research')), existsSync(other) && readFileSync(other, 'utf8'), await run(`document.querySelector('.m-app').innerText.slice(0, 400)`));
      if (!results.colour || !results.move || !results.links) console.log('card menu:', readdirSync(path.join(vault, 'Research')), await run(`document.querySelector('.m-app').innerText.slice(0, 500)`));

      // ---- Maps, with real touches (the DevTools protocol's, so pointer capture and touch-action are the browser's own) ----
      {
      const touching = page.debugger;
      touching.attach('1.3');
      const touch = (type, ...points) => touching.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
      const tap = async (x, y) => { await touch('touchStart', [x, y]); await wait(30); await touch('touchEnd'); await wait(60); };
      const pull = async (from, to, steps = 8) => { await touch('touchStart', from); for (let i = 1; i <= steps; i++) { await touch('touchMove', [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]); await wait(16); } await touch('touchEnd'); await wait(80); };
      const mapFile = path.join(vault, '.notebauer-maps.json');
      const ideas = () => existsSync(mapFile) ? Object.values(JSON.parse(readFileSync(mapFile, 'utf8')).maps).flatMap(map => map.ideas) : [];
      const connections = () => Object.values(JSON.parse(readFileSync(mapFile, 'utf8')).maps).flatMap(map => map.links);
      const until = async (test, tries = 50) => { for (let i = 0; i < tries; i++) { try { if (test()) return true; } catch { /* being written */ } await wait(100); } return false; };
      const place = selector => run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; })()`);
      const nodeAt = text => run(`(() => { const e = [...document.querySelectorAll('.map-node')].find(e => e.textContent.includes(${JSON.stringify(text)})); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; })()`);
      const press = label => run(`(() => { const e = [...document.querySelectorAll('.m-menu button, .m-maps button')].find(e => (e.getAttribute('aria-label') ?? e.textContent) === ${JSON.stringify(label)} || e.textContent === ${JSON.stringify(label)}); if (!e) throw new Error('No ' + ${JSON.stringify(label)}); e.click(); return true; })()`);
      window.setContentSize(1180, 820);
      await waitFor(`Boolean(document.querySelector('.m-regular'))`, 'the iPad size');
      await wait(300);
      if (!await run(`Boolean(document.querySelector('.m-sidebar'))`)) await run(`document.querySelector('.m-cards .m-back').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.m-sidebar'))`, 'the Library');
      await run(`[...document.querySelectorAll('.m-sidebar li button')].find(e => e.textContent.startsWith('Maps')).click(); 0`);
      await waitFor(`Boolean(document.querySelector('.map-empty .primary'))`, 'no maps yet');
      await shot('pad-maps-empty');
      await run(`document.querySelector('.map-empty .primary').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.map-hint') || document.querySelector('.map-name-input'))`, 'a new map');
      if (await run(`Boolean(document.querySelector('.map-name-input'))`)) await run(`document.querySelector('.map-name-input').blur(); 0`);
      const [cx, cy] = await place('.map-canvas');
      // Two taps: an idea there, ready for typing.
      await tap(cx - 160, cy - 120); await tap(cx - 160, cy - 120);
      results.mapIdea = await waitFor(`document.activeElement?.classList.contains('map-idea-input')`, 'the idea', 30).catch(() => false);
      await type('Memory');
      await wait(500);
      results.mapIdea = results.mapIdea && await run(`document.activeElement?.classList.contains('map-idea-input') && document.activeElement.value === 'Memory'`);
      await tap(cx + 260, cy + 240);
      results.mapSaved = await until(() => ideas().some(idea => idea.text === 'Memory'));
      // One tap chooses it; what can be done is at the foot. Branch makes a second one, joined.
      const memory = await nodeAt('Memory');
      await tap(memory[0], memory[1]);
      await waitFor(`Boolean(document.querySelector('.map-touch-tools'))`, 'the tools');
      await shot('pad-map-chosen');
      await press('Branch');
      await waitFor(`document.activeElement?.classList.contains('map-idea-input')`, 'the branch');
      await type('Places');
      await tap(cx + 260, cy + 240);
      results.mapBranch = await until(() => ideas().some(idea => idea.text === 'Places') && connections().length === 1);
      // A finger on an idea moves it; Undo puts it back.
      const before = ideas().find(idea => idea.text === 'Places').position;
      const places2 = await nodeAt('Places');
      await pull(places2, [places2[0] + 60, places2[1] + 90]);
      results.mapMove = await until(() => Math.abs(ideas().find(idea => idea.text === 'Places').position[1] - before[1]) > 40);
      await press('Undo');
      results.mapUndo = await until(() => ideas().find(idea => idea.text === 'Places').position[1] === before[1]);
      // The same with a mouse or trackpad: words are kept by clicking elsewhere.
      const click = async (x, y, clickCount = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await touching.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount }); await wait(60); };
      await click(cx - 160, cy + 180); await click(cx - 160, cy + 180, 2);
      await waitFor(`document.activeElement?.classList.contains('map-idea-input')`, 'an idea by mouse');
      await type('By mouse');
      await click(cx + 260, cy + 240);
      results.mapMouse = await until(() => ideas().some(idea => idea.text === 'By mouse'));
      await press('Undo');
      results.mapMouse = results.mapMouse && await until(() => ideas().length === 2);
      // One finger on the empty map moves all of it; two zoom, about the point between them.
      const still = await nodeAt('Memory');
      await pull([cx + 200, cy + 200], [cx + 150, cy + 240]);
      const moved = await nodeAt('Memory');
      results.mapPan = Math.abs(moved[0] - still[0] + 50) < 3 && Math.abs(moved[1] - still[1] - 40) < 3;
      const center = [moved[0], moved[1]];
      await touch('touchStart', [center[0] - 60, center[1]]);
      await touch('touchStart', [center[0] - 60, center[1]], [center[0] + 60, center[1]]);
      for (let i = 1; i <= 10; i++) { await touch('touchMove', [center[0] - 60 - 3 * i, center[1]], [center[0] + 60 + 3 * i, center[1]]); await wait(16); }
      await touch('touchEnd'); await wait(150);
      const zoomed = await nodeAt('Memory');
      results.mapPinch = Math.abs(zoomed[2] / moved[2] - 1.5) < 0.06 && Math.abs(zoomed[0] - center[0]) < 8 && Math.abs(zoomed[1] - center[1]) < 8;
      if (!results.mapPan || !results.mapPinch) console.log('map view:', still, moved, zoomed);
      results.mapStays = await until(() => ideas().length === 2 && ideas().find(idea => idea.text === 'Places').position[1] === before[1], 5);
      // A held finger opens the map's menu, here and with its parts one inside another.
      await press('More'); await wait(100); await press('Fit Map'); await wait(150);
      const held = await nodeAt('Memory');
      await touch('touchStart', [held[0], held[1]]); await wait(650);
      results.mapHold = await run(`[...document.querySelectorAll('.m-menu button')].some(e => e.textContent === 'Make Card')`);
      await touch('touchEnd'); await wait(150);
      results.mapHold = results.mapHold && await run(`Boolean(document.querySelector('.m-menu'))`);
      await shot('pad-map-menu');
      await press('Idea Color ›'); await wait(150);
      await press('Green');
      results.mapColour = await until(() => ideas().find(idea => idea.text === 'Memory').color === 'green');
      // Pulling a dot joins; a card from the vault, opened beside the map.
      await press('Add Card'); await waitFor(`Boolean(document.querySelector('.map-card-picker input'))`, 'the card picker');
      await run(`[...document.querySelectorAll('.map-card-picker li')].find(e => e.textContent.includes('Slip boxes')).click(); 0`);
      await waitFor(`Boolean(document.querySelector('.map-card'))`, 'the card on the map');
      await tap(cx + 300, cy + 280);
      const card = await nodeAt('Slip boxes');
      await pull(card, [card[0], card[1] + 190]);
      const lower = await nodeAt('Slip boxes');
      const from = await nodeAt('Memory');
      await tap(from[0], from[1]);
      const dot = await run(`(() => { const r = document.querySelector('.map-node.selected .map-connector[data-side=bottom]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2 + 8]; })()`);
      await pull(dot, [lower[0], lower[1]], 14);
      results.mapConnect = await until(() => connections().length === 2);
      if (!results.mapConnect) console.log('join:', dot, lower, connections(), ideas());
      // Select: taps choose and let go, and a drag moves all that is chosen.
      const chosen = () => run(`document.querySelectorAll('.map-node.selected').length`);
      const spots = () => ideas().map(idea => idea.position[1]);
      const spotsBefore = spots();
      await press('Select'); await wait(100);
      const one = await nodeAt('Memory'), two = await nodeAt('Places');
      await tap(one[0], one[1]); await tap(two[0], two[1]);
      results.mapSelect = await chosen() === 2;
      await wait(400);
      await tap(one[0], one[1]);
      results.mapSelect = results.mapSelect && await chosen() === 1;
      await wait(400);
      await tap(one[0], one[1]);
      await pull([two[0], two[1]], [two[0], two[1] - 50]);
      results.mapMoveAll = await until(() => spots().length === 2 && spots().every((spot, i) => spot < spotsBefore[i] - 20)) && await chosen() === 2;
      await press('Undo'); await press('Done'); await wait(150);
      const on = await nodeAt('Slip boxes');
      await tap(on[0], on[1]); await tap(on[0], on[1]);
      results.mapOpen = await waitFor(`document.querySelector('.m-map-beside .m-detail .cm-content')?.textContent.includes('Slip boxes')`, 'the card beside the map', 50).catch(() => false);
      await shot('pad-map-beside');
      // iPhone: the map alone, and a card over it that goes back to it.
      window.setContentSize(390, 844);
      await waitFor(`Boolean(document.querySelector('.m-compact'))`, 'the iPhone size');
      await waitFor(`Boolean(document.querySelector('.m-maps .map-node'))`, 'the map on iPhone').catch(async error => { await run(`document.querySelector('.m-detail .m-back')?.click(); 0`); await waitFor(`Boolean(document.querySelector('.m-maps .map-node'))`, error.message); });
      await wait(500);
      await press('More'); await wait(100); await press('Fit Map'); await wait(200);
      await shot('phone-map');
      const small = await nodeAt('Slip boxes');
      await tap(small[0], small[1]); await wait(100);
      results.mapPhoneTools = await run(`(() => { const r = document.querySelector('.map-touch-tools')?.getBoundingClientRect(); return Boolean(r) && r.left >= 0 && r.right <= innerWidth; })()`);
      await shot('phone-map-chosen');
      await press('Open');
      results.mapPhoneOpen = await waitFor(`document.querySelector('.m-detail .cm-content')?.textContent.includes('Slip boxes')`, 'the card on iPhone', 50).catch(() => false);
      await run(`document.querySelector('.m-detail [aria-label="Back to Cards"]').click(); 0`);
      results.mapPhoneBack = await waitFor(`Boolean(document.querySelector('.m-maps .map-node')) && !document.querySelector('.m-detail')`, 'the map again', 40).catch(() => false);
      // Leaving the app in the middle of an idea keeps it; a map changed elsewhere meanwhile is shown on coming back.
      const seen = state => run(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${state}' }); document.dispatchEvent(new Event('visibilitychange')); 0`);
      const [px, py] = await place('.map-canvas');
      await tap(px, py - 240); await tap(px, py - 240);
      await waitFor(`document.activeElement?.classList.contains('map-idea-input')`, 'an idea on iPhone');
      await type('Half a thought');
      await seen('hidden');
      results.mapLeft = await until(() => ideas().some(idea => idea.text === 'Half a thought'));
      await wait(500);
      writeFileSync(mapFile, readFileSync(mapFile, 'utf8').replace('Half a thought', 'Finished on the Mac'));
      await seen('visible');
      results.mapReturned = await waitFor(`document.querySelector('.map-world')?.textContent.includes('Finished on the Mac')`, 'the Mac\'s change', 50).catch(() => false);
      await shot('phone-map-returned');
      // ---- Debate, on iPhone first: a resolution, a point, a response, all by finger ----
      {
      const debate = path.join(vault, 'Debate');
      const filed = () => existsSync(debate) ? require('node:fs').readdirSync(debate).sort() : [];
      const read = part => readFileSync(path.join(debate, filed().find(name => name.includes(part))), 'utf8');
      const debateNode = text => run(`(() => { const e = [...document.querySelectorAll('.debate-node')].find(e => e.textContent.includes(${JSON.stringify(text)})); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]; })()`);
      const drafting = what => waitFor(`document.activeElement?.closest('.debate-draft') && document.activeElement.tagName === 'INPUT'`, what);
      const drafted = `Boolean(document.querySelector('.debate-draft'))`;
      const empty = async () => { const [x, , , ] = await place('.debate-map'); const r = await run(`(() => { const r = document.querySelector('.debate-map').getBoundingClientRect(); return r.bottom; })()`); return [x, r - 90]; };
      results.debateHidden = await run(`![...document.querySelectorAll('.m-sidebar li button')].some(e => e.textContent.trim() === 'Debate')`);
      await run(`localStorage.setItem('addon-on:debate', '1'); window.dispatchEvent(new Event('notebauer-official-addons')); document.querySelector('.m-maps .m-back').click(); 0`);
      await waitFor(`[...document.querySelectorAll('.m-sidebar li button')].some(e => e.textContent.trim() === 'Debate')`, 'Debate in the Library');
      await run(`[...document.querySelectorAll('.m-sidebar li button')].find(e => e.textContent.trim() === 'Debate').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.debate-start input'))`, 'the question');
      await shot('phone-debate-start');
      await run(`document.querySelector('.debate-start input').focus(); 0`);
      await type('Rome should have kept its capital'); await wait(60);
      const start = await place('.debate-start button[type=submit]');
      await tap(start[0], start[1]);
      results.debateStart = await waitFor(`Boolean(document.querySelector('.debate-resolution-card'))`, 'the resolution', 50).catch(() => false);
      await wait(200);
      const aff = await place('[aria-label="New affirmative point"]');
      await tap(aff[0], aff[1]); await drafting('a point');
      await type('Trade came by sea');
      // Tapping elsewhere keeps what was typed.
      await tap(...await empty());
      results.debateTapSaves = await until(() => filed().some(name => name.startsWith('AFF-01 Trade came')));
      await waitFor(`!${drafted}`, 'the point filed');
      // Nothing typed: tapping elsewhere drops it.
      const def = await place('[aria-label="New negative point"]');
      await tap(def[0], def[1]); await drafting('an empty point');
      await tap(...await empty()); await wait(200);
      results.debateEmpty = !await run(drafted) && filed().length === 2;
      const point = await debateNode('Trade came');
      await tap(point[0], point[1]); await wait(150);
      results.debateTools = await run(`(() => { const r = document.querySelector('.debate-map .map-touch-tools')?.getBoundingClientRect(); return Boolean(r) && r.left >= 0 && r.right <= innerWidth; })()`);
      results.debateColumn = await run(`[...document.querySelectorAll('.debate-node, .debate-point')].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })`);
      await shot('phone-debate-chosen');
      await press('Respond'); await drafting('a response');
      results.debateKind = await run(`document.querySelector('.debate-draft select').value`) === 'objection';
      await type('Goths came by land');
      await shot('phone-debate-draft');
      // Leaving the app keeps it as well.
      await seen('hidden');
      results.debateLeft = await until(() => filed().some(name => name.startsWith('AFF-01-OB-01 Goths')));
      await seen('visible');
      await waitFor(`!${drafted}`, 'the response filed');
      results.debateLinked = read('Goths').includes('Primary parent: [[Debate/AFF-01 Trade came by sea]]') && read('Goths').includes('<!-- cardify:stance=challenges -->');
      // A held finger opens the menu.
      const goths = await debateNode('Goths');
      await touch('touchStart', [goths[0], goths[1]]); await wait(650); await touch('touchEnd'); await wait(150);
      results.debateMenu = await run(`[...document.querySelectorAll('.m-menu button')].map(e => e.textContent).includes('Mark as Supporting')`);
      await shot('phone-debate-menu');
      if (await run(`document.querySelector('.debate-node.selected')?.dataset.voice`) !== 'neg') throw new Error('an objection to an affirmative point is the negative speaking');
      await press('Mark as Supporting');
      results.debateStance = await until(() => read('Goths').includes('<!-- cardify:stance=supports -->'));
      await waitFor(`document.querySelector('.debate-node.selected')?.dataset.voice === 'aff'`, 'the stance shown');
      await press('Open');
      results.debatePhoneOpen = await waitFor(`document.querySelector('.m-detail .cm-content')?.textContent.includes('Goths')`, 'the card on iPhone', 50).catch(() => false);
      await run(`document.querySelector('.m-detail [aria-label="Back to Cards"]').click(); 0`);
      await waitFor(`Boolean(document.querySelector('.debate-node'))`, 'the debate again');
      // iPad: moving the map never moves a card; a chosen card is carried onto another; two taps open it beside.
      window.setContentSize(1180, 820);
      await waitFor(`Boolean(document.querySelector('.m-regular .debate-node'))`, 'the debate on iPad'); await wait(400);
      const write = async (label, text) => { const at = await place(`[aria-label="${label}"]`); await tap(at[0], at[1]); await drafting(text); await type(text); await tap(...await empty()); await until(() => filed().some(name => name.includes(text))); await waitFor(`!${drafted}`, text); await wait(300); };
      await write('New affirmative point', 'Walls held');
      await tap(...await empty()); await wait(100);
      const before = await debateNode('Goths'), wasAt = read('Goths');
      await pull([before[0], before[1]], [before[0] + 60, before[1] + 40]);
      const panned = await debateNode('Goths');
      results.debatePan = Math.abs(panned[0] - before[0] - 60) < 4 && Math.abs(panned[1] - before[1] - 40) < 4 && read('Goths') === wasAt;
      await tap(panned[0], panned[1]); await wait(250);
      const from = await debateNode('Goths'), onto = await debateNode('Walls held');
      await pull([from[0], from[1]], [onto[0], onto[1]], 12);
      results.debateCarry = await until(() => read('Goths').includes('Primary parent: [[Debate/AFF-02 Walls held]]') && read('Goths').includes('<!-- cardify:stance=supports -->'));
      await wait(500);
      await shot('pad-debate');
      const wide = await debateNode('Walls held');
      await tap(wide[0], wide[1]); await tap(wide[0], wide[1]);
      results.debateBeside = await waitFor(`document.querySelector('.m-map-beside .m-detail .cm-content')?.textContent.includes('Walls held')`, 'the card beside the debate', 50).catch(() => false);
      await wait(300);
      // Two fingers zoom.
      const width = (await debateNode('Walls held'))[2], [mx, my] = await place('.debate-map');
      await touch('touchStart', [mx - 40, my], [mx + 40, my]);
      for (let i = 1; i <= 6; i++) { await touch('touchMove', [mx - 40 - i * 5, my], [mx + 40 + i * 5, my]); await wait(16); }
      await touch('touchEnd'); await wait(150);
      results.debatePinch = (await debateNode('Walls held'))[2] > width * 1.3;
      await shot('pad-debate-beside');
      // Undo, with the card open beside: the carried card goes back under the point it answered.
      await run(`document.querySelector('.m-maps [aria-label="Undo"]').click(); 0`);
      results.debateUndo = await until(() => read('Goths').includes('Primary parent: [[Debate/AFF-01 Trade came by sea]]') && read('Goths').includes('<!-- cardify:stance=supports'));
      }
      touching.detach();
      }
      {
      // The app comes back where it was left: a card, then a chapter, each at its line, after the page is dropped.
      const long = title => `# ${title}\n\n` + Array.from({ length: 120 }, (_, i) => `Paragraph ${i + 1} of ${title}.`).join('\n\n') + '\n';
      writeFileSync(path.join(vault, 'Zettel', 'Long read.md'), long('Long read'));
      const chapterFile = readdirSync(vault, { recursive: true }).map(String).find(name => name.endsWith('/Middle.md'));
      writeFileSync(path.join(vault, chapterFile), readFileSync(path.join(vault, chapterFile), 'utf8').trimEnd() + '\n\n' + long('Long chapter').split('\n\n').slice(1).join('\n\n'));
      window.setContentSize(390, 844);
      const again = async () => { page.reload(); await wait(1200); await waitFor(`Boolean(document.querySelector('.m-app'))`, 'the app again'); await wait(3500); };
      const top = () => run(`(() => { const host = document.querySelector('.m-detail .m-editor, .m-screen .m-editor'), box = host?.getBoundingClientRect(); return host && [...host.querySelectorAll('.cm-line')].find(e => e.textContent && e.getBoundingClientRect().bottom > box.top + 4)?.textContent; })()`);
      const leave = async () => {
        await run(`for (const part of document.querySelectorAll('.m-editor, .m-editor .cm-scroller')) part.scrollTop = 2400; 0`); await wait(400);
        const line = await top();
        await run(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); 0`);
        await wait(300);
        return line;
      };
      const number = line => Number(/Paragraph (\d+)/.exec(line ?? '')?.[1] ?? NaN);
      const back = async (line, words) => { const now = await top().catch(() => null), same = number(line) > 9 && Math.abs(number(now) - number(line)) <= 1; if (!same) console.log(words, 'left at', line, 'came back at', now); return same; };
      const list = async name => { await run(`localStorage.removeItem('mobile-place'); 0`); page.reload(); await wait(1200); await waitFor(`Boolean(document.querySelector('.m-back'))`, 'the list'); await wait(3300);
        await run(`document.querySelector('.m-back').click(); 0`); await wait(400);
        if (!await run(`[...document.querySelectorAll('.m-app button')].some(e => e.textContent.startsWith('${name}'))`)) console.log('no', name, await run(`document.querySelector('.m-app').innerText.slice(0, 400)`));
        await run(`[...document.querySelectorAll('.m-app button')].find(e => e.textContent.trim().startsWith('${name}')).click(); 0`); await wait(500); };
      await list('All Cards');
      await run(`${row('Long read')}.click(); 0`);
      await waitFor(`document.querySelector('.cm-content')?.textContent.includes('Paragraph 1 of')`, 'the long card'); await wait(500);
      const cardLine = await leave(); await again();
      results.resumeCard = await back(cardLine, 'card');
      await list('Exposition');
      await run(`[...document.querySelectorAll('.expo-row')].find(e => e.textContent.includes('Middle')).click(); 0`);
      await waitFor(`document.querySelector('.cm-content')?.textContent.includes('Paragraph 1 of')`, 'the long chapter'); await wait(500);
      const chapterLine = await leave(); await again();
      results.resumeChapter = await back(chapterLine, 'chapter');
      // Going down while coming back: the next start shows the list.
      await run(`localStorage.setItem('mobile-place-trying', '1'); 0`); await again();
      results.resumeSafe = await run(`!document.querySelector('.cm-content') && Boolean(document.querySelector('.m-row-main'))`);
      }
    } catch (error) {
      console.log('mobile check stopped:', error.message);
    }
    results.named = unnamed.size === 0;
    results.backWidth = slimBacks.length === 0;
    if (slimBacks.length) console.log('narrow Back:', slimBacks.join(', '));
    for (const [control, screen] of unnamed) console.log('no name:', screen, control);
    const names = ['pictureCard', 'phoneBook', 'padReadAndWrite', 'padResearchUsed', 'quoteCard', 'bibliography', 'phoneResearch', 'newIdea', 'thoughtNames', 'deckName', 'named', 'resumeCard', 'resumeChapter', 'resumeSafe', 'backWidth', 'resizeKeeps', 'find', 'macKeys', 'library', 'workshops', 'wordGoals', 'compile', 'readerDocked', 'readerMark', 'readerPinch', 'historyCard', 'historyExposition', 'debateHidden', 'debateStart', 'debateTapSaves', 'debateEmpty', 'debateTools', 'debateColumn', 'debateKind', 'debateLeft', 'debateLinked', 'debateMenu', 'debateStance', 'debatePhoneOpen', 'debatePan', 'debateCarry', 'debateBeside', 'debatePinch', 'debateUndo', 'mapSelect', 'mapMoveAll', 'mapLeft', 'mapReturned', 'mapIdea', 'mapMouse', 'mapSaved', 'mapBranch', 'mapMove', 'mapUndo', 'mapPan', 'mapPinch', 'mapStays', 'mapHold', 'mapColour', 'mapConnect', 'mapOpen', 'mapPhoneTools', 'mapPhoneOpen', 'mapPhoneBack', 'undoTrash', 'undoMove', 'picturePasted', 'pictureSaved', 'pictureButton', 'pulled', 'bothKept', 'keepsWriting', 'chapters', 'cursorMenu', 'menuInside', 'flashcard', 'study', 'source', 'sourceTwice', 'template', 'templateLeft', 'turned', 'typeQuick', 'typeZettel', 'sameBook', 'sameBookFits', 'indexFiled', 'indexListed', 'indexOpens', 'colour', 'move', 'links', 'phoneList', 'phoneCard', 'nativeTyping', 'phonePreview', 'keyboardBar', 'phoneSaved', 'edgeSwipe', 'search', 'swipeTrash', 'longPress', 'deepLink', 'newFocused', 'newCard', 'titleFollows', 'padFolder', 'padPreview', 'previewKept', 'previewOnOpen', 'besides', 'continueCard', 'printed', 'keyCommands', 'quickOpen', 'padNarrow', 'phoneReader', 'readerBack', 'padReader', 'settings', 'extensions', 'exposition', 'writingRoom', 'padResearch', 'manuscriptTrash', 'folderPdfs'];
    const ok = names.every(name => results[name] === true);
    console.log(JSON.stringify({ ...results, errors }, null, 1));
    if (!ok) console.log('failed checks:', names.filter(name => results[name] !== true));
    app.exit(ok ? 0 : 1);
  })();
}
