# Vision-Based Gesture Control for Terminal Multiplexers

A camera watches your hands. A recognizer turns hand poses into semantic commands and sends them to a terminal multiplexer, which rearranges its panes in response.

Project 60, CS 461/462, Oregon State University, 2026 to 2027. Mentor: Prof. Alexander Guyer, EECS. This is a student-proposed project with no external partner and no NDA.

## Status

The architecture is decided; the product is still at prototype stage:

- **Planned product:** a C terminal multiplexer, separate headless gesture recognizer, and optional Electron companion app ([ADR-0001](docs/adr/0001-hybrid-multiplexer-architecture.md), [design](docs/design.md)).
- **C prototype:** the command bus validates and prints intents; it does not yet control panes.
- **tmux prototype:** an [Electron companion](playground/mediapipe_tmux_companion/README.md) owns camera recognition and gesture mappings. Its embedded terminal and your usual terminal can attach to the same tmux session.
- **Product UI prototype:** [`companion-app/`](companion-app/README.md) explores a tiling UI. Its gesture and multiplexer actions are placeholders.
- **Legacy checkpoint scaffold:** `playground/mediapipe-example` is an Electron/MediaPipe color picker, not the companion app or planned product.

## Legacy checkpoint scaffold

The old Electron/MediaPipe color-picker is retained only for checkpoint reference. It is not part of the current companion or planned product. For current development, use one of the setup paths below.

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

## Run the gesture model by itself

This runs the Python webcam recognizer and prints raw MediaPipe predictions. It does not start tmux or the companion. From the repository root:

**macOS/Linux**

```sh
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

## Run tmux with the companion app

This macOS prototype demonstrates the flow from webcam recognition through gesture stabilization and user-configured mapping to real pane/window actions in an existing tmux session. It tests the recognizer-to-multiplexer integration idea, but uses tmux as the target; it does not run or replace our C multiplexer. From the repository root:

```sh
brew install tmux node
mkdir -p test-model/models
curl -fL \
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task' \
  -o test-model/models/gesture_recognizer.task
cd playground/mediapipe_tmux_companion
./start-companion.sh
```

Requires Node.js 22.12 or newer with npm. The launcher checks the prerequisites and runs `npm ci` when the companion dependencies need installation. It creates or reuses session `work` on socket `gesture-demo` and attaches both your terminal and the companion's embedded terminal to it. Pass a name with `./start-companion.sh review` to use a different session. In **Gesture mappings**, choose a function for a pose and save. Then choose **Turn camera on** to request macOS camera access and try the pose. See the [companion guide](playground/mediapipe_tmux_companion/README.md) for separate startup instructions and [gesture mapping details](playground/mediapipe_tmux_companion/docs/GESTURE_MAPPINGS.md).

## What it does

The tmux companion prototype demonstrates that a recognized, stabilized gesture can be mapped to an action and applied to a live terminal multiplexer:

- Create, focus, move, or close tmux panes and windows
- Change a tmux window layout
- Configure different gesture mappings for tmux sessions

This is an integration demonstration using tmux, not the planned C multiplexer. The planned product keeps the keyboard for all typing and limits gestures to navigation and layout; gestures do not perform scrollback search, copy mode, or text editing.

Out of scope this year: wearable and EMG hardware, and an agent-driven command path.

## Roadmap

| Phase | Complete before | Goal |
| ----- | --------------- | ---- |
| 1     | 11/22           | Define the input schema and build a webcam-based recognizer using MediaPipe's built-in gestures |
| 2     | 1/16            | Connect the Python recognizer to the multiplexer command bus |
| 3     | 2/14            | Expand the Phase 2 demo, harden edge cases, and measure performance |
| 4     | Stretch goal    | Glasses-mounted camera |

**Phase 1 (before 11/22)**

- Identify the input schema, for example thumbs up maps to "open panel".
- Establish a webcam baseline using MediaPipe's built-in gestures. This is the recognizer in the tmux companion and `test-model/`.

**Phase 2 (before 1/16)**

- Integrate the recognizer into the multiplexer application.
- Map the model's recognition output to a terminal command.
- Add integration tests.

For the product, the recognizer maps a stabilized pose to an intent such as `focus` and sends it to the multiplexer over a local socket. On 2026-11-27 the team selected [RFC-002 Option B](docs/rfcs/2026-11-22-rfc-final-tobias.md#decision) for the first expansion beyond the built-in poses. We will train a still-gesture classifier on MediaPipe landmarks and may later add motion classification under Option C. [Architecture decision](docs/adr/0003-landmark-gesture-classifier.md)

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
| [`docs/team-charter.md`](docs/team-charter.md) | Team members                                                                                                           |
| [`docs/assignments/`](docs/assignments/)       | Course workshops and sprint notes                                                                                      |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)          | Workflow, Definition of Done, review rules                                                                             |
| [`AGENTS.md`](AGENTS.md)                       | Conventions and constraints for AI coding tools                                                                        |

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first. In short:

- Trunk-based development. `main` is protected; open a pull request and squash merge after one approving review.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
- Architecture, scope, and stack decisions need a team vote and an ADR in `docs/adr/`.
- Keep secrets and datasets out of Git. See [Security, Data & Secrets](CONTRIBUTING.md#security-data--secrets).

## Team

- Farzaan Wadiwalla
- Havel Konda
- Justin Lee
- Tobias Kohn
