/* Notebauer for Zotero. Notebauer (the app, with its Zotero add-on on) talks to three addresses on Zotero's
 * own local server; Zotero refuses requests from web pages there. Nothing leaves this computer.
 *   GET  /notebauer/events   what was chosen in Zotero; waits up to 20 s for something
 *   POST /notebauer/cards    Notebauer's cards by Zotero source and annotation
 *   POST /notebauer/result   what came of an event: shown here, and the event is done */
/* global Zotero, Services, Cc, Ci, Cu, setTimeout, clearTimeout, IOUtils */
var Notebauer;
const WAIT = 20000, PRESENT = WAIT + 5000, PICKUP = 6000;
const HTML = 'http://www.w3.org/1999/xhtml';
const LINK = /^notebauer:\/\/card[/?]/;

const BOX_STYLE = `
.notebauer-wrap{position:static;padding:0}
.notebauer-wrap::before,.notebauer-wrap::after{content:none}
.notebauer-thought{box-sizing:border-box;width:100%;height:66px;margin-bottom:6px;padding:4px 6px;overflow:auto;border-radius:5px;background:var(--material-background);color:var(--fill-primary);box-shadow:0 0 0 1px var(--fill-quarternary);outline:none;text-align:start;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;cursor:text}
.notebauer-thought:focus{box-shadow:0 0 0 2px var(--color-accent)}
.notebauer-thought[hidden]{display:none}
.notebauer-thought:empty::before{content:attr(placeholder);color:var(--fill-tertiary)}`;

function install() {}
function uninstall() {}

class Link {
  constructor({ id }) {
    this.id = id;
    this.queue = [];
    this.next = 1;
    this.session = Zotero.Utilities.randomString(12); // event numbers start again with each run of Zotero
    this.waiting = new Set();
    this.seen = 0; // when Notebauer last asked
    this.cards = null; // { items: { 'personal/KEY': [card] }, annotations: { KEY: card } }
    this.draft = null; // a thought typed in the reader but not made into a card: { file, quote, thought }
    this.sections = new Set();
    this.windows = new Set();
  }

  // ---------- The local server ----------

  serve() {
    const link = this;
    const add = (path, method, run) => {
      const Endpoint = function () {};
      // Zotero counts init's parameters to choose how to call it: it must have exactly one.
      Endpoint.prototype = { supportedMethods: [method], supportedDataTypes: ['application/json'], init: request => run(request) };
      Zotero.Server.Endpoints[path] = Endpoint;
    };
    const json = value => [200, 'application/json', JSON.stringify(value)];
    this.paths = ['/notebauer/events', '/notebauer/cards', '/notebauer/result'];
    add(this.paths[0], 'GET', async () => {
      link.seen = Date.now();
      if (!link.queue.length) await link.wait();
      return json({ version: 1, session: link.session, cards: Boolean(link.cards), events: link.queue });
    });
    add(this.paths[1], 'POST', async request => {
      link.cards = readCards(request.data);
      link.refresh();
      return json({ ok: true });
    });
    add(this.paths[2], 'POST', async request => {
      const { id, ok, message } = request.data ?? {};
      link.queue = link.queue.filter(event => event.id !== id);
      link.say(String(message ?? '').slice(0, 300), ok !== true);
      return json({ ok: true });
    });
  }

  wait() {
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); this.waiting.delete(done); resolve(); };
      const timer = setTimeout(done, WAIT);
      this.waiting.add(done);
    });
  }

  send(event) {
    const id = this.next++;
    this.queue.push({ id, ...event });
    if (this.queue.length > 50) this.queue.shift();
    const seen = this.seen;
    const open = () => { this.say('Opening Notebauer…'); openLink('notebauer://zotero'); };
    for (const done of [...this.waiting]) done();
    if (Date.now() - seen >= PRESENT) open();
    // It may have quit since it last asked: then nobody picks this up.
    else setTimeout(() => { if (Notebauer === this && this.seen === seen && this.queue.some(item => item.id === id)) open(); }, PICKUP);
  }

  say(text, error = false) {
    if (!text) return;
    const box = new Zotero.ProgressWindow({ closeOnClick: true });
    box.changeHeadline(error ? 'Notebauer couldn’t do that' : 'Notebauer');
    box.addDescription(text);
    box.show();
    box.startCloseTimer(error ? 8000 : 3000);
  }

  // ---------- Reading ----------

  async makeCards(annotations) {
    const attachment = annotations[0]?.parentItem;
    if (!attachment) return;
    const images = {};
    for (const item of annotations) {
      if (item.annotationType !== 'image') continue;
      try { images[item.key] = toBase64(await IOUtils.read(Zotero.Annotations.getCacheImagePath(item))); } catch (error) { Zotero.logError(error); }
    }
    this.send({ type: 'card', library: libraryOf(attachment), attachment: attachment.key, annotations: annotations.map(item => item.key), images });
  }

  async highlight(reader, selection, thought = '') {
    const attachment = Zotero.Items.get(reader.itemID);
    if (!attachment.library.editable) { this.say('This library is read-only, so the highlight can’t be saved.', true); return; }
    const item = await Zotero.Annotations.saveFromJSON(attachment, {
      key: Zotero.DataObjectUtilities.generateKey(), type: 'highlight', text: selection.text, comment: thought, color: '#ffd400',
      pageLabel: selection.pageLabel || '', sortIndex: selection.sortIndex, position: selection.position, tags: [],
    });
    // The highlight takes the selection's place, as when a colour is chosen there.
    try { (reader._internalReader._lastView ?? reader._internalReader._primaryView).clearSelection(); } catch (error) { Zotero.logError(error); }
    await this.makeCards([item]);
  }

  /** Make Card, which first opens a box for your own thought: Enter makes the card (an empty box is fine), Esc puts it away.
   *  What was typed is kept until then, as clicking elsewhere or scrolling an ebook builds the popup again. */
  makeBox(reader, doc, selection) {
    const box = doc.createElement('div'), wrap = doc.createElement('div'), style = doc.createElement('style'), button = doc.createElement('button');
    style.textContent = BOX_STYLE;
    // The reader takes keys typed in a textarea for its shortcuts (h is the hand tool); not in an editable block, like its own comments.
    // Backspace would delete the selected highlights, and close this, anywhere but in an input or a label popup.
    wrap.className = 'label-popup notebauer-wrap';
    wrap.append(box);
    box.className = 'notebauer-thought';
    box.setAttribute('contenteditable', 'true');
    box.setAttribute('role', 'textbox');
    box.setAttribute('aria-multiline', 'true');
    box.setAttribute('aria-label', 'Your thought');
    box.setAttribute('placeholder', 'Your thought (optional)');
    box.setAttribute('data-tabstop', '1');
    box.tabIndex = -1;
    box.hidden = true;
    button.className = 'toolbar-button wide-button notebauer-make';
    button.setAttribute('data-tabstop', '1');
    button.textContent = 'Make Card';
    button.title = 'Highlight this and make a Notebauer card from it';
    const last = this.draft;
    const mine = last?.file === reader.itemID && last.thought.trim() && (last.quote.includes(selection.text) || selection.text.includes(last.quote)) ? last : null;
    if (mine) box.textContent = mine.thought;

    const show = shown => {
      box.hidden = !shown;
      const popup = box.closest('.selection-popup');
      if (popup) Object.assign(popup.style, shown ? { width: '250px', maxWidth: 'none' } : { width: '', maxWidth: '' });
      // Drawn again, the popup finds its place for its new size.
      try { reader._internalReader._updateState(Cu.cloneInto({}, doc.defaultView)); } catch (error) { Zotero.logError(error); }
    };
    const open = () => {
      this.draft = { file: reader.itemID, quote: selection.text, thought: box.textContent };
      show(true);
      box.focus();
      doc.getSelection().selectAllChildren(box);
      doc.getSelection().collapseToEnd();
    };
    const save = async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        await this.highlight(reader, selection, box.innerText.trim());
        this.draft = null;
      } catch (error) {
        Zotero.logError(error);
        this.say(String(error.message ?? error), true);
      } finally {
        try { button.disabled = false; } catch { /* the popup closed */ }
      }
    };
    button.addEventListener('click', () => { if (box.hidden) open(); else void save(); });
    box.addEventListener('input', () => { if (this.draft) this.draft.thought = box.innerText; });
    box.addEventListener('paste', event => {
      event.preventDefault();
      doc.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
    box.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void save(); }
      if (event.key === 'Escape') { event.preventDefault(); this.draft = null; box.textContent = ''; show(false); }
    });
    if (mine) doc.defaultView.setTimeout(() => { if (box.isConnected) open(); }, 0);
    return [style, wrap, button];
  }

  read() {
    const onSelect = ({ reader, doc, params, append }) => {
      const selection = JSON.parse(JSON.stringify(params.annotation));
      if (!selection.text?.trim()) return;
      append(...this.makeBox(reader, doc, selection));
    };
    const onMenu = ({ reader, params, append }) => {
      const attachment = Zotero.Items.get(reader.itemID);
      // The page's own array can't hold Zotero's objects: copy it before mapping.
      const items = Array.from(params.ids, String).map(key => Zotero.Items.getByLibraryAndKey(attachment.libraryID, key))
        .filter(item => item && ['highlight', 'underline', 'image'].includes(item.annotationType));
      const card = items.length === 1 ? this.cards?.annotations.get(items[0].key) : null;
      if (card) append({ label: 'Open Notebauer Card', onCommand: () => openLink(card.link) });
      else if (items.length) append({ label: items.length === 1 ? 'Make Notebauer Card' : `Make ${items.length} Notebauer Cards`,
        onCommand: () => { this.makeCards(items).catch(Zotero.logError); } });
    };
    Zotero.Reader.registerEventListener('renderTextSelectionPopup', onSelect, this.id);
    Zotero.Reader.registerEventListener('createAnnotationContextMenu', onMenu, this.id);
  }

  // ---------- The library ----------

  menus() {
    this.menu = Zotero.MenuManager.registerMenu({
      menuID: 'notebauer-item', pluginID: this.id, target: 'main/library/item',
      menus: [{
        menuType: 'menuitem', l10nID: 'notebauer-cite',
        onShowing: (_event, context) => context.setVisible(sources(context.items).length === 1),
        onCommand: (_event, context) => {
          const [item] = sources(context.items);
          if (item) this.send({ type: 'cite', library: libraryOf(item), item: item.key });
        },
      }],
    });
  }

  cardsFor(item) {
    if (!this.cards || !item) return [];
    const source = item.isAnnotation() ? item.parentItem?.parentItem ?? item.parentItem : item.parentItem ?? item;
    const keys = [source.key, ...(source.isRegularItem() ? source.getAttachments().map(id => Zotero.Items.get(id).key) : [])];
    const found = new Map();
    for (const key of keys) for (const card of this.cards.items.get(`${libraryOf(source)}/${key}`) ?? []) found.set(card.link, card);
    return [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
  }

  pane(rootURI) {
    this.section = Zotero.ItemPaneManager.registerSection({
      paneID: 'notebauer-cards', pluginID: this.id,
      header: { l10nID: 'notebauer-pane-header', icon: `${rootURI}icons/pane-16.svg` },
      sidenav: { l10nID: 'notebauer-pane-sidenav', icon: `${rootURI}icons/pane-20.svg` },
      onInit: ({ paneID, doc, refresh }) => { this.sections.add(refresh); doc.defaultView.addEventListener('unload', () => this.sections.delete(refresh), { once: true }); },
      onItemChange: ({ item, setEnabled }) => { setEnabled(Boolean(item) && !item.isNote() && !item.isFeedItem); return true; },
      onRender: ({ doc, body, item, setSectionSummary }) => {
        const cards = this.cardsFor(item);
        setSectionSummary(cards.length ? String(cards.length) : '');
        body.replaceChildren(...(cards.length ? cards.map(card => row(doc, card)) : [empty(doc, this.cards
          ? 'No cards from this source yet. Select text in the reader and choose Make Card.'
          : 'Open Notebauer, with its Zotero add-on on, to see your cards here.')]));
      },
    });
  }

  refresh() {
    for (const refresh of [...this.sections]) {
      try { Promise.resolve(refresh()).catch(() => this.sections.delete(refresh)); } catch { this.sections.delete(refresh); }
    }
  }

  addWindow(window) {
    window.MozXULElement.insertFTLIfNeeded('notebauer.ftl');
    this.windows.add(window);
  }

  removeWindow(window) {
    window.document.querySelector('[href="notebauer.ftl"]')?.remove();
    this.windows.delete(window);
  }

  stop() {
    for (const done of [...this.waiting]) done();
    for (const path of this.paths) delete Zotero.Server.Endpoints[path];
    if (this.section) Zotero.ItemPaneManager.unregisterSection(this.section);
    if (this.menu) Zotero.MenuManager.unregisterMenu(this.menu);
    for (const window of [...this.windows]) this.removeWindow(window);
    // Zotero removes the reader listeners itself, by plugin.
  }
}

/** Hands a link to the system. Zotero.launchURL would stop to ask about a kind of link it doesn't know. */
function openLink(url) {
  const service = Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService);
  const found = {};
  const handler = service.getProtocolHandlerInfoFromOS(url.split(':')[0], found);
  if (!found.value) { Notebauer.say('Notebauer isn’t installed on this computer.', true); return; }
  if (!Zotero.isWin) Zotero.Utilities.Internal.Environment.clearMozillaVariables();
  handler.preferredAction = Ci.nsIHandlerInfo.useSystemDefault;
  handler.launchWithURI(Services.io.newURI(url), null);
}

const libraryOf = item => (item.library.libraryType === 'group' ? String(item.library.groupID) : 'personal');
/** The sources in a selection: an attachment or note stands for the source it belongs to. */
function sources(items) {
  const found = new Set();
  for (const item of items ?? []) {
    const source = item.isRegularItem() ? item : item.parentItem;
    if (source?.isRegularItem() && !source.isFeedItem) found.add(source);
  }
  return [...found];
}

/** What Notebauer sent, checked: only titles as text and links that open cards. */
function readCards(data) {
  const card = value => (typeof value?.title === 'string' && typeof value.link === 'string' && LINK.test(value.link)
    ? { title: value.title.slice(0, 300), link: value.link } : null);
  const items = new Map(), annotations = new Map();
  for (const [key, list] of Object.entries(data?.items ?? {})) items.set(key, (Array.isArray(list) ? list : []).map(card).filter(Boolean));
  for (const [key, value] of Object.entries(data?.annotations ?? {})) { const found = card(value); if (found) annotations.set(key, found); }
  return { items, annotations };
}

function row(doc, card) {
  const button = doc.createElementNS(HTML, 'button');
  button.textContent = card.title;
  button.title = 'Open in Notebauer';
  button.style.cssText = 'appearance:none;box-sizing:border-box;display:block;width:100%;margin:0;padding:4px 8px;border:0;border-radius:5px;background:none;color:inherit;font:inherit;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  button.addEventListener('mouseenter', () => { button.style.background = 'var(--fill-quinary)'; });
  button.addEventListener('mouseleave', () => { button.style.background = 'none'; });
  button.addEventListener('click', () => openLink(card.link));
  return button;
}

function empty(doc, text) {
  const line = doc.createElementNS(HTML, 'div');
  line.textContent = text;
  line.style.cssText = 'padding:4px 8px;color:var(--fill-secondary)';
  return line;
}

function toBase64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
}

async function startup({ id, rootURI }) {
  await Zotero.uiReadyPromise;
  Notebauer = new Link({ id });
  for (const window of Zotero.getMainWindows()) Notebauer.addWindow(window);
  Notebauer.serve();
  Notebauer.read();
  Notebauer.menus();
  Notebauer.pane(rootURI);
}
function onMainWindowLoad({ window }) { Notebauer?.addWindow(window); }
function onMainWindowUnload({ window }) { Notebauer?.removeWindow(window); }
function shutdown(_data, reason) {
  if (reason === APP_SHUTDOWN) return; // eslint-disable-line no-undef
  Notebauer?.stop();
  Notebauer = undefined;
}
