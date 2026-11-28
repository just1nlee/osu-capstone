# tmux integration

The terminal emulator owns the interactive tmux client. tmux owns the server, windows, panes, shells, and keyboard bindings. The companion sends one-shot requests to the installed tmux CLI.

~~~text
Terminal emulator ↔ interactive tmux client ↔ local tmux server
                                                   ↑
Webcam → renderer → gesture gate → Electron IPC → main → execFile(tmux, argv)
~~~

## Discovery and selection

[Main](../electron/main.cjs) owns discovery, selection, the selected session profile and function registry, camera eligibility, and IPC. The [tmux adapter](../electron/tmux.cjs) tries `tmux` on `PATH`, `/opt/homebrew/bin/tmux`, and `/usr/local/bin/tmux`. It uses the default socket unless one of the following launch variables is set. Set only one and point your terminal at the same server.

| Variable | Example | tmux option |
| --- | --- | --- |
| `TMUX_COMPANION_SOCKET_NAME` | `gesture-demo` | `-L gesture-demo` |
| `TMUX_COMPANION_SOCKET_PATH` | `/tmp/example-tmux.sock` | `-S /tmp/example-tmux.sock` |

The adapter clears inherited `TMUX` and `TMUX_PANE` and preserves `TMUX_TMPDIR`. It uses `-N` to prevent discovery and dispatch from starting a server, and `-u` to preserve UTF-8 labels and delimiters. [tmux manual](https://man.openbsd.org/tmux)

`list-sessions -F` returns session ID, server PID, server start time, session creation time, attached-client count, and display name. The socket and server fields identify a server instance. Session ID and creation time identify a session within it. [Selection state](../electron/session-selection.cjs)

| Discovery result | Companion behavior |
| --- | --- |
| No session at startup | Shows an empty state. **Refresh sessions** supports starting tmux later. |
| One session in the first nonempty list | Selects it automatically. |
| Multiple sessions in the first nonempty list | Waits for an explicit tab selection, even if only one remains before you choose. |
| A valid selection is renamed or another session appears | Retains the existing selection. |
| An existing selection is lost because its session disappears, discovery fails, or the server restarts | Clears the target and requires a new explicit choice. |

The companion refreshes the selected session every three seconds. Attached and detached sessions both appear as tabs. Closing the terminal can leave a detached session alive, so ordinary gesture commands remain eligible. Ending the session makes its identity invalid. Quitting the companion leaves tmux running.

## Command dispatch

1. Find the saved function for the gesture in the selected session's enabled profile.
2. Verify the session identity and read its live windows and panes with scoped `list-windows` and `list-panes`. Capture window sharing and pane edges for the action checks.
3. Build argv in the [function registry](../shared/functions.js), resolving targets such as `$0:@1.%2`. The row's **Check** button runs the same preparation without executing it.
4. [Dispatch](../electron/dispatch.cjs) rechecks the settings revision, selected session token, and camera generation after asynchronous lookups.
5. Invoke `execFile(binary, argv)` on the configured socket. A tmux-side `if-shell -F` condition checks live identity and target prerequisites, then tmux parses a quoted internal command. The format evaluation runs inside tmux. Each call has a 750 ms timeout and a 64 KiB output limit. A timeout leaves the outcome uncertain and triggers no automatic retry.

[Preload](../electron/preload.cjs) exposes fixed methods under `window.gestureCompanion`. The renderer sends a gesture label and current state tokens. Camera frames and model results stay in the renderer. The Settings panel and Function Manager send only saved profile or function data to main.

Pane and window changes are confined to the active session. Actions that would mutate a linked window or create a window in a grouped session are blocked. The session tab controls both the active mapping profile and the command target. Switching tabs invalidates dispatch that is still resolving its target and requires a fresh pose. Commands already accepted by tmux may complete.

## Troubleshooting

- For a missing session, run `tmux list-sessions` or use the same socket argument as the companion. Refresh after starting tmux.
- For missing prerequisites, use the row’s **Check** button. Pane moves need a second source pane and a different window for **Move Pane to Next Window**.
- For a rejected gesture, inspect **Last action** and the recognition log for the target or tmux error. [Gesture mappings](GESTURE_MAPPINGS.md)
