# Requirements

Project 60: Vision-Based Gesture Control for Terminal Multiplexers. CS 461/462, Oregon State University, 2026 to 2027. Mentor: Prof. Alexander Guyer.

## Problem statement

Developers who work in a terminal multiplexer manage panes with prefix-key chords (in tmux, `Ctrl-b` then `%` to split, `Ctrl-b` then an arrow to move focus). The chords share the keyboard with the work itself, so every layout change interrupts typing, and the bindings are memorized per tool. This project tests whether deliberate hand gestures, seen by the laptop's built-in webcam, can take over pane navigation and layout while the keyboard stays on the actual work. The evidence so far is the team's own daily use of tmux and similar tools. Nobody outside the team has been observed or interviewed yet, so the problem is a hypothesis until the winter user sessions (risk R-10 in `docs/risks.md`).

## Status

The product requirements below are not yet complete. As of 2026-12-06, the repository has a Python webcam-recognizer prototype, a tmux companion experiment that exercises real pane actions, and a C intent-bus prototype. These demonstrate parts of the workflow but do not complete the intended C multiplexer and recognizer integration; the tmux experiment is not the product multiplexer. Keep each requirement's acceptance criteria until the product behavior is implemented and verified. Do not treat a prototype test as proof that the corresponding product requirement is complete.

**Validation.** The project has no external partner, so Prof. Guyer stands in for one. A requirement is **assumed** until the mentor or a user outside the team confirms it. Today every functional and non-functional requirement is assumed. Mark one **confirmed** in the pull request that records the confirmation, and say who confirmed it.

## Functional requirements

Priority labels use MoSCoW (Must, Should, Could), ranking how much the product needs each requirement, not the order it gets built in. Build order lives on the board.

### Recognition

- **FR-1** (Must: every gesture feature depends on it): The recognizer reads frames from the laptop's built-in webcam and reports, for each processed frame, the hand pose it sees and a confidence score.
  Acceptance: given a recorded landmark sequence for each supported pose, the recognizer reports that pose with a confidence above the configured threshold.
- **FR-2** (Must: a misfire interrupts the user's work): A low-confidence result, an unknown pose, or a frame with no hand produces no command.
  Acceptance: given a sequence of frames below the threshold, of an unsupported pose, or with tracking lost, no command is emitted.
- **FR-3** (Must: without it, one held pose fires dozens of commands): A held gesture produces exactly one command, and the same gesture fires again only after the hand releases it.
  Acceptance: holding a supported pose for 3 seconds emits one command. Releasing it and performing it again emits a second command.
- **FR-4** (Must: a stray frame must not count as a gesture): A gesture fires only after the pose stays stable for a configured minimum time, measured in milliseconds rather than frames, so it behaves the same at 15 fps and 30 fps.
  Acceptance: a pose held for less than the minimum time emits nothing. The same pose sequence replayed at 15 fps and at 30 fps emits the same commands.

### Pane control

- **FR-5** (Must: the walking skeleton is this one action): A gesture moves focus to an adjacent pane in a chosen direction.
  Acceptance: with two panes open and the left one focused, the focus-right gesture moves focus to the right pane, and keyboard input then goes to the right pane.
- **FR-6** (Must: the second action a user needs after focus): A gesture splits the focused pane, starts the user's login shell in the new pane, and focuses it.
- **FR-7** (Should: rearranging is in scope, but focus and split come first): A gesture switches the window to the next preset layout, without restarting any process running in a pane.
  Acceptance: a long-running process (for example `top`) keeps running, with the same process ID, before and after the layout change.
- **FR-8** (Should: closing a pane ends its process, so a misfire costs work): A gesture closes the focused pane, but only at a higher confidence threshold than navigation gestures use.
  Acceptance: a close-pane result between the navigation threshold and the destructive threshold emits no command. A result above the destructive threshold closes the pane.
- **FR-9** (Must: a malformed command must never corrupt the layout): The multiplexer rejects an unknown command, a missing or invalid field, or an unsupported protocol version, and leaves the layout unchanged.
  Acceptance: each of those four cases leaves the pane tree and the focused pane identical to their state before the command arrived.
- **FR-16** (Could, accepted by the team 2026-12-01): A gesture or key binding toggles the focused pane between full-window and its place in the layout.
  Acceptance: zooming and unzooming restores the same layout and focus, and the pane's process keeps the same process ID.
- **FR-17** (Could, accepted by the team 2026-12-01): A gesture or key binding swaps the focused pane with its neighbor in a chosen direction, and focus follows the moved pane.
- **FR-18** (Could, accepted by the team 2026-12-01): A gesture or key binding moves the focused pane's border one step in a chosen direction.

### Keyboard and terminal

- **FR-10** (Must: the keyboard does all actual work, and the camera is optional): Every pane action that a gesture can trigger can also be triggered by a key binding. The multiplexer works fully with no camera and no recognizer running.
  Acceptance: with the recognizer stopped, key bindings split, focus, change the layout, and close panes.
- **FR-11** (Must: the user keeps the terminal they already use): The multiplexer runs inside an existing terminal emulator, and full-screen programs render correctly in its panes.
  Acceptance: in at least two terminal emulators, `vim` and `btop` render in a pane with no corrupted cells, and resizing the host window reflows the panes.

- **FR-19** (Should, accepted by the team 2026-12-01): The multiplexer has an INSERT mode, where keys go to the focused pane, and a NAVIGATE mode, where single keys run pane commands. The status line always shows the current mode.
  Acceptance: in INSERT mode, every key except the mode key reaches the pane unchanged. In NAVIGATE mode, no key reaches the pane.

### Feedback and control

- **FR-12** (Should: a user who cannot see what was recognized cannot correct a misfire): After each command, the multiplexer shows the resulting command for at least 1 second. The recognized gesture is shown by the companion app's recognition log, because the intent protocol does not carry the pose label.
- **FR-13** (Should: users need to switch off the camera without quitting their work): The user turns gesture recognition on and off with one key binding, without restarting the multiplexer. While recognition is off, the camera is released.
  Acceptance: after the toggle, the operating system's camera-in-use indicator turns off.
- **FR-14** (Could: a convenience on top of FR-13): A desktop companion app registers a system-wide hotkey that turns on the camera and opens a debug view showing the camera feed, the current gesture, and its confidence. Closing the app leaves the multiplexer running.
- **FR-15** (Could: useful, but the default mapping must work first): The user remaps which gesture triggers which command in a configuration file, and the mapping survives a restart.

## Non-functional requirements

These follow the ISO/IEC 25010 checklist. Interaction capability and flexibility are measured as success metrics instead, because they need users outside the team. NFR-1, NFR-3, and NFR-4 are still **provisional** as of 2026-12-06: the recognizer baseline is incomplete, does not measure end-to-end latency, and does not establish false activations during normal work (see R-2 and [`baseline-model-results.md`](../test-model/baseline-model-results.md)).

- **NFR-1** (Must: a gesture slower than the keyboard has no reason to exist), performance, provisional: From the moment a pose becomes stable, the layout change appears on screen within 300 ms at the median and 500 ms at the 95th percentile, over 50 trials on a team laptop.
- **NFR-2** (Should: users won't adopt a multiplexer that slows their output), performance: Printing a 10 MB text file in a pane takes no more than twice as long as printing it in the host terminal without the multiplexer.
- **NFR-3** (Must: below this, users stop trusting the gestures), reliability, provisional: Each supported gesture triggers its intended command in at least 90% of 20 attempts, per tester, on three different laptops under normal indoor lighting.
- **NFR-4** (Must: a misfire interrupts work), reliability, provisional: Over 30 minutes of normal keyboard work with recognition on and no gestures attempted, the recognizer emits at most one command.
- **NFR-5** (Must: protect camera and recognition data), security: Process camera frames locally in memory. Only labels, scores, timestamps, and derived landmark coordinates leave the recognizer. Any future saved camera-derived data consists of sequences of MediaPipe-extracted hand landmarks.
  Acceptance: during a 10-minute session, the recognizer opens no connections to another host and writes no camera image or video. If capture is added, inspect a saved sample locally to confirm it contains only the landmark sequence.
- **NFR-6** (Must: terminal contents can include secrets), security: The channel that carries commands into the multiplexer accepts connections only from the user running it.
  Acceptance: a second local user account cannot connect to it.
- **NFR-7** (Must: the team cannot test what it cannot run without a camera), maintainability: The recognizer's command logic and the multiplexer's layout logic each run their tests in CI with no camera, no display, and no human input.
- **NFR-8** (Must: the fall deployment milestone is an outside install), compatibility: A release build installs from GitHub Releases on a macOS machine outside the team in under 15 minutes, by following the release notes alone.

## Constraints

These are limits the team did not choose and cannot drop. They carry no priority label.

- **C-1 Course schedule.** The walking skeleton must install on a machine outside the team by fall week 10 (2026-11-30 to 2026-12-06), and Repo Checkpoint 2 checks it in that week. Week 9 (2026-11-23 to 2026-11-29) is Thanksgiving week.
- **C-2 Mentor agreement.** The project is student-proposed, so the production target needs Prof. Guyer's agreement in place of a partner's (risk R-12).
- **C-3 Hardware.** Development and testing use the team members' own laptops and built-in webcams. The project has no dedicated camera hardware and no lab machine.
- **C-4 Camera data and secrets.** Keep camera frames local and in memory. Keep all saved user capture data and classification training and test datasets out of the repository, including landmark-only data. Repo-local datasets belong in ignored `data/` or `datasets/` directories and secrets belong in ignored `.env` files. See the [confidentiality boundary](../AGENTS.md#confidentiality-boundary).
- **C-5 Testing with people.** Sessions with people outside the team are subject to whatever approval the course requires, which is still being confirmed (risk R-15).
- **C-6 Third-party licenses.** Dependencies and model artifacts included in the repository or a release need licenses that allow that redistribution. Use local training and test datasets within their license terms. Verify separately that trained weights can be released.
- **C-7 macOS distribution.** macOS Gatekeeper blocks or warns on downloaded apps that are not signed and notarized. Signing requires a paid Apple Developer Program account, which nobody funds today (risk R-9).

## Success metrics

The team set these before collecting any data. As of 2026-12-06, the repository contains no SM-1 or SM-2 winter-session results. SM-3's fall-week-10 target has passed; R-13 reports that no outside install had happened by the deadline.

- **SM-1 Gestures are worth using.** For a fixed task of five pane actions (split, focus, change layout, focus, close), the median gesture completion time across participants is no more than 1.5 times the median keyboard completion time for the same task in tmux. Collected with a stopwatch log per participant. Decision rule: above 1.5 times, the team rescopes the gesture set before adding anything else (risk R-10). Before collecting data, specify whether "change layout" means the FR-7 next preset layout (not in the current command table) or the accepted `zoom` action, and resolve whether gesture-driven close is in scope (FR-8).
- **SM-2 Gestures don't get in the way.** Unintended commands average at most 1 per 30 minutes of session time, counted from the recognizer's command log (labels and timestamps only) against the participant's own report. Decision rule: above that rate, raising the confidence and stability thresholds takes priority over new gestures.
- **SM-3 Someone else can run it.** By fall week 10, at least one person outside the team installs the release build and completes the FR-5 focus action without help from the team (risk R-13). Collected as a written report in a repository issue. Status: target missed as of 2026-12-06; retain the metric and record any later outside install without claiming the fall deadline was met.

## Non-goals

- Gesture control of anything beyond navigation and layout: no scrollback search, copy mode, text editing, or typing by gesture.
- Running arbitrary shell commands from a gesture.
- Wearable and EMG input this year, including the glasses-mounted camera, unless the team and the mentor agree to bring it in scope.
- An agent-driven command path, such as an MCP server or an AI agent sending commands to the multiplexer, this year.
- Feature parity with tmux: detaching and reattaching sessions, remote sessions, and a scripting language.
- A hosted service or user accounts. The product runs entirely on the user's machine.
- Collecting a gesture video dataset.

## Resolved decisions

- **Gesture-to-command mapping (team, 2026-12-01).** The default mapping is accepted and documented in [`commands.md`](commands.md).
- **Gesture classification (Tobias Kohn, R-8).** On 2026-12-01 the team selected Option B from [RFC-002](rfcs/2026-11-22-rfc-final-tobias.md#decision) for the first expansion. Train a still-gesture classifier using MediaPipe hand landmarks. Option C remains a possible later extension for motion. See [ADR-0003](adr/0003-landmark-gesture-classifier.md).
- **Fall platform.** macOS only; Linux support is not committed and will be revisited in winter.
- **Repository license (Justin Lee, 2026-12-06).** MIT, recorded in [`LICENSE`](../LICENSE).

## Open questions

- **What are the final numbers for NFR-1, NFR-3, and NFR-4?** Owner: Farzaan Wadiwalla. Current provisional targets are 300 ms median / 500 ms p95 for NFR-1, at least 90% intended-command accuracy over 20 attempts per gesture and three laptops for NFR-3, and at most one unintended command in 30 minutes of normal work for NFR-4. Keep them provisional: the current baseline has no end-to-end latency, no complete measured per-gesture accuracy across three laptops, and no 30-minute false-activation run.
- **Does closing a pane by gesture (FR-8) belong in the product at all, or only by keyboard?** Owner: Havel Konda. The 2026-12-04 decision date passed; no decision is recorded here as of 2026-12-06.
