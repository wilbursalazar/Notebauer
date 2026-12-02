const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

if (!process.versions.electron) {
  const { tmpdir } = require('node:os');
  const { spawnSync } = require('node:child_process');
  const scratch = fs.mkdtempSync(path.join(tmpdir(), 'notebauer-editor-benchmark-'));
  try {
    const child = spawnSync(require('electron'), [__filename, process.argv[2] ?? 'cards', scratch], { stdio: 'inherit', timeout: 90000 });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
} else {
  const { app, BrowserWindow, dialog } = require('electron');
  const scratch = process.argv.at(-1);
  const manuscript = process.argv.at(-2) === 'manuscript';
  const root = path.join(scratch, 'Benchmark Vault');
  fs.mkdirSync(path.join(root, 'Research'), { recursive: true });
  if (manuscript) {
    const folder = path.join(root, 'Workspaces', 'Exposition');
    fs.mkdirSync(folder, { recursive: true });
    const section = n => `# Section ${n + 1}\n\n${('A manuscript passage to measure the print preview. '.repeat(10) + '\n\n').repeat(6)}`;
    fs.writeFileSync(path.join(folder, 'Manuscript.md'), Array.from({ length: 60 }, (_, n) => section(n)).join('```typst\n#pagebreak()\n```\n\n'));
  } else {
    for (let n = 0; n < 500; n++) fs.writeFileSync(path.join(root, 'Research', `Card ${n}.md`), `# Card ${n}\n\nA research passage with a [[Research/Card ${(n + 1) % 500}]] reference.\n`);
    fs.writeFileSync(path.join(root, 'Research', 'Benchmark.md'), '# Benchmark\n\nRead **a source** then add a thought.\n\nTags: #benchmark\n\n');
  }
  app.setPath('userData', scratch);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
  require('./main.cjs');
  const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
  app.whenReady().then(async () => {
    const page = BrowserWindow.getAllWindows()[0].webContents;
    const run = code => page.executeJavaScript(code);
    const wait = async condition => {
      for (let i = 0; i < 300; i++) { if (await run(condition)) return; await nap(50); }
      throw new Error('Timed out: ' + condition);
    };
    const summary = values => {
      const sorted = values.toSorted((a, b) => a - b);
      return `median ${sorted[Math.floor(sorted.length / 2)].toFixed(1)} ms, p90 ${sorted[Math.floor((sorted.length - 1) * .9)].toFixed(1)} ms (n=${sorted.length})`;
    };
    await wait('Boolean(window.notebauer && document.querySelector("#open") && !document.querySelector("#open").disabled)');
    const openStart = performance.now();
    await run('document.querySelector("#open").click()');
    if (manuscript) {
      await wait('!document.querySelector("#writing-mode").disabled');
      await run('document.querySelector("#writing-mode").click()');
      const start = performance.now();
      await run('document.querySelector("#cards button").click()');
      await wait('Boolean(document.querySelector("#print-preview-page canvas"))');
      const pages = await run('parseInt(document.querySelector("#preview-pages").textContent, 10)');
      if (pages !== 60) throw new Error(`Expected 60 Typst pages, received ${pages}`);
      const resident = () => run(`(() => {
        const canvases = [...document.querySelectorAll('#print-preview-page canvas')];
        return { canvases: canvases.length, rgbaMiB: (canvases.reduce((total, canvas) => total + canvas.width * canvas.height * 4, 0) / 1048576).toFixed(1) };
      })()`);
      const initial = await resident();
      console.log('60-page manuscript open to first visible raster:', Math.round(performance.now() - start), 'ms', JSON.stringify(initial));
      assert.ok(initial.canvases <= 4, 'First render should allocate only nearby pages');
      const scroll = performance.now();
      await run('document.querySelector("#print-preview-page").scrollTop = document.querySelector("#print-preview-page").scrollHeight');
      await wait('Boolean(document.querySelector("canvas[aria-label=\'Page 60 of 60\']"))');
      const firstLastPage = Math.round(performance.now() - scroll);
      await nap(200);
      const tail = await resident();
      console.log('Jump to the last page raster:', firstLastPage, 'ms', JSON.stringify(tail));
      assert.ok(tail.canvases <= 4, 'Jumping to the end should release distant page rasters');
      const scrollTop = await run('document.querySelector("#print-preview-page").scrollTop');
      await run('document.querySelector(".cm-content").focus()');
      const revision = await run('previewRevision');
      const editStart = performance.now();
      page.insertText('Bench tail edit.');
      await wait(`Number(document.querySelector('#print-preview-page').dataset.revision) > ${revision} && Boolean(document.querySelector("canvas[aria-label='Page 60 of 60']"))`);
      const after = await run('document.querySelector("#print-preview-page").scrollTop');
      assert.ok(Math.abs(after - scrollTop) < 2, 'An edit should preserve the print preview scroll position');
      console.log('Edit while scrolled to the last page:', Math.round(performance.now() - editStart), 'ms', JSON.stringify(await resident()));
      await run('document.querySelector("#print-preview-page").scrollTop = 0');
      await wait('Boolean(document.querySelector("canvas[aria-label=\'Page 1 of 60\']"))');
      assert.equal(await run('Boolean(document.querySelector("canvas[aria-label=\'Page 60 of 60\']"))'), false);
      return;
    }
    await wait('document.querySelector("#card-count")?.textContent === "501 cards" && !document.querySelector("#open").disabled');
    console.log('501-card vault open to interactive list:', Math.round(performance.now() - openStart), 'ms');
    const externalStart = performance.now();
    fs.writeFileSync(path.join(root, 'Research', 'Card 0.md'), '# Updated externally\n\nA research passage with a [[Research/Card 1]] reference.\n');
    await wait('document.querySelector(\'#cards button[title="Research/Card 0.md"]\')?.textContent.includes("Updated externally")');
    console.log('External edit to updated card list:', Math.round(performance.now() - externalStart), 'ms');
    await run('[...document.querySelectorAll("#cards button")].find(button => button.title === "Research/Benchmark.md").click()');
    await wait('Boolean(document.querySelector("#print-preview-page canvas")) && document.activeElement.classList.contains("cm-content")');
    await run(`(() => {
      const target = document.querySelector('#print-preview-page');
      window.previewChanges = 0;
      window.previewKeyTimes = new Map();
      window.previewLatencies = [];
      new MutationObserver(() => {
        if (!target.querySelector('canvas')) return;
        window.previewChanges++;
        const revision = Number(target.dataset.revision);
        if (window.previewKeyTimes.has(revision)) window.previewLatencies.push(performance.now() - window.previewKeyTimes.get(revision));
      }).observe(target, { attributes: true, attributeFilter: ['data-revision'] });
    })()`);
    const timings = [];
    const sentence = ' The quick brown fox jumps over the lazy dog and keeps on typing to test the preview.';
    let expected = '';
    for (const letter of sentence) {
      expected += letter;
      await run(`(() => {
        const target = document.querySelector(".cm-content");
        const start = performance.now();
        window.changeSample = new Promise((resolve, reject) => {
          const timer = setTimeout(() => { observer.disconnect(); reject(new Error("No editor update")); }, 3000);
          const observer = new MutationObserver(() => {
            if (!target.lastElementChild.textContent.endsWith(${JSON.stringify(expected)})) return;
            clearTimeout(timer);
            observer.disconnect();
            window.previewKeyTimes.set(previewRevision, start);
            resolve(performance.now() - start);
          });
          observer.observe(target, { subtree: true, childList: true, characterData: true });
        });
        return true;
      })()`);
      page.insertText(letter);
      timings.push(await run('window.changeSample'));
      if (expected.length < sentence.length) await nap(120);
    }
    const lastKey = performance.now();
    const duringTyping = await run('window.previewChanges');
    const lastRevision = await run('previewRevision');
    await wait(`Number(document.querySelector('#print-preview-page').dataset.revision) === ${lastRevision}`);
    console.log('Keystroke dispatch to change in editor DOM:', summary(timings));
    console.log('Preview canvases published before the last editor update:', duringTyping);
    const previewLatencies = await run('window.previewLatencies');
    if (previewLatencies.length) console.log('Keystroke dispatch to matching preview DOM:', summary(previewLatencies));
    console.log('Last editor update to a new print preview canvas:', Math.round(performance.now() - lastKey), 'ms');
  }).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
}
