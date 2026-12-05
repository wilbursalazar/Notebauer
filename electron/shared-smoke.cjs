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
      stdio: 'inherit', timeout: 45000,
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
  writeFileSync(path.join(exposition, 'Layout.md'), '# Chapter One\n\nFirst introduction.\n\n## Earlier\n\nA subsection.\n\n# Chapter Two\n\nSecond introduction.\n\n## Later\n\nA later subsection.\n');
  const annotation = '[Fieldwork](zotero://select/library/items/BOOK), [41](zotero://open-pdf/library/items/PDF?page=41&annotation=MARK).';
  const secondSource = '[Second study](zotero://select/library/items/SECOND), 19.';
  writeFileSync(path.join(vault, 'Reference.md'), `---\nuid: reference\n---\n# Reference\n\nRead alongside the manuscript[^notes].\n\n[^notes]: ${annotation}\n[^other]: ${secondSource}\n`);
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
    const run = async code => {
      try { return await page.executeJavaScript(code); }
      catch (error) { throw new Error(`Renderer check failed: ${code}`, { cause: error }); }
    };
    const stackOrder = '[...document.querySelectorAll(".research-card")].map(button => button.textContent).join()';
    const drop = (from, card, to, target) => run(`(([from, card, to, target]) => {
      const transfer = new DataTransfer();
      const source = [...document.querySelectorAll(from)].find(button => button.textContent === card);
      const destination = [...document.querySelectorAll(to)].find(button => button.textContent === target);
      source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      destination.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      destination.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    })(${JSON.stringify([from, card, to, target])})`);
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
    assert.match(await run('document.querySelector("nav").textContent'), /ExpositionDraftChapter OneCardsField NoteReference/);
    const openLayout = '[...document.querySelectorAll("nav[aria-label=\'Vault library\'] button")].find(button => button.textContent === "Chapter One").click()';
    const selectChapter = title => run(`[...document.querySelectorAll(".exposition-chapters button")].find(button => button.textContent === ${JSON.stringify(title)}).click()`);
    const currentChapter = 'document.querySelector(".exposition-chapters [aria-current=location]")?.textContent';
    const activeStack = 'document.querySelector(".exposition-research h3")?.textContent';
    const paneWidth = selector => `document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().width`;
    const outlineWidth = paneWidth('#exposition-outline');
    const researchWidth = paneWidth('#exposition-research');
    const writerWidth = paneWidth('.exposition-writing');
    window.setContentSize(1200, 740);
    await run(openLayout);
    await waitFor(`${outlineWidth} === 210 && ${researchWidth} === 300`);
    await selectChapter('Chapter One');
    await waitFor(`${currentChapter} === 'Chapter One' && ${activeStack} === 'Chapter One'`);
    await selectChapter('Chapter Two');
    await waitFor(`${currentChapter} === 'Chapter Two' && ${activeStack} === 'Chapter Two'`);
    assert.equal(await run('document.activeElement.classList.contains("cm-content")'), true);

    const outlineHandle = '[aria-label="Resize Outline"]';
    const researchHandle = '[aria-label="Resize Research"]';
    const handle = await run(`(() => {
      const box = document.querySelector(${JSON.stringify(outlineHandle)}).getBoundingClientRect();
      return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
    })()`);
    page.sendInputEvent({ type: 'mouseMove', ...handle });
    page.sendInputEvent({ type: 'mouseDown', ...handle, button: 'left', clickCount: 1 });
    page.sendInputEvent({ type: 'mouseMove', x: handle.x + 35, y: handle.y, modifiers: ['leftButtonDown'] });
    page.sendInputEvent({ type: 'mouseUp', x: handle.x + 35, y: handle.y, button: 'left', clickCount: 1 });
    await waitFor(`${outlineWidth} === 245 && ${researchWidth} === 300`);
    await run(`document.querySelector(${JSON.stringify(researchHandle)}).focus()`);
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Left' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Left' });
    await waitFor(`${researchWidth} === 316`);
    window.setContentSize(820, 740);
    await waitFor(`innerWidth <= 820 && ${writerWidth} >= 320 && ${outlineWidth} < 245`);
    window.setContentSize(1200, 740);
    await waitFor(`${outlineWidth} === 245 && ${researchWidth} === 316`);

    page.reload();
    await waitFor('document.querySelector("nav")?.textContent.includes("Chapter One")');
    await run(openLayout);
    await waitFor(`${outlineWidth} === 245 && ${researchWidth} === 316`);
    await run(`document.querySelector(${JSON.stringify(outlineHandle)}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await run(`document.querySelector(${JSON.stringify(researchHandle)}).focus()`);
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await waitFor(`${outlineWidth} === 210 && ${researchWidth} === 300`);
    await run('[...document.querySelectorAll("nav button")].find(button => button.textContent === "Draft").click()');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("Manuscript content")');
    assert.deepEqual(await run('[...document.querySelectorAll(".outline-heading")].map(button => button.textContent)'), ['Draft', 'Background', 'Sources', 'Evidence']);
    await run('[...document.querySelectorAll(".exposition-outline button")].find(button => button.textContent === "Background").click()');
    await waitFor('document.querySelector(".exposition-outline [aria-current=location]")?.textContent === "Background"');
    await waitFor(`${stackOrder} === "Reference"`);
    await run('document.querySelector(".research-card").click()');
    await waitFor('document.querySelector(".exposition-research article pre")?.textContent.includes("Read alongside the manuscript")');
    assert.match(await run('document.querySelector(".cm-content").textContent'), /Manuscript content/);
    await drop('nav[aria-label="Vault library"] button', 'Field Note', '.outline-heading', 'Evidence');
    await run('[...document.querySelectorAll(".exposition-outline button")].find(button => button.textContent === "Evidence").click()');
    await waitFor(`${stackOrder} === "Field Note"`);
    const [board] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(board.piles.find(pile => pile.id === background).retainedMetadata, true);
    const field = board.pins.find(pin => pin.path === 'Field Note');
    assert.equal(field.pileID, board.piles.find(pile => pile.title === 'Evidence').id);
    const originalCard = readFileSync(path.join(vault, 'Field Note.md'), 'utf8');
    await drop('nav[aria-label="Vault library"] button', 'Reference', '.research-card', 'Field Note');
    await waitFor(`${stackOrder} === "Reference,Field Note"`);
    await drop('.research-card', 'Field Note', '.research-card', 'Reference');
    await waitFor(`${stackOrder} === "Field Note,Reference"`);
    const [ordered] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(ordered.pins.find(pin => pin.pileID === field.pileID).id, field.id);
    await drop('.research-card', 'Field Note', '.outline-heading', 'Background');
    await waitFor('document.querySelector(".exposition-research h3")?.textContent === "Background"');
    const [transferred] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(transferred.pins.find(pin => pin.id === field.id).pileID, background);
    assert.equal(transferred.pins.filter(pin => pin.path === 'Field Note').length, 1);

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
    assert.equal(await run('[...document.querySelectorAll(".exposition-divider")].every(handle => !handle.getBoundingClientRect().width)'), true);
    await run('document.querySelector("[aria-controls=exposition-outline]").click()');
    await waitFor(`document.querySelector('[aria-label="Move Background earlier"]')?.getBoundingClientRect().width >= 44`);
    await run(`document.querySelector('[aria-label="Move Background earlier"]').click()`);
    await waitFor('[...document.querySelectorAll(".outline-heading")].map(button => button.textContent).join() === "Draft,Background,Sources,Evidence"');
    assert.match(readFileSync(manuscript, 'utf8'), /## Background[\s\S]*### Sources[\s\S]*## Evidence/);
    await run('[...document.querySelectorAll(".outline-heading")].find(button => button.textContent === "Evidence").click()');
    await run('[...document.querySelectorAll(".shared-workspace > header button")].find(button => button.textContent === "Research").click()');
    await waitFor('document.querySelector("#exposition-research").getBoundingClientRect().width > 0 && document.querySelector(".shared-markdown").getBoundingClientRect().width === 0');
    await run('[...document.querySelectorAll(".exposition-research button")].find(button => button.textContent === "Add Card…").click()');
    await run('const picker = document.querySelector(".exposition-research select"); picker.value = "Field Note.md"; picker.dispatchEvent(new Event("change", { bubbles: true }));');
    await waitFor(`${stackOrder} === "Reference,Field Note"`);
    await run(`document.querySelector('[aria-label="Arrange Field Note"]').click()`);
    await waitFor('document.querySelector(".research-arrange button")?.getBoundingClientRect().height >= 44');
    await run('[...document.querySelectorAll(".research-arrange button")].find(button => button.textContent === "Move Earlier").click()');
    await waitFor(`${stackOrder} === "Field Note,Reference"`);
    await run(`document.querySelector('[aria-label="Arrange Field Note"]').click()`);
    await run('const destination = document.querySelector(".research-arrange select"); destination.value = "Background"; destination.dispatchEvent(new Event("change", { bubbles: true }));');
    await waitFor('document.querySelector(".exposition-research h3")?.textContent === "Background"');
    const [merged] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(merged.pins.filter(pin => pin.path === 'Field Note').length, 1);
    assert.equal(merged.pins.find(pin => pin.path === 'Field Note').id, field.id);
    assert.equal(readFileSync(path.join(vault, 'Field Note.md'), 'utf8'), originalCard);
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

    await run('[...document.querySelectorAll(".outline-heading")].find(button => button.textContent === "Background").click()');
    await run('document.querySelector("[aria-controls=exposition-research]").click()');
    await run('[...document.querySelectorAll(".research-card")].find(button => button.textContent === "Reference").click()');
    await waitFor('document.querySelector(".research-insert-actions")?.textContent.includes("Insert Passage")');
    await run('[...document.querySelectorAll(".research-insert-actions button")].find(button => button.textContent === "Insert Passage").click()');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    const passage = readFileSync(manuscript, 'utf8');
    assert.match(passage, /## Background\r\n\r\nRead alongside the manuscript\[\^1\]\.\r\n\r\n### Sources/);
    assert.ok(passage.endsWith(`[^1]: ${annotation}\r\n`));
    assert.equal(await run('document.activeElement.classList.contains("cm-content")'), true);

    await run('document.querySelector("[aria-controls=exposition-research]").click()');
    await run('[...document.querySelectorAll(".research-insert-actions button")].find(button => button.textContent === "Cite…").click()');
    await waitFor('document.querySelectorAll(".research-citations button").length === 2');
    await run('[...document.querySelectorAll(".research-citations button")].find(button => button.textContent.startsWith("Second study")).click()');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    assert.ok(readFileSync(manuscript, 'utf8').endsWith(`[^2]: ${secondSource}\r\n`));
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers });
    await waitFor('["Unsaved changes", "Saving…"].includes(document.querySelector("[role=status]")?.textContent)');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    assert.equal(readFileSync(manuscript, 'utf8'), passage);

    await run('document.querySelector("[aria-controls=exposition-research]").click()');
    await run('[...document.querySelectorAll(".research-insert-actions button")].find(button => button.textContent === "Insert Link").click()');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    assert.match(readFileSync(manuscript, 'utf8'), /\[\[Reference\]\]/);
    await run('document.querySelector(".cm-content").focus()');
    page.insertText('Saved edit ');
    await waitFor('document.querySelector("[role=status]")?.textContent === "Saved"');
    assert.match(readFileSync(manuscript, 'utf8'), /^\uFEFF[\s\S]*Saved edit /);
    assert.doesNotMatch(readFileSync(manuscript, 'utf8'), /(?<!\r)\n/);

    const selectBackground = async () => {
      await run('document.querySelector("[aria-controls=exposition-outline]").click()');
      await run('[...document.querySelectorAll(".outline-heading")].find(button => button.textContent === "Background").click()');
      await waitFor('document.querySelector(".exposition-outline [aria-current=location]")?.textContent === "Background"');
    };
    const selectSectionCommand = panel => run(`[...document.querySelectorAll('${panel} .research-arrange button')]
      .find(button => button.textContent === 'Make Section from Card').click()`);
    const sectionCreated = 'document.querySelector("[role=status]")?.textContent === "Created “Reference”."';
    await selectBackground();
    await run('document.querySelector(".shared-workspace > header > button").click()');
    await run('document.querySelector(\'[aria-label="Actions for Reference"]\').click()');
    await waitFor('document.querySelector(".research-arrange button")?.getBoundingClientRect().height >= 44');
    await selectSectionCommand('nav[aria-label="Vault library"]');
    await waitFor(sectionCreated);
    const created = readFileSync(manuscript, 'utf8');
    assert.match(created, /^\uFEFF[\s\S]+### Sources[\s\S]+## Reference\r\n\r\nRead alongside the manuscript\[\^2\]\.\r\n\r\nFrom \[\[Reference\]\]\r\n\r\n## Evidence/);
    assert.ok(created.endsWith(`[^1]: ${annotation}\r\n[^2]: ${annotation}\r\n`));
    const [createdBoard] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    const originalReference = createdBoard.piles.find(pile => pile.title === 'Reference');
    const originalReferencePin = createdBoard.pins.find(pin => pin.pileID === originalReference.id);
    assert.equal(originalReferencePin.uid, 'reference');
    assert.equal(await run('document.querySelector(".shared-markdown").getBoundingClientRect().width > 0'), true);

    await selectBackground();
    await run('document.querySelector("[aria-controls=exposition-research]").click()');
    await run('document.querySelector(\'[aria-label="Arrange Reference"]\').click()');
    externalBoard = undefined;
    fs.rename = async (from, to) => {
      await rename(from, to);
      if (to !== canonicalManuscript || externalBoard) return;
      externalBoard = readFileSync(boardsPath, 'utf8') + '\n';
      writeFileSync(boardsPath, externalBoard);
    };
    try {
      await selectSectionCommand('#exposition-research');
      await waitFor('document.querySelector("[role=status]")?.textContent.includes("Boards changed on disk")');
    } finally {
      fs.rename = rename;
    }
    assert.equal(readFileSync(manuscript, 'utf8'), created);
    assert.equal(readFileSync(boardsPath, 'utf8'), externalBoard);
    await selectSectionCommand('#exposition-research');
    await waitFor(sectionCreated);
    const [reopenedBoard] = JSON.parse(readFileSync(boardsPath, 'utf8'));
    assert.equal(reopenedBoard.piles.find(pile => pile.title === 'Reference (2)').id, originalReference.id);
    assert.equal(reopenedBoard.pins.find(pin => pin.id === originalReferencePin.id).pileID, originalReference.id);
    const newReference = reopenedBoard.piles.find(pile => pile.title === 'Reference');
    assert.notEqual(newReference.id, originalReference.id);
    assert.equal(reopenedBoard.pins.find(pin => pin.pileID === newReference.id).uid, 'reference');
    assert.equal(reopenedBoard.pins.find(pin => pin.uid === 'reference' && pin.pileID === background).pileID, background);

    writeFileSync(manuscript, '# Edited outside Notebauer\n');
    await run('document.querySelector(".cm-content").focus()');
    page.insertText('Conflicting edit ');
    await waitFor('document.querySelector("[role=status]")?.textContent.includes("changed on disk")');
    assert.match(await run('document.querySelector(".cm-content").textContent'), /Conflicting edit /);
    assert.equal(readFileSync(manuscript, 'utf8'), '# Edited outside Notebauer\n');
    console.log('Shared Electron workspace verified pane sizing and chapter navigation, research section creation and rollback, reordering, stack transfers, insertion and undo, and compact controls');
  }

  app.whenReady().then(verify).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
