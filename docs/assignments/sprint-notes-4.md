# Sprint Note: Sprint 4, Project 60: Vision-Based Gesture Control for Terminal Multiplexers

<!-- One page maximum. Each numbered section is graded pass/fail (20 points each).
     The evidence may be AI-generated from your repo history and board.
     Two things must be human-written: section 5, and the "shipped" sentence
     in each contribution line. Those are the parts anyone reads. -->

**Team:** Project 60: Vision-Based Gesture Control for Terminal Multiplexers
**Sprint dates:** 11/23/2026 to 12/6/2026
**Date submitted:** 12/6/2026

## 1. Working Software Evidence

- **Extended Command Bus Demo** https://youtu.be/gPhHMqWTlTw
- **New Companion App UI Demo** https://youtu.be/X6xEPm9stYQ
- **Finished MediaPipe tmux Companion App Experiment Demo** https://youtu.be/ByzIUyTezO0

## 2. What Got Done, and Who

- **Where the work is tracked:** https://github.com/just1nlee/osu-capstone/issues?q=is%3Aissue
- **Done this sprint:**
  - Extended the terminal multiplexer command bus schema to support all core multiplexer commands ([PR #53](https://github.com/just1nlee/osu-capstone/pull/53))
  - Created an intuitive, tiling companion application GUI using Electron ([PR #50](https://github.com/just1nlee/osu-capstone/pull/50))
  - Finished the MediaPipe to existing terminal multiplexer (tmux) experiment ([PR #49](https://github.com/just1nlee/osu-capstone/pull/49)), ([PR #51](https://github.com/just1nlee/osu-capstone/pull/51))
  - Documented input-method research and a winter feasibility/comparison plan in [RFC-004: Choosing an Input Method for Gesture Control](../rfcs/2026-11-23-rfc-final-farzaan.md). Its recommendation is to keep the webcam as the MVP baseline while evaluating glasses-camera and EMG feasibility; the final input-method decision remains open.

### Done

**Justin Lee**

- owned: Expanded the command bus prototype to accept all the main multiplexer commands ([PR #53](https://github.com/just1nlee/osu-capstone/pull/53))
- reviewed: Reviewed and approved Tobi's embedded terminal emulator inside the MediaPipe tmux experiment companion app ([PR #49](https://github.com/just1nlee/osu-capstone/pull/49))
- shipped: I extended the command schema of the command bus program to accept the main commands our team discussed as core to a terminal multiplexer. I know it works because I used a netcat client to connect to the endpoint and tested out each registered command.

**Havel Konda**

- owned: Built the first version of the companion app UI, a separate Electron app in `companion-app/` ([PR #50](https://github.com/just1nlee/osu-capstone/pull/50)). It has a Workspace tab and an Actions tab.
- reviewed: Reviewed and approved Tobi's MediaPipe tmux companion app terminal emulator tests ([PR #51](https://github.com/just1nlee/osu-capstone/pull/51))
- shipped: I shipped a translucent desktop window with draggable panels (Sessions, Gestures, Camera), like LeetCode's layout. Dragging a tab onto the middle of another panel merges them as tabs, and dropping on an edge splits the space. The window can also snap to halves, quarters and thirds from a searchable Actions list or by dragging it to a screen edge. The panel contents are placeholders for now and aren't connected to tmux or the recognizer yet. I know it works because the layout and snap logic have 28 passing unit tests (`npm test`), I drove the dragging with scripted mouse drags, and I ran the app locally.

**Tobi Kohn**

- owned: Implemented quality-of-life improvements to the tmux companion app, including a functions manager and integrated terminal. ([PR #45](https://github.com/just1nlee/osu-capstone/pull/45)) ([PR #49](https://github.com/just1nlee/osu-capstone/pull/49)). ([PR #51](https://github.com/just1nlee/osu-capstone/pull/51)).
- reviewed: Reviewed and approved Havel’s next-gen companion app launcher UI ([PR #50](https://github.com/just1nlee/osu-capstone/pull/50)) and Justin's extended command bus ([PR #53](https://github.com/just1nlee/osu-capstone/pull/53))
- shipped: Redesigned gesture-to-function mapping in the tmux companion app, added Function Manager and per-session gesture profiles ([PR #45](https://github.com/just1nlee/osu-capstone/pull/45)). I also added an embedded terminal using xterm.js and node-pty, moved MediaPipe diagnostics into their own tab, and added controls for creating and ending named sessions. ([PR #49](https://github.com/just1nlee/osu-capstone/pull/49)). ([PR #51](https://github.com/just1nlee/osu-capstone/pull/51)).

**Farzaan Wadiwalla**

- owned:
  - Evaluating potential gesture-recognition approaches and input methods against project needs, including accuracy, latency, usability, and implementation complexity.
  - Comparing glasses-based input with the existing webcam approach to help inform the team's next implementation direction.
- reviewed: Did not review anything.
- shipped:
  - I documented research findings and recommendations for expanding gesture recognition and evaluating glasses-mounted camera input, and provided findings to support the team's decision on the next input method and gesture-recognition improvements.

**Decision chaired this sprint:** who drove which decision to a conclusion. Over a term everyone should appear here at least once.

- Havel Konda: drove the team's decision to settle how we want the new companion application UI to look like on 12/1/26. We decided on a tiling window layout with snap logic so users can freely organize the modules inside the companion app.

## 3. Top Risk and Decisions

- **Top risk:** Our tmux experiment showed that gesture control of a terminal multiplexer works, but every finding so far comes from tmux, not from our own multiplexer. In winter we have to move from experiment to product: build the layout tree and pane focus in our C multiplexer, and connect the Python recognizer to the command bus. These pieces were built separately and have never run together. Winter break comes right before this step, so context could fade over the break. If we don't connect them early in winter, the first end-to-end demo of a gesture controlling our own multiplexer will slip, and every later feature depends on it.
- **Decision needed (from the team):** Decide whether to stay with the laptop webcam or move to a glasses-mounted camera, using Farzaan's findings on accuracy, latency, and usability. Gesture tuning in the recognizer, the direction rule in docs/commands.md, and the NFR-3 test setup all depend on which camera we use. Changing cameras later would mean redoing that work.
- **Previous note's decision:** On 2026-12-01 the team agreed on the core multiplexer commands and discussed which gestures could trigger them. The team will continue exploring additional commands and gesture mappings.
- **Recognizer decision:** At the biweekly mentor meeting with Prof. Guyer on Tuesday, 2026-12-01, the team accepted [RFC-002 Option B](../rfcs/2026-11-22-rfc-final-tobias.md#decision) for the first expansion of recognition. We will train a still-gesture classifier on MediaPipe landmarks. Option C remains a possible later extension for motion gestures. [ADR-0003](../adr/0003-landmark-gesture-classifier.md)

## 4. Judgment Layer (human-written, about five lines)

This sprint, we completed our experiment of integrating our gesture recognition model to an existing terminal multiplexer, tmux, so we know that our idea is possible. We also began thinking more about how a human being is going to interact with our system, by adding commands to the command bus, creating a new and intuitive companion application user-interface, and researching a glasses-mounted camera input method. We learned that we need to put ourselves in our users' shoes and imagine how they would best interact with each module, since UX is a core part of our capstone project idea. Now that we know our idea will work through our experiment, and through becoming aware of how a user will interact with our project, we can continue to explore and optimize aspects like latency, intuitive hand-gestures to further improve the UX of our project.
