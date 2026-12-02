const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, mkdirSync, rmSync, renameSync, writeFileSync, readFileSync } = require('node:fs');
const { once } = require('node:events');
const path = require('node:path');
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const { tmpdir } = require('node:os');
  const scratch = mkdtempSync(path.join(tmpdir(), 'notebauer-desktop-test-'));
  try {
    const child = spawnSync(require('electron'), [__filename, scratch], { stdio: 'inherit', timeout: 90000 });
    if (child.error) throw child.error;
    if (child.signal) throw new Error(`Electron smoke process terminated with ${child.signal}`);
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} else {
  const work = process.argv.at(-1);
  const { app, BrowserWindow, dialog, shell } = require('electron');
  const root = path.join(work, 'Vault');
  const other = path.join(work, 'Second Vault');
  let chosenFolder = root;
  let revealedVault;
  let cancelPrint = false;
  const printJobs = [];
  mkdirSync(path.join(root, 'Research'), { recursive: true });
  mkdirSync(other);
  writeFileSync(path.join(other, 'Only here.md'), '# Only here\n');
  writeFileSync(path.join(root, 'Research', 'First.md'), '---\nuid: abcdefgh\n---\n# First\n\n[[Research/Second#Section|Read next]].[^1]\n\n[^1]: A source\n');
  writeFileSync(path.join(root, 'Research', 'Second.md'), '---\ncard_id: "2/2"\n---\n# Second\n\n## Section\n\nA searchable passage.\n');
  app.setPath('userData', work);
  dialog.showOpenDialog = async (owner, options) => ({ canceled: false, filePaths: [options.properties.includes('openFile') ? path.join(work, 'Draft.pdf') : chosenFolder] });
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(work, 'Draft.pdf') });
  shell.openPath = async folder => { revealedVault = folder; return ''; };
  app.on('web-contents-created', (_event, contents) => {
    contents.print = (options, callback) => {
      const [width, height] = [options.pageSize.width, options.pageSize.height].map(value => value / 25400);
      Promise.all([
        contents.executeJavaScript('({ images: [...document.images].map(image => image.src), sections: [...document.querySelectorAll("section")].map(section => section.textContent.trim()) })'),
        contents.printToPDF({ preferCSSPageSize: true, pageSize: { width, height } }),
      ]).then(([markup, pdf]) => {
        printJobs.push({ ...markup, pdf, width, height });
        callback(!cancelPrint, cancelPrint ? 'Print job canceled' : '');
      }, error => callback(false, error.message));
    };
  });
  require('./main.cjs');
  async function check() {
    const page = BrowserWindow.getAllWindows()[0].webContents;
    page.setBackgroundThrottling(false);
    page.on("console-message", event => { if (event.level === "error") console.error(event.message); });
    const run = async code => { try { return await page.executeJavaScript(code); } catch (error) { throw new Error(code + " failed: " + error.message); } };
    const shortcut = keyCode => {
      const modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
      page.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      page.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };
    const press = (keyCode, modifiers = []) => {
      page.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      page.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    };
    const waitFor = async code => {
      for (let n = 0; n < 200; n++) {
        if (await run(code)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const status = await run('[document.querySelector("#status")?.textContent, document.querySelector("#preview-status")?.textContent, document.querySelector("#pdf-status")?.textContent, document.querySelector("#board-status")?.textContent, typeof editor === "undefined" ? "" : JSON.stringify(editor.text().slice(-80))].join(" | ")');
      throw new Error('UI condition timed out: ' + code + ' (' + status + ')');
    };
    await waitFor('typeof CardFormat !== "undefined" && Boolean(window.notebauer) && !document.querySelector("#open").disabled');
    const width = await run('window.innerWidth');
    if (width < 960) {
      page.setZoomFactor(width / 1000);
      await waitFor('window.innerWidth > 930');
    }
    await run('document.querySelector("#open").click()');
    await waitFor('document.querySelector("#vault-name").textContent === "Vault"');
    await run('document.querySelector("#cards button").click()');
    await waitFor('document.querySelector("#card-title").textContent === "First"');
    await waitFor('Boolean(document.querySelector("#print-preview-page canvas"))');
    assert.match(await run('printed.linkSignature'), /"number":"2\/2"/);
    await run('document.querySelector("#settings").click(); document.querySelector("#print-link-numbers").click(); document.querySelector("#settings-dialog").close();');
    await waitFor('printed.numbers === false && Number(document.querySelector("#print-preview-page").dataset.revision) === previewRevision');
    assert.equal(await run('localStorage.getItem("print-link-numbers")'), 'false');
    await run('document.querySelector("#settings").click(); document.querySelector("#print-link-numbers").click(); document.querySelector("#settings-dialog").close();');
    await waitFor('printed.numbers === true && Number(document.querySelector("#print-preview-page").dataset.revision) === previewRevision');
    const canvasWidth = await run('document.querySelector("#print-preview-page canvas").width');
    const zoom = amount => run(`(() => {
      const sheet = document.querySelector('.print-preview-sheet');
      const rect = sheet.getBoundingClientRect();
      sheet.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: ${amount}, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    })()`);
    await zoom(-24);
    await waitFor(`document.querySelector('#print-preview-page canvas')?.width > ${canvasWidth * 1.2}`);
    await zoom(24);
    await waitFor(`document.querySelector('#print-preview-page canvas')?.width <= ${canvasWidth + 1}`);
    await waitFor('document.querySelector(".nb-heading-1")?.textContent === "First"');
    assert.equal(await run('document.querySelector(".cm-content").textContent.includes("uid: abcdefgh")'), false);
    assert.equal(await run('document.querySelector(".nb-link")?.textContent'), 'Read next');
    await run('document.querySelector("#source-toggle").click()');
    await waitFor('document.querySelector(".nb-source-mode .cm-content")?.textContent.includes("uid: abcdefgh")');
    await run('document.querySelector("#source-toggle").click()');
    await waitFor('document.activeElement.classList.contains("cm-content") && document.activeElement.contentEditable === "true"');
    shortcut('A');
    await waitFor('window.getSelection().toString().includes("First") && !window.getSelection().toString().includes("uid:")');
    page.insertText('Temporary body');
    await waitFor('editor.text() === "---\\nuid: abcdefgh\\n---\\nTemporary body"');
    shortcut('Z');
    await waitFor('document.querySelector("#save").disabled');
    press('Right');
    shortcut('B');
    await waitFor('!document.querySelector("#save").disabled');
    page.insertText('Bold pass');
    await waitFor('[...document.querySelectorAll(".nb-bold")].some(mark => mark.textContent.includes("Bold pass"))');
    shortcut('Z');
    await waitFor('!document.querySelector(".cm-content").textContent.includes("Bold pass")');
    shortcut('Z');
    await waitFor('document.querySelector("#save").disabled');
    page.insertText('[[Sec');
    await waitFor('document.querySelector(".cm-tooltip-autocomplete [role=option]")?.textContent.includes("Research/Second")');
    await run('document.querySelector(".cm-content").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))');
    await waitFor('editor.text().endsWith("[[Second]]")');
    shortcut('Z');
    await waitFor('document.querySelector(".cm-content").textContent.includes("[[Sec")');
    shortcut('Z');
    await waitFor('document.querySelector("#save").disabled');
    page.insertText('Toolbar');
    await waitFor('document.querySelector(".cm-content").textContent.includes("Toolbar")');
    for (let i = 0; i < 'Toolbar'.length; i++) press('Left', ['shift']);
    await waitFor('window.getSelection().toString() === "Toolbar" && Boolean(document.querySelector(".nb-format-tooltip [aria-label=Bold]"))');
    await run('document.querySelector(".nb-format-tooltip [aria-label=Bold]").click()');
    await waitFor('editor.text().endsWith("**Toolbar**") && document.activeElement.classList.contains("cm-content")');
    shortcut('Z');
    await waitFor('editor.text().endsWith("Toolbar")');
    shortcut('Z');
    await waitFor('document.querySelector("#save").disabled');
    await run('document.querySelector("#preview-toggle").click()');
    assert.equal(await run('document.querySelector("#preview [data-wiki]").textContent'), 'Read next');
    assert.equal(await run('document.querySelector("#preview .footnotes li").textContent.includes("A source")'), true);
    await run('document.querySelector("#preview-toggle").click()');
    shortcut(process.platform === 'darwin' ? 'Down' : 'End');
    await waitFor('document.querySelector("[data-live-destination]")?.textContent === "Read next"');
    const point = await run('(() => { const { x, y, width, height } = document.querySelector("[data-live-destination]").getBoundingClientRect(); return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }; })()');
    page.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
    page.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
    await waitFor('document.querySelector("#card-title").textContent === "Second"');
    assert.equal(await run('document.querySelector("#live-editor").hidden'), false);
    assert.match(await run('document.querySelector("#link-count").textContent'), /1 backlinks/);
    if (await require('./typst-print.cjs').findRuntime()) {
      await run('[...document.querySelectorAll("#cards button")].find(button => button.title === "Research/First.md").click()');
      await waitFor('Boolean(document.querySelector(\'button[aria-label="Open Research/Second#Section"]\'))');
      await run('document.querySelector(\'button[aria-label="Open Research/Second#Section"]\').click()');
      await waitFor('document.querySelector("#card-title").textContent === "Second"');
    }
    await run('document.querySelector("#new").click(); document.querySelector("#new-kind").value = "zettel"; document.querySelector("#new-title").value = "Zettel"; document.querySelector("#new-form").requestSubmit()');
    await waitFor('document.querySelector("#card-title").textContent === "Zettel"');
    await run('document.querySelector("#branch").click(); document.querySelector("#new-title").value = "A branch"; document.querySelector("#new-form").requestSubmit()');
    await waitFor('document.querySelector("#card-title").textContent === "A branch"');
    assert.match(readFileSync(path.join(root, 'Zettel', '1a-A branch.md'), 'utf8'), /card_id: "1a"/);
    await run('document.querySelector("#writing-mode").click(); document.querySelector("#new").click(); document.querySelector("#new-title").value = "Draft"; document.querySelector("#new-form").requestSubmit()');
    await waitFor('document.querySelector("#card-title").textContent === "Draft"');
    await waitFor('document.activeElement.classList.contains("cm-content") && document.activeElement.contentEditable === "true"');
    page.insertText('Draft body.');
    await waitFor('!document.querySelector("#save").disabled');
    await run('document.querySelector("#save").click()');
    await waitFor('document.querySelector("#status").textContent === "Saved"');
    assert.equal(readFileSync(path.join(root, 'Workspaces', 'Exposition', 'Draft.md'), 'utf8'), '# Draft\n\nDraft body.');
    await run('document.querySelector("#print-options").click(); document.querySelector("#paper-size").value = "portrait"; document.querySelector("#export-pdf").click()');
    await waitFor('document.querySelector("#status").textContent.startsWith("PDF exported")');
    assert.match(readFileSync(path.join(work, 'Draft.pdf'), 'ascii'), /^%PDF/);
    await run('document.querySelector("#settings").click(); var theme = document.querySelector("#appearance"); theme.value = "harbor"; theme.dispatchEvent(new Event("change")); document.querySelector("#settings-dialog").close()');
    assert.equal(await run('document.documentElement.dataset.appearance'), 'harbor');
    await run('document.querySelector("#quick-open").click(); var query = document.querySelector("#quick-query"); query.value = "searchable"; query.dispatchEvent(new Event("input")); document.querySelector("#quick-results button").click()');
    await waitFor('document.querySelector("#card-title").textContent === "Second"');
    await run('document.querySelector("#boards-open").click()');
    await waitFor('document.querySelector("#boards-dialog").open');
    await run('document.querySelector("#board-new").click(); document.querySelector("#board-name").value = "Reading"; document.querySelector("#board-name-form").requestSubmit()');
    await waitFor('document.querySelector("#board-select option")?.textContent === "Reading"');
    await run('document.querySelector("#board-pin").click()');
    await waitFor('document.querySelector(".board-card")?.textContent.includes("Second")');
    let board = JSON.parse(readFileSync(path.join(root, '.kaster-boards.json'), 'utf8'))[0];
    assert.deepEqual(board.pins[0].position, [20, 20]);
    assert.equal(board.pins[0].path, 'Research/Second');
    await run('document.querySelector("#board-freeform").click()');
    await waitFor('document.querySelector("#board-canvas").classList.contains("freeform")');
    board = JSON.parse(readFileSync(path.join(root, '.kaster-boards.json'), 'utf8'))[0];
    assert.equal(board.freeform, true);
    await run('document.querySelector("#boards-close").click(); document.querySelector("#media-open").click(); document.querySelector("#media-import").click()');
    await waitFor('document.querySelector("#pdf-page").textContent === "1 / 1"');
    await run('var range = document.createRange(); range.selectNodeContents(document.querySelector("#pdf-sheet .textLayer span")); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);');
    await waitFor('!document.querySelector("#pdf-mark").disabled');
    await run('document.querySelector("#pdf-note").value = "Reader note"; document.querySelector("#pdf-mark").click()');
    await waitFor('document.querySelector("#pdf-status").textContent === "Highlight saved"');
    await run('document.querySelector("#pdf-highlights li button:last-child").click()');
    await waitFor('document.querySelector("#card-title").textContent === "Draft"');
    assert.match(readFileSync(path.join(root, 'Research', 'Draft.md'), 'utf8'), /Reader note/);
    await run('document.querySelector("#preview-toggle").click(); document.querySelector("#preview [data-link]").click()');
    await waitFor('Boolean(document.querySelector("#pdf-sheet .pdf-mark.focused"))');
    await run('document.querySelector("#pdf-close").click()');
    await waitFor('!document.querySelector("#new").disabled');
    await run('document.querySelector("#new").click(); document.querySelector("#new-kind").value = "todo"; document.querySelector("#new-title").value = "Tasks"; document.querySelector("#new-form").requestSubmit()');
    await waitFor('document.querySelector("#card-title").textContent === "Tasks"');
    await run('var task = document.querySelector(".todo-row input"); task.value = "File citation"; task.dispatchEvent(new Event("input")); document.querySelector(".todo-row input[type=checkbox]").click(); document.querySelector("#save").click()');
    await waitFor('document.querySelector("#status").textContent === "Saved"');
    assert.match(readFileSync(path.join(root, 'Workspaces', 'To-Dos', 'Tasks.md'), 'utf8'), /- \[x\] File citation/);
    await run('var task = document.querySelector(".todo-row input"); task.value = "Save before switching"; task.dispatchEvent(new Event("input"));');
    await waitFor('!document.querySelector("#save").disabled');
    chosenFolder = other;
    const chooseVault = value => run(`(() => {
      const menu = document.querySelector('#vault-menu');
      menu.value = ${JSON.stringify(value)};
      menu.dispatchEvent(new Event('change'));
    })()`);
    await chooseVault('choose');
    await waitFor('document.querySelector("#vault-name").textContent === "Second Vault"');
    assert.match(readFileSync(path.join(root, 'Workspaces', 'To-Dos', 'Tasks.md'), 'utf8'), /Save before switching/);
    assert.deepEqual(await run('[...document.querySelectorAll("#vault-menu optgroup option")].map(option => option.textContent)'), ['Second Vault', 'Vault']);
    await chooseVault('reveal');
    await waitFor('!document.querySelector("#vault-menu").disabled');
    assert.equal(path.basename(revealedVault), 'Second Vault');
    const firstVault = await run('document.querySelector("#vault-menu optgroup option:nth-child(2)").value');
    const externalDir = path.join(other, 'Imported');
    mkdirSync(externalDir);
    writeFileSync(path.join(externalDir, 'Outside.md'), '# Outside\n\n[[Only here]]\n');
    await waitFor('Boolean(document.querySelector(\'#cards button[title="Imported/Outside.md"]\'))');
    renameSync(externalDir, path.join(other, 'Moved'));
    await waitFor('!document.querySelector(\'#cards button[title="Imported/Outside.md"]\') && Boolean(document.querySelector(\'#cards button[title="Moved/Outside.md"]\'))');
    await run('document.querySelector(\'#cards button[title="Only here.md"]\').click()');
    await waitFor('document.querySelector("#card-title").textContent === "Only here"');
    assert.match(await run('document.querySelector("#link-count").textContent'), /1 backlinks/);
    renameSync(path.join(other, 'Moved', 'Outside.md'), path.join(other, 'Moved', 'outside.md'));
    await waitFor('!document.querySelector(\'#cards button[title="Moved/Outside.md"]\') && Boolean(document.querySelector(\'#cards button[title="Moved/outside.md"]\'))');
    writeFileSync(path.join(other, 'Only here.tmp'), '# Updated on disk\n');
    renameSync(path.join(other, 'Only here.tmp'), path.join(other, 'Only here.md'));
    await waitFor('document.querySelector("#card-title").textContent === "Updated on disk"');
    rmSync(path.join(other, 'Moved', 'outside.md'));
    await waitFor('!document.querySelector(\'#cards button[title="Moved/outside.md"]\') && document.querySelector("#link-count").textContent.includes("0 backlinks")');
    assert.equal(await run('document.querySelector("#save").disabled'), true);
    await waitFor('document.activeElement.classList.contains("cm-content") && document.activeElement.contentEditable === "true"');
    page.insertText('Unsaved edit');
    await waitFor('!document.querySelector("#save").disabled');
    writeFileSync(path.join(other, 'Only here.md'), '# External edit\n');
    await waitFor('document.querySelector("#status").textContent.includes("Your unsaved edits are still open")');
    assert.match(await run('editor.text()'), /Unsaved edit/);
    await chooseVault(firstVault);
    await waitFor('!document.querySelector("#vault-menu").disabled && document.querySelector("#status").textContent.includes("Copy your edits")');
    assert.equal(await run('document.querySelector("#vault-name").textContent'), 'Second Vault');
    assert.match(await run('editor.text()'), /Unsaved edit/);
    writeFileSync(path.join(other, 'Only here.md'), '# Updated on disk\n');
    await chooseVault(firstVault);
    await waitFor('document.querySelector("#vault-name").textContent === "Vault"');
    const reloaded = once(page, 'did-finish-load');
    page.reload();
    await reloaded;
    await waitFor('document.querySelector("#vault-name")?.textContent === "Vault"');
    assert.deepEqual(await run('[...document.querySelectorAll("#vault-menu optgroup option")].map(option => option.textContent)'), ['Vault', 'Second Vault']);
    writeFileSync(path.join(other, 'Wrong Vault.md'), '# Wrong Vault\n');
    writeFileSync(path.join(root, 'Right Vault.md'), '# Right Vault\n');
    await waitFor('Boolean(document.querySelector(\'#cards button[title="Right Vault.md"]\'))');
    assert.equal(await run('Boolean(document.querySelector(\'#cards button[title="Wrong Vault.md"]\'))'), false);
    const outside = path.join(work, 'Drop source');
    mkdirSync(outside);
    const note = path.join(outside, 'Reading.txt');
    const dropPDF = path.join(outside, 'Image (1).pdf');
    const illustration = path.join(outside, 'Illustration.svg');
    const ignored = path.join(outside, 'Ignored.zip');
    mkdirSync(path.join(outside, 'Folder'));
    writeFileSync(path.join(outside, 'Folder', 'Nested.md'), '# Nested\n');
    writeFileSync(note, '# Dropped reading\n');
    writeFileSync(dropPDF, readFileSync(path.join(work, 'Draft.pdf')));
    writeFileSync(illustration, '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>');
    writeFileSync(ignored, 'left untouched');
    page.debugger.attach('1.3');
    async function dropOn(selector, files) {
      const point = await run(`(() => {
        const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + Math.min(15, box.height / 2)) };
      })()`);
      const data = { items: [], files, dragOperationsMask: 16 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await page.debugger.sendCommand('Input.dispatchDragEvent', { type, ...point, data });
      }
    }
    await dropOn('#folder-list button[data-folder="Research"]', [note, ignored, path.join(outside, 'Folder')]);
    await waitFor('document.querySelector("#status").textContent.includes("Moved 2 items")');
    assert.equal(existsSync(note), false);
    assert.equal(existsSync(ignored), true);
    assert.equal(readFileSync(path.join(root, 'Research', 'Reading.md'), 'utf8'), '# Dropped reading\n');
    assert.equal(readFileSync(path.join(root, 'Research', 'Folder', 'Nested.md'), 'utf8'), '# Nested\n');
    writeFileSync(note, '# Second dropped reading\n');
    await run('document.querySelector(\'#cards button[title="Research/Reading.md"]\').click()');
    await waitFor('document.querySelector("#card-title").textContent === "Dropped reading"');
    await dropOn('#live-editor', [note, dropPDF, illustration]);
    page.debugger.detach();
    await waitFor('editor.text().includes("[[Research/Reading 2]]") && editor.text().includes("../Attachments/Image%20%281%29.pdf") && editor.text().includes("../Attachments/Illustration.svg")');
    assert.equal(existsSync(dropPDF), false);
    assert.equal(existsSync(path.join(root, 'Attachments', 'Image (1).pdf')), true);
    assert.equal(existsSync(path.join(work, 'Draft.pdf')), true);
    await run('document.querySelector("#preview-toggle").click(); [...document.querySelectorAll("#preview [data-link]")].find(link => link.textContent === "Illustration.svg").click()');
    await waitFor('!document.querySelector("#vault-menu").disabled');
    assert.equal(path.basename(revealedVault), 'Illustration.svg');
    await run('[...document.querySelectorAll("#preview [data-link]")].find(link => link.textContent === "Image (1).pdf").click()');
    await waitFor('document.querySelector("#pdf-title").textContent === "Image (1).pdf" && document.querySelector("#pdf-page").textContent === "1 / 1"');
    await run('document.querySelector("#pdf-close").click()');
    await run('document.querySelector("#save").click()');
    await waitFor('document.querySelector("#status").textContent === "Saved"');
    const batch = [
      { id: 'Batch/10-Tenth.md', text: '# Tenth\n' },
      { id: 'Batch/Nested/2-Second.md', text: '# Second in batch\n' },
      { id: 'Batch/3-Portrait.md', text: '---\norientation: "portrait" # card override\n---\n# Portrait\n' },
    ];
    mkdirSync(path.join(root, 'Batch', 'Nested'), { recursive: true });
    for (const { id, text } of batch) writeFileSync(path.join(root, id), text);
    await waitFor('Boolean(document.querySelector(\'#cards button[title="Batch/3-Portrait.md"]\'))');
    await run('document.querySelector(\'#cards button[title="Batch/3-Portrait.md"]\').click()');
    await waitFor('document.querySelector("#card-title").textContent === "Portrait"');
    assert.equal(await run('document.querySelector("#preview-size").value'), 'portrait');
    await run('document.querySelector("#print-options").click(); document.querySelector("#save-pdf-beside").click()');
    await waitFor('document.querySelector("#status").textContent.startsWith("Saved 3-Portrait.pdf")');
    assert.match(readFileSync(path.join(root, 'Batch', '3-Portrait.pdf')).toString('ascii', 0, 5), /^%PDF/);
    assert.equal(printJobs.length, 0);
    await run('document.querySelector("#print-options").click()');
    await waitFor('!document.querySelector("#print-folder-scope").disabled');
    await run('document.querySelector("#print-folder-scope").click(); document.querySelector("#print-folder").value = "Batch"; document.querySelector("#print-font").value = "8"; document.querySelector("#print").click()');
    await waitFor('document.querySelector("#status").textContent.includes("Sent 3 cards to the printer in 2 jobs")');
    assert.deepEqual(printJobs.map(({ width, height }) => [width, height]), [[5, 3], [3, 5]]);
    const { findRuntime, renderVectorPages } = require('./typst-print.cjs');
    const runtime = await findRuntime();
    for (const [index, expected] of [[batch[1], batch[0]], [batch[2]]].entries()) {
      const { images, sections, pdf } = printJobs[index];
      assert.match(pdf.toString('latin1'), new RegExp(`/Count\\s+${expected.length}\\b`));
      if (runtime) {
        const vectors = await renderVectorPages(expected, index ? 'portrait' : 'landscape', runtime, { fontSize: 8 });
        assert.deepEqual(images.map(image => Buffer.from(image.split(',')[1], 'base64')), vectors);
      } else assert.deepEqual(sections, index ? ['Portrait'] : ['Second in batch', 'Tenth']);
    }
    const history = path.join(work, 'last-print.json');
    const stamp = readFileSync(history, 'utf8');
    await new Promise(resolve => setTimeout(resolve, 30));
    writeFileSync(path.join(root, batch[0].id), '# Changed after printing\n');
    await run('document.querySelector("#print-options").click()');
    await waitFor('document.querySelector("#print-changed-label").textContent.endsWith("(1)")');
    cancelPrint = true;
    await run('document.querySelector("#print-changed").click(); document.querySelector("#print").click()');
    await waitFor('document.querySelector("#status").textContent === "Batch print canceled."');
    assert.equal(printJobs.length, 3);
    assert.equal(readFileSync(history, 'utf8'), stamp);
    await run('var size = document.querySelector("#preview-size"); size.value = "landscape"; size.dispatchEvent(new Event("change"));');
    await waitFor('document.querySelector("#status").textContent === "Saved"');
    assert.match(readFileSync(path.join(root, batch[2].id), 'utf8'), /orientation: landscape/);
    await run('document.querySelector(\'#cards button[title="Research/First.md"]\').click()');
    await waitFor('document.querySelector("#card-title").textContent === "First"');
    await run('document.querySelector(\'#cards button[title="Batch/3-Portrait.md"]\').click()');
    await waitFor('document.querySelector("#card-title").textContent === "Portrait" && document.querySelector("#preview-size").value === "landscape"');
    await run('editor.insertText("\\nDraft body", editor.text().length); var size = document.querySelector("#preview-size"); size.value = "portrait"; size.dispatchEvent(new Event("change"));');
    assert.match(await run('editor.text()'), /orientation: portrait[\s\S]*Draft body/);
    assert.match(readFileSync(path.join(root, batch[2].id), 'utf8'), /orientation: landscape/);
    await run('document.querySelector("#save").click()');
    await waitFor('document.querySelector("#status").textContent === "Saved"');
    assert.match(readFileSync(path.join(root, batch[2].id), 'utf8'), /orientation: portrait[\s\S]*Draft body/);
    console.log('Electron smoke passed: edits, navigation, print and export, boards, reader, structured cards, vault switching, external changes, file drops, and mixed-orientation batch printing');
  }
  app.whenReady().then(check).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
}

