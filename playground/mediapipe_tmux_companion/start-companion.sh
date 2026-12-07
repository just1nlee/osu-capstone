#!/bin/sh
set -e

CDPATH= cd "$(dirname "$0")"

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

# Use a dedicated named tmux socket for the demo.
socket=gesture-demo
# Use an exact session name on the demo socket, defaulting to work.
session=${1-work}
if [ "$#" -gt 1 ] || [ -z "$session" ]; then
  printf 'Usage: %s [session-name]\n' "$0" >&2
  exit 2
fi
case "$session" in
  *.*|*:*|*[[:cntrl:]]*)
    printf 'Session names cannot contain periods, colons, or control characters.\n' >&2
    exit 2
    ;;
esac

[ "$(uname -s)" = Darwin ] || fail "The tmux companion launcher requires macOS."
command -v tmux >/dev/null 2>&1 || fail "tmux is missing from PATH. Install it with brew install tmux."
command -v node >/dev/null 2>&1 || fail "Node.js is missing from PATH. Install Node.js 22.12 or newer."
command -v npm >/dev/null 2>&1 || fail "npm is missing from PATH. Install npm with Node.js 22.12 or newer."
node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  process.exitCode = major > 22 || (major === 22 && minor >= 12) ? 0 : 1;
' || fail "The companion requires Node.js 22.12 or newer."

install_lock=.companion-install-lock
install_dependencies() (
  mkdir "$install_lock" 2>/dev/null ||
    fail "Could not lock dependency setup. If no setup is running, remove $PWD/$install_lock and try again."
  trap 'rmdir "$install_lock"' EXIT
  trap 'exit 1' HUP INT TERM

  if ! node scripts/dependency-install.cjs; then
    printf 'Installing companion dependencies with npm ci…\n'
    npm ci --include=dev
    node scripts/dependency-install.cjs ||
      fail "Companion dependencies are incomplete. Check that npm lifecycle scripts are enabled and try again."
  fi
)

if [ -d "$install_lock" ] || ! node scripts/dependency-install.cjs; then
  install_dependencies
fi

# Check for an exact session name on this socket. Suppress errors during the check.
session_target="=$session"
case "$session_target" in *';') session_target=${session_target%;}'\;' ;; esac
if ! tmux -L "$socket" has-session -t "$session_target" 2>/dev/null; then
  # Create the missing session in detached mode so setup can continue.
  # Escape tmux format markers so the supplied name is used literally.
  session_format=$(printf '%s' "$session" | sed 's/#/##/g')
  case "$session_format" in *';') session_format=${session_format%;}'\;' ;; esac
  tmux -L "$socket" new-session -d -s "$session_format" || tmux -L "$socket" has-session -t "$session_target"
fi
session_id=$(tmux -L "$socket" display-message -p -t "=$session:" '#{session_id}')

# Clear any inherited socket path so the companion can use the socket name.
unset TMUX_COMPANION_SOCKET_PATH
# Start the companion on the same socket with nohup so it ignores hangups.
# The command continues on the next line. It reads from /dev/null, writes both
# output streams to tmux-companion.log under TMPDIR (or /tmp), and runs in the background.
TMUX_COMPANION_SOCKET_NAME="$socket" TMUX_COMPANION_SESSION_ID="$session_id" nohup npm start \
  </dev/null >"${TMPDIR:-/tmp}/tmux-companion.log" 2>&1 &

# Replace this shell with tmux and attach the terminal to the exact session.
exec tmux -L "$socket" attach-session -t "$session_id"
