function createBoardView(ui, api, getCurrent, getCards, openCard, displayError) {
  let snapshot;
  let active;
  let saving = false;
  let naming;
  const selected = new Set();
  const uuid = () => crypto.randomUUID().toUpperCase();
  const uid = card => /^uid:[ \t]*["']?([a-z2-9]{8})["']?[ \t]*$/mi.exec(card.text.slice(0, card.text.length - CardFormat.body(card.text).length))?.[1];
  const stem = card => card.id.replace(/\.md$/i, '');

  function nextPosition(board) {
    const count = board.pins.filter(pin => !pin.pileID).length + board.piles.length;
    return [20 + count % 2 * 400, 20 + Math.floor(count / 2) * 325];
  }

  function button(label, action) {
    const element = document.createElement('button');
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
  }

  function showName(kind) {
    naming = kind;
    ui['board-name-heading'].textContent = kind === 'stack' ? 'New Stack' : 'New Board';
    ui['board-name'].value = '';
    ui['board-name-dialog'].showModal();
  }

  async function edit(change) {
    if (saving) return;
    saving = true;
    const next = structuredClone(snapshot.boards);
    const board = next.find(item => item.id === active);
    const previous = active;
    try {
      if (board) {
        board.piles ??= [];
        board.links ??= [];
        board.groups ??= [];
      }
      change(board, next);
      snapshot = await api.writeBoards(next, snapshot.revision);
      ui['board-status'].textContent = 'Board saved';
    } catch (error) {
      active = previous;
      ui['board-status'].textContent = error.message;
    } finally {
      saving = false;
      render();
    }
  }

  function openPin(card) {
    ui['boards-dialog'].close();
    openCard(card.id);
  }

  function pointerMove(handle, element, placed) {
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || saving) return;
      const { pointerId, clientX, clientY } = event;
      const [x, y] = placed.position;
      const id = placed.id;
      let position = [x, y];
      handle.setPointerCapture(pointerId);
      const move = pointer => {
        position = [Math.max(0, x + pointer.clientX - clientX), Math.max(0, y + pointer.clientY - clientY)];
        element.style.left = `${position[0]}px`;
        element.style.top = `${position[1]}px`;
      };
      const finish = pointer => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', finish);
        handle.removeEventListener('pointercancel', finish);
        if (pointer.type === 'pointercancel') return render();
        if (position[0] === x && position[1] === y) return;
        edit(board => {
          const item = [...board.pins, ...board.piles].find(candidate => candidate.id === id);
          item.position = board.snap ? position.map(value => Math.round(value / 20) * 20) : position;
          item.layer = Math.max(0, ...[...board.pins, ...board.piles].map(candidate => candidate.layer ?? 0)) + 1;
        });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
    });
  }

  function pinView(pin, card, board, inStack) {
    const node = document.createElement('div');
    node.className = inStack ? 'stack-card' : 'board-card';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selected.has(pin.id);
    checkbox.setAttribute('aria-label', `Select ${card?.title ?? pin.path}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(pin.id);
      else selected.delete(pin.id);
      ui['board-stack'].disabled = selected.size < 2;
    });
    const title = button(card?.title ?? pin.path, () => openPin(card));
    title.disabled = !card;
    const remove = button(inStack ? 'Unstack' : 'Unpin', () => edit(next => {
      if (inStack) {
        const moving = next.pins.find(item => item.id === pin.id);
        const pile = next.piles.find(item => item.id === pin.pileID);
        moving.position = pile.position.map(value => value + 42);
        delete moving.pileID;
        delete moving.fromFolder;
      } else {
        next.pins = next.pins.filter(item => item.id !== pin.id);
        next.links = next.links.filter(link => link.from !== pin.id && link.to !== pin.id);
      }
      selected.delete(pin.id);
    }));
    node.append(checkbox, title, remove);
    if (board.freeform && !inStack) {
      const handle = document.createElement('span');
      handle.textContent = 'Drag';
      handle.className = 'board-grip';
      node.prepend(handle);
      pointerMove(handle, node, pin);
    }
    return node;
  }

  function render() {
    if (!snapshot) return;
    const board = snapshot.boards.find(item => item.id === active);
    ui['board-select'].replaceChildren(...snapshot.boards.map(item => new Option(item.name, item.id)));
    ui['board-select'].value = active ?? '';
    ui['board-pin'].disabled = !board || !getCurrent();
    ui['board-stack'].disabled = !board || selected.size < 2;
    ui['board-freeform'].disabled = !board;
    ui['board-freeform'].checked = Boolean(board?.freeform);
    const canvas = ui['board-canvas'];
    canvas.replaceChildren();
    canvas.classList.toggle('freeform', Boolean(board?.freeform));
    canvas.style.minWidth = '';
    canvas.style.minHeight = '';
    if (!board) {
      canvas.textContent = 'Create a board to arrange cards.';
      return;
    }
    const cards = getCards();
    const byPath = new Map(cards.map(card => [stem(card), card]));
    const byUID = new Map(cards.flatMap(card => uid(card) ? [[uid(card), card]] : []));
    const find = pin => pin.uid ? byUID.get(pin.uid) : byPath.get(pin.path);
    const piles = board.piles ?? [];
    const stackIds = new Set(piles.map(pile => pile.id));
    const placed = [];
    for (const pin of board.pins) {
      if (!stackIds.has(pin.pileID)) placed.push([pin, pinView(pin, find(pin), board, false)]);
    }
    for (const pile of piles) {
      const node = document.createElement('section');
      node.className = 'board-card stack';
      const title = document.createElement('h3');
      title.textContent = pile.title;
      if (board.freeform) {
        title.classList.add('board-grip');
        pointerMove(title, node, pile);
      }
      node.append(title, ...board.pins.filter(pin => pin.pileID === pile.id).map(pin => pinView(pin, find(pin), board, true)));
      placed.push([pile, node]);
    }
    let width = 0;
    let height = 0;
    for (const [item, node] of placed) {
      if (board.freeform) {
        const [x, y] = item.position;
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
        node.style.zIndex = (item.layer ?? 0) + 1;
        width = Math.max(width, x + 350);
        height = Math.max(height, y + 310);
      }
      canvas.append(node);
    }
    if (board.freeform) {
      canvas.style.minWidth = `${width}px`;
      canvas.style.minHeight = `${height}px`;
    }
  }

  ui['boards-close'].addEventListener('click', () => ui['boards-dialog'].close());
  ui['board-select'].addEventListener('change', () => {
    if (saving) return;
    selected.clear();
    active = ui['board-select'].value;
    render();
  });
  ui['board-freeform'].addEventListener('change', () => edit(board => { board.freeform = ui['board-freeform'].checked; }));
  ui['board-new'].addEventListener('click', () => showName('board'));
  ui['board-stack'].addEventListener('click', () => showName('stack'));
  ui['board-name-close'].addEventListener('click', () => ui['board-name-dialog'].close());
  ui['board-name-form'].addEventListener('submit', event => {
    event.preventDefault();
    const name = ui['board-name'].value.trim();
    if (!name) return;
    ui['board-name-dialog'].close();
    return edit((board, all) => {
      if (naming === 'board') {
        active = uuid();
        all.push({ id: active, name, pins: [], freeform: false, snap: false, piles: [], groups: [], links: [] });
      } else {
        const id = uuid();
        const pins = board.pins.filter(pin => selected.has(pin.id));
        const first = pins[0];
        const position = board.piles.find(pile => pile.id === first?.pileID)?.position ?? first?.position ?? nextPosition(board);
        board.piles.push({ id, title: name, position, layer: 0 });
        for (const pin of pins) pin.pileID = id;
        board.freeform = true;
      }
      selected.clear();
    });
  });
  ui['board-pin'].addEventListener('click', () => edit(board => {
    const card = getCurrent();
    if (!card || board.pins.some(pin => pin.path === stem(card) || (pin.uid && pin.uid === uid(card)))) return;
    board.pins.push({ id: uuid(), path: stem(card), uid: uid(card), position: nextPosition(board) });
  }));

  return async function show() {
    try {
      snapshot = await api.readBoards();
      if (!snapshot.boards.some(board => board.id === active)) active = snapshot.boards[0]?.id;
      selected.clear();
      ui['board-status'].textContent = '';
      render();
      ui['boards-dialog'].showModal();
    } catch (error) {
      displayError(error.message, true);
    }
  };
}
