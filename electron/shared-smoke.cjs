const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } = require('node:fs');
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
  const boardsPath = path.join(vault, '.kaster-boards.json');
  const background = '8D135889-24D9-4DAE-B3CF-BC6E07D4137C';
  mkdirSync(exposition, { recursive: true });
  writeFileSync(manuscript, '\uFEFF# Draft\r\n\r\nManuscript content\r\n\r\n## Background\r\n\r\n### Sources\r\n\r\n~~~md\r\n# Sample code\r\n~~~\r\n\r\n## Evidence\r\n');
  writeFileSync(path.join(vault, 'Reference.md'), '---\nuid: reference\n---\n# Reference\n\nRead alongside the manuscript.\n');
  writeFileSync(path.join(vault, 'Field Note.md'), '# Field Note\n\nA card to attach.\n');
  writeFileSync(boardsPath, JSON.stringify([{
    id: '151EC020-8618-423C-BFAA-08CDD1CDCD48', name: 'Exposition · Draft', manuscript: 'Workspaces/Exposition/Draft.md',
    piles: [{ id: background, title: 'Background', position: [20, 20], layer: 0, retainedMetadata: true }],
    pins: [{ id: '6F7518A4-0530-4652-B6E7-894FE0AFB9C0', uid: 'reference', path: 'Previous Reference Name', pileID: background, position: [20, 20] }],
  }]));
  writeFileSync(path.join(profile, 'last-vault.json'), JSON.stringify(vault));
  require('./main.cjs');

  async function verify() {
    const window = BrowserWindow.getAllWindows()[0];
    const page = window.webContents;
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
    assert.match(await run('document.querySelector("nav").textContent'), /ExpositionDraftCardsField NoteReference/);
    await run('[...document.querySelectorAll("nav button")].find(button => button.textContent === "Draft").click()');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("Manuscript content")');
    assert.deepEqual(await run('[...document.querySelectorAll(".outline-heading")].map(button => button.textContent)'), ['Draft', 'Background', 'Sources', 'Evidence']);
    await run('[...document.querySelectorAll(".exposition-outline button")].find(button => button.textContent === "Background").click()');
    await waitFor('document.querySelector(".exposition-outline [aria-current=location]")?.textContent === "Background"');
    await waitFor('document.querySelector(".exposition-research > button")?.textContent === "Reference"');
    await run('document.querySelector(".exposition-research > button").click()');
    await waitFor('document.querySelector(".exposition-research article pre")?.textContent.includes("Read alongside the manuscript")');
    assert.match(await run('document.querySelector(".cm-content").textContent'), /Manuscript content/);
    await run(`(() => {
      const transfer = new DataTransfer();
      const card = [...document.querySelectorAll('nav[aria-label="Vault library"] button')].find(button => button.textContent === 'Field Note');
      const evidence = [...document.querySelectorAll('.exposition-outline button')].find(button => button.textContent === 'Evidence');
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      evidence.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    })()`);
    await run('[...document.querySelectorAll(".exposition-outline button")].find(button => button.textContent === "Evidence").click()');
    await waitFor('document.querySelector(".exposition-research > button")?.textContent === "Field Note"');
    const [board] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(board.piles.find(pile => pile.id === background).retainedMetadata, true);
    assert.equal(board.pins.find(pin => pin.path === 'Field Note').pileID, board.piles.find(pile => pile.title === 'Evidence').id);

    await run(`(() => {
      const transfer = new DataTransfer();
      const heading = [...document.querySelectorAll('.outline-heading')].find(button => button.textContent === 'Background');
      heading.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      document.querySelector('.outline-end').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    })()`);
    await waitFor('document.querySelector("[role=status]")?.textContent === "Section moved"');
    assert.deepEqual(await run('[...document.querySelectorAll(".outline-heading")].map(button => button.textContent)'), ['Draft', 'Evidence', 'Background', 'Sources']);
    assert.match(readFileSync(manuscript, 'utf8'), /^\uFEFF[\s\S]*## Evidence\r\n## Background\r\n\r\n### Sources/);
    assert.equal(JSON.parse(readFileSync(boardsPath, 'utf8'))[0].piles[1].id, background);

    window.setContentSize(700, 720);
    await waitFor('innerWidth <= 800');
    await run('document.querySelector("[aria-controls=exposition-outline]").click()');
    await waitFor(`document.querySelector('[aria-label="Move Background earlier"]')?.getBoundingClientRect().width >= 44`);
    await run(`document.querySelector('[aria-label="Move Background earlier"]').click()`);
    await waitFor('[...document.querySelectorAll(".outline-heading")].map(button => button.textContent).join() === "Draft,Background,Sources,Evidence"');
    assert.match(readFileSync(manuscript, 'utf8'), /## Background[\s\S]*### Sources[\s\S]*## Evidence/);
    await run('[...document.querySelectorAll(".outline-heading")].find(button => button.textContent === "Evidence").click()');
    await run('[...document.querySelectorAll(".shared-workspace > header button")].find(button => button.textContent === "Research").click()');
    await waitFor('document.querySelector("#exposition-research").getBoundingClientRect().width > 0 && document.querySelector(".shared-markdown").getBoundingClientRect().width === 0');
    await run('[...document.querySelectorAll(".exposition-research button")].find(button => button.textContent === "Add Card…").click()');
    await run('const picker = document.querySelector(".exposition-research select"); picker.value = "Reference.md"; picker.dispatchEvent(new Event("change", { bubbles: true }));');
    await waitFor('[...document.querySelectorAll(".exposition-research > button")].some(button => button.textContent === "Reference")');
    await run('[...document.querySelectorAll(".shared-workspace > header button")].find(button => button.textContent === "Research").click()');

    const original = readFileSync(manuscript, 'utf8');
    const canonicalManuscript = realpathSync(manuscript);
    const fs = require('node:fs/promises');
    const rename = fs.rename;
    let externalBoard;
    fs.rename = async (from, to) => {
      await rename(from, to);
      if (to !== canonicalManuscript || externalBoard) return;
      externalBoard = readFileSync(boardsPath, 'utf8') + '\n';
      writeFileSync(boardsPath, externalBoard);
    };
    try {
      await run('document.querySelector("[aria-controls=exposition-outline]").click()');
      await run(`document.querySelector('[aria-label="Move Evidence earlier"]').click()`);
      await waitFor('document.querySelector("[role=status]")?.textContent.includes("Boards changed on disk")');
    } finally {
      fs.rename = rename;
    }
    assert.equal(readFileSync(manuscript, 'utf8'), original);
    assert.equal(readFileSync(boardsPath, 'utf8'), externalBoard);
    await run('document.querySelector("[aria-controls=exposition-outline]").click()');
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
    console.log('Shared Electron workspace verified section reordering, research stacks, compact layout, manuscript saves, and outside edits');
  }

  app.whenReady().then(verify).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
