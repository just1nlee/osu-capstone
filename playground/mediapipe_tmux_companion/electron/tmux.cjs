const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const sessionFormat = '#{session_id}\t#{pid}\t#{start_time}\t#{session_created}\t#{session_attached}\t#{session_name}';
const panePattern = /^%\d+$/;
const windowPattern = /^@\d+$/;
const idPattern = /^\$\d+$/;
const digits = /^\d+$/;

const failure = (code, message) => Object.assign(new Error(message), { code });

function socketArgsFrom(env) {
  const { TMUX_COMPANION_SOCKET_NAME: name, TMUX_COMPANION_SOCKET_PATH: path } = env;
  if (name && path) throw failure('socket_config', 'Set either a tmux socket name or a socket path.');
  if (path) return ['-S', path];
  return name ? ['-L', name] : [];
}

async function execute(binary, argv, signal) {
  const env = { ...process.env };
  delete env.TMUX;
  delete env.TMUX_PANE;
  env.LC_ALL = 'C';
  try {
    return await exec(binary, argv, { env, signal, timeout: 750, maxBuffer: 64 * 1024 });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.code === 'ENOENT') throw failure('tmux_missing', 'tmux is unavailable. Install tmux and refresh.');
    if (error.killed) throw failure('timeout', 'tmux timed out. The outcome may be uncertain.');
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw failure('output_limit', 'tmux exceeded the response limit. The action may have run.');
    }
    const stderr = (error.stderr ?? '').trim();
    if (/^no server running on |^error connecting to .* \((?:No such file or directory|Connection refused)\)$/m.test(stderr)) {
      throw failure('no_server', 'No tmux server is running on this socket.');
    }
    if (/not a terminal|terminal required|must be run.*(?:terminal|client)|not an interactive client/i.test(stderr)) {
      throw failure('interactive_required', 'This command requires an interactive tmux terminal.');
    }
    const line = stderr.split('\n')[0].replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 240);
    throw failure('tmux_error', line || 'tmux could not run the command.');
  }
}

async function resolveTmuxPath(signal) {
  for (const binary of ['tmux', '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux']) {
    try {
      if (/^tmux \S+/.test((await execute(binary, ['-V'], signal)).stdout)) return binary;
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  throw failure('tmux_missing', 'tmux is unavailable. Install tmux and refresh.');
}

function lines(stdout) {
  return stdout.replace(/\n$/, '').split('\n').filter(Boolean);
}

function createTmuxClient({ binary, socketArgs }) {
  const run = (args, signal) => execute(binary, ['-N', '-u', ...socketArgs, ...args], signal);
  async function discover(signal) {
    try {
      const { stdout } = await run(['list-sessions', '-F', sessionFormat], signal);
      const list = lines(stdout).map(line => {
        const [sessionId, pid, start, created, attached, ...name] = line.split('\t');
        if (!idPattern.test(sessionId) || ![pid, start, created, attached].every(value => digits.test(value ?? ''))) {
          throw failure('tmux_format', 'tmux returned an unexpected session list.');
        }
        const serverKey = JSON.stringify([socketArgs, pid, start]);
        return {
          key: JSON.stringify([serverKey, sessionId, created]), serverKey, sessionId,
          pid, start, created, attachedClients: Number(attached), name: name.join('\t'),
        };
      });
      return { status: list.length ? 'ready' : 'empty', list };
    } catch (error) {
      if (error.code === 'no_server') return { status: 'empty', list: [] };
      throw error;
    }
  }

  async function createSession(name) {
    if (typeof name !== 'string' || !name.trim()) throw failure('invalid_session_name', 'Enter a session name.');
    if (/[.:\p{Cc}]/u.test(name)) {
      throw failure('invalid_session_name', 'Session names cannot contain periods, colons, or control characters.');
    }
    // tmux expands formats in session names even when it receives a literal argv entry.
    const format = escape(name.replaceAll('#', '##'));
    try {
      // Creating a session is allowed to start the configured server.
      const { stdout } = await execute(binary, ['-u', ...socketArgs, 'new-session', '-d', '-P', '-F', '#{session_id}', '-s', format]);
      const id = stdout.trim();
      if (!idPattern.test(id)) throw failure('tmux_format', 'tmux did not return the new session ID. Refresh sessions.');
      return id;
    } catch (error) {
      if (error.code === 'tmux_error' && error.message.startsWith('duplicate session:')) {
        throw failure('duplicate_session', `A session named “${name}” already exists. Choose a different name.`);
      }
      throw error;
    }
  }

  async function verifyIdentity(session, signal) {
    if (!(await discover(signal)).list.some(row => row.key === session.key)) {
      throw failure('stale_target', 'The selected tmux session is no longer available.');
    }
  }

  async function terminalCommand(session) {
    await verifyIdentity(session);
    const env = { ...process.env };
    delete env.TMUX;
    delete env.TMUX_PANE;
    return { binary, args: ['-N', '-u', ...socketArgs, 'attach-session', '-E', '-t', session.sessionId], env };
  }

  async function endSession({ sessionId, pid, start, created }) {
    if (!idPattern.test(sessionId) || ![pid, start, created].every(value => digits.test(value ?? ''))) {
      throw failure('stale_target', 'The selected tmux session is invalid.');
    }
    const format = [['session_id', sessionId], ['pid', pid], ['start_time', start], ['session_created', created]]
      .map(([field, value]) => `#{==:#{${field}},${value}}`)
      .reduce((left, right) => `#{&&:${left},${right}}`);
    const stale = 'The selected tmux session is no longer available.';
    const { stdout } = await run(['if-shell', '-F', '-t', sessionId + ':', format,
      `kill-session -t '${sessionId}'`, `display-message -p '${stale}'`]);
    if (stdout.trim() === stale) throw failure('stale_target', stale);
  }

  async function readContext(session, signal) {
    const { sessionId, pid, start, created } = session;
    if (!idPattern.test(sessionId)) throw failure('stale_target', 'The selected tmux session is invalid.');
    await verifyIdentity(session, signal);
    const { stdout: windowOutput } = await run(['list-windows', '-t', sessionId, '-F',
      '#{window_id}\t#{window_index}\t#{window_active}\t#{window_linked_sessions}\t#{session_grouped}\t#{window_last_flag}\t#{window_zoomed_flag}'], signal);
    const { stdout: paneOutput } = await run(['list-panes', '-s', '-t', sessionId, '-F',
      '#{window_id}\t#{pane_id}\t#{pane_index}\t#{pane_active}\t#{pane_at_left}\t#{pane_at_right}\t#{pane_at_top}\t#{pane_at_bottom}\t#{pane_last}'], signal);
    const windows = lines(windowOutput).map(line => {
      const [id, index, active, links, grouped, last, zoomed] = line.split('\t');
      return { id, index: Number(index), active: active === '1', linkedSessions: Number(links),
        grouped: grouped === '1', last: last === '1', zoomed: zoomed === '1', panes: [] };
    });
    const byId = new Map(windows.map(window => [window.id, window]));
    for (const line of lines(paneOutput)) {
      const [windowId, id, index, active, left, right, up, down, last] = line.split('\t');
      if (!byId.has(windowId)) throw failure('stale_target', 'The tmux layout changed. Try again.');
      const edges = { left: left === '1', right: right === '1', up: up === '1', down: down === '1' };
      byId.get(windowId).panes.push({ id, index: Number(index), active: active === '1', last: last === '1', edges });
    }
    const active = windows.filter(window => window.active);
    if (active.length !== 1 || windows.some(window => !windowPattern.test(window.id)
        || !Number.isInteger(window.index) || !Number.isInteger(window.linkedSessions) || window.linkedSessions < 1
        || window.panes.filter(pane => pane.active).length !== 1
        || window.panes.some(pane => !panePattern.test(pane.id) || !Number.isInteger(pane.index)))) {
      throw failure('stale_target', 'The tmux layout changed. Try again.');
    }
    await verifyIdentity(session, signal);
    const [current] = active;
    return {
      sessionId, pid, start, created, activeWindowId: current.id,
      activePaneId: current.panes.find(pane => pane.active).id, windows, sessionGrouped: current.grouped,
    };
  }

  const escape = arg => arg.endsWith(';') ? arg.slice(0, -1) + '\\;' : arg;

  async function readDirectionalPane(target, direction) {
    const window = target.slice(0, target.lastIndexOf('.'));
    const { stdout } = await run(['display-message', '-p', '-t', window + '.{' + direction + '-of}',
      '#{session_id}:#{window_id}.#{pane_id}']);
    const pane = stdout.trim();
    if (!pane.startsWith(window + '.') || !panePattern.test(pane.slice(window.length + 1)) || pane === target) {
      throw failure('no_neighbor', 'There is no pane ' + direction + ' from this pane.');
    }
    return pane;
  }

  async function runAction(argv, signal) {
    return (await run(argv.map(escape), signal)).stdout;
  }

  return { discover, createSession, readContext, readDirectionalPane, runAction, terminalCommand, endSession };
}

module.exports = { socketArgsFrom, resolveTmuxPath, createTmuxClient, failure };
