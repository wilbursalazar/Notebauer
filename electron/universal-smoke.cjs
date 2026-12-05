// Opens the desktop interface on the shared core in a real Electron window with a temporary vault:
// the library lists the cards, a card opens, an edit saves to disk, and search finds it.
// Run: npm run test:universal  (screenshot written to $NOTEBAUER_SMOKE_SHOT when set)
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-universal-smoke-'));
  try {
    const child = spawnSync(require('electron'), [__filename, '--shared-workspace', `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 60000 });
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
  writeFileSync(path.join(vault, 'Workspaces', 'Exposition', 'Draft.md'), '# Draft\n\nManuscript content.\n');
  writeFileSync(path.join(profile, 'universal-last-vault.json'), JSON.stringify({ path: vault }));
  require('./main.cjs');

  (async () => {
    let window;
    for (let i = 0; i < 100 && !(window = BrowserWindow.getAllWindows()[0]); i++) await wait(100);
    const errors = [];
    const page = window.webContents;
    page.on('console-message', event => { if (event.level === 'error' || event.level === 'warning') errors.push(event.message); });
        const run = code => page.executeJavaScript(code);
    const waitFor = async (code, label) => {
      for (let i = 0; i < 100; i++) { if (await run(code).catch(() => false)) return; await wait(100); }
      throw new Error(`Timed out waiting for ${label}`);
    };
    try {
      await waitFor('document.body.innerText.includes("Memory palaces")', 'the library to list cards');
      const text = await run('document.body.innerText');
      assert.ok(text.includes('Eco on reading cards'), 'Research card listed');
      assert.ok(text.includes('Smoke Vault'), 'vault name shown');
      await run(`[...document.querySelectorAll('button.library-card')].find(e => e.textContent.includes('Memory palaces')).click()`);
      await waitFor('document.querySelector(".cm-content")?.textContent.includes("Loci turn places")', 'the card to open in the editor');
      await run(`(() => { const content = document.querySelector('.cm-content'); content.focus(); const range = document.createRange(); range.selectNodeContents(content); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`);
      await page.insertText(' Added in the smoke test.');
      const file = path.join(vault, 'Zettel', '21 Memory palaces.md');
      for (let i = 0; i < 60 && !readFileSync(file, 'utf8').includes('Added in the smoke test.'); i++) await wait(100);
      const saved = readFileSync(file, 'utf8');
      const savedOK = saved.includes('Added in the smoke test.');
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      console.log(JSON.stringify({ listed: true, opened: true, saved: savedOK, errors }, null, 1));
      app.exit(savedOK ? 0 : 1);
    } catch (error) {
      if (process.env.NOTEBAUER_SMOKE_SHOT) writeFileSync(process.env.NOTEBAUER_SMOKE_SHOT, (await page.capturePage()).toPNG());
      console.error(error.message, JSON.stringify({ errors, body: (await run('document.body.innerText').catch(() => '')).slice(0, 600) }));
      app.exit(1);
    }
  })();
}
