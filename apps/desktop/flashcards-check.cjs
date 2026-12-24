// Flashcards used as a person would, with real key presses, on a made-up vault: node flashcards-check.cjs
// (after npm run build:bridge and the interface's build). Pictures go to $NOTEBAUER_FLASH_SHOTS when set.
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-flash-'));
  try {
    const child = require('node:child_process').spawnSync(require('electron'), [__filename, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 240000 });
    process.exitCode = child.status ?? 1;
  } finally { rmSync(profile, { recursive: true, force: true }); }
} else {
  const { app, BrowserWindow } = require('electron');
  app.on('browser-window-created', (_event, win) => { win.setFocusable(false); win.setIgnoreMouseEvents(true); });
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.basename(profile).startsWith('notebauer-flash-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Flash Vault'), file = path.join(vault, '.notebauer', 'flashcards.json');
  const put = (name, text) => { mkdirSync(path.dirname(path.join(vault, name)), { recursive: true }); writeFileSync(path.join(vault, name), text); };
  const card = (uid, front, back, extra = '') => `---\nuid: ${uid}\nnotebauer_kind: flashcard\n${extra}---\n${front}\n${back == null ? '' : `\n%% back %%\n\n${back}\n`}`;
  put('Zettel/Leibniz.md', '# Leibniz\n\nLeibniz kept excerpts in a cabinet with hooks for every slip.\n');
  put('Latin/Typed.md', card('typed1', 'Who wrote the *Monadology*?', 'Gottfried Wilhelm Leibniz', 'flashcard: typed\n'));
  put('Latin/Quoted.md', card('cloze1', 'Descartes wrote {{c1::“I think”}}s and {{c2::therefore}}(so) I am.'));
  for (const n of [1, 2, 3]) put(`History/Date ${n}.md`, card(`date${n}`, `Question ${n}`, `Answer ${n}`));
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  process.env.NOTEBAUER_CLIPPER_PORT = String(20000 + (process.pid % 20000));
  process.env.NOTEBAUER_NO_GLOBALS = '1';
  const printFile = process.env.NOTEBAUER_PRINT_TO_PDF = path.join(profile, 'printed.pdf');
  for (const name of ['disable-backgrounding-occluded-windows', 'disable-renderer-backgrounding', 'disable-background-timer-throttling']) app.commandLine.appendSwitch(name);
  require('./main.cjs');
  app.on('window-all-closed', () => {});
  if (process.platform !== 'darwin') app.on('will-quit', event => event.preventDefault());

  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    window.setSize(1280, 860);
    const page = window.webContents, errors = [], results = {};
    page.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
    const run = code => page.executeJavaScript(code);
    const until = async (code, label, tries = 80) => {
      for (let i = 0; i < tries; i++) { if (await run(code).catch(() => false)) return; await wait(100); }
      throw new Error(`Timed out waiting for ${label}: ${(await run(`(document.querySelector('.flash-view') ?? document.body).innerText.slice(0, 500)`))}`);
    };
    const click = async (text, within = '.flash-view') => {
      await until(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].some(b => b.innerText.trim().startsWith(${JSON.stringify(text)}) && !b.disabled)`, `the button ${text}`);
      await run(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find(b => b.innerText.trim().startsWith(${JSON.stringify(text)}) && !b.disabled).click(); 0`);
      await wait(120);
    };
    const key = async (keyCode, { modifiers = [], repeat = false } = {}) => {
      page.sendInputEvent({ type: 'keyDown', keyCode, modifiers: repeat ? [...modifiers, 'isautorepeat'] : modifiers });
      if (keyCode.length === 1 || keyCode === 'Space') page.sendInputEvent({ type: 'char', keyCode: keyCode === 'Space' ? ' ' : keyCode, modifiers });
      if (keyCode === 'Return') page.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
      page.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(120);
    };
    const shot = async name => { if (process.env.NOTEBAUER_FLASH_SHOTS) { await wait(250); writeFileSync(path.join(process.env.NOTEBAUER_FLASH_SHOTS, `${name}.png`), (await page.capturePage()).toPNG()); } };
    const saved = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { log: [], items: {} }; } };
    const pickDeck = async deck => { // the decks are in the side pane
      await until(`[...document.querySelectorAll('.flash-side .flash-deck-name')].some(b => b.innerText === ${JSON.stringify(deck)})`, `the deck ${deck}`);
      await run(`[...document.querySelectorAll('.flash-side .flash-deck-name')].find(b => b.innerText === ${JSON.stringify(deck)}).click(); 0`);
      await wait(120);
    };
    const browse = async deck => { await pickDeck(deck); await click('Browse', '.flash-bar'); };
    const study = async deck => {
      await pickDeck(deck);
      if (await run(`!!document.querySelector('.flash-browse')`)) await run(`[...document.querySelectorAll('.flash-bar button')].find(b => b.innerText.trim() === 'Study').click(); 0`);
      await until(`!!document.querySelector('.flash-study, .flash-finished')`, 'studying');
      await wait(150);
    };
    const shown = () => run(`!!document.querySelector('.flash-answer')`);
    const text = selector => run(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
    const check = async (name, test) => {
      try { results[name] = await test(); } catch (error) { results[name] = `error: ${error.message}`; }
      if (results[name] !== true) await shot(`failed-${name}`);
    };
    const context = { run, until, click, key, shot, saved, study, browse, pickDeck, shown, text, check, page, put, card, vault, file, wait, readdirSync, readFileSync, path, results, window, printFile };
    try {
      await until('document.body.innerText.includes("Leibniz")', 'the library');
      page.focus();
      await run(`window.confirm = () => true; document.querySelector('.chrome-types [aria-label="Flashcards"]').click(); 0`);
      await until(`!!document.querySelector('.flash-side .flash-decks table')`, 'the decks');
      await shot('decks');
      await require(process.env.NOTEBAUER_FLASH_STEPS ?? './flashcards-steps.cjs')(context);
    } catch (error) { results.stopped = String(error.stack ?? error); }
    const bad = Object.entries(results).filter(([, value]) => value !== true);
    console.log(JSON.stringify(results, null, 1));
    if (errors.length) console.log('console:', [...new Set(errors)].slice(0, 6));
    app.exit(bad.length || !Object.keys(results).length ? 1 : 0);
  })();
}
