// Preview of where each snap lands inside the little screen icon: [left, top, width, height] in percent.
const REGIONS = {
  'left-half': [0, 0, 50, 100], 'right-half': [50, 0, 50, 100],
  'top-half': [0, 0, 100, 50], 'bottom-half': [0, 50, 100, 50],
  'top-left': [0, 0, 50, 50], 'top-right': [50, 0, 50, 50],
  'bottom-left': [0, 50, 50, 50], 'bottom-right': [50, 50, 50, 50],
  'left-third': [0, 0, 33, 100], 'center-third': [33, 0, 34, 100], 'right-third': [67, 0, 33, 100],
  maximize: [0, 0, 100, 100], center: [20, 15, 60, 70],
};

const search = document.getElementById('search');
const list = document.getElementById('list');
const status = document.getElementById('status');

let actions = [];
let visible = [];
let selected = 0;
let statusTimer;
let view = 'workspace';

const viewPanes = { actions: document.getElementById('actions-view'), workspace: document.getElementById('workspace-view') };
const hintsFor = { actions: document.getElementById('hints-actions'), workspace: document.getElementById('hints-workspace') };

function setView(name) {
  view = name;
  for (const key of Object.keys(viewPanes)) {
    viewPanes[key].hidden = key !== name;
    hintsFor[key].hidden = key !== name;
  }
  document.querySelectorAll('.view-btn').forEach(button => button.classList.toggle('active', button.dataset.view === name));
  if (name === 'actions') search.focus();
}

document.querySelectorAll('.view-btn').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));

function matches(action, query) {
  const haystack = (action.title + ' ' + action.group + ' ' + action.keywords).toLowerCase();
  return query.split(/\s+/).filter(Boolean).every(term => haystack.includes(term));
}

function makeIcon(action) {
  const icon = document.createElement('div');
  icon.className = 'icon' + (action.kind === 'soon' ? ' mux' : '');
  const region = REGIONS[action.id];
  if (region) {
    const fill = document.createElement('div');
    fill.className = 'region';
    const [left, top, width, height] = region;
    Object.assign(fill.style, { left: left + '%', top: top + '%', width: width + '%', height: height + '%' });
    icon.append(fill);
  }
  return icon;
}

function makeItem(action, index) {
  const row = document.createElement('div');
  row.className = 'item' + (action.kind === 'soon' ? ' soon' : '') + (index === selected ? ' selected' : '');
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', String(index === selected));
  row.dataset.index = String(index);
  const text = document.createElement('div');
  text.className = 'text';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = action.title;
  const subtitle = document.createElement('div');
  subtitle.className = 'subtitle';
  subtitle.textContent = action.subtitle;
  text.append(title, subtitle);
  row.append(makeIcon(action), text);
  return row;
}

function render() {
  visible = actions.filter(action => matches(action, search.value.toLowerCase()));
  selected = Math.min(selected, Math.max(visible.length - 1, 0));
  list.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No matching actions';
    list.append(empty);
    return;
  }
  let group;
  visible.forEach((action, index) => {
    if (action.group !== group) {
      group = action.group;
      const heading = document.createElement('div');
      heading.className = 'group';
      heading.textContent = group;
      list.append(heading);
    }
    list.append(makeItem(action, index));
  });
  list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}

function setStatus(message, kind) {
  clearTimeout(statusTimer);
  status.textContent = message;
  status.className = 'status ' + kind;
  statusTimer = setTimeout(() => { status.textContent = ''; status.className = 'status'; }, 2500);
}

async function run(action) {
  if (!action) return;
  const result = await window.launcher.run(action.id);
  setStatus(result.ok ? 'Snapped to ' + result.message : result.message, result.ok ? 'ok' : 'err');
}

function move(step) {
  if (!visible.length) return;
  selected = (selected + step + visible.length) % visible.length;
  render();
}

search.addEventListener('input', () => { selected = 0; render(); });

document.addEventListener('keydown', event => {
  if (event.metaKey && event.key === '1') { event.preventDefault(); setView('workspace'); return; }
  if (event.metaKey && event.key === '2') { event.preventDefault(); setView('actions'); return; }
  if (view !== 'actions') return;
  if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
  else if (event.key === 'Enter') { event.preventDefault(); void run(visible[selected]); }
  else if (event.key === 'Escape') {
    if (search.value) { search.value = ''; selected = 0; render(); }
    else void window.launcher.hide();
  }
});

list.addEventListener('mousemove', event => {
  const row = event.target.closest('.item');
  if (!row || Number(row.dataset.index) === selected) return;
  selected = Number(row.dataset.index);
  render();
});

list.addEventListener('click', event => {
  const row = event.target.closest('.item');
  if (row) void run(visible[Number(row.dataset.index)]);
});

// Dragging: the main process moves the window and previews snap zones. We only report press and release.
const grab = document.getElementById('grab');
grab.addEventListener('mousedown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  grab.classList.add('dragging');
  void window.launcher.dragStart({ x: event.clientX, y: event.clientY });
  const end = () => {
    grab.classList.remove('dragging');
    void window.launcher.dragEnd();
    window.removeEventListener('mouseup', end);
    window.removeEventListener('blur', end);
  };
  window.addEventListener('mouseup', end);
  window.addEventListener('blur', end);
});

window.addEventListener('focus', () => { if (view === 'actions') search.focus(); });

(async () => {
  actions = await window.launcher.actions();
  render();
})();
