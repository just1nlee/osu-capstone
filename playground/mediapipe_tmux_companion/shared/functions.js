const builtIn = (id, label, command) => Object.freeze({ id, label, command });

export const builtInFunctions = Object.freeze([
  builtIn('split_right', 'Split Right', 'split-window -h -t {pane}'),
  builtIn('split_below', 'Split Below', 'split-window -v -t {pane}'),
  builtIn('focus_up', 'Focus Up', 'select-pane -U -t {pane}'),
  builtIn('focus_down', 'Focus Down', 'select-pane -D -t {pane}'),
  builtIn('focus_left', 'Focus Left', 'select-pane -L -t {pane}'),
  builtIn('focus_right', 'Focus Right', 'select-pane -R -t {pane}'),
  builtIn('next_pane', 'Next Pane', 'select-pane -t {nextPane}'),
  builtIn('cycle_layout', 'Cycle Layout', 'next-layout -t {window}'),
  builtIn('toggle_pane_zoom', 'Toggle Pane Zoom', 'resize-pane -Z -t {pane}'),
  builtIn('close_pane', 'Close Pane', 'kill-pane -t {pane}'),
  builtIn('new_window', 'New Window', 'new-window -t {session}'),
  builtIn('next_window', 'Next Window', 'next-window -t {session}'),
  builtIn('previous_window', 'Previous Window', 'previous-window -t {session}'),
  builtIn('close_window', 'Close Window', 'kill-window -t {window}'),
  builtIn('break_pane', 'Break Pane into New Window', 'break-pane -s {pane} -t {session}'),
  builtIn('move_pane_next_window', 'Move Pane to Next Window', 'join-pane -s {pane} -t {nextWindowPane}'),
]);

const activePane = ['{pane}'];
const paneTargets = ['{pane}', '{nextPane}', '{nextWindowPane}'];
const pairTargets = ['{nextPane}', '{pane}', '{nextWindowPane}'];
const windowTarget = ['{window}'];
const sessionTarget = ['{session}'];
const pair = { target: pairTargets, source: paneTargets };
const directionFor = new Map([['U', 'up'], ['D', 'down'], ['L', 'left'], ['R', 'right']]);
const layouts = new Set([
  'even-horizontal', 'even-vertical', 'main-horizontal', 'main-horizontal-mirrored',
  'main-vertical', 'main-vertical-mirrored', 'tiled',
]);
const name = value => Boolean(value.trim());
const count = value => /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647;
const percentage = value => count(value) && Number(value) <= 100;
const size = value => value.endsWith('%') ? percentage(value.slice(0, -1)) : count(value);

// Each command exposes only arguments that keep it within the selected session.
const commands = new Map(Object.entries({
  'split-window': { target: paneTargets, switches: 'bdfhv', values: { l: size, p: percentage } },
  'select-pane': { target: paneTargets, switches: 'DLRUZ', exclusive: 'DLRU' },
  'last-pane': { target: windowTarget, switches: 'Z' },
  'next-layout': { target: windowTarget },
  'previous-layout': { target: windowTarget },
  'select-layout': { target: windowTarget, switches: 'Enop', exclusive: 'Enop', position: 'layout' },
  'resize-pane': { target: paneTargets, switches: 'Z', values: { x: size, y: size }, optionalCounts: 'DLRU' },
  'rotate-window': { target: windowTarget, switches: 'DUZ', exclusive: 'DU' },
  'kill-pane': { target: activePane, close: 'pane' },
  'new-window': { target: sessionTarget, switches: 'd', values: { n: name }, createsWindow: true },
  'select-window': { target: windowTarget, sessionOnly: true },
  'last-window': { target: sessionTarget, sessionOnly: true },
  'next-window': { target: sessionTarget, sessionOnly: true },
  'previous-window': { target: sessionTarget, sessionOnly: true },
  'kill-window': { target: windowTarget, close: 'window' },
  'rename-window': { target: windowTarget, position: 'name' },
  'break-pane': {
    target: sessionTarget, source: paneTargets, switches: 'd', values: { n: name },
    createsWindow: true, removesSourcePane: true,
  },
  'join-pane': { ...pair, switches: 'bdfhv', values: { l: size }, removesSourcePane: true },
  'move-pane': { ...pair, switches: 'bdfhv', values: { l: size }, removesSourcePane: true },
  'swap-pane': { ...pair, switches: 'dZ' },
}));

const fail = (code, message) => ({ ok: false, code, message });
const splitError = () => fail('invalid_command', 'Enter one tmux command with complete quotes and arguments.');
const optionError = flag => fail('invalid_arguments', `This function does not support -${flag} with those arguments.`);
const noSecondPane = () => fail('second_pane', 'This action needs a second pane in the window.');
const noSecondWindow = () => fail('second_window', 'This action needs a second window in the session.');
const staleTarget = () => fail('stale_target', 'The selected tmux target changed. Try again.');
const separator = /[;|&<>`]/;
const expansion = /\$\(|#[({]/;

function tokenize(command) {
  const words = [];
  let word = '';
  let quote = '';
  let started = false;
  let end = 0;
  for (let index = 0; index < command.length; index++) {
    const character = command[index];
    if (character === '\\' && quote !== "'") {
      const next = command[index + 1];
      if (!next) return null;
      if (quote === '"' && !'\\"$`'.includes(next)) word += character;
      else {
        word += next;
        index++;
      }
    } else if (quote) {
      if (character === quote) quote = '';
      else word += character;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (separator.test(character)) {
      return null;
    } else if (/\s/.test(character)) {
      if (started) words.push(word);
      word = '';
      started = false;
      continue;
    } else word += character;
    started = true;
    end = index + 1;
  }
  if (quote) return null;
  if (started) words.push(word);
  return { words, end };
}

function parseCommand(command) {
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(command.replaceAll('\t', ''))) return splitError();
  const tokens = tokenize(command);
  if (!tokens?.words.length || tokens.words.some(word => expansion.test(word))) return splitError();
  const { words, end } = tokens;
  if (words[0] === 'tmux') words.shift();
  const verb = words.shift();
  const specification = commands.get(verb);
  if (!specification) return fail('unsupported_command', 'Use a supported tmux pane, window, or layout command.');

  const { target, source, switches, values, optionalCounts, exclusive, position } = specification;
  const flags = new Map();
  const options = [];
  let index = 0;
  for (; index < words.length; index++) {
    const word = words[index];
    if (word === '--') { index++; break; }
    if (!word.startsWith('-') || word === '-') break;
    for (let offset = 1; offset < word.length; offset++) {
      const flag = word[offset];
      if (flags.has(flag)) return optionError(flag);
      if (switches?.includes(flag)) {
        flags.set(flag, true);
        options.push('-' + flag);
        continue;
      }
      const targetChoices = flag === 't' ? target : flag === 's' ? source : undefined;
      const optionalCount = optionalCounts?.includes(flag);
      const validate = values?.[flag] ?? (optionalCount ? count : undefined);
      if (!targetChoices && !validate) return optionError(flag);
      const inline = word.slice(offset + 1);
      const implicit = optionalCount && !inline && (!words[index + 1] || words[index + 1].startsWith('-'));
      const value = inline || (implicit ? '1' : words[++index]);
      if (targetChoices) {
        if (!targetChoices.includes(value)) return fail('invalid_target', `Use ${targetChoices.join(' or ')} for -${flag}.`);
      } else {
        if (!value || value.startsWith('-') || !validate(value)) return optionError(flag);
        options.push('-' + flag, value);
      }
      flags.set(flag, value);
      break;
    }
  }

  const positionals = words.slice(index);
  const [argument] = positionals;
  if (positionals.length > (position ? 1 : 0) || (position === 'name' && !name(argument ?? ''))
      || (position === 'layout' && argument !== undefined && !layouts.has(argument))) {
    return fail('invalid_arguments', 'Check the arguments for this tmux command.');
  }
  if (exclusive && [...exclusive].filter(flag => flags.has(flag)).length > 1) {
    return fail('invalid_arguments', 'Choose one direction or layout option.');
  }
  return { ok: true, verb, specification, flags, options, positionals, command: command.slice(0, end).trimStart() };
}

export function validateCustomFunction(value) {
  if (!value || typeof value.id !== 'string' || !/^custom-[a-z0-9-]+$/.test(value.id) || value.id.length > 80) {
    return fail('invalid_function', 'This custom function needs a valid ID.');
  }
  const label = typeof value.label === 'string' ? value.label.trim() : '';
  if (!label || label.length > 80 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(label)) {
    return fail('invalid_function', 'Enter a function name of 1 to 80 characters.');
  }
  const command = typeof value.command === 'string' ? value.command : '';
  if (command.length > 300) return fail('invalid_command', 'Enter a tmux command of at most 300 characters.');
  const parsed = parseCommand(command);
  if (!parsed.ok) return parsed;
  return { ok: true, definition: { id: value.id, label, command: parsed.command } };
}

function adjacent(items, id) {
  if (items.length < 2) return undefined;
  const ordered = [...items].sort((first, second) => first.index - second.index);
  const index = ordered.findIndex(item => item.id === id);
  return index < 0 ? undefined : ordered[(index + 1) % ordered.length];
}

function resolvePlaceholder(placeholder, context, window, pane) {
  const session = context.sessionId + ':';
  switch (placeholder) {
    case '{session}': return { ok: true, scoped: session };
    case '{window}': return { ok: true, scoped: session + window.id, window };
    case '{nextPane}':
      pane = adjacent(window.panes, pane.id);
      if (!pane) return noSecondPane();
      break;
    case '{nextWindowPane}':
      window = adjacent(context.windows, window.id);
      if (!window) return noSecondWindow();
      pane = window.panes.find(item => item.active);
      break;
  }
  if (!/^@\d+$/.test(window.id) || !/^%\d+$/.test(pane?.id)) return staleTarget();
  return { ok: true, scoped: session + window.id + '.' + pane.id, window, pane };
}

export function prepareFunction(definition, context) {
  const builtInDefinition = builtInFunctions.find(item => item.id === definition?.id);
  if (!builtInDefinition) {
    const valid = validateCustomFunction(definition);
    if (!valid.ok) return valid;
    definition = valid.definition;
  } else definition = builtInDefinition;

  const parsed = parseCommand(definition.command);
  if (!parsed.ok) return parsed;
  const { verb, specification, flags, options, positionals } = parsed;
  const { close, createsWindow, removesSourcePane, sessionOnly } = specification;
  const { sessionId, activeWindowId, activePaneId, windows } = context;
  const window = windows.find(item => item.id === activeWindowId);
  const pane = window?.panes.find(item => item.id === activePaneId);
  if (!/^\$\d+$/.test(sessionId) || !/^@\d+$/.test(window?.id) || !/^%\d+$/.test(pane?.id)) return staleTarget();
  if (createsWindow && context.sessionGrouped) {
    return fail('grouped_session', 'This session shares its windows with another session.');
  }
  if (close === 'window' && windows.length < 2) return fail('last_window', 'The only window in a session is protected.');

  const source = specification.source && resolvePlaceholder(flags.get('s') ?? specification.source[0], context, window, pane);
  if (source && !source.ok) return source;
  if ((close === 'pane' || removesSourcePane) && (source?.window ?? window).panes.length < 2) {
    return fail('last_pane', 'The only pane in a window is protected.');
  }
  let target = resolvePlaceholder(flags.get('t') ?? specification.target[0], context, window, pane);
  if (!target.ok) return target;
  if (source && source.pane.id === target.pane?.id) return fail('same_pane', 'Choose two different panes.');

  const extra = {};
  let verbToRun = verb;
  if (close) extra.close = close;
  if (removesSourcePane) extra.sourceWindowId = source.window.id;
  if (verb === 'select-pane') {
    const direction = [...flags.keys()].map(flag => directionFor.get(flag)).find(Boolean);
    if (direction) {
      if (target.window.panes.length < 2) return noSecondPane();
      if (target.window.zoomed) return fail('zoomed_window', 'Restore the pane layout before moving focus by direction.');
      if (target.pane.edges?.[direction]) return fail('no_neighbor', `There is no pane ${direction} from this pane.`);
      if (!target.pane.active) {
        return fail('invalid_target', 'Directional focus needs an active pane. Use {pane} or {nextWindowPane}.');
      }
      extra.neighborDirection = direction;
    }
  }
  if (['last-pane', 'next-layout', 'previous-layout', 'rotate-window'].includes(verb) && target.window.panes.length < 2) {
    return noSecondPane();
  }
  if (['next-window', 'previous-window'].includes(verb) && windows.length < 2) return noSecondWindow();
  if (verb === 'last-pane') {
    const last = target.window.panes.find(item => item.last);
    if (!last) return fail('no_last_pane', 'This window has no last-used pane.');
    target = { ...target, pane: last, scoped: target.scoped + '.' + last.id };
    verbToRun = 'select-pane';
  }
  if (verb === 'last-window') {
    const last = windows.find(item => item.last);
    if (!last) return fail('no_last_window', 'This session has no last-used window.');
    target = { ...target, window: last, scoped: target.scoped + last.id };
    verbToRun = 'select-window';
  }

  const windowsUsed = [source?.window, target.window].filter(Boolean);
  const affected = sessionOnly ? [] : windowsUsed;
  if (affected.some(item => (item.linkedSessions ?? 1) > 1)) {
    return fail('linked_window', 'This action would change a window shared with another session.');
  }
  const argv = [verbToRun, ...options];
  if (source) argv.push('-s', source.scoped);
  argv.push('-t', target.scoped);
  if (positionals[0]?.startsWith('-')) argv.push('--');
  argv.push(...positionals);
  return {
    ok: true, argv, target: source ? source.scoped + ' → ' + target.scoped : target.scoped,
    windowIds: [...new Set(affected.map(item => item.id))],
    windowTargets: [...new Set(windowsUsed.map(item => item.id))],
    paneTargets: [source, target].filter(item => item?.pane).map(({ scoped }) => scoped),
    ...extra,
  };
}
