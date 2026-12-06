const { spawn } = require('node-pty');

function validSize(cols, rows) {
  return [cols, rows].every(value => Number.isInteger(value) && value > 0 && value <= 1000);
}

function createTerminal(send) {
  let active;
  const pending = new Set();

  function stop() {
    if (!active) return;
    const { child } = active;
    active = undefined;
    child.kill();
  }

  function start({ binary, args, env }, { token, id, cols, rows }) {
    stop();
    const child = spawn(binary, args, { name: 'xterm-256color', env, cols, rows });
    const attachment = { child, token, id };
    let resolveExit;
    const exited = new Promise(resolve => { resolveExit = resolve; });
    pending.add(exited);
    active = attachment;
    child.onData(data => {
      if (active === attachment) send({ id, data });
    });
    child.onExit(({ exitCode }) => {
      pending.delete(exited);
      resolveExit();
      if (active !== attachment) return;
      active = undefined;
      send({ id, exitCode });
    });
  }

  return {
    start,
    stop,
    drain() {
      stop();
      return pending.size ? Promise.all(pending) : undefined;
    },
    reconcile(token, visible) {
      if (active && (!visible || active.token !== token)) stop();
    },
    input({ id, data, binary }) {
      if (active?.id === id) active.child.write(binary ? Buffer.from(data, 'latin1') : data);
    },
    resize({ id, cols, rows }) {
      if (active?.id === id) active.child.resize(cols, rows);
    },
  };
}

module.exports = { createTerminal, validSize };
