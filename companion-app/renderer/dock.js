// The workspace: tabbed panels you can drag around. Layout rules live in layout.js; this file draws
// the tree and turns mouse movement into drops. The panel contents are placeholders for now.
(function () {
  const L = window.DockLayout;
  const STORAGE_KEY = 'companion-app.layout.v1';
  const DRAG_THRESHOLD = 4;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function list(rows) {
    const wrap = el('div', 'rows');
    for (const [label, value, dot] of rows) {
      const row = el('div', 'row');
      if (dot) row.append(el('span', 'dot ' + dot));
      row.append(el('span', 'row-label', label), el('span', 'row-value', value));
      wrap.append(row);
    }
    return wrap;
  }

  const PANELS = {
    sessions: {
      title: 'Sessions',
      render: () => list([['work', '3 panes', 'on'], ['other', '1 pane', 'on'], ['scratch', 'detached', 'off']]),
    },
    gestures: {
      title: 'Gestures',
      render: () => list([
        ['Thumb up', 'Next Pane'], ['Thumb down', 'Previous Pane'],
        ['Closed fist', 'Close Pane'], ['Open palm', 'Split Right'],
      ]),
    },
    camera: {
      title: 'Camera',
      render: () => {
        const box = el('div', 'camera');
        box.append(el('div', 'camera-title', 'Camera preview'), el('div', 'camera-note', 'Placeholder. Not connected yet.'));
        return box;
      },
    },
  };
  const PANEL_IDS = Object.keys(PANELS);

  const dock = document.getElementById('dock');
  const indicator = document.getElementById('drop-indicator');
  let layout = load();
  let drag = null;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (L.isValidLayout(saved, PANEL_IDS)) return saved;
    } catch { /* fall through to the default */ }
    return L.defaultLayout();
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch { /* not critical */ }
  }

  function buildGroup(node) {
    const box = el('div', 'dock-group');
    box.dataset.group = node.id;
    const tabs = el('div', 'tabs');
    for (const id of node.panels) {
      const tab = el('button', 'tab' + (id === node.active ? ' active' : ''), PANELS[id].title);
      tab.type = 'button';
      tab.addEventListener('mousedown', event => pressTab(event, id));
      tabs.append(tab);
    }
    const body = el('div', 'body');
    body.append(PANELS[node.active].render());
    box.append(tabs, body);
    return box;
  }

  function buildNode(node) {
    if (node.type === 'group') return buildGroup(node);
    const box = el('div', 'split split-' + node.dir);
    node.children.forEach((child, i) => {
      const cell = el('div', 'cell');
      cell.style.flex = node.sizes[i] + ' 1 0';
      cell.append(buildNode(child));
      box.append(cell);
    });
    return box;
  }

  function render() {
    dock.replaceChildren(buildNode(layout));
  }

  // Press on a tab. Releasing without moving selects it; moving past a few pixels starts a drag.
  function pressTab(event, panelId) {
    if (event.button !== 0) return;
    event.preventDefault();
    const origin = { x: event.clientX, y: event.clientY };
    const state = { panelId, started: false, ghost: null, rects: [], target: null };
    drag = state;

    const begin = () => {
      state.started = true;
      state.rects = [...dock.querySelectorAll('.dock-group')].map(node => {
        const r = node.getBoundingClientRect();
        return { id: node.dataset.group, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
      });
      state.ghost = el('div', 'ghost', PANELS[panelId].title);
      document.body.append(state.ghost);
      document.body.classList.add('dragging-panel');
    };

    const hover = event => {
      state.ghost.style.left = event.clientX + 14 + 'px';
      state.ghost.style.top = event.clientY + 14 + 'px';
      const hit = state.rects.find(({ rect }) => L.zoneFromPoint(rect, event.clientX, event.clientY));
      const zone = hit && L.zoneFromPoint(hit.rect, event.clientX, event.clientY);
      // Only highlight drops that would actually change the layout.
      if (hit && L.dropPanel(layout, panelId, hit.id, zone) !== layout) {
        state.target = { id: hit.id, zone };
        const area = L.zoneRect(hit.rect, zone);
        Object.assign(indicator.style, {
          left: area.left + 'px', top: area.top + 'px', width: area.width + 'px', height: area.height + 'px',
        });
        indicator.hidden = false;
      } else {
        state.target = null;
        indicator.hidden = true;
      }
    };

    const finish = commit => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
      state.ghost?.remove();
      indicator.hidden = true;
      document.body.classList.remove('dragging-panel');
      drag = null;
      if (!state.started) {
        if (commit) {
          const group = L.groupOfPanel(layout, panelId);
          layout = L.setActive(layout, group.id, panelId);
          save();
          render();
        }
        return;
      }
      if (commit && state.target) {
        layout = L.dropPanel(layout, panelId, state.target.id, state.target.zone);
        save();
      }
      render();
    };

    const onMove = move => {
      if (!state.started) {
        if (Math.hypot(move.clientX - origin.x, move.clientY - origin.y) < DRAG_THRESHOLD) return;
        begin();
      }
      hover(move);
    };
    const onUp = () => finish(true);
    const onBlur = () => finish(false);
    const onKey = key => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      finish(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
  }

  document.getElementById('reset-layout').addEventListener('click', () => {
    layout = L.defaultLayout();
    save();
    render();
  });

  render();
  window.dockWorkspace = { render, isDragging: () => drag !== null, getLayout: () => layout };
})();
