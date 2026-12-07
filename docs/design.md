# Design

Project 60: Vision-Based Gesture Control for Terminal Multiplexers. Requirements: [`docs/requirements.md`](requirements.md). Risks: [`docs/risks.md`](risks.md).

## Overview

A terminal multiplexer written in C runs inside the terminal emulator the user already has, the way tmux does. A separate, headless recognizer process watches the built-in webcam, turns a deliberate hand pose into one pane command, and sends it to the multiplexer over a local socket. The keyboard keeps doing all the typing, and every gesture command also has a key binding (FR-10). An optional Electron companion app adds a system-wide hotkey and a debug view (FR-14). It is planned for winter and is not part of the walking skeleton.

The architecture is the hybrid option in [RFC-001](rfcs/2026-11-22-rfc-final-justin.md), which the team chose ([ADR-0001](adr/0001-hybrid-multiplexer-architecture.md)). The reasons, and the options it rejected (an Electron-only GUI, a native multiplexer with no companion app, and deferring the decision), are in that RFC.

## What exists today

Two early pieces of the multiplexer exist under `terminal-emulator/`. `main.c` runs one shell in a PTY, and `bus/` implements the intent protocol below and prints each command it receives (`bin/command-bus`). The checkpoint scaffold in `playground/mediapipe-example` is an Electron color picker that demonstrates MediaPipe gesture recognition. The team plans to record the scaffold's finding in an ADR and then remove it.

The [tmux gesture companion](../playground/mediapipe_tmux_companion/README.md) is a separate prototype. Its Electron renderer runs the stock MediaPipe recognizer. The main process dispatches mapped actions to tmux and opens an embedded client on the selected session. [Companion CI](../.github/workflows/ci.yml) exercises the command path with real tmux and synthetic gesture results on macOS. The separate [tiling UI prototype](../companion-app/README.md) has placeholder gesture and multiplexer actions.

## Architecture

### C4 level 1: system context

```mermaid
flowchart LR
    user([Developer at a laptop])
    cam[Built-in webcam]
    host["Host terminal emulator<br/>Terminal.app, iTerm2, Ghostty"]
    shell[Shells and programs<br/>in each pane]
    sys[["Gesture-controlled multiplexer"]]

    user -->|"hand poses"| cam
    cam -->|"frames"| sys
    user -->|"keystrokes"| host
    host -->|"keystrokes"| sys
    sys -->|"composited screen"| host
    sys <-->|"PTY I/O"| shell
```

The system has no network dependency and no account. Everything runs on the user's machine (NFR-5).

### C4 level 2: containers

```mermaid
flowchart LR
    cam[Webcam]
    subgraph machine["User's macOS machine"]
        rec["Recognizer<br/>headless process<br/>MediaPipe hand tracking + gesture state machine"]
        mux["Multiplexer<br/>C, runs in the host terminal<br/>PTYs, terminal core, layout, compositor"]
        app["Companion app (winter, optional)<br/>Electron<br/>global hotkey + debug view"]
        cfg[("Config file<br/>key bindings, gesture map")]
    end
    host[Host terminal]

    cam -->|"frames, in memory only"| rec
    rec -->|"intents (JSON lines), Unix socket"| mux
    mux -->|"replies"| rec
    host <-->|"keystrokes / screen"| mux
    cfg --> mux
    cfg --> rec
    app -.->|"starts / stops"| rec
    app -.->|"hosts as one terminal option"| mux
```

| Container | Responsibility | Owner |
| --- | --- | --- |
| Recognizer | Reads webcam frames, tracks the hand, and runs the gesture state machine. Emits at most one intent per deliberate gesture (FR-1 to FR-4, FR-8 thresholds). It never writes or sends a frame. | Farzaan Wadiwalla |
| Multiplexer | Spawns a PTY per pane and keeps each pane's screen state. Owns the layout and focus. Composites the panes into the host terminal, routes keystrokes, and executes intents from the socket or from key bindings (FR-5 to FR-13). | Justin Lee |
| Companion app | Optional. Registers a system-wide hotkey that starts the recognizer and opens a debug view (FR-14). The multiplexer never depends on it. | Not assigned (winter) |

**Dependencies between containers.** The multiplexer depends on nothing else: with no recognizer running it is an ordinary keyboard-driven multiplexer (FR-10). The recognizer is useful only while a multiplexer is listening. The companion app depends on both.

### Inside the multiplexer

One process with five modules. Each can be tested without a real terminal (NFR-7).

- **PTY manager:** forks a login shell per pane and reads and writes its PTY.
- **Terminal core:** interprets each pane's output into a grid of cells. Each pane keeps its own grid, even in the skeleton, because the compositor draws two panes side by side and cannot pass a pane's output straight through. For the walking skeleton the core handles only what the default macOS zsh prompt and line editing emit (R-5):

  - C0 controls: CR, LF, BS, HT, and BEL (ignored).
  - Cursor movement: CUP (`ESC [ row ; col H`), CUU, CUD, CUF, and CUB.
  - Erase: ED (`ESC [ J`) and EL (`ESC [ K`).
  - SGR (`ESC [ … m`): reset, bold, and the 16 basic colors. Other attributes are parsed and ignored.
  - Any other escape sequence is consumed and ignored, so it never prints as text.

  Full-screen programs such as `vim` and `btop` (FR-11) need more than this, so full VT parsing is a deferred decision, below.
- **Layout tree:** a binary tree of splits whose leaves are panes. It also holds the focused pane and the active preset layout. Every intent is applied as one operation on this tree.
- **Compositor:** draws the pane grids, borders, and status line into the host terminal, and redraws on output, resize, or a layout change.
- **Input router:** sends keystrokes to the focused pane, except the prefix key and its bindings. It holds the input mode (INSERT or NAVIGATE, plus short pending states such as SPAWN), as specified in [`commands.md`](commands.md). The mode never crosses the intent socket, so gesture intents run in every mode. It also reads the intent socket. Key bindings and socket intents go through the same command function, so both paths behave identically.

## Interfaces

### Intent protocol (recognizer to multiplexer)

This is the contract three components build against, so it is the most expensive thing in this document to change (R-4). The 2026-11-10 R-4 trigger fired. The protocol is now described here and in [`commands.md`](commands.md), implemented in the C intent header, and the header and command table have CODEOWNERS entries as of 2026-12-06. The repository documentation does not confirm that GitHub's "Require review from Code Owners" setting is enabled; the documented branch rule requires only one approval. A snapshot test of a canonical schema file is also missing, so R-4 mitigation is incomplete. Team policy calls for both container owners to review protocol changes; CODEOWNERS routes the review to both but does not enforce both-owner approval by itself. The team approved the version 1 command set below, with `swap_pane`, `resize_pane`, and `zoom` added, on 2026-12-01 ([`commands.md`](commands.md)).

- **Transport:** a Unix domain socket at `$TMPDIR/gesturemux-$UID/control.sock`, in a directory with mode `0700`, so only the user running the multiplexer can connect (NFR-6).
- **Socket lifecycle:** on startup the multiplexer tries to connect to an existing `control.sock`. If that succeeds, another multiplexer owns it, so this one exits with an error. If it fails, the file is stale from a crash, so the multiplexer removes it and creates a new one. It removes the socket on a clean exit.
- **Multiple clients:** the multiplexer accepts up to 16 connections at once, for example a recognizer and a keyboard client, so a demo can switch between input modes without reconnecting. Further connections are closed. Commands run one at a time in the order they arrive, whichever client sent them. Each request line is executed and answered before the next line is read, so an `ok` reply means the command has run. There is no queue: nothing waits to run later. A client that disconnects mid-line loses only that partial line.
- **Framing:** one JSON object per line, UTF-8. The multiplexer writes exactly one reply line per request line. A line longer than 4 KiB is discarded up to its newline and gets a `bad_json` reply, so a client that never sends a newline cannot grow the read buffer without bound.
- **Unknown fields are ignored.** A request may carry fields not listed below, and the multiplexer ignores them. This lets an optional field be added within version 1 without a version bump. A missing required field, or a listed field with the wrong type or value, is still `invalid_field`.
- **Request:**

  ```json
  {"v": 1, "cmd": "split_pane", "dir": "right", "src": "gesture"}
  ```

  | Field | Required | Meaning |
  | --- | --- | --- |
  | `v` | yes | Protocol version, an integer. Version 1 is the only one so far. |
  | `cmd` | yes | One of the commands below. |
  | `dir` | for `focus`, `split_pane`, `swap_pane`, and `resize_pane` | `"left"`, `"right"`, `"up"`, or `"down"`. Ignored on other commands. |
  | `src` | no | `"gesture"` or `"keyboard"`. Used only for feedback and the command log. |

  The protocol carries no pose label. Which pose produced a command stays inside the recognizer, so the multiplexer's feedback (FR-12) shows the command, not the gesture. FR-12 asks the multiplexer to show the command, and the companion's recognition log shows the gesture.

  | `cmd` | Effect | Requirement |
  | --- | --- | --- |
  | `focus` | Move focus to the nearest pane in direction `dir`. | FR-5 |
  | `split_pane` | Split the focused pane so the new pane opens on the `dir` side, start a login shell in it, and focus it. | FR-6 |
  | `close_pane` | Close the focused pane and end its process. | FR-8 |
  | `swap_pane` | Swap the focused pane with its nearest neighbor in direction `dir`. Focus follows the moved pane. | FR-17 |
  | `resize_pane` | Move the focused pane's border in direction `dir` by one step. | FR-18 |
  | `zoom` | Toggle the focused pane between full-window and its place in the layout. | FR-16 |

  The key bindings and default gestures for each command are in [`commands.md`](commands.md).

- **Reply:** `{"v": 1, "ok": true}` or `{"v": 1, "ok": false, "error": "<code>"}`, where `<code>` is `bad_json`, `unsupported_version`, `unknown_command`, or `invalid_field`. On any error the layout is unchanged (FR-9).
- **Confidence stays in the recognizer.** The recognizer applies the thresholds before sending, including the higher one for `close_pane`. The multiplexer trusts that any well-formed intent is deliberate.

### Gesture state machine (inside the recognizer)

Continuous per-frame results become single commands here. This follows [RFC-003](rfcs/2026-10-25-rfc-draft-havel.md), which is still Proposed. If the team rejects it, this section changes and the protocol does not.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Candidate: supported pose, confidence ≥ threshold
    Candidate --> Idle: pose changes, or pose absent ≥ release ms
    Candidate --> Fired: same pose held ≥ min stable ms → emit one intent
    Fired --> Fired: same pose held, or absent < release ms (emit nothing)
    Fired --> Idle: pose absent ≥ release ms
```

"Absent" means a frame where the pose is not seen: tracking lost, no hand, or confidence below the threshold. A short dropout during a hold is normal, so a pose counts as released only after it has been absent for the release time. Without that, one lost frame during a held gesture would re-arm the machine and fire a second command, breaking FR-3. In Candidate, a dropout shorter than the release time does not reset the stability timer. A *different* supported pose above the threshold is not a dropout, and it moves Candidate back to Idle at once.

Time is measured from frame timestamps, not frame counts, so the machine behaves the same at 15 fps and 30 fps (FR-4). The threshold, the destructive-command threshold, the stability time, and the release time are config values, not constants. The unit tests include a held pose with a one-frame dropout, which must emit exactly one command.

### Key scenario: focus the pane to the right (the walking skeleton)

```mermaid
sequenceDiagram
    participant U as User
    participant R as Recognizer
    participant M as Multiplexer
    participant H as Host terminal
    U->>R: holds the focus pose
    R->>R: Idle → Candidate → Fired after min stable ms
    R->>M: {"v":1,"cmd":"focus","dir":"right","src":"gesture"}
    M->>M: validate, then move focus in the layout tree
    M-->>R: {"v":1,"ok":true}
    M->>H: redraw borders and status line
    U->>H: types
    H->>M: keystrokes
    M->>M: routed to the newly focused pane
```

### When a part fails

- **Recognizer crashes or the camera disappears:** no intents arrive, and the multiplexer keeps working by keyboard (FR-10).
- **Multiplexer is not running:** the recognizer retries the connection every second and **drops** commands until it connects. It never queues them, so a stale gesture cannot fire minutes later.
- **Malformed intent:** rejected with an error reply, and the layout is unchanged (FR-9).
- **Companion app crashes:** the multiplexer and recognizer keep running (FR-14).

## Data

| Data | Where it lives | Lifetime |
| --- | --- | --- |
| Camera frames | Recognizer memory only | One frame. Never written to disk or sent anywhere (NFR-5, C-4). |
| Hand landmarks, pose label, confidence | Recognizer memory | Transient. If recognition capture is added, persist only sequences of MediaPipe-extracted hand landmarks. |
| Layout tree, focused pane, pane grids | Multiplexer memory | The life of the multiplexer. Nothing is persisted, and detach/reattach is a non-goal. |
| Command log (label, command, timestamp) | A local file written by the multiplexer, off by default | Only when switched on for SM-2 measurement. The multiplexer writes it because it sees both gesture and keyboard commands. Contains no frames and no terminal contents. |
| Key bindings and gesture-to-command map | Config file in the user's config directory | Persistent, edited by the user (FR-15). Format is deferred. |

Terminal contents can include secrets, so they never leave the multiplexer process and are not logged.

Keep saved user recognition data, training datasets, and test datasets outside Git. Within a checkout, store local data under `data/` or `datasets/` and secrets in `.env`. The [root ignore rules](../.gitignore) cover these paths.

## Deployment

**Production target.** The fall walking skeleton is the tmux gesture companion (`playground/mediapipe_tmux_companion`) on macOS, published on the GitHub Releases page of `just1nlee/osu-capstone` as a pre-release. The sprint 4 experiment showed that gesture control of a multiplexer works through tmux; the C multiplexer and the Python recognizer have not yet run together, so integrating them moves to winter (R-5). It counts as deployed when a person outside the team downloads the release onto their own Mac, installs it by following the release notes alone, and completes the focus-next-pane action (FR-5, NFR-8, SM-3), by fall week 10 (2026-11-30 to 2026-12-06). The skeleton is the thinnest end-to-end slice: one gesture moves focus between two tmux panes (R-1). It runs from source, so there is no unsigned-app step this fall (R-9, C-7). Justin Lee owns the GitHub repository and its Releases. Havel Konda finds the outside volunteer (R-13). Prof. Guyer, standing in for a partner on this student-proposed project, reviews the team's sprints at the biweekly mentor meetings and has agreed to this target (R-12).

**Where changes are tried first.** Every pull request runs CI (`.github/workflows/ci.yml`): the companion's unit tests, real-tmux integration tests, and an Electron smoke test with a synthetic recognizer, all on macOS. Each release candidate is published as a GitHub pre-release and installed on a team laptop other than its author's before it is promoted. The first pre-release is the Repo Checkpoint 2 build. It is gated on the focus action and the outside install, not on full-screen programs (FR-11) or output speed (NFR-2). The full gate and rollback plan is the safety-net plan in `docs/risks.md`.

**Runtime shape.** The user runs `playground/mediapipe_tmux_companion/start-companion.sh`. It creates or reuses the tmux session `work` on the socket `gesture-demo`, starts the companion window, and attaches the terminal to that session. The camera starts off and the user turns it on in the companion. macOS asks for camera permission on first use. The companion reads the shared model file `test-model/models/gesture_recognizer.task`, which the user downloads once.

## Recognizer decisions

The team selected the Python MediaPipe API on 2026-11-10, as recorded in the [Sprint 3 notes](assignments/sprint-notes-3.md#3-top-risk-and-decisions). At the biweekly mentor meeting with Prof. Guyer on 2026-12-01, the team accepted [RFC-002 Option B](rfcs/2026-11-22-rfc-final-tobias.md#decision) for the product recognizer's first expansion. MediaPipe supplies hand landmarks and a classifier trained by the team identifies still poses. Option C remains a possible extension for motion gestures. Pose labels stay inside the recognizer, so the intent protocol does not change. The [tmux prototype](../playground/mediapipe_tmux_companion/docs/MEDIAPIPE_RECOGNITION.md) still uses the stock model. See [ADR-0003](adr/0003-landmark-gesture-classifier.md) for the decision and validation plan.

## Deferred decisions

Each is deferred on purpose because it is cheap to reverse or not needed for the skeleton. Each gets an ADR when it is made.

- **VT parsing: our own parser or a library (libvterm or libghostty-vt).** The skeleton's terminal core handles only a shell prompt. Decided by the R-5 trigger date, 2026-11-24. This comes after the first pre-release on purpose: that pre-release ships with the minimal core, and the decision applies from the second pre-release on.
- **How to package the Python recognizer** into a release that installs on a machine without a development setup.
- **Which pose maps to which command.** It is a config value, so it can change without touching code.
- **Preset layouts (FR-7):** the protocol has no layout command yet. The command, and which layouts it cycles through in what order, are still to be designed.
- **Config file format and location** (FR-15).
- **The product companion app's internals**, including how to present a local camera preview and diagnostics within NFR-5. Winter.
- **Linux support and code signing.** These are open questions in the requirements and R-9.

## Open technical questions

- **Which process owns the recognition toggle (FR-13)?** The multiplexer owns the key bindings, but the recognizer holds the camera, and the protocol has no message from the multiplexer to the recognizer. The options are in [ADR-0002](adr/0002-recognition-toggle-owner.md), which is Proposed. Decided by team vote before the RFC final.

- **Is the compositor fast enough?** Can it redraw several busy panes within NFR-2's 2× bound? Measure it on the skeleton with a 10 MB `cat`. Owner: Justin Lee, by 2026-11-24.
- **Which app owns the camera permission?** On macOS, a process started from a terminal may have its camera permission attributed to the terminal emulator rather than the recognizer, which would change the install steps. Spike it before the first pre-release. Owner: Farzaan Wadiwalla, by 2026-11-22.
- **Is cell-based feedback clear enough?** Can a user see which pane has focus and what command just ran from borders and a status line alone (FR-12)? Answered in the first team testing of the skeleton. Owner: Havel Konda.
- **Does the frame rate hold?** Do team laptops' webcams sustain the frame rate that NFR-1's latency budget assumes in normal lighting? This is the R-2 spike. Owner: Farzaan Wadiwalla, by 2026-11-17.

## Testing

- **Recognizer:** unit-test the state machine and thresholds with synthetic label/confidence/timestamp sequences (NFR-7). Replay held-out landmark sequences for model evaluation using a local dataset kept outside Git.
- **Multiplexer:** unit-test layout-tree operations and intent validation. Integration-test by replaying intent lines into the socket of a headless multiplexer and comparing the resulting layout tree to the expected one. **Headless** means the test harness starts the multiplexer on a pseudo-terminal it owns instead of a real host terminal, with a test-only flag that makes the multiplexer write its layout tree and focused pane as JSON to a file after each command. The harness reads that file and discards the screen output. No host terminal or display is needed.
- **Protocol:** the C tests exercise intent validation, but there is not yet a snapshot test for a canonical schema file. CODEOWNERS entries exist for the intent header and command table; whether GitHub enforces those reviews is unverified. See the open R-4 mitigation.
- **Manual, per release:** live webcam recognition, rendering `vim` and `btop` in two host terminals (FR-11), and the outside install (NFR-8).
