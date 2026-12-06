const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require('electron');
const path = require('node:path');
const { ACTIONS, findAction } = require('./actions.cjs');
const { computeSnap, zoneForPoint } = require('./snap.cjs');

const HOTKEY = 'Control+Alt+Space';
const LARGE = 1; // fraction of the work area the window opens at (1 = fills it)
const MIN_SIZE = { width: 640, height: 420 };
const PREVIEW_INSET = 6;
const TICK_MS = 8;
const fail = (code, message) => ({ ok: false, code, message });
const isPoint = value => Number.isFinite(value?.x) && Number.isFinite(value?.y);

let win;
let preview;
let drag = null; // { offset, target, key, timer } while the user is dragging the window
let restoreSize = null; // size to give back when a snapped window is dragged away

function createWindow() {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const SIZE = { width: Math.round(workArea.width * LARGE), height: Math.round(workArea.height * LARGE) };
  // No `transparent` here: macOS blurs the whole rounded window itself, which avoids edge artifacts.
  win = new BrowserWindow({
    ...SIZE,
    x: workArea.x + Math.round((workArea.width - SIZE.width) / 2),
    y: workArea.y + Math.round((workArea.height - SIZE.height) / 2),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    frame: false,
    vibrancy: 'hud',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    hasShadow: true,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // A normal window, so other apps can go in front. It is only raised while being dragged (see dragStart).
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('hide', finishDrag);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
}

// A click-through window that shows where the dragged window will land.
function createPreview() {
  preview = new BrowserWindow({
    width: 200,
    height: 200,
    frame: false,
    vibrancy: 'hud',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    hasShadow: false,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  preview.setAlwaysOnTop(true, 'floating');
  preview.setIgnoreMouseEvents(true);
  preview.loadFile(path.join(__dirname, '..', 'renderer', 'preview.html'));
}

function showPreview(bounds) {
  const inset = {
    x: bounds.x + PREVIEW_INSET,
    y: bounds.y + PREVIEW_INSET,
    width: bounds.width - 2 * PREVIEW_INSET,
    height: bounds.height - 2 * PREVIEW_INSET,
  };
  if (preview.isVisible()) {
    preview.setBounds(inset, true);
  } else {
    preview.setBounds(inset);
    preview.showInactive();
  }
}

const hidePreview = () => preview?.hide();

// An edge that touches another display is not a snap edge, so dragging across displays works normally.
function blockedEdges(display) {
  const { x, y, width, height } = display.bounds;
  const others = screen.getAllDisplays().filter(other => other.id !== display.id);
  const touches = (px, py) => others.some(({ bounds: b }) =>
    px >= b.x && px < b.x + b.width && py >= b.y && py < b.y + b.height);
  const mid = { x: x + Math.floor(width / 2), y: y + Math.floor(height / 2) };
  return {
    left: touches(x - 1, mid.y),
    right: touches(x + width, mid.y),
    top: touches(mid.x, y - 1),
    bottom: touches(mid.x, y + height),
  };
}

function tick() {
  if (!drag || !win || win.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  win.setPosition(Math.round(cursor.x - drag.offset.x), Math.round(cursor.y - drag.offset.y));

  const display = screen.getDisplayNearestPoint(cursor);
  const zone = zoneForPoint(cursor, display.bounds, blockedEdges(display));
  const key = zone ? zone + '@' + display.id : '';
  if (key === drag.key) return;
  drag.key = key;
  drag.target = zone ? { zone, area: display.workArea } : null;
  if (zone) showPreview(computeSnap(zone, display.workArea, win.getBounds()));
  else hidePreview();
}

function applySnap(action, area) {
  const current = win.getBounds();
  if (action !== 'center' && !restoreSize) restoreSize = { width: current.width, height: current.height };
  win.setBounds(computeSnap(action, area, current), true);
}

function finishDrag() {
  if (!drag) return;
  clearInterval(drag.timer);
  const { target } = drag;
  drag = null;
  hidePreview();
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(false);
  if (target && win && !win.isDestroyed()) applySnap(target.zone, target.area);
}

// Show or hide the window with the global hotkey. It keeps its position, so a snapped layout persists.
function toggleWindow() {
  if (!win) return;
  if (win.isVisible() && win.isFocused()) {
    win.hide();
  } else {
    win.show();
    win.focus();
  }
}

const fromWindow = event => win && !win.isDestroyed() && event.sender === win.webContents;

ipcMain.handle('launcher:actions', event => (fromWindow(event) ? ACTIONS : []));

ipcMain.handle('launcher:hide', event => {
  if (fromWindow(event)) win.hide();
});

ipcMain.handle('launcher:run', (event, id) => {
  if (!fromWindow(event)) return fail('untrusted_sender', 'Request not allowed.');
  const action = typeof id === 'string' ? findAction(id) : undefined;
  if (!action) return fail('unknown_action', 'That action does not exist.');
  if (action.kind === 'soon') return fail('not_available', action.title + ' is coming soon.');
  applySnap(action.id, screen.getDisplayMatching(win.getBounds()).workArea);
  return { ok: true, message: action.title };
});

// `grab` is where inside the window the user pressed, so the window follows the cursor without jumping.
ipcMain.handle('launcher:dragStart', (event, grab) => {
  if (!fromWindow(event) || !isPoint(grab)) return;
  finishDrag();
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  let offset = { x: grab.x, y: grab.y };
  if (restoreSize) {
    // Dragging a snapped window away gives back its original size, as macOS does.
    offset = {
      x: Math.round((grab.x / bounds.width) * restoreSize.width),
      y: Math.min(grab.y, restoreSize.height),
    };
    win.setBounds({ x: cursor.x - offset.x, y: cursor.y - offset.y, ...restoreSize });
    restoreSize = null;
  }
  // Above the snap preview, which sits at the 'floating' level, for the length of the drag.
  win.setAlwaysOnTop(true, 'status');
  drag = { offset, target: null, key: '', timer: setInterval(tick, TICK_MS) };
});

ipcMain.handle('launcher:dragEnd', event => {
  if (fromWindow(event)) finishDrag();
});

app.whenReady().then(() => {
  createWindow();
  createPreview();
  if (!globalShortcut.register(HOTKEY, toggleWindow)) console.warn('Could not register hotkey ' + HOTKEY);
  app.on('activate', () => toggleWindow());
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
