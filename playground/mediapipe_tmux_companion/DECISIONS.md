# Companion development decisions

These decisions apply to the standalone tmux experiment. The capstone’s team-approved architecture is recorded separately in [ADR-0001](../../docs/adr/0001-hybrid-multiplexer-architecture.md), and its production recognition-toggle question is recorded in [ADR-0002](../../docs/adr/0002-recognition-toggle-owner.md).

| Decision | Why it was made | What it means in practice |
| --- | --- | --- |
| Use a tmux-only Electron companion | The experiment tests adding gestures to a terminal workflow the user already has. | tmux owns its server, sessions, pane processes, and keyboard bindings. The companion owns capture, settings, and dispatch. |
| Attach an interactive client with node-pty and xterm.js | A second tmux client lets users debug gestures in the app and continue in their usual terminal on the same workspace. | Both terminals can attach to one session. The companion detaches its embedded client when hidden or closed. |
| Use direct `execFile` calls with argv | One-shot commands cover discovery and gesture actions independently of the terminal connection. | The companion can dispatch gestures while its window is hidden. |
| Discover a single configured local socket | A stable server identity is necessary to route a gesture safely. | Select one initial session automatically, present a tab for each live session, and allow refresh after late startup. Keep existing selections across renames and clear them on loss. |
| Put diagnostics, gesture mappings, and Function Manager in tabs beside the terminal | Users can watch the terminal while checking recognition or editing mappings. | MediaPipe inference can continue across tabs. New gesture rows start unassigned, and a row can retain an assignment while disabled. |
| Expose named functions with scoped tmux arguments | A small action menu makes the prototype easier to configure and demo. | The manager lists built-ins and accepts custom single-command definitions. Main resolves argument placeholders and limits operations to workspace navigation and layout. |
| Store a profile per live session identity | Switching sessions should select that session's bindings without retargeting a gesture already underway. | Save each profile and the shared custom-function registry atomically. Revisions, session tokens, and capture generations invalidate stale dispatch. |
| Trigger all functions through the same gesture gate | One interaction applies to every assignment. | Close, move, and custom functions dispatch when the pose stabilizes. Live target checks protect last targets and shared windows. |
| Keep MediaPipe in a local Electron renderer | This prototype needs preview, diagnostics, and on-device recognition in the same app. | One camera stream feeds the local model. Only accepted gesture labels and state tokens go through the action IPC. Frames, landmarks, and diagnostic logs remain in renderer memory. |
| Use frame stabilization for this experiment | Compatibility with the original MediaPipe example simplifies reuse and comparison. | FPS, post-classification confidence, consecutive frames, and cooldown are adjustable. Product requirement FR-4 specifies stability measured by elapsed time. |
| Use the shared `test-model` artifact | The Python baseline and companion should use the same checkpoint and setup location. | Read `test-model/models/gesture_recognizer.task` from the checkout at runtime. The model is ignored by Git, and the companion carries no duplicate or fallback. The two runtimes can use different mode and hand-count settings. |
| Keep the app available in the menu bar | Recognition is useful while the user works in their terminal. | Close hides the UI. Lock, sleep, and user switch stop capture. Startup and return after those events require explicit camera enablement. |

## Deferred lifecycle options

The current spike allows targeting a detached session while that session still exists. Pausing on last detach, following a specific client, following the foreground terminal, and monitoring display sleep independently of system sleep remain possible follow-ups. The [shell launcher](README.md#start) starts both processes on the same socket. The companion and tmux each keep their own process lifecycle.

See [tmux integration](docs/TMUX_INTEGRATION.md), [MediaPipe recognition](docs/MEDIAPIPE_RECOGNITION.md), and [gesture mappings](docs/GESTURE_MAPPINGS.md) for current behavior.
