const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const api = window.notebauer;
const markdown = CardFormat.markdown(window.markdownit, window.markdownitFootnote);
let listing;
let current;
let baseline;
let busy = false;
let actionRevision = 0;
let pendingChanges;
let readingChanges = false;
const vaultOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
let writing = false;
let preview = false;
let structured = false;
let sourceMode = localStorage.getItem('editor-mode') === 'source';
let direction;
let resolveLink;
let knownCards;
let incoming;
let connections;
let previewTimer;
let previewRevision = 0;
let renderingPrint = false;
let printPending = false;
let printed;
let lastCardOrientation = localStorage.getItem('card-orientation') === 'portrait' ? 'portrait' : 'landscape';
let printColor = localStorage.getItem('print-ink') === 'color' ? 'color' : 'black';
let showLinkNumbers = localStorage.getItem('print-link-numbers') !== 'false';
let printLinkLookup;
let printDialogVersion = 0;
let mountedPrint;
let printZoom = 1;
let printAnchor;
let linkCandidates = [];
let reader;
const showBoards = createBoardView(ui, api, () => current, () => [...knownCards.values()], id => perform(() => openCard(id)), setStatus);
const editor = NotebauerEditor.create(ui['live-editor'], {
  nonce: document.querySelector('meta[name="editor-style-nonce"]').content,
  initialSource: sourceMode,
  changed: draftChanged,
  follow: followCardLink,
  candidates: () => linkCandidates,
});

for (const [control, attribute, fallback] of [[ui.appearance, 'appearance', 'system'], [ui['editor-size'], 'editorSize', 'medium']]) {
  control.value = localStorage.getItem(attribute) ?? fallback;
  if (!control.value) control.value = fallback;
  document.documentElement.dataset[attribute] = control.value;
  control.addEventListener('change', () => {
    document.documentElement.dataset[attribute] = control.value;
    localStorage.setItem(attribute, control.value);
  });
}
ui.settings.addEventListener('click', () => ui['settings-dialog'].showModal());
ui['print-link-numbers'].checked = showLinkNumbers;
ui['print-link-numbers'].addEventListener('change', () => {
  showLinkNumbers = ui['print-link-numbers'].checked;
  localStorage.setItem('print-link-numbers', String(showLinkNumbers));
  schedulePrintPreview();
});

function dirty() {
  return Boolean(current && !editor.snapshot().eq(baseline));
}

function setStatus(message, error = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
}

function syncControls() {
  ui.open.disabled = busy;
  ui['vault-menu'].disabled = busy;
  ui['open-empty'].disabled = busy;
  ui.refresh.disabled = busy || !listing;
  ui.new.disabled = busy || !listing;
  ui['boards-open'].disabled = busy || !listing;
  ui['media-open'].disabled = busy || !listing;
  ui['print-options'].disabled = busy || (!current && !listing?.cards.length);
  ui['preview-size'].disabled = busy || !current;
  ui['preview-font'].disabled = !current;
  ui['library-mode'].disabled = busy || !listing;
  ui['writing-mode'].disabled = busy || !listing;
  ui['quick-open'].disabled = busy || !listing;
  ui.search.disabled = !listing;
  ui.folders.disabled = !listing;
  editor.setDisabled(busy);
  ui.save.disabled = busy || !dirty();
}

async function perform(action) {
  if (busy) return;
  actionRevision++;
  busy = true;
  syncControls();
  try {
    await action();
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    busy = false;
    syncControls();
    void refreshVaultChanges();
  }
}

function maySwitch() {
  return !dirty() || window.confirm('Discard the unsaved changes to this card?');
}

function folderOf(id) {
  return id.split('/').slice(0, -1).join('/');
}

function entries() {
  return (writing ? listing?.manuscripts : listing?.cards) ?? [];
}

function rebuildIndex() {
  const all = [...listing.cards, ...listing.manuscripts];
  printLinkLookup = CardFormat.printLinkLookup(listing.cards);
  knownCards = new Map(all.map(card => [card.id, card]));
  connections = CardFormat.connections(markdown, all, connections);
  ({ resolve: resolveLink, incoming } = connections);
  const names = new Map();
  const candidates = [...all.map(({ id, cardID }) => ({ cardID, path: id.replace(/\.md$/i, '') })), ...listing.media.map(file => ({ path: file.id }))];
  for (const candidate of candidates) {
    const name = candidate.path.split('/').at(-1).normalize('NFC').toLowerCase();
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  linkCandidates = candidates.filter(candidate => !/[\[\]|#]/.test(candidate.path)).map(candidate => {
    const name = candidate.path.split('/').at(-1);
    return { label: candidate.path, detail: candidate.cardID ?? '',
      search: candidate.path.normalize('NFC').toLowerCase(),
      destination: names.get(name.normalize('NFC').toLowerCase()) === 1 ? name : candidate.path };
  });
}

function renderList() {
  const query = ui.search.value.trim().toLowerCase();
  const folder = ui.folders.value;
  const cards = entries().filter(card => {
    const cardFolder = folderOf(card.id);
    const inFolder = !folder || (folder === '/' ? !cardFolder : cardFolder === folder || cardFolder.startsWith(`${folder}/`));
    return inFolder && [card.title, card.id, card.cardID ?? '', card.text].some(value => value.toLowerCase().includes(query));
  });
  const noun = writing ? 'manuscript' : 'card';
  ui['card-count'].textContent = listing ? `${cards.length} ${noun}${cards.length === 1 ? '' : 's'}` : '';
  const items = cards.map(card => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const title = document.createElement('span');
    const location = document.createElement('small');
    title.textContent = card.title;
    location.textContent = [card.cardID, folderOf(card.id) || 'Vault root'].filter(Boolean).join(' · ');
    button.title = card.id;
    button.dataset.folder = folderOf(card.id);
    button.append(title);
    if (card.excerpt) {
      const excerpt = document.createElement('small');
      excerpt.className = 'card-excerpt';
      excerpt.textContent = card.excerpt;
      button.append(excerpt);
    }
    button.append(location);
    if (current?.id === card.id) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => perform(() => openCard(card.id)));
    item.append(button);
    return item;
  });
  ui.cards.replaceChildren(...items);
}

function showListing(next) {
  listing = { ...next };
  rebuildIndex();
  ui['vault-name'].textContent = next.name;
  showWorkspace();
}

function showWorkspace() {
  ui['library-mode'].setAttribute('aria-pressed', String(!writing));
  ui['writing-mode'].setAttribute('aria-pressed', String(writing));
  ui.new.textContent = writing ? 'New Manuscript' : 'New Card';
  ui.new.title = ui.new.textContent;
  ui.search.placeholder = writing ? 'Search manuscripts…' : 'Search cards…';
  ui.search.setAttribute('aria-label', writing ? 'Search manuscripts' : 'Search cards');
  const selected = ui.folders.value;
  const folders = [...new Set(entries().map(card => folderOf(card.id) || '/'))].sort();
  ui.folders.replaceChildren(new Option('All folders', ''), ...folders.map(folder => new Option(folder === '/' ? 'Vault root' : folder, folder)));
  ui.folders.value = folders.includes(selected) ? selected : '';
  const folderButtons = [...ui.folders.options].map(option => {
    const button = document.createElement('button');
    button.textContent = option.label;
    button.title = option.label;
    button.dataset.folder = option.value;
    button.setAttribute('aria-pressed', String(option.value === ui.folders.value));
    button.addEventListener('click', () => {
      ui.folders.value = option.value;
      for (const [index, entry] of [...ui['folder-list'].children].entries()) {
        entry.setAttribute('aria-pressed', String(ui.folders.options[index].value === option.value));
      }
      renderList();
    });
    return button;
  });
  ui['folder-list'].replaceChildren(...folderButtons);
  renderList();
}

function renderCard() {
  const text = editor.text();
  const artifact = current ? Artifacts.parse(text) : null;
  const showStructured = structured && !preview && Boolean(artifact);
  ui['artifact-toggle'].hidden = !artifact;
  ui['artifact-toggle'].setAttribute('aria-pressed', String(showStructured));
  ui['artifact-toggle'].textContent = showStructured ? 'Edit Markdown' : 'Structured Editor';
  ui['artifact-editor'].hidden = !showStructured;
  ui['live-editor'].hidden = preview || showStructured;
  ui['source-toggle'].hidden = preview || showStructured;
  ui['source-toggle'].setAttribute('aria-pressed', String(sourceMode));
  ui['source-toggle'].textContent = sourceMode ? 'Live' : 'Source';
  ui.preview.hidden = !preview;
  ui['preview-toggle'].setAttribute('aria-pressed', String(preview));
  ui['preview-toggle'].textContent = preview ? 'Edit Markdown' : 'Preview';
  ui.branch.hidden = !current?.cardID || writing;
  ui.continue.hidden = ui.branch.hidden;
  if (showStructured) Artifacts.render(ui['artifact-editor'], artifact, editor.replaceText);
  if (preview && current) ui.preview.innerHTML = markdown.render(CardFormat.body(text));
  renderConnections();
}

function renderConnections() {
  if (!current) return;
  const text = editor.text();
  const stored = connections.entries.get(current.id);
  const outgoing = !dirty() && stored && stored.text === current.text ? stored.outgoing : CardFormat.references(markdown, text, current.id, resolveLink);
  const backlinks = incoming.get(current.id) ?? [];
  ui.connections.hidden = !outgoing.size && !backlinks.length;
  ui['link-count'].textContent = `${outgoing.size} outgoing · ${backlinks.length} backlinks`;
  const sections = [];
  for (const [label, links] of [['Outgoing', [...outgoing]], ['Backlinks', backlinks]]) {
    if (!links.length) continue;
    const heading = document.createElement('strong');
    heading.textContent = label;
    sections.push(heading);
    for (const id of links) {
      const button = document.createElement('button');
      button.textContent = knownCards.get(id).title;
      button.title = id;
      button.addEventListener('click', () => perform(() => openCard(id)));
      sections.push(button);
    }
  }
  ui['link-list'].replaceChildren(...sections);
}

function showCard(card) {
  const changedCard = !current || current.id !== card?.id;
  const oldOrientation = CardFormat.orientation(current?.text ?? '', lastCardOrientation);
  const orientation = CardFormat.orientation(card?.text ?? '', lastCardOrientation);
  if (!changedCard && oldOrientation !== orientation && !writing) ui['preview-size'].value = orientation;
  current = card;
  ui.card.hidden = !card;
  ui.empty.hidden = Boolean(card);
  const noun = writing ? 'manuscript' : 'card';
  ui['empty-title'].textContent = entries().length ? `Select a ${noun}` : `Create a ${noun}`;
  ui['empty-text'].textContent = entries().length ? `Choose a ${noun} from the library to open it.` : `Use ${ui.new.textContent} to start writing.`;
  ui['open-empty'].hidden = Boolean(listing);
  ui['card-path'].textContent = card?.id ?? '';
  ui['card-title'].textContent = card?.title ?? '';
  baseline = editor.load(card?.text ?? '');
  structured = Boolean(card && Artifacts.parse(editor.text()));
  if (structured) preview = false;
  ui.connections.open = false;
  renderCard();
  renderList();
  if (changedCard) {
    mountedPrint?.dispose();
    mountedPrint = undefined;
    printZoom = 1;
    printAnchor = undefined;
    ui['preview-size'].value = writing ? 'document' : orientation;
    ui['preview-font'].value = writing ? '11' : '9';
    ui['print-preview-page'].replaceChildren();
    delete ui['print-preview-page'].dataset.revision;
    ui['preview-pages'].textContent = '';
    ui['preview-status'].textContent = '';
  }
  schedulePrintPreview(0);
}

function schedulePrintPreview(delay = 0) {
  previewRevision++;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    printPending = true;
    refreshPrintPreview();
  }, delay);
}

async function refreshPrintPreview() {
  if (renderingPrint || !printPending) return;
  printPending = false;
  const width = ui['print-preview-page'].clientWidth - 24;
  if (!current || width < 60) return;
  const revision = previewRevision;
  const id = current.id;
  const diskRevision = current.revision;
  const text = editor.text();
  const format = ui['preview-size'].value;
  const fontSize = Number(ui['preview-font'].value);
  const color = printColor;
  const numbers = showLinkNumbers;
  const links = CardFormat.printLinkMetadata(text, printLinkLookup);
  const linkSignature = JSON.stringify(links);
  const zoom = printZoom;
  const anchor = printAnchor;
  const compatible = () => current?.id === id && current.revision === diskRevision && ui['preview-size'].value === format && Number(ui['preview-font'].value) === fontSize && printZoom === zoom && printColor === color && showLinkNumbers === numbers;
  renderingPrint = true;
  try {
    if (!printed || printed.id !== id || printed.text !== text || printed.format !== format || printed.fontSize !== fontSize || printed.color !== color || printed.linkSignature !== linkSignature || printed.numbers !== numbers) {
      const pdf = await api.previewPDF(id, text, format, { fontSize, color, links, showLinkNumbers: numbers });
      printed = { id, text, format, fontSize, color, linkSignature, numbers, pdf };
    }
    if (!compatible()) return;
    const { preparePreview } = await import('./pdf-preview.mjs');
    const next = await preparePreview(printed.pdf.data, ui['print-preview-page'], {
      fitWidth: format === 'document', zoom, anchor,
      onError(error) { if (mountedPrint === next) ui['preview-status'].textContent = error.message; },
      onFollow(value, wiki) { if (mountedPrint === next && compatible() && previewRevision === revision) followCardLink(value, wiki); },
    });
    if (!compatible()) { next.dispose(); return; }
    mountedPrint?.dispose();
    next.mount();
    mountedPrint = next;
    if (printAnchor === anchor) printAnchor = undefined;
    ui['print-preview-page'].dataset.revision = String(revision);
    ui['preview-pages'].textContent = `${next.count} ${next.count === 1 ? 'page' : 'pages'}`;
    ui['preview-status'].textContent = printed.pdf.engine === 'typst' ? '' : 'Basic PDF layout';
  } catch (error) {
    if (revision === previewRevision) ui['preview-status'].textContent = error.message;
  } finally {
    renderingPrint = false;
    if (printPending) refreshPrintPreview();
  }
}

async function openCard(id, fragment) {
  if ((id !== current?.id || !fragment) && !maySwitch()) return;
  if (id !== current?.id || !fragment) {
    const card = await api.readCard(id);
    writing = listing.manuscripts.some(item => item.id === id);
    showWorkspace();
    showCard(card);
    setStatus('');
  }
  if (fragment) {
    const slug = value => value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
    if (preview || structured) {
      preview = true;
      renderCard();
      const heading = [...ui.preview.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(element => slug(element.textContent) === slug(fragment));
      if (!heading) throw new Error('The linked heading was not found.');
      heading.scrollIntoView({ block: 'start' });
    } else {
      const full = editor.text();
      const body = CardFormat.body(full);
      const tokens = markdown.parse(body, {});
      const index = tokens.findIndex((token, i) => token.type === 'heading_open' && slug(tokens[i + 1].children.map(child => child.meta?.label ?? child.content).join('')) === slug(fragment));
      if (index < 0) throw new Error('The linked heading was not found.');
      const headerLines = full.slice(0, full.length - body.length).split('\n').length - 1;
      editor.revealLine(headerLines + tokens[index].map[0] + 1);
      return;
    }
  }
  const surface = preview ? ui.preview : structured ? ui['artifact-editor'].querySelector('input') : editor;
  surface?.focus({ preventScroll: Boolean(fragment) });
}

function listingStatus(next, message = '') {
  setStatus(next.unreadable ? `${next.unreadable} unreadable ${next.unreadable === 1 ? 'entry was' : 'entries were'} skipped.` : message, Boolean(next.unreadable));
}

async function openPDF(id, page, highlight) {
  if (!reader) {
    const { createPDFView } = await import('./pdf-view.mjs');
    reader = createPDFView(ui, api, id => perform(async () => {
      showListing(await api.listCards());
      await openCard(id);
    }));
  }
  return reader(id, page, highlight);
}

function mediaTarget(value, wiki) {
  const [raw, fragment] = value.split('#', 2);
  const target = wiki ? raw.trim() : decodeURIComponent(raw);
  if (!/\.(?:pdf|epub|png|jpe?g|gif|heic|tiff?|webp|svg)$/i.test(target)) return null;
  const rootPath = target.startsWith('/') || wiki;
  const parts = rootPath ? [] : current.id.split('/').slice(0, -1);
  for (const part of target.split('/').filter(Boolean)) {
    if (part === '..') {
      if (wiki || !parts.length) throw new Error('This attachment link leaves the selected vault.');
      parts.pop();
    } else if (part !== '.') parts.push(part);
  }
  if (!/\.pdf$/i.test(target)) return { id: parts.join('/') };
  let matches = listing.media.filter(item => item.id.toLowerCase() === parts.join('/').toLowerCase());
  if (!matches.length && wiki && parts.length === 1) matches = listing.media.filter(item => item.id.split('/').at(-1).toLowerCase() === parts[0].toLowerCase());
  if (matches.length !== 1) throw new Error('The PDF link does not identify a unique file in the vault.');
  const options = new URLSearchParams(fragment);
  const requested = Number(options.get('page'));
  return { id: matches[0].id, page: Number.isSafeInteger(requested) && requested > 0 ? requested : 1, highlight: options.get('highlight') };
}

function followCardLink(value, wiki) {
  return perform(async () => {
    if (!wiki && /^[a-z][a-z\d+.-]*:/i.test(value)) return api.openExternal(value);
    const media = mediaTarget(value, wiki);
    if (media) return media.page ? openPDF(media.id, media.page, media.highlight) : api.openAttachment(media.id);
    const destination = resolveLink(value, wiki, current.id);
    return openCard(destination.id, destination.fragment);
  });
}

ui['media-open'].addEventListener('click', () => {
  const items = (listing.media ?? []).map(item => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.textContent = item.title;
    button.title = item.id;
    button.addEventListener('click', () => {
      ui['media-dialog'].close();
      perform(() => openPDF(item.id));
    });
    row.append(button);
    return row;
  });
  ui['media-list'].replaceChildren(...items);
  ui['media-dialog'].showModal();
});
ui['media-close'].addEventListener('click', () => ui['media-dialog'].close());
ui['media-import'].addEventListener('click', () => {
  ui['media-dialog'].close();
  return perform(async () => {
    const [id] = await api.importPDF();
    if (!id) return;
    showListing(await api.listCards());
    await openPDF(id);
  });
});

function attachmentLink(id, card) {
  const target = id.split('/');
  const source = card.split('/').slice(0, -1);
  while (source.length && target.length > 1 && source[0] === target[0]) { source.shift(); target.shift(); }
  const label = target.at(-1).replace(/[\\[\]]/g, '\\$&');
  const relative = [...source.map(() => '..'), ...target].map(part => encodeURIComponent(part).replace(/[()]/g, char => char === '(' ? '%28' : '%29')).join('/');
  return `[${label}](${relative})`;
}

api.onFileDrop((x, y) => {
  if (!listing || busy || document.querySelector('dialog[open]')) return null;
  const element = document.elementFromPoint(x, y);
  if (element?.closest('.library')) {
    return { folder: (element.closest('[data-folder]')?.dataset.folder ?? ui.folders.value).replace(/^\/$/, '') };
  }
  if (current && !writing && element?.closest('#live-editor')) {
    return { folder: folderOf(current.id), card: current.id, at: editor.positionAt(x, y) };
  }
  return null;
}, (target, move) => perform(async () => {
  const { items, skipped, failed } = await move();
  const count = items.filter(item => item.moved).length;
  if (count) {
    showListing(await api.listCards());
    if (!current) showCard(null);
  }
  const links = [];
  if (target.card === current?.id && target.card) {
    for (const { id, kind } of items) {
      if (kind === 'attachment') links.push(attachmentLink(id, target.card));
      if (kind === 'note' && id !== target.card) {
        const stem = id.replace(/\.md$/i, '');
        if (!/[\[\]|#]/.test(stem)) links.push(`[[${stem}]]`);
        else links.push(attachmentLink(id, target.card));
      }
    }
    if (links.length) editor.insertText(links.join(' '), target.at);
  }
  const status = [];
  if (count) status.push(`Moved ${count} ${count === 1 ? 'item' : 'items'} into Notebauer.`);
  if (links.length) status.push(`Inserted ${links.length} ${links.length === 1 ? 'link' : 'links'}.`);
  if (skipped.length) status.push(`Left in place: ${skipped.join(', ')}.`);
  if (failed.length) status.push(`Could not move ${failed.map(({ name, message }) => `${name} (${message})`).join(', ')}.`);
  setStatus(status.join(' ') || 'Nothing to move in.', Boolean(failed.length));
}));

function showVault(next) {
  pendingChanges = undefined;
  ui.search.value = '';
  ui.folders.value = '';
  writing = false;
  connections = undefined;
  showListing(next);
  showCard(null);
  const menu = ui['vault-menu'];
  const recent = next.recentVaults.map(({ id, name }) => {
    const option = new Option(name, `vault:${id}`);
    option.title = id;
    return option;
  });
  const group = document.createElement('optgroup');
  group.label = 'Vaults';
  group.append(...recent);
  menu.replaceChildren(group, new Option('Choose Another Folder…', 'choose'), new Option('Show in File Manager', 'reveal'));
  menu.selectedIndex = 0;
  menu.title = recent[0].title;
  menu.hidden = false;
  if (next.watchError) setStatus(`Automatic vault refresh is unavailable. ${next.watchError}`, true);
  else listingStatus(next);
}

function queueVaultChanges(paths) {
  if (pendingChanges === null || paths === null) pendingChanges = null;
  else {
    pendingChanges ??= new Set();
    for (const id of paths) pendingChanges.add(id);
    if (pendingChanges.size > 128) pendingChanges = null;
  }
}

async function refreshVaultChanges() {
  if (busy || readingChanges || pendingChanges === undefined) return;
  const folder = ui['vault-menu'].title;
  let paths = pendingChanges === null ? null : [...pendingChanges];
  if (paths?.some(id => [listing.cards, listing.manuscripts, listing.media].some(group => group.some(entry => entry.id.startsWith(`${id}/`))))) paths = null;
  const action = actionRevision;
  pendingChanges = undefined;
  readingChanges = true;
  try {
    const result = await api.vaultChanges(folder, paths);
    if (!result || folder !== ui['vault-menu'].title) return;
    const displayed = current;
    let disk;
    if (displayed) {
      if (result.changes) disk = result.changes.find(item => item.id === displayed.id)?.entry;
      else if ([...result.listing.cards, ...result.listing.manuscripts].some(item => item.id === displayed.id)) {
        disk = await api.readCard(displayed.id).catch(() => undefined);
      } else disk = null;
    }
    if (folder !== ui['vault-menu'].title) return;
    if (busy || action !== actionRevision) { queueVaultChanges(paths); return; }
    const groups = ['cards', 'manuscripts', 'media'];
    const next = result.listing ?? { ...listing };
    if (result.changes) {
      for (const group of groups) {
        const updates = result.changes.filter(item => item.group === group);
        if (!updates.length) continue;
        const entries = new Map(listing[group].map(entry => [entry.id, entry]));
        let changed = false;
        for (const { id, entry } of updates) {
          const old = entries.get(id);
          if (!entry) changed = entries.delete(id) || changed;
          else if (!old || old.text !== entry.text || old.title !== entry.title) { entries.set(id, entry); changed = true; }
        }
        if (changed) next[group] = [...entries.values()].sort((a, b) => vaultOrder.compare(a.id, b.id));
      }
    }
    if (groups.some(group => next[group] !== listing[group])) {
      showListing(next);
      renderConnections();
      if (current && printed && JSON.stringify(CardFormat.printLinkMetadata(editor.text(), printLinkLookup)) !== printed.linkSignature) schedulePrintPreview();
      if (next.unreadable !== 0 && result.listing) listingStatus(next);
    }
    if (disk && displayed.revision !== disk.revision) {
      if (dirty()) setStatus('This card changed on disk. Your unsaved edits are still open.', true);
      else {
        if (disk.text === displayed.text) current = disk;
        else showCard(disk);
        setStatus('Card refreshed from disk');
      }
    } else if (disk === null) {
      setStatus('This card is missing on disk. Its text is still open.', true);
    }
  } catch (error) {
    if (folder === ui['vault-menu'].title) setStatus(`Could not refresh the vault. ${error.message}`, true);
  } finally {
    readingChanges = false;
    void refreshVaultChanges();
  }
}

api.onVaultChange((folder, paths, error) => {
  if (folder !== ui['vault-menu'].title) return;
  if (error) setStatus(`Automatic vault refresh is unavailable. ${error}`, true);
  queueVaultChanges(paths);
  void refreshVaultChanges();
});

function openVault(id) {
  return perform(async () => {
    await persistCard();
    const next = id ? await api.switchVault(id) : await api.openVault();
    if (next) showVault(next);
  });
}

async function persistCard() {
  if (!dirty()) return;
  const oldOrientation = CardFormat.orientation(current.text, lastCardOrientation);
  const saved = await api.saveCard(current.id, editor.text(), current.revision);
  current = saved;
  const orientation = CardFormat.orientation(saved.text, lastCardOrientation);
  if (!writing && orientation !== oldOrientation) ui['preview-size'].value = orientation;
  baseline = editor.snapshot();
  schedulePrintPreview();
  ui['card-title'].textContent = saved.title;
  const group = writing ? 'manuscripts' : 'cards';
  listing[group] = listing[group].map(card => card.id === saved.id ? saved : card);
  rebuildIndex();
  renderCard();
  renderList();
  setStatus('Saved');
}

function saveCard() {
  return perform(persistCard);
}

function quickOpen() {
  if (!listing || busy || document.querySelector('dialog[open]')) return;
  ui['quick-query'].value = '';
  ui['quick-results'].replaceChildren();
  ui['quick-open-dialog'].showModal();
}

ui['quick-open'].addEventListener('click', quickOpen);
ui['quick-query'].addEventListener('input', () => {
  const matches = CardFormat.rank([...listing.cards, ...listing.manuscripts], ui['quick-query'].value);
  ui['quick-results'].replaceChildren(...matches.map(card => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${card.title} · ${card.id}`;
    button.addEventListener('click', () => {
      ui['quick-open-dialog'].close();
      return perform(() => openCard(card.id));
    });
    item.append(button);
    return item;
  }));
});
ui['quick-query'].addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault();
    const first = ui['quick-results'].querySelector('button');
    if (event.key === 'Enter') first?.click();
    else first?.focus();
  }
});

ui.open.addEventListener('click', () => openVault());
ui['vault-menu'].addEventListener('change', () => {
  const menu = ui['vault-menu'];
  const choice = menu.value;
  menu.selectedIndex = 0;
  if (choice === 'choose') return openVault();
  if (choice === 'reveal') return perform(api.revealVault);
  if (choice.startsWith('vault:')) return openVault(choice.slice(6));
});
ui['boards-open'].addEventListener('click', () => perform(showBoards));
ui['open-empty'].addEventListener('click', () => openVault());
ui.refresh.addEventListener('click', () => perform(async () => {
  const next = await api.listCards();
  showListing(next);
  if (!current) showCard(null);
  else renderCard();
  listingStatus(next, 'Library refreshed');
}));
ui.search.addEventListener('input', renderList);
ui.folders.addEventListener('change', renderList);
ui.save.addEventListener('click', saveCard);
function draftChanged() {
  syncControls();
  setStatus(dirty() ? 'Unsaved changes' : '');
  schedulePrintPreview(printed?.pdf.engine === 'basic' ? 240 : 0);
}
ui['preview-size'].addEventListener('change', () => {
  const format = ui['preview-size'].value;
  if (format !== 'document') {
    lastCardOrientation = format;
    localStorage.setItem('card-orientation', format);
  }
  if (current && !writing && !structured && format !== 'document') {
    const clean = !dirty();
    const change = CardFormat.orientationChange(editor.text(), format);
    if (change) {
      editor.changeMetadata(change);
      if (clean && dirty()) void saveCard();
    } else setStatus('Could not change orientation in unterminated frontmatter.', true);
  }
  schedulePrintPreview(0);
});
ui['preview-font'].addEventListener('change', () => schedulePrintPreview(0));
ui['print-preview-page'].addEventListener('wheel', event => {
  if (!mountedPrint || !(event.metaKey || event.ctrlKey) || !event.deltaY || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
  event.preventDefault();
  const delta = Math.max(-25, Math.min(25, event.deltaMode === 1 ? event.deltaY * 12 : event.deltaY));
  const zoom = Math.max(0.5, Math.min(4, printZoom * Math.exp(-delta * 0.012)));
  if (zoom === printZoom) return;
  const sheet = event.target instanceof Element ? event.target.closest('.print-preview-sheet') : null;
  if (sheet) {
    const page = sheet.getBoundingClientRect();
    const viewport = ui['print-preview-page'].getBoundingClientRect();
    printAnchor = { page: Number(sheet.dataset.page), fx: (event.clientX - page.left) / page.width, fy: (event.clientY - page.top) / page.height,
      x: event.clientX - viewport.left, y: event.clientY - viewport.top };
  } else printAnchor = undefined;
  printZoom = zoom;
  schedulePrintPreview(24);
}, { passive: false });
window.addEventListener('resize', () => schedulePrintPreview(120));
ui['preview-toggle'].addEventListener('click', () => {
  preview = !preview;
  renderCard();
  (preview ? ui.preview : structured ? ui['artifact-editor'].querySelector('input') : editor)?.focus();
});
ui['source-toggle'].addEventListener('click', () => {
  sourceMode = !sourceMode;
  localStorage.setItem('editor-mode', sourceMode ? 'source' : 'live');
  editor.setSource(sourceMode);
  renderCard();
  editor.focus();
});
ui['artifact-toggle'].addEventListener('click', () => {
  structured = ui['artifact-editor'].hidden;
  preview = false;
  renderCard();
  (structured ? ui['artifact-editor'].querySelector('input') : editor)?.focus();
});
function printScope() {
  return ui['print-dialog'].querySelector('input[name="print-scope"]:checked').value;
}

function updatePrintScope() {
  const scope = printScope();
  ui['paper-field'].hidden = scope !== 'current';
  ui['print-folder-field'].hidden = scope !== 'folder';
  ui['export-pdf'].hidden = scope !== 'current';
  ui['save-pdf-beside'].hidden = scope !== 'current';
  ui.print.disabled = ui[`print-${scope === 'folder' ? 'folder-scope' : scope}`].disabled;
}

function openPrintDialog() {
  if (ui['print-options'].disabled || document.querySelector('dialog[open]')) return;
  const version = ++printDialogVersion;
  ui['paper-size'].value = ui['preview-size'].value;
  ui['print-font'].value = ui['preview-font'].value;
  ui['print-ink'].value = printColor;
  ui['print-current-label'].textContent = current ? `This card · ${current.title}` : 'This card';
  ui['print-current'].disabled = !current;
  ui['print-current'].checked = Boolean(current);
  ui['print-changed'].checked = !current;
  ui['print-changed'].disabled = true;
  ui['print-changed-label'].textContent = 'Cards changed since your last print';
  ui['print-folder-scope'].disabled = true;
  ui['print-folder'].replaceChildren();
  updatePrintScope();
  ui['print-dialog'].showModal();
  api.printScopes(dirty() ? current.id : null).then(({ changed, folders }) => {
    if (!ui['print-dialog'].open || version !== printDialogVersion) return;
    ui['print-changed'].disabled = changed === 0;
    ui['print-changed-label'].textContent += ` (${changed})`;
    ui['print-folder-scope'].disabled = folders.length === 0;
    ui['print-folder'].replaceChildren(...folders.map(folder => new Option(folder, folder)));
    if (folders.includes(ui.folders.value)) ui['print-folder'].value = ui.folders.value;
    if (!current && !changed && folders.length) ui['print-folder-scope'].checked = true;
    updatePrintScope();
  }).catch(error => setStatus(error.message, true));
}

ui['print-options'].addEventListener('click', openPrintDialog);
for (const radio of ui['print-dialog'].querySelectorAll('input[name="print-scope"]')) radio.addEventListener('change', updatePrintScope);
ui['print-ink'].addEventListener('change', () => {
  printColor = ui['print-ink'].value;
  localStorage.setItem('print-ink', printColor);
  schedulePrintPreview(0);
});
function printSettings() {
  const links = CardFormat.printLinkMetadata(editor.text(), printLinkLookup);
  return { fontSize: Number(ui['print-font'].value), dotGrid: ui['print-grid'].checked, color: printColor, links, showLinkNumbers };
}
ui['export-pdf'].addEventListener('click', () => {
  ui['print-dialog'].close();
  return perform(async () => {
    const options = printSettings();
    const engine = await api.exportPDF(current.id, editor.text(), ui['paper-size'].value, options);
    if (engine) setStatus(engine === 'typst' ? 'PDF exported' : 'PDF exported with basic layout. Typst is unavailable.');
  });
});
ui['save-pdf-beside'].addEventListener('click', () => {
  ui['print-dialog'].close();
  return perform(async () => {
    await persistCard();
    const { name, engine } = await api.savePDFBesideCard(current.id, editor.text(), ui['paper-size'].value, printSettings());
    setStatus(engine === 'typst' ? `Saved ${name}` : `Saved ${name} with basic layout.`);
  });
});
ui.print.addEventListener('click', () => {
  const scope = printScope();
  ui['print-dialog'].close();
  return perform(async () => {
    const options = printSettings();
    if (scope === 'current') {
      if (await api.print(current.id, editor.text(), ui['paper-size'].value, options)) setStatus('Sent to printer');
      return;
    }
    await persistCard();
    const { count, printedJobs, canceled, error } = await api.printBatch(scope, ui['print-folder'].value, lastCardOrientation, options);
    if (count) {
      const detail = error ? ` ${error}` : canceled ? ' The remaining job was canceled.' : '';
      setStatus(`Sent ${count} ${count === 1 ? 'card' : 'cards'} to the printer in ${printedJobs} ${printedJobs === 1 ? 'job' : 'jobs'}.${detail}`, Boolean(error));
    }
    else setStatus(canceled ? 'Batch print canceled.' : 'No cards to print.');
  });
});
ui.preview.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  event.preventDefault();
  const { link: target, wiki } = link.dataset;
  if (target || wiki) return followCardLink(wiki ?? target, Boolean(wiki));
  const anchor = document.getElementById(link.hash.slice(1));
  if (anchor && ui.preview.contains(anchor)) anchor.scrollIntoView({ block: 'nearest' });
});

function selectWorkspace(next) {
  if (writing === next || !maySwitch()) return;
  writing = next;
  ui.search.value = '';
  ui.folders.value = '';
  showWorkspace();
  showCard(null);
  setStatus('');
}

ui['library-mode'].addEventListener('click', () => selectWorkspace(false));
ui['writing-mode'].addEventListener('click', () => selectWorkspace(true));

function newDialog(action) {
  direction = action;
  ui['new-kind'].hidden = writing || Boolean(direction);
  ui['kind-label'].hidden = ui['new-kind'].hidden;
  ui['new-heading'].textContent = writing ? 'New Manuscript' : direction === 'branch' ? 'Branch Card' : direction === 'continue' ? 'Continue Card' : 'New Card';
  ui['create-submit'].textContent = writing ? 'Create Manuscript' : 'Create Card';
  ui['new-title'].value = '';
  ui['new-card'].showModal();
}

ui.new.addEventListener('click', () => newDialog());
ui.branch.addEventListener('click', () => newDialog('branch'));
ui.continue.addEventListener('click', () => newDialog('continue'));
ui['cancel-new'].addEventListener('click', () => ui['new-card'].close());
ui['new-form'].addEventListener('submit', event => {
  event.preventDefault();
  const title = ui['new-title'].value.trim();
  if (!title) return;
  ui['new-card'].close();
  return perform(async () => {
    if (!maySwitch()) return;
    const kind = writing ? 'manuscript' : direction ? 'zettel' : ui['new-kind'].value;
    const card = await api.createCard({ title, kind, direction, source: current?.id, orientation: lastCardOrientation });
    ui.search.value = '';
    ui.folders.value = '';
    const group = writing ? 'manuscripts' : 'cards';
    const updated = [...listing[group], card].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    showListing({ ...listing, [group]: updated });
    preview = false;
    showCard(card);
    setStatus(writing ? 'Manuscript created' : 'Card created');
    if (structured) ui['artifact-editor'].querySelector('input')?.focus();
    else editor.focus();
  });
});
window.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    openPrintDialog();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
    event.preventDefault();
    quickOpen();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (!ui['new-card'].open) saveCard();
  }
});
window.addEventListener('beforeunload', event => {
  if (dirty()) event.preventDefault();
});

perform(async () => {
  const next = await api.restoreVault();
  if (next) showVault(next);
});
