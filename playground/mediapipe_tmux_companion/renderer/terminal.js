import { Terminal } from '/xterm/xterm.mjs';
import { FitAddon } from '/xterm/addon-fit.mjs';

export function mountTerminal(root, api, onState) {
  const get = id => root.querySelector('#' + id);
  const viewport = get('terminal-viewport');
  const placeholder = get('terminal-placeholder');
  const status = get('terminal-status');
  const sessionTitle = get('terminal-title');
  const attach = get('attach-terminal');
  const end = get('end-session');
  const error = get('terminal-error');
  let token, current;
  let ending = false;

  function showStatus(message, canAttach = false) {
    status.textContent = message;
    placeholder.hidden = !message;
    attach.hidden = !canAttach;
  }

  function dispose() {
    current?.terminal.dispose();
    current = undefined;
  }

  async function connect() {
    if (!token) return;
    dispose();
    const terminal = new Terminal({
      fontFamily: 'SF Mono, Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: { background: '#172330', foreground: '#e9f0f6', cursor: '#a8ceda', selectionBackground: '#375976' },
    });
    const fit = new FitAddon();
    const id = crypto.randomUUID();
    const attachment = { terminal, fit, id };
    current = attachment;
    showStatus('Attaching to tmux…');
    terminal.loadAddon(fit);
    terminal.open(viewport);
    fit.fit();
    terminal.onResize(size => {
      if (attachment.connected && current === attachment) void api.resizeTerminal({ id, ...size });
    });
    terminal.onData(data => {
      if (attachment.connected && current === attachment) void api.terminalInput({ id, data });
    });
    terminal.onBinary(data => {
      if (attachment.connected && current === attachment) void api.terminalInput({ id, data, binary: true });
    });
    let result;
    try {
      result = await api.openTerminal({ targetToken: token, id, cols: terminal.cols, rows: terminal.rows });
    } catch {
      result = { ok: false, message: 'Could not open the tmux terminal.' };
    }
    if (current !== attachment) return;
    if (!result.ok) {
      dispose();
      showStatus(result.message, true);
      return;
    }
    attachment.connected = true;
    void api.resizeTerminal({ id, cols: terminal.cols, rows: terminal.rows });
    showStatus('');
  }

  const observer = new ResizeObserver(() => current?.fit.fit());
  observer.observe(viewport);
  const unsubscribe = api.onTerminalEvent(({ id, data, exitCode }) => {
    if (current?.id !== id) return;
    if (typeof data === 'string') {
      current.terminal.write(data);
    } else {
      dispose();
      showStatus(exitCode ? 'The terminal could not stay attached.' : 'The terminal detached from tmux.', true);
    }
  });

  attach.addEventListener('click', () => void connect());
  end.addEventListener('click', async () => {
    if (!token || ending) return;
    const targetToken = token;
    ending = end.disabled = true;
    error.textContent = '';
    try {
      const result = await api.endSession({ targetToken });
      if (result.ok && result.sessions) onState(result);
      if (!result.ok && token === targetToken) error.textContent = result.message;
    } catch {
      if (token === targetToken) error.textContent = 'Could not end the tmux session.';
    } finally {
      ending = false;
      end.disabled = !token;
    }
  });
  window.addEventListener('beforeunload', () => {
    observer.disconnect();
    unsubscribe();
    dispose();
  });

  return {
    render(state) {
      const target = state.sessions.list.find(item => item.key === state.sessions.selectedKey);
      const next = state.windowVisible && state.sessions.targetToken;
      sessionTitle.textContent = target?.name ?? 'tmux';
      end.disabled = !next || ending;
      if (!next) {
        if (token) dispose();
        showStatus(state.sessions.status === 'loading' ? 'Checking for tmux sessions.' : 'Select a tmux session to open its terminal.');
      }
      if (next === token) return;
      token = next;
      error.textContent = '';
      if (token) void connect();
    },
  };
}
