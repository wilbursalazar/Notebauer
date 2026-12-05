const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-shared-smoke-'));
  try {
    const child = spawnSync(require('electron'), [__filename, '--shared-workspace', `--user-data-dir=${profile}`], {
      stdio: 'inherit', timeout: 30000,
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow } = require('electron');
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.isAbsolute(profile) && path.basename(profile).startsWith('notebauer-shared-smoke-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Vault');
  const exposition = path.join(vault, 'Workspaces', 'Exposition');
  const manuscript = path.join(exposition, 'Draft.md');
  mkdirSync(exposition, { recursive: true });
  writeFileSync(manuscript, '\uFEFF# Draft\r\n\r\nManuscript content\r\n');
  writeFileSync(path.join(vault, 'Reference.md'), '# Reference\n');
  writeFileSync(path.join(profile, 'last-vault.json'), JSON.stringify(vault));
  require('./main.cjs');

  async function verify() {
    const page = BrowserWindow.getAllWindows()[0].webContents;
    const run = code => page.executeJavaScript(code);
    const waitFor = async (code) => {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await run(code)) return;
        await wait(70);
      }
      throw new Error(`Shared workspace check timed out: ${code}`);
    };
    await waitFor('document.querySelector("nav")?.textContent.includes("Draft")');
    assert.match(page.getURL(), /\/workspace\/index\.html$/);
    assert.equal(await run('typeof require'), 'undefined');
    assert.match(await run('document.querySelector("nav").textContent'), /ExpositionDraftCardsReference/);
    await run('[...document.querySelectorAll("nav button")].find(button => button.textContent === "Draft").click()');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("Manuscript content")');
    await run('document.querySelector(".cm-content").focus()');
    page.insertText('Saved edit ');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    assert.match(readFileSync(manuscript, 'utf8'), /^\uFEFF[\s\S]*Saved edit /);
    assert.doesNotMatch(readFileSync(manuscript, 'utf8'), /(?<!\r)\n/);

    writeFileSync(manuscript, '# Edited outside Notebauer\n');
    await run('document.querySelector(".cm-content").focus()');
    page.insertText('Conflicting edit ');
    await waitFor('document.querySelector("[role=status]")?.textContent.includes("changed on disk")');
    assert.match(await run('document.querySelector(".cm-content").textContent'), /Conflicting edit /);
    assert.equal(readFileSync(manuscript, 'utf8'), '# Edited outside Notebauer\n');
    console.log('Shared Electron workspace saved a manuscript and protected an outside edit');
  }

  app.whenReady().then(verify).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
