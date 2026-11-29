const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDispatcher } = require('../electron/dispatch.cjs');
const { gestureLabels } = require('../shared/config.js');
const { builtInFunctions } = require('../shared/functions.js');

function fixture(actionId) {
  let context = {
    sessionId: '$0', activeWindowId: '@1', activePaneId: '%2', pid: '123', start: '100', created: '110', clients: [],
    windows: [{ id: '@1', panes: [{ id: '%2', index: 0, active: true }, { id: '%3', index: 1, active: false }] }],
  };
  const request = { gesture: 'Thumb_Up', targetToken: 'target', revision: 1, captureGeneration: 1 };
  const state = {
    sessions: { targetToken: 'target' },
    camera: { captureGeneration: 1, enabled: true, phase: 'on' },
    windowVisible: false,
  };
  const gestures = Object.fromEntries(gestureLabels.map(label => [label, { enabled: false, actionId: null }]));
  gestures.Thumb_Up = { enabled: true, actionId };
  state.profile = { enabled: true, gestures };
  state.revision = 1;
  state.functions = builtInFunctions;
  const actions = [];
  const tmux = {
    readContext: async () => context,
    runAction: async argv => { actions.push(argv); return ''; },
  };
  const dispatcher = createDispatcher({
    getState: () => state, getSession: () => ({ key: 'a' }), tmux,
  });
  return {
    state, actions, tmux,
    setContext: value => { context = value; },
    getContext: () => context,
    dispatch: overrides => dispatcher.dispatch({ ...request, ...overrides }),
  };
}

test('FR-5: background dispatch works and rejects stale or disabled mappings', async () => {
  const f = fixture('next_pane');
  assert.equal((await f.dispatch({ captureGeneration: 2 })).code, 'stale_camera');
  assert.equal((await f.dispatch({ targetToken: 'old' })).code, 'stale_target');
  assert.equal((await f.dispatch({ revision: 0 })).code, 'stale_mapping');
  assert.equal((await f.dispatch({ gesture: 'Victory' })).code, 'disabled_gesture');
  assert.equal((await f.dispatch()).ok, true);
  f.state.profile.enabled = false;
  assert.equal((await f.dispatch()).code, 'disabled_session');
  f.state.profile.enabled = true;
  f.state.profile.gestures.Thumb_Up.enabled = false;
  assert.equal((await f.dispatch()).code, 'disabled_gesture');
  assert.equal(f.actions.length, 1);
  assert.equal(f.actions[0][0], 'if-shell');
  assert.match(f.actions[0][5], /select-pane.*\$0:@1\.%3/);
});

test('FR-8: Close Window runs on the same dispatch request as navigation', async () => {
  const f = fixture('close_window');
  f.getContext().windows.push({ id: '@2', index: 1, panes: [{ id: '%4', index: 0, active: true }] });
  assert.deepEqual(await f.dispatch(), { ok: true, command: 'Close Window' });
  assert.equal(f.actions.length, 1);
  assert.match(f.actions[0][4], /session_windows/);
  assert.match(f.actions[0][5], /kill-window.*\$0:@1/);
});

test('FR-8: last pane is protected and a target lost during an async lookup cannot run an action', async () => {
  const f = fixture('close_pane');
  f.setContext({ ...f.getContext(), windows: [{ id: '@1', panes: [{ id: '%2', active: true }] }] });
  assert.equal((await f.dispatch()).code, 'last_pane');
  const g = fixture('next_pane');
  let unblock;
  g.tmux.readContext = () => new Promise(resolve => { unblock = resolve; });
  const first = g.dispatch();
  await new Promise(resolve => setImmediate(resolve));
  g.state.sessions.targetToken = 'other';
  unblock(g.getContext());
  assert.equal((await first).code, 'stale_target');
  assert.equal(g.actions.length, 0);
});

test('FR-7: a move uses exact source and destination pane IDs', async () => {
  const f = fixture('move_pane_next_window');
  const context = f.getContext();
  assert.equal((await f.dispatch()).code, 'second_window');
  f.setContext({ ...context, windows: [
    { ...context.windows[0], index: 0 },
    { id: '@4', index: 1, panes: [{ id: '%6', index: 0, active: true }] },
  ] });
  assert.equal((await f.dispatch()).ok, true);
  assert.equal(f.actions.length, 1);
  assert.match(f.actions[0][5], /join-pane.*\$0:@1\.%2.*\$0:@4\.%6/);
});
