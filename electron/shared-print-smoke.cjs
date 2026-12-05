const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const profile = mkdtempSync(path.join(tmpdir(), 'notebauer-shared-print-'));
  try {
    const child = spawnSync(require('electron'), [__filename, '--shared-workspace', `--user-data-dir=${profile}`], {
      stdio: 'inherit', timeout: 90000,
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow, dialog } = require('electron');
  const profile = process.argv.find(arg => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
  assert.ok(profile && path.isAbsolute(profile) && path.basename(profile).startsWith('notebauer-shared-print-'));
  app.setPath('userData', profile);
  const vault = path.join(profile, 'Vault');
  const exposition = path.join(vault, 'Workspaces', 'Exposition');
  const batch = path.join(vault, 'Batch');
  const output = path.join(profile, 'Output');
  mkdirSync(exposition, { recursive: true });
  mkdirSync(batch);
  mkdirSync(output);
  writeFileSync(path.join(exposition, 'Book.md'), '# A manuscript\n\nA source for the opening chapter.[^1]\n\n[^1]: A saved field note.\n');
  writeFileSync(path.join(batch, 'Wide.md'), '---\ncard_id: "1"\n---\n# Landscape card\n\nA reference to [[Batch/Tall]].\n');
  writeFileSync(path.join(batch, 'Tall.md'), '---\ncard_id: "2/2"\norientation: portrait\n---\n# Portrait card\n\nA source on the reverse route.\n');
  writeFileSync(path.join(profile, 'last-vault.json'), JSON.stringify(vault));

  const jobs = [];
  dialog.showSaveDialog = async (_owner, { defaultPath }) => ({ canceled: false, filePath: path.join(output, defaultPath) });
  app.on('web-contents-created', (_event, contents) => {
    contents.print = (options, callback) => {
      const width = options.pageSize.width / 25400;
      const height = options.pageSize.height / 25400;
      contents.printToPDF({ preferCSSPageSize: true, pageSize: { width, height } }).then(pdf => {
        writeFileSync(path.join(output, `Print-${jobs.length + 1}.pdf`), pdf);
        jobs.push([width, height]);
        callback(true);
      }, error => callback(false, error.message));
    };
  });
  require('./main.cjs');

  async function verify() {
    const page = BrowserWindow.getAllWindows()[0].webContents;
    page.on('console-message', event => { if (event.level === 'error') console.error(event.message); });
    const run = code => page.executeJavaScript(code);
    const waitFor = async code => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await run(code)) return;
        await wait(75);
      }
      const status = await run('document.querySelector(".shared-print-dialog")?.textContent');
      throw new Error(`Print check timed out: ${code} (${status})`);
    };
    const click = (selector, label) => run(`(([selector, label]) => {
      const target = [...document.querySelectorAll(selector)].find(element => element.textContent.trim() === label);
      if (!target) throw new Error('Cannot find ' + label);
      target.click();
    })(${JSON.stringify([selector, label])})`);
    const buttons = '.shared-print-dialog button';
    const assertPDF = (file, width, height) => {
      const data = readFileSync(file, 'latin1');
      assert.match(data, /^%PDF-/);
      assert.match(data, new RegExp(`/MediaBox\\s*\\[\\s*0(?:\\.0+)?\\s+0(?:\\.0+)?\\s+${width}(?:\\.0+)?\\s+${height}(?:\\.0+)?\\s*\\]`));
    };

    await waitFor('document.querySelector("nav")?.textContent.includes("A manuscript")');
    await click('nav button', 'A manuscript');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("opening chapter")');
    await click('.shared-workspace > header button', 'Print…');
    await waitFor('Boolean(document.querySelector(".shared-print-preview canvas"))');
    assert.equal(await run('[...document.querySelectorAll(".shared-print-dialog .shared-print-settings select")].some(select => select.value === "document")'), true);
    await click(buttons, 'Export PDF');
    await waitFor('document.querySelector(".shared-print-dialog [role=status]").textContent.startsWith("PDF exported")');
    assertPDF(path.join(output, 'Book.pdf'), 612, 792);
    await click(buttons, 'Save PDF Beside Note');
    await waitFor('document.querySelector(".shared-print-dialog [role=status]").textContent.startsWith("Saved Book.pdf")');
    assertPDF(path.join(exposition, 'Book.pdf'), 612, 792);
    await click(buttons, 'Print');
    await waitFor('document.querySelector(".shared-print-dialog [role=status]").textContent === "Sent to printer."');
    assert.deepEqual(jobs, [[8.5, 11]]);

    await run('document.querySelectorAll("input[name=shared-print-scope]")[2].click()');
    await waitFor('[...document.querySelectorAll(".shared-print-settings select")].some(select => select.value === "Batch")');
    await run(`(() => {
      const font = [...document.querySelectorAll('.shared-print-settings label')].find(label => label.textContent.startsWith('Text size')).querySelector('select');
      font.value = '9';
      font.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await click(buttons, 'Print');
    await waitFor('document.querySelector(".shared-print-dialog [role=status]").textContent.startsWith("Sent 2 cards in 2 jobs")');
    assert.deepEqual(jobs, [[8.5, 11], [5, 3], [3, 5]]);
    assertPDF(path.join(output, 'Print-2.pdf'), 360, 216);
    assertPDF(path.join(output, 'Print-3.pdf'), 216, 360);

    await click(buttons, 'Close');
    await click('nav button', 'Portrait card');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("reverse route")');
    await click('.shared-workspace > header button', 'Print…');
    await waitFor('Boolean(document.querySelector(".shared-print-preview canvas"))');
    assert.equal(await run('[...document.querySelectorAll(".shared-print-settings select")].some(select => select.value === "portrait")'), true);
    await click(buttons, 'Export PDF');
    await waitFor('document.querySelector(".shared-print-dialog [role=status]").textContent.startsWith("PDF exported")');
    assertPDF(path.join(output, 'Tall.pdf'), 216, 360);
    await click(buttons, 'Close');
    await click('nav button', 'Landscape card');
    await waitFor('document.querySelector(".cm-content")?.textContent.includes("A reference to")');
    await click('.shared-workspace > header button', 'Print…');
    await waitFor(`Boolean(document.querySelector('.shared-print-preview [aria-label="Open Batch/Tall"]'))`);
    await run(`document.querySelector('.shared-print-preview [aria-label="Open Batch/Tall"]').click()`);
    await waitFor('!document.querySelector(".shared-print-dialog") && document.querySelector(".cm-content")?.textContent.includes("reverse route")');
    console.log('Shared workspace verified PDF previews and links, manuscript export and print, mixed-size batch printing, and saved portrait orientation');
  }

  app.whenReady().then(verify).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
}
