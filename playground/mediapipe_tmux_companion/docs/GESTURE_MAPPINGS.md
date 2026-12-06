# Gesture mappings and functions

Each live tmux session has a tab under **Gesture mappings**. Only the selected tab receives gestures. The **Enable gestures for this session** checkbox stops recognition for that session while keeping its assignments. Switching to a disabled session turns the camera off. Switching back leaves it off until you turn it on.

## Map a gesture

1. Choose a session tab. Use **Refresh sessions** if it has just started.
2. Pick a function next to the pose you want. **No action** clears the assignment. Uncheck the row's **Enabled** box to keep an assignment while pausing the gesture.
3. Use **Check** to preview the target and prerequisites without running the function.
4. Click **Save mappings** and turn the camera on. Release the pose before triggering it again.

The first assignment to an empty row enables it. Multiple poses can use the same function. The recognition log shows the function label or the reason it could not run.

Use each tab's **Save mappings** button to apply that session's edits. Unsaved changes stay in the open companion when you switch tabs and are discarded on reload or quit. You can edit mappings or use **Check** while gestures are disabled for the session.

## Function Manager

The **Function Manager** shows the fixed built-ins and their tmux command templates. Gesture mappings store a function ID. Custom functions can be renamed without reassigning their gestures.

### Built-in functions

| Function | tmux command template |
| --- | --- |
| Split Right | `split-window -h -t {pane}` |
| Split Below | `split-window -v -t {pane}` |
| Focus Up | `select-pane -U -t {pane}` |
| Focus Down | `select-pane -D -t {pane}` |
| Focus Left | `select-pane -L -t {pane}` |
| Focus Right | `select-pane -R -t {pane}` |
| Next Pane | `select-pane -t {nextPane}` |
| Cycle Layout | `next-layout -t {window}` |
| Toggle Pane Zoom | `resize-pane -Z -t {pane}` |
| Close Pane | `kill-pane -t {pane}` |
| New Window | `new-window -t {session}` |
| Next Window | `next-window -t {session}` |
| Previous Window | `previous-window -t {session}` |
| Close Window | `kill-window -t {window}` |
| Break Pane into New Window | `break-pane -s {pane} -t {session}` |
| Move Pane to Next Window | `join-pane -s {pane} -t {nextWindowPane}` |

Main resolves directional focus to the neighbor's pane ID before dispatch. **Break Pane into New Window** and **Move Pane to Next Window** preserve the existing shell and pane ID.

### Custom functions

To add a function, enter its name and a single supported tmux command. You can include the `tmux` prefix, quotes, and command flags. The function appears in every session's mapping dropdown. Editing it updates all assignments that reference it. Removing it clears those assignments across saved sessions.

| Name | Command example |
| --- | --- |
| Tile panes | `tmux select-layout tiled` |
| Rotate panes | `rotate-window -D` |
| Make pane wider | `resize-pane -R 5` |
| Rename window | `rename-window "Build logs"` |
| Swap with next pane | `swap-pane -d -s {pane} -t {nextPane}` |

Main tokenizes a command before saving it. Supported commands and flags are defined in [the function registry](../shared/functions.js). These cover pane, window, and layout operations. An omitted target gets the command's default placeholder from the registry. Explicit placeholders resolve against the selected session.

| Placeholder | Resolves to |
| --- | --- |
| `{pane}` | Active pane in the selected session's active window |
| `{window}` | Active window in the selected session |
| `{session}` | Selected session, including the trailing colon used to specify an available window slot |
| `{nextPane}` | Next pane by index in the active window, wrapping at the end |
| `{nextWindowPane}` | Active pane in the next window by index in the selected session, wrapping at the end |

The manager accepts one command at a time. It rejects command chains, shell commands, socket overrides, and literal target IDs or names.

## Target requirements

Every function uses the same gesture stabilization, cooldown, and release settings. Switching session tabs, turning off capture, or saving a new mapping invalidates an action that is still resolving its target.

Direct closes protect the only pane in a window and the only window in a session. Breaking or moving a pane also protects the only source pane. **Move Pane to Next Window** needs a second window. Pane or window operations that would modify a shared window are blocked. Creating a window in a grouped session is blocked because tmux would create it in the other sessions too. Restore a zoomed pane before moving focus by direction.

## Persistence

Electron saves `gesture-mappings.v2.json` in its `userData` directory. The file contains `version: 2`, `customFunctions`, and `profiles` keyed by live tmux session identity. Each profile stores an `enabled` checkbox and one `{ enabled, actionId }` row per pose. A profile follows the same tmux session across renames and companion restarts. A recreated tmux session has a fresh profile.

The older `gesture-mappings.v1.json` is retained. Where an old guided mapping has a built-in equivalent, it appears as a disabled suggestion for a profile that has never been saved. Each session's choices take precedence once saved.

[Settings storage](../electron/settings.cjs) serializes saves and atomically replaces the file. Each successful save advances an in-memory revision. The renderer sends only the gesture label and current revision, target token, and capture generation when dispatching. Main uses those values to validate the active profile before running its saved function. [tmux command dispatch](TMUX_INTEGRATION.md#command-dispatch)
