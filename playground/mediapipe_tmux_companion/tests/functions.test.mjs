import assert from 'node:assert/strict';
import test from 'node:test';
import { builtInFunctions, prepareFunction, validateCustomFunction } from '../shared/functions.js';

const functions = new Map(builtInFunctions.map(definition => [definition.id, definition]));

function context() {
  return {
    sessionId: '$4', activeWindowId: '@3', activePaneId: '%8',
    windows: [
      { id: '@9', index: 7, panes: [{ id: '%26', index: 1, active: true }] },
      { id: '@1', index: 1, panes: [{ id: '%16', index: 0, active: true }] },
      { id: '@3', index: 3, panes: [
        { id: '%22', index: 9 }, { id: '%8', index: 4, active: true }, { id: '%7', index: 1 },
      ] },
    ],
  };
}

const pane = '$4:@3.%8';
const window = '$4:@3';
const prepare = (id, value = context()) => prepareFunction(functions.get(id), value);
const custom = command => ({ id: 'custom-1', label: 'Custom gesture', command });

test('FR-5, FR-6, FR-7, FR-8: chooses the fixed functions and fully scopes their arguments', () => {
  const cases = [
    ['split_right', 'Split Right', ['split-window', '-h', '-t', pane]],
    ['split_below', 'Split Below', ['split-window', '-v', '-t', pane]],
    ['focus_up', 'Focus Up', ['select-pane', '-U', '-t', pane]],
    ['focus_down', 'Focus Down', ['select-pane', '-D', '-t', pane]],
    ['focus_left', 'Focus Left', ['select-pane', '-L', '-t', pane]],
    ['focus_right', 'Focus Right', ['select-pane', '-R', '-t', pane]],
    ['next_pane', 'Next Pane', ['select-pane', '-t', '$4:@3.%22']],
    ['cycle_layout', 'Cycle Layout', ['next-layout', '-t', window]],
    ['toggle_pane_zoom', 'Toggle Pane Zoom', ['resize-pane', '-Z', '-t', pane]],
    ['close_pane', 'Close Pane', ['kill-pane', '-t', pane]],
    ['new_window', 'New Window', ['new-window', '-t', '$4:']],
    ['next_window', 'Next Window', ['next-window', '-t', '$4:']],
    ['previous_window', 'Previous Window', ['previous-window', '-t', '$4:']],
    ['close_window', 'Close Window', ['kill-window', '-t', window]],
    ['break_pane', 'Break Pane into New Window', ['break-pane', '-s', pane, '-t', '$4:']],
    ['move_pane_next_window', 'Move Pane to Next Window', ['join-pane', '-s', pane, '-t', '$4:@9.%26']],
  ];
  assert.deepEqual(builtInFunctions.map(({ id }) => id), cases.map(([id]) => id));
  for (const [id, label, argv] of cases) {
    assert.equal(functions.get(id).label, label, id);
    const action = prepare(id);
    assert.equal(action.ok, true, id);
    assert.deepEqual(action.argv, argv, id);
  }
});

test('FR-5: next pane wraps from the greatest index to an exact pane ID', () => {
  const value = context();
  value.activePaneId = '%22';
  assert.deepEqual(prepare('next_pane', value).argv, ['select-pane', '-t', '$4:@3.%7']);
});

test('FR-5: an outer edge does not wrap directional focus across the window', () => {
  const value = context();
  value.windows[2].panes[1].edges = { left: true, right: false };
  assert.equal(prepare('focus_left', value).code, 'no_neighbor');
  assert.equal(prepare('focus_right', value).ok, true);
});

test('FR-8: protects the only pane and window from close or move', () => {
  const value = context();
  value.windows[2].panes = [value.windows[2].panes[1]];
  for (const id of ['close_pane', 'break_pane', 'move_pane_next_window']) {
    assert.equal(prepare(id, value).code, 'last_pane', id);
  }
  assert.equal(prepare('next_pane', value).ok, false);
  value.windows = [value.windows[2]];
  assert.equal(prepare('close_window', value).code, 'last_window');
  assert.equal(prepare('next_window', value).ok, false);
});

test('FR-9: bounds a move to two unshared windows of the selected session', () => {
  const value = context();
  assert.deepEqual(prepare('move_pane_next_window', value).windowIds, ['@3', '@9']);
  assert.deepEqual(prepare('move_pane_next_window', value).paneTargets, [pane, '$4:@9.%26']);
  value.windows[0].linkedSessions = 2;
  assert.equal(prepare('move_pane_next_window', value).code, 'linked_window');
  assert.equal(prepare('next_window', value).ok, true);
  assert.deepEqual(prepare('next_window', value).windowIds, []);
  value.windows[2].linkedSessions = 2;
  assert.equal(prepare('close_window', value).code, 'linked_window');
});

test('FR-9: grouped sessions reject creating or breaking out a window', () => {
  const value = { ...context(), sessionGrouped: true };
  assert.equal(prepare('new_window', value).code, 'grouped_session');
  assert.equal(prepare('break_pane', value).code, 'grouped_session');
  assert.equal(prepare('previous_window', value).ok, true);
});

test('FR-15: normalizes a custom function with quoted or escaped arguments', () => {
  const definition = { ...custom('  tmux rename-window "Work notes"  '), label: '  Rename  ' };
  assert.deepEqual(validateCustomFunction(definition), {
    ok: true, definition: { id: 'custom-1', label: 'Rename', command: 'tmux rename-window "Work notes"' },
  });
  for (const command of ['tmux rename-window "Work notes"', 'rename-window Work\\ notes']) {
    const action = prepareFunction(custom(command), context());
    assert.deepEqual(action.argv, ['rename-window', '-t', window, 'Work notes']);
  }
  assert.deepEqual(prepareFunction(custom('rename-window -- -Work'), context()).argv,
    ['rename-window', '-t', window, '--', '-Work']);
  assert.deepEqual(prepareFunction(custom('rename-window "Work;"'), context()).argv,
    ['rename-window', '-t', window, 'Work;']);
  const trailingSpace = validateCustomFunction(custom('rename-window Work\\  '));
  assert.deepEqual(prepareFunction(trailingSpace.definition, context()).argv,
    ['rename-window', '-t', window, 'Work ']);
});

test('FR-15: custom layout and pair commands resolve only live placeholders', () => {
  const layout = prepareFunction(custom('select-layout tiled'), context());
  assert.deepEqual(layout.argv, ['select-layout', '-t', window, 'tiled']);
  const resize = prepareFunction(custom('resize-pane -R 5 -t{nextPane}'), context());
  assert.deepEqual(resize.argv, ['resize-pane', '-R', '5', '-t', '$4:@3.%22']);
  assert.deepEqual(prepareFunction(custom('resize-pane -R'), context()).argv,
    ['resize-pane', '-R', '1', '-t', pane]);
  const swap = prepareFunction(custom('swap-pane -dZ -s {pane} -t {nextPane}'), context());
  assert.deepEqual(swap.argv, ['swap-pane', '-d', '-Z', '-s', pane, '-t', '$4:@3.%22']);
  assert.deepEqual(swap.windowIds, ['@3']);
  assert.deepEqual(swap.paneTargets, [pane, '$4:@3.%22']);
  assert.equal(prepareFunction(custom('swap-pane -s {pane} -t {pane}'), context()).code, 'same_pane');
  assert.equal(prepareFunction(custom('kill-pane'), context()).close, 'pane');
  assert.equal(prepareFunction(custom('kill-window'), context()).close, 'window');
});

test('FR-9, FR-15: custom functions reject compound commands, shell arguments and external targets', () => {
  const invalid = [
    'tmux -L other select-layout tiled', 'tmux -S /other/socket kill-pane',
    'run-shell harmless', 'if-shell -F 1 new-window', 'bind-key x run-shell harmless',
    'new-window sh', 'split-window -h sh', 'new-window -e FOO=bar',
    'split-window -p 25%', 'split-window -p 101',
    'split-window -h ; select-layout tiled', 'rename-window unquoted;', 'rename-window "#(text)"',
    'rename-window "#{window_name}"', 'rename-window "unfinished', 'rename-window unfinished\\',
    'select-layout tiled\nnew-window', 'select-layout invalid-layout',
    'select-pane -m', 'select-pane -t other:1.0', 'select-pane -t %1', 'select-pane -t 1',
    'select-pane -t {pane} -t {nextPane}', 'kill-pane -a', 'kill-pane -t {nextPane}',
    'kill-window -a', 'break-pane -t {window}', 'rotate-window -t {pane}',
  ];
  for (const command of invalid) assert.equal(validateCustomFunction(custom(command)).ok, false, command);
  assert.equal(validateCustomFunction({ ...custom('rotate-window'), id: 'split_right' }).ok, false);
  assert.equal(validateCustomFunction({ ...custom('rotate-window'), label: ' ' }).ok, false);
});
