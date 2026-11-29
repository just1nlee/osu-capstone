const { gestureLabels } = require('../shared/config.js');
const { prepareFunction } = require('../shared/functions.js');

const fail = (code, message) => ({ ok: false, code, message });
const staleTarget = () => fail('stale_target', 'The selected session or target changed. Try the gesture again.');
const staleMarker = '__companion_stale_action_target__';
const unexpected = error => fail(error.code || 'unexpected', error.message || 'tmux could not run the command.');

async function prepareMapping({ tmux, session, definition }) {
  if (!definition) return fail('unknown_function', 'Choose an available function.');
  const context = await tmux.readContext(session);
  const result = prepareFunction(definition, context);
  if (!result.ok) return result;
  if (result.neighborDirection) {
    const destination = await tmux.readDirectionalPane(result.target, result.neighborDirection);
    const flags = result.argv.includes('-Z') ? ['-Z'] : [];
    return {
      ...result, context, argv: ['select-pane', ...flags, '-t', destination],
      target: result.target + ' → ' + destination,
      paneTargets: [...result.paneTargets, destination],
    };
  }
  return { ...result, context };
}

// Quote for tmux's command parser. if-shell -F evaluates a format without spawning a shell.
const quote = argument => "'" + argument.replaceAll("'", "'\\''") + "'";
const matchingWindow = (id, value) => '#{W:#{?#{==:#{window_id},' + id + '},' + value + ',}}';
const windowValue = (id, field) => matchingWindow(id, '#{' + field + '}');
const paneTargetPattern = /^(\$\d+):(@\d+)\.(%\d+)$/;
function scopedCommand({ context, argv, close, windowIds, windowTargets, paneTargets, sourceWindowId }) {
  const { sessionId, activeWindowId, activePaneId, pid, start, created } = context;
  const identifiers = [[sessionId, /^\$\d+$/], [activeWindowId, /^@\d+$/], [activePaneId, /^%\d+$/],
    [pid, /^\d+$/], [start, /^\d+$/], [created, /^\d+$/]];
  if (!identifiers.every(([value, pattern]) => pattern.test(value ?? ''))
      || [...windowTargets, ...windowIds, ...(sourceWindowId ? [sourceWindowId] : [])].some(id => !/^@\d+$/.test(id))) return null;
  const values = [
    ['session_id', sessionId], ['window_id', activeWindowId], ['pane_id', activePaneId],
    ['window_active', '1'], ['pane_active', '1'], ['pid', pid], ['start_time', start], ['session_created', created],
  ];
  const conditions = values.map(([key, value]) => '#{==:#{' + key + '},' + value + '}');
  for (const id of windowTargets) conditions.push('#{==:' + windowValue(id, 'window_id') + ',' + id + '}');
  for (const id of windowIds) conditions.push('#{==:' + windowValue(id, 'window_linked_sessions') + ',1}');
  // tmux may find a pane ID globally after a move. Check membership in the selected session before running.
  for (const target of paneTargets) {
    const match = target.match(paneTargetPattern);
    if (match?.[1] !== sessionId) return null;
    const [, , window, pane] = match;
    const member = '#{P:#{?#{==:#{pane_id},' + pane + '},1,}}';
    conditions.push('#{==:' + matchingWindow(window, member) + ',1}');
  }
  if (sourceWindowId) conditions.push('#{>:' + windowValue(sourceWindowId, 'window_panes') + ',1}');
  if (close === 'pane') conditions.push('#{>:#{window_panes},1}');
  if (close === 'window') conditions.push('#{>:#{session_windows},1}');
  if (['new-window', 'break-pane'].includes(argv[0])) conditions.push('#{==:#{session_grouped},0}');
  const format = conditions.reduce((a, b) => '#{&&:' + a + ',' + b + '}');
  return ['if-shell', '-F', '-t', sessionId + ':', format, argv.map(quote).join(' '),
    'display-message -p ' + staleMarker];
}

function createDispatcher({ getState, getSession, tmux }) {
  let busy = false;

  function eligibility(request) {
    const state = getState();
    const session = getSession();
    if (!state.sessions.targetToken || state.sessions.targetToken !== request.targetToken || !session) return staleTarget();
    if (state.revision !== request.revision) return fail('stale_mapping', 'The saved gesture mappings changed.');
    if (!state.profile?.enabled) return fail('disabled_session', 'Gestures are disabled for this session.');
    if (!state.camera.enabled || state.camera.phase !== 'on' || state.camera.captureGeneration !== request.captureGeneration) {
      return fail('stale_camera', 'Gesture recognition is off or still starting.');
    }
    const row = state.profile.gestures[request.gesture];
    const definition = row.enabled && state.functions.find(item => item.id === row.actionId);
    if (!definition) return fail('disabled_gesture', 'This gesture has no enabled function.');
    return { ok: true, definition, session };
  }

  async function dispatch(request) {
    if (!gestureLabels.includes(request?.gesture)) return fail('invalid_gesture', 'This gesture is unavailable.');
    const eligible = eligibility(request);
    if (!eligible.ok) return eligible;
    const { definition, session } = eligible;
    if (busy) return fail('busy', 'Another tmux action is still running.');
    busy = true;
    try {
      const plan = await prepareMapping({ tmux, session, definition });
      // Session selection, saved settings, or camera state can change during tmux lookup.
      const current = eligibility(request);
      if (!current.ok) return current;
      if (!plan.ok) return plan;
      const argv = scopedCommand(plan);
      if (!argv) return staleTarget();
      const output = await tmux.runAction(argv);
      if (output.trim() === staleMarker) return staleTarget();
      return { ok: true, command: definition.label };
    } catch (error) {
      if (error.code === 'no_server' || error.code === 'stale_target') return staleTarget();
      return unexpected(error);
    } finally {
      busy = false;
    }
  }

  return { dispatch };
}

module.exports = { createDispatcher, prepareMapping };
