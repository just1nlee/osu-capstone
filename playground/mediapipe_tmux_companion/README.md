# MediaPipe tmux Companion

The companion uses your webcam to trigger commands in a local tmux session. The left side shows an interactive terminal. The right side has **Gesture mappings**, **Function Manager**, and **MediaPipe** tabs. You can work in the companion or attach your usual terminal to the same workspace. Closing the companion window detaches its terminal and keeps the app in the macOS menu bar.

[Architecture and development](#architecture-and-development) · [Topic guides](#documentation)

## Start

Install tmux and Node.js 22.12 or newer with npm. The launcher checks that you're on macOS and that these tools are available on `PATH`. Set up `test-model/models/gesture_recognizer.task` once per checkout to enable camera recognition. The companion and Python baseline read that same file. You can open the app for settings and tmux discovery while the model file is absent. [Model download and checksum](docs/MEDIAPIPE_RECOGNITION.md#shared-model-and-setup)

Run these commands from the repository root on macOS.

~~~sh
brew install tmux
cd playground/mediapipe_tmux_companion
./start-companion.sh
~~~

On first launch, the script runs `npm ci --include=dev` to install Electron and the other locked dependencies. It reuses a complete install on later launches. It installs again if the receipt is missing, a required package is missing, or the dependency files, Node.js version, or architecture change. Installation must succeed before the launcher opens or creates a tmux session.

[The launcher](start-companion.sh) creates or reuses the `work` session on the named socket `gesture-demo`. Give it a session name to use a different session on that socket, for example `./start-companion.sh review` or `./start-companion.sh 'Demo workspace'`. The launcher passes the exact session ID to Electron and attaches your terminal to that same session. The camera starts off on a fresh launch.

A repeat launch opens the existing companion on the requested session, including when it was connected to another server. The embedded terminal and your terminal emulator are two clients of one tmux session, so both see the same shells and layout. The tabs under **Gesture mappings** switch the app's embedded terminal and gesture target. An outside terminal stays on its own attachment. Startup output goes to `${TMPDIR:-/tmp}/tmux-companion.log`.

Click **New session** beside **Refresh sessions** to start a workspace on the companion's current tmux server. Enter a name, then choose **Create session**. If the name is taken, the dialog asks for a different one. The app selects the newly created session and opens it in the embedded terminal.

Use **End session** in the embedded terminal header to end the selected session after confirmation. This detaches its clients and stops programs in panes that belong only to that session. To leave your work running, detach with your usual tmux key binding, close the companion window, or quit the companion. If the embedded client detaches while the session still exists, use **Attach terminal** to reconnect.

### Start tmux and the companion separately

Run `npm ci` once, then `npm start` from the companion directory to open the companion on its own. It uses the default tmux socket unless you set it explicitly.

Start tmux from your normal terminal with **tmux new-session -s work** or attach to an existing session. If the companion is already open, click **Refresh sessions**. If the first nonempty session list contains one entry, the app selects it automatically. With multiple entries, choose a session tab. Detached sessions also appear. The app keeps a valid selection across renames and new sessions. If the selection is lost, choose a session explicitly to resume gesture actions.

To use a named server, point the terminal and companion at the same socket. Run the tmux and npm commands in separate terminals, with the npm command run from the companion directory. An explicit socket path uses `tmux -S` and `TMUX_COMPANION_SOCKET_PATH`. [Socket selection](docs/TMUX_INTEGRATION.md#discovery-and-selection)

~~~sh
tmux -L gesture-demo new-session -s work
~~~

~~~sh
TMUX_COMPANION_SOCKET_NAME=gesture-demo npm start
~~~

## Set up a gesture

1. Open **Gesture mappings** and select a session tab. Clear **Enable gestures for this session** to pause that session while keeping its saved mappings.
2. Pick a named function such as **Next Pane** for a pose. New rows start at **No action**. Uncheck a row's **Enabled** box to keep its assignment without triggering it.
3. Click **Check** to preview the live target. Click **Save mappings**, turn on the camera, and release the pose between actions.

Use **Function Manager** to see what each built-in function runs. Enter a name and a command such as `tmux select-layout tiled` to add a reusable function. Enter any flags or arguments there. The gesture menu shows the function name. [Built-in reference](docs/GESTURE_MAPPINGS.md#built-in-functions) · [Custom command syntax and examples](docs/GESTURE_MAPPINGS.md#custom-functions)

All functions trigger when a mapped gesture stabilizes. Only the selected session receives gestures, and switching to a disabled tab stops capture. Closing protects the last pane or window. [Target requirements](docs/GESTURE_MAPPINGS.md#target-requirements)

The **MediaPipe** tab shows the local preview, gesture, confidence, handedness and landmarks in the full result, inference timing, and the last action. Freeze output holds the displayed result. The log and inference continue when the tab is hidden. Camera capture stops when you turn it off, quit, lock the screen, or put the Mac to sleep. Turn it on again after unlocking or waking. **Turn camera on** requests access from Electron after the shared model is found. If macOS blocks access, check **System Settings → Privacy & Security → Camera**.

## Architecture and development

The companion runs from source on macOS with Electron 45.1.0 and MediaPipe Tasks Vision 0.10.35. tmux owns sessions, panes, and their processes. Electron uses node-pty to attach one interactive tmux client and xterm.js to render it. Gesture dispatch and session discovery use one-shot `execFile` calls. `npm ci` installs the Node-API binding and makes the macOS node-pty helper executable.

### Entry points and ownership

| Path | Responsibility |
| --- | --- |
| [electron/main.cjs](electron/main.cjs) | Starts the single-instance app, creates the window and tray, publishes state, and runs the IPC handlers. |
| [electron/preload.cjs](electron/preload.cjs) and [electron/protocol.cjs](electron/protocol.cjs) | Expose a fixed IPC bridge and serve allowlisted local assets, including the shared model. Main permits video capture only for the trusted app frame while camera capture is enabled. |
| [electron/session-selection.cjs](electron/session-selection.cjs) and [electron/tmux.cjs](electron/tmux.cjs) | Reconcile session discovery and selection. Resolve the executable, query tmux, collect live targets, and run argv through `execFile`. |
| [electron/terminal.cjs](electron/terminal.cjs) and [renderer/terminal.js](renderer/terminal.js) | Start and stop the embedded tmux client, forward keyboard input and resize events over IPC, and render its output with xterm.js. |
| [electron/settings.cjs](electron/settings.cjs) and [electron/dispatch.cjs](electron/dispatch.cjs) | Save mappings to disk and track their revision in memory. Validate incoming gestures against that revision, camera state, and selected session, then prepare and run the action. |
| [renderer/index.html](renderer/index.html), [renderer/main.js](renderer/main.js), and [renderer/style.css](renderer/style.css) | Mount and style the two panels, render the published state, and connect local gesture detection to IPC. |
| [renderer/gestures.js](renderer/gestures.js), [renderer/gesture-gate.js](renderer/gesture-gate.js), [renderer/debug.js](renderer/debug.js), and [renderer/settings.js](renderer/settings.js) | Own the camera stream, inference, gesture stabilization, in-memory diagnostics, slider values, and unsaved mapping edits. |
| [shared/config.js](shared/config.js) and [shared/functions.js](shared/functions.js) | Define gesture labels and the allowed functions, including custom command parsing and target preparation. |

Main publishes the selected session's saved profile and the function registry. The renderer sends a stabilized pose label with the current revision, session token, and capture generation. Main looks up its saved function and resolves the live tmux target. For example, **Next Pane** may resolve to `['select-pane', '-t', '$3:@2.%7']`. The tmux adapter invokes the action through `execFile` on the configured socket. [Recognition pipeline](docs/MEDIAPIPE_RECOGNITION.md#from-video-to-a-gesture) · [Command dispatch](docs/TMUX_INTEGRATION.md#command-dispatch)

### IPC contract

The preload exposes `window.gestureCompanion`. Invoke channels use the `companion:` prefix and return `{ ok: true, ... }` on success or `{ ok: false, code, message }` on failure. Main checks the sender and frame before handling an invocation.

| Method | Input | Success payload beyond `ok` |
| --- | --- | --- |
| `getState()` | None | Full snapshot |
| `refreshSessions()` | None | Full snapshot. Discovery errors appear in `sessions.status` and `sessions.message`. |
| `createSession(name)` | Session name | Full snapshot with the new session selected. Returns `duplicate_session` if the name is already in use. |
| `selectSession(key)` | Opaque session key from the current list | Full snapshot |
| `openTerminal(request)` | `{ targetToken, id, cols, rows }` | Opens the embedded client for the visible session. |
| `terminalInput(request)` | `{ id, data, binary? }` | Forwards text or a binary mouse report to that attachment. |
| `resizeTerminal(request)` | `{ id, cols, rows }` | Resizes that attachment. |
| `endSession(request)` | `{ targetToken }` | Full snapshot on close, or `{ cancelled: true }` when declined. |
| `saveMappings(request)` | `{ targetToken, revision, gestures }` | Full snapshot |
| `setSessionEnabled(request)` | `{ targetToken, enabled }` | Full snapshot |
| `saveFunction(value)` | `{ id?, label, command }`. Omit `id` to add a function. | Full snapshot |
| `deleteFunction(id)` | Custom function ID | Full snapshot. Clears that function's mappings. |
| `checkMapping(request)` | `{ actionId, targetToken }` | `target` and resolved `argv`. Read-only. |
| `setCameraEnabled(enabled)` | Boolean | `camera` state |
| `reportCameraStatus(status)` | `{ captureGeneration, phase }`. Accepted phases are `starting`, `loading`, `on`, and `error`. | No additional fields |
| `dispatchGesture(request)` | `gesture` label, `revision`, `targetToken`, and `captureGeneration` | `command`, the function label, after execution. |

Subscribe with `onStateChanged(listener)` before the initial state read. It listens for `companion:stateChanged` and returns an unsubscribe function. Each full snapshot includes `profile`, `functions`, `revision`, optional `notice`, `sessions`, `camera`, `sequence`, and `windowVisible`. The renderer ignores older sequences. `profile` is null when no session is selected.

`onTerminalEvent(listener)` subscribes to output and exit notifications for the embedded client. The renderer accepts only events that match its current attachment ID. The main process stops forwarding output once the owning window is destroyed.

`sessions` contains `status`, a list of `{ key, name, attachedClients }`, `selectedKey`, `targetToken`, and an optional `message`. `camera` contains `enabled`, `captureGeneration`, and `phase` (including `off`). The fresh tokens let main reject work from a previous session, save, or capture run.

### Lifecycle

| Event | Camera | Gesture dispatch |
| --- | --- | --- |
| Launch | Starts off. | Awaits camera activation and a valid selection. |
| Hide or minimize the companion, or switch foreground apps | Leaves capture as configured. | Continues when the camera and target are eligible. |
| Close the terminal while the same tmux session survives | Leaves capture as configured. | Keeps the session selected while it exists. |
| Switch to a disabled tab or disable the selected session | Stops capture. | Pauses dispatch. Enabling a session leaves the camera off until you turn it on. |
| tmux session ends or server becomes unavailable | Leaves capture as configured. | Clears the lost selection. Diagnostics can continue, and dispatch awaits another selection. |
| Turn the camera off, lock the screen, suspend, switch macOS users, or reload or lose the renderer | Stops capture. | Pauses dispatch. Turn the camera on explicitly to resume. |
| Quit the companion | Releases capture. | Ends companion dispatch. tmux sessions can keep running. |

Turning off the camera or changing the selected session invalidates pending dispatch. Commands tmux has already accepted may still complete. [Deferred lifecycle choices](DECISIONS.md#deferred-lifecycle-options)

### Changing or debugging a command

Start in [shared/functions.js](shared/functions.js). `builtInFunctions` declares the named choices and their tmux command templates. `validateCustomFunction` validates user-entered commands, and `prepareFunction` resolves live targets. Add cases to [tests/functions.test.mjs](tests/functions.test.mjs) and test actual tmux behavior in [tests/tmux.integration.test.cjs](tests/tmux.integration.test.cjs). The row's **Check** button previews a target.

To reset one assignment, select **No action** and save. For a full backup or reset, quit the app and move `gesture-mappings.v2.json` out of Electron's `userData` directory. An older `gesture-mappings.v1.json` may still supply disabled suggestions. [Storage and migration](docs/GESTURE_MAPPINGS.md#persistence)

## Verify

Run these from the companion directory after `npm ci`. The [repository CI workflow](../../.github/workflows/ci.yml) runs the first three suites on macOS with Node.js 22 and tmux. No webcam or shared model file is required for those checks.

~~~sh
npm test
npm run test:tmux
npm run test:app:ci
npm run test:app
~~~

- **npm test** covers selection, persistence, command preparation, gesture stabilization, cooldown and release, and shared model routing.
- **npm run test:tmux** uses disposable tmux servers to check discovery, target resolution, pane moves, session identity, and exact launcher session reuse. The launcher test simulates npm installation to check prerequisites, retry after failure, and reuse of current dependencies.
- **npm run test:app:ci** launches Electron with the embedded PTY stubbed out. A synthetic recognizer feeds gesture results through the renderer, IPC, and dispatcher into real tmux sessions. The test checks relaunch, session creation and confirmation, MediaPipe tab navigation, per-session mappings, background dispatch, and tmux survival on quit. Run it locally on a graphical macOS desktop with tmux.
- **npm run test:app** runs the same smoke test with the shared model and generated video. The PTY remains stubbed. It needs the shared model file, a graphical macOS desktop, and tmux. The test injects a synthetic pose label to check dispatch. A physical-camera and real-pose check is a separate manual step.
- Set `TMUX_TEST_BINARY` to the absolute path of a tmux executable to run against that version. Without it, the integration suite resolves tmux through its normal binary lookup, and the app smoke test uses tmux on `PATH`.

Before a demo, run `./start-companion.sh checkpoint-demo` with a disposable session name. Type in the embedded terminal and confirm the same output appears in your usual terminal. Resize the companion window and confirm the embedded terminal reflows. With two panes open, map **Thumb up** to **Next Pane**. Confirm that holding the pose fires once, that release allows it to fire again, and that hiding the companion still permits dispatch. Test screen lock and sleep with capture enabled, then confirm the camera stays off until you re-enable it. End the disposable session and check that both clients detach and gestures await a fresh selection.

## Documentation

- [tmux integration](docs/TMUX_INTEGRATION.md)
- [MediaPipe model setup, inference, and tuning](docs/MEDIAPIPE_RECOGNITION.md)
- [Gesture mappings, custom functions, and target requirements](docs/GESTURE_MAPPINGS.md)
- [Development decisions](DECISIONS.md)
- [Implementation plan and verification history](IMPLEMENTATION_PLAN.md)
