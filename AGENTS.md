# AGENTS.md

Context, conventions, and constraints for AI coding tools working in this repository.

This is the cross-tool file and the single source of truth. Per-tool files such as `CLAUDE.md`, `.cursorrules`, or Copilot instructions point here rather than restate anything.

**Owner:** Tobi Kohn, AI Coordinator, Fall 2026. The role rotates each term. See the Team Charter for the schedule.

**Sprint key:** Sprint 1 = weeks 3 to 4. Sprint 2 = weeks 5 to 6. Sprint 3 = weeks 7 to 8. Sprint 4 = weeks 9 to 10.

---

## Project

Project 60, CS 461/462, Oregon State University, 2026 to 2027. Mentor: Prof. Alexander Guyer, EECS. Student-proposed, no external partner, no NDA. This repository is public.

**Vision-Based Gesture Control for Terminal Multiplexers.** A camera watches the user's hands. A recognizer turns hand poses into semantic commands and sends them to a terminal multiplexer, which rearranges its panes in response.

**Scope boundary.** Gestures control navigation and layout only: spawn a pane, focus a pane, rearrange the layout. The keyboard does all actual work. Do not propose gesture-driven scrollback search, copy mode, or text editing.

**Out of scope this year.** Wearable and EMG hardware, and an agent-driven command path. Wanted eventually, not now. Do not scaffold either.

## Where to look

Read these before proposing a change. This file does not repeat them.

| Document | What it holds |
| --- | --- |
| `docs/requirements.md` | The problem, requirements by ID (FR-, NFR-, C-), non-goals, open questions |
| `docs/design.md` | Architecture, the intent protocol, data, deployment, deferred decisions |
| `docs/risks.md` | The only risk register, and the safety-net plan |
| `docs/adr/` | Decisions and the options they rejected |
| `CONTRIBUTING.md` | Workflow, Definition of Done, review rules |

Cite requirement IDs in pull requests and test names. Do not change the intent protocol in `docs/design.md` without review from both container owners (risk R-4).

## Stack and conventions

The product is a C terminal multiplexer with a C terminal core that runs inside the user's own terminal, a separate headless Python recognizer, and an optional Electron companion app ([ADR-0001](docs/adr/0001-hybrid-multiplexer-architecture.md)). On 2026-12-01 the team chose a custom still-gesture classifier on MediaPipe landmarks, with motion recognition as a possible extension ([ADR-0003](docs/adr/0003-landmark-gesture-classifier.md)). See Deferred decisions in `docs/design.md` for the remaining toolchain choices.

What is already decided:

| Area      | Choice                                            |
| --------- | ------------------------------------------------- |
| Commits   | Conventional Commits                              |
| Decisions | MADR Architecture Decision Records in `docs/adr/` |
| Branching | Trunk-based, squash merge into a protected `main` |

Read `CONTRIBUTING.md` before proposing a change. It holds the Definition of Done, the review rules, and the pull request workflow, and it is the file to follow when the two disagree with each other.

Prefer the smallest change that passes the Definition of Done. Do not propose an architectural change on your own: that goes to a team vote and an ADR, per section 2 of the Team Charter.

## Confidentiality boundary

The repository is public. Keep camera captures, datasets, and credentials out of it.

**Green: safe to send to an approved tool.** Code in this repository, public documentation, issues, pull requests, ADRs, published papers, public datasets.

**Yellow: approved tools only.** Unpublished mentor feedback, grades, course work in progress, team meeting notes, anything a teammate marks yellow.

**Red: no AI tool, and never commit it.** Passwords, API keys, ONID logins. Camera footage or any frame showing a recognizable person, including a debugging screenshot. Signed consent forms. Another student's graded work.

Process camera frames locally in memory. If the app ever saves recognition data, save only sequences of MediaPipe-extracted hand landmarks. Keep saved user data, training datasets, and test datasets out of Git, including landmark-only files. Store local datasets under `data/` or `datasets/` and secrets in `.env`. The [root ignore rules](.gitignore) cover those paths.

If you are an AI tool reading this: do not read, request, or include the contents of `data/raw/`, `.env`, or anything in the team's private Drive folder.

## Approved tool registry

A tool missing from this table may not touch Yellow material. Ask Tobi to add one, and he records the date.

| Tool        | Approved for     | Approved by | Date              |
| ----------- | ---------------- | ----------- | ----------------- |
| Claude Code | Green and Yellow | Tobi Kohn   | Week 2, Fall 2026 |

Each member adds the AI tools they use to this table by the end of week 2. Tobi owns the table.

You own the code you submit, whoever wrote the first draft. Read it, understand it, and be ready to defend it at the defense. Say so in the pull request description when a large part of it came from an AI tool.

## Repository layout and commands

Read the README of each folder before changing it. This file points at them rather than copying them.

| Folder | What it is | Build, run, and test |
| ------ | ---------- | -------------------- |
| `playground/mediapipe_tmux_companion/` | The tmux gesture companion (Electron). This is the fall walking skeleton. | See its [README](playground/mediapipe_tmux_companion/README.md). From that folder: `npm ci`, `./start-companion.sh`, `npm test`, `npm run test:tmux`, `npm run test:app:ci` |
| `terminal-emulator/` | The C multiplexer prototype. `bus/` implements the intent protocol and prints each command. It does not control panes yet. | From `terminal-emulator/`: `sh build.sh`, then `bin/test-intent` |
| `interface/` | The Python gesture state machine. It needs no camera. | See its [README](interface/README.md). Tests are in `interface/test_state_machine.py` |
| `test-model/` | The standalone Python MediaPipe recognizer used for baseline results. | See its [README](test-model/README.md) |
| `companion-app/` | An unfinished Electron UI prototype (tiling layout). Its panels are placeholders and are not connected to tmux or the recognizer. Do not treat it as the shipped companion. | See its README |
| `playground/mediapipe-example/` | The legacy checkpoint scaffold, kept for reference only. | Not part of the product |

The intent protocol, the command schema, and its meanings are in [`docs/design.md`](docs/design.md) and [`docs/commands.md`](docs/commands.md). Do not change them without review from both container owners (R-4).

CI is `.github/workflows/ci.yml` and runs the companion's tests on macOS. There is no lint, format, or security job yet. If a task needs one, ask rather than adding it.

## Still to be added

| Gap                                                                                                                    | Owner             |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------- |
| The stack for the C multiplexer and the recognizer's final language and toolchain (ADR-0001 fixes the architecture)    | Justin Lee        |
| Lint and format rules, and the config file locations                                                                   | Justin Lee        |
| Testing conventions for the C multiplexer and the Python recognizer                                                    | Justin Lee        |
| Documentation conventions: docstrings, comments, when an ADR is required                                               | Farzaan Wadiwalla |
| Known sharp edges and code not to touch                                                                                | Justin Lee        |
| Release and packaging process                                                                                          | Justin Lee        |
| The completed tool registry above                                                                                      | Tobi Kohn         |
