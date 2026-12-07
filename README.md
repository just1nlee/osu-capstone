# Vision-Based Gesture Control for Terminal Multiplexers

A camera watches your hands. A recognizer turns hand poses into semantic commands and sends them to a terminal multiplexer, which rearranges its panes in response.

Project 60, CS 461/462, Oregon State University, 2026 to 2027. Mentor: Prof. Alexander Guyer, EECS. This is a student-proposed project with no external partner and no NDA.

## Status

The architecture is decided; the product is still at prototype stage:

- **Planned product:** a C terminal multiplexer, separate headless gesture recognizer, and optional Electron companion app ([ADR-0001](docs/adr/0001-hybrid-multiplexer-architecture.md), [design](docs/design.md)).
- **C prototype:** the command bus validates and prints intents; it does not yet control panes.
- **tmux prototype (start here):** an [Electron companion](playground/mediapipe_tmux_companion/README.md) owns camera recognition and gesture mappings. Its embedded terminal and your usual terminal can attach to the same tmux session. This is what you can install and try today.
- **Product UI prototype:** [`companion-app/`](companion-app/README.md) explores a tiling UI. Its gesture and multiplexer actions are placeholders.
- **Legacy checkpoint scaffold:** `playground/mediapipe-example` is an Electron/MediaPipe color picker, not the companion app or planned product.

## Quickstart: try the tmux companion (macOS)

This is the path to follow from a clean clone. It runs the tmux prototype: your webcam sees a hand pose, the companion stabilizes it, and a real tmux pane or window action runs. It uses tmux as the target; it does not run or replace our C multiplexer.

**You need:** a Mac with a webcam, [Homebrew](https://brew.sh), and Node.js 22.12 or newer. Everything runs from source; there is no installer yet.

```sh
brew install tmux node
git clone https://github.com/just1nlee/osu-capstone.git
cd osu-capstone
mkdir -p test-model/models
curl -fL \
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task' \
  -o test-model/models/gesture_recognizer.task
cd playground/mediapipe_tmux_companion
npm ci
./start-companion.sh
```

The launcher checks the prerequisites (macOS, tmux, Node.js 22.12 or newer, npm) and runs `npm ci` itself if the dependencies are missing or out of date. It creates or reuses tmux session `work` on socket `gesture-demo`, starts the companion window, and attaches both your terminal and the companion's embedded terminal to that session. Pass a name, for example `./start-companion.sh review`, to use a different session. macOS asks for camera permission when you first turn the camera on; allow it.

### First test: focus the next pane by gesture

1. In the terminal the launcher attached, split the window into two panes: press `Ctrl-b`, then `%`.
2. In the companion, open **Gesture mappings**, select the `work` session tab, and map **Thumb up** to **Next Pane**.
3. Click **Save mappings**, then click **Turn camera on**.
4. Hold a thumb-up pose to the camera. Focus should move to the other pane, exactly once. Release the pose and hold it again to move focus again.

If you get stuck, see the [companion guide](playground/mediapipe_tmux_companion/README.md) for separate startup instructions, troubleshooting, and the other gestures and functions.

### Check that it works without a camera

From `playground/mediapipe_tmux_companion`, run `npm test`, `npm run test:tmux`, and `npm run test:app:ci`. These use a real tmux server and a synthetic recognizer, so they need no webcam or model file. The [repository CI workflow](.github/workflows/ci.yml) runs the same checks on every pull request and push.

## What it does

The tmux companion prototype demonstrates that a recognized, stabilized gesture can be mapped to an action and applied to a live terminal multiplexer:

- Create, focus, move, or close tmux panes and windows
- Change a tmux window layout
- Configure different gesture mappings for tmux sessions

This is an integration demonstration using tmux, not the planned C multiplexer. The planned product keeps the keyboard for all typing and limits gestures to navigation and layout; gestures do not perform scrollback search, copy mode, or text editing.

Out of scope this year: wearable and EMG hardware, and an agent-driven command path.

## Run the gesture model by itself

This runs the Python webcam recognizer and prints raw MediaPipe predictions. It does not start tmux or the companion. If your terminal is in the parent `capstone` folder (the prompt ends with `capstone %`), start with `cd osu-capstone` to enter the repository checkout. If you are already in the checkout, skip that line.

**macOS/Linux**

```sh
cd osu-capstone
python3 -m venv test-model/.venv
source test-model/.venv/bin/activate
python -m pip install -r test-model/requirements.txt
mkdir -p test-model/models
curl -fL \
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task' \
  -o test-model/models/gesture_recognizer.task
python test-model/src/recognize.py
```

**Windows PowerShell**

```powershell
Set-Location (git rev-parse --show-toplevel)
py -3 -m venv test-model\.venv
test-model\.venv\Scripts\Activate.ps1
python -m pip install -r test-model\requirements.txt
New-Item -ItemType Directory -Force test-model\models | Out-Null
Invoke-WebRequest `
  -Uri "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task" `
  -OutFile "test-model\models\gesture_recognizer.task"
python test-model\src\recognize.py
```

The virtual environment and model are one-time setup per checkout. Press **Q** in the camera preview to stop. See the [model guide](test-model/README.md) for image mode and troubleshooting.

## Legacy checkpoint scaffold

The old Electron/MediaPipe color-picker is retained only for checkpoint reference. It is not part of the current companion or planned product. For current development, use the [quickstart](#quickstart-try-the-tmux-companion-macos) above.

Install Node.js 22 or later and npm, then run:

```sh
git clone https://github.com/just1nlee/osu-capstone.git
cd osu-capstone
cd playground/mediapipe-example
npm ci
npm start
```

The scaffold is a source-run desktop app with no separate compilation or packaging step. It demonstrates color controls and optional camera-based gesture recognition; see its [README](playground/mediapipe-example/README.md). A graphical desktop is needed to launch it. The MediaPipe model downloads when gesture control is enabled.

Run the camera-free scaffold checks with:

```sh
npm test
```

The local scaffold tests cover keyboard navigation and color selection. The [repository CI workflow](.github/workflows/ci.yml) runs the [tmux gesture companion tests](playground/mediapipe_tmux_companion/README.md#verify) on every pull request and push. It uses a real tmux server and a synthetic recognizer to check the companion's command path without a webcam or the MediaPipe model.

The scaffold tests caught a deliberately broken navigation wrap-around when they ran in the earlier [scaffold CI workflow](https://github.com/just1nlee/osu-capstone/actions/runs/41408859996).

## Roadmap

| Phase | Complete before | Goal |
| ----- | --------------- | ---- |
| 1     | 12/20 (winter break) | Define the input schema, build a webcam-based recognizer using MediaPipe's built-in gestures, and connect it to tmux through a companion app |
| 2     | 1/16            | Connect the Python recognizer to the multiplexer command bus |
| 3     | 2/14            | Expand the Phase 2 demo, harden edge cases, and measure performance |
| 4     | Stretch goal    | Glasses-mounted camera |

**Phase 1 (before 12/20)**

Most of the work lands in Sprint 2 (10/26 to 11/6) and Sprint 3 (11/8 to 11/22). Sprint 4 (11/23 to 12/6) is the last two weeks of fall term, and the first demo is on 12/4.

- Identify the input schema, starting small, for example thumbs up maps to "open panel".
- Establish a webcam baseline using MediaPipe's built-in gestures. This is the recognizer in the tmux companion and `test-model/`.
- Build a companion app that hosts the model and its settings, and a gesture state machine inside it. A recognizer produces a prediction every frame, so without filtering a held gesture would trigger dozens of commands. The state machine turns noisy frame predictions into one deliberate action: it waits for a supported gesture, requires it to stay stable long enough, fires once, and waits for the hand to be released before it can fire again (see [`docs/design.md`](docs/design.md)).
- Connect the companion app to tmux through its API and map each gesture to a tmux command. Integrating the recognizer with our own C multiplexer is Phase 2.
- Look into expanding the input schema (custom gestures the model recognizes) and how to integrate them.

Who is working on what in Phase 1:

| Who | Work |
| --- | ---- |
| Justin | Multiplexer application rebuild and the custom command bus |
| Farzaan | MediaPipe research and setup, baseline results, and custom gestures for the model |
| Tobi and Havel | Companion app: hosting and configuring the model, connecting the model to tmux, per-user command configuration, and the new GUI |

The milestone is a v1 workflow that converts gesture inputs into specific actions for controlling tmux.

**Phase 2 (before 1/16)**

- Integrate the recognizer into the multiplexer application.
- Map the model's recognition output to a terminal command.
- Add integration tests.

For the product, the recognizer maps a stabilized pose to an intent such as `focus` and sends it to the multiplexer over a local socket. On 2026-12-01 the team selected [RFC-002 Option B](docs/rfcs/2026-11-22-rfc-final-tobias.md#decision) for the first expansion beyond the built-in poses. We will train a still-gesture classifier on MediaPipe landmarks and may later add motion classification under Option C. [Architecture decision](docs/adr/0003-landmark-gesture-classifier.md)

**Phase 3 (before 2/14)**

- Expand the Phase 2 demo with more commands.
- Handle edge cases and difficult decisions.
- Measure accuracy, latency, false positives, and similar metrics.

**Phase 4 (stretch goal)**

- Glasses-mounted camera. Wearable hardware is out of scope this year (see above), so this is only pursued if the team and mentor agree to bring it in scope.

## Privacy

Camera input is processed locally in memory. The tmux companion saves mappings and functions as settings. If it ever saves recognition data, it will save only sequences of MediaPipe-extracted hand landmarks. Keep user captures and training and test datasets out of Git. Store local data under `data/` or `datasets/` and secrets in `.env`, which the [root ignore rules](.gitignore) cover. See the [confidentiality boundary](AGENTS.md#confidentiality-boundary).

## Documentation

| Document                                       | What it covers                                                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [`docs/requirements.md`](docs/requirements.md) | Problem statement, requirements by ID, constraints, success metrics, non-goals, open questions |
| [`docs/design.md`](docs/design.md)             | Architecture, intent protocol, data, deployment and production target, deferred decisions |
| [`docs/risks.md`](docs/risks.md)               | The risk register and the safety-net plan |
| [`docs/adr/`](docs/adr/)                       | Architecture decision records |
| [`docs/rfcs/`](docs/rfcs/)                     | RFCs: multiplexer architecture (accepted), custom gestures and keybindings, gesture event state machine, input method |
| [`docs/assignments/`](docs/assignments/)       | Course workshops and sprint notes                                                                                      |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)          | Workflow, Definition of Done, review rules                                                                             |
| [`AGENTS.md`](AGENTS.md)                       | Conventions and constraints for AI coding tools                                                                        |

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first. In short:

- Trunk-based development. `main` is protected; open a pull request and squash merge after one approving review.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
- Architecture, scope, and stack decisions need a team vote and an ADR in `docs/adr/`.
- Keep secrets and datasets out of Git. See [Security, Data & Secrets](CONTRIBUTING.md#security-data--secrets).

## License

MIT. See [`LICENSE`](LICENSE).

## Team

- Farzaan Wadiwalla
- Havel Konda
- Justin Lee
- Tobias Kohn
