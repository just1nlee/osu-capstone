# Risks

Project 60: Vision-Based Gesture Control for Terminal Multiplexers. CS 461/462, Oregon State University, 2026 to 2027. Mentor: Prof. Alexander Guyer.

This is the project's only risk register. It is reviewed at every sprint planning; a risk whose trigger fires becomes an issue on the board, and its entry points at that issue.

**Objective:** a developer at an ordinary laptop navigates and rearranges terminal panes by hand gesture while the keyboard stays for typing, starting with a walking skeleton that installs from GitHub Releases on a machine outside the team by fall week 10.

**Rank:** likelihood/impact, each high, medium, or low (H/M/L), with the reason in parentheses. Sorted with the highest combination first.

## Open

**R-1** team, H/H (repository work began in week 5; the week 10 deployment is a graded milestone).
Repository work started in fall week 5, leaving five weeks for the walking skeleton; if it is not running end to end by week 10, the deployment milestone at Repo Checkpoint 2 is missed. As of 2026-12-06 the tmux companion runs end to end (demo videos in `docs/assignments/sprint-notes-4.md`); the install by someone outside the team is the remaining step.

- Owner: Havel Konda
- Mitigate: cut the skeleton to the thinnest slice (one gesture produces one intent that moves focus between two panes), and keep only skeleton work on the Sprint 2 board.
- Trigger: no one outside the team has installed the release by the Repo Checkpoint 2 deadline, 2026-12-06.

**R-2** technical, M/H (the repository contains only a limited single-environment baseline; three-laptop results are not documented).
The available webcam results do not establish accuracy under normal lighting and viewing angles across the team's laptops; poor hand tracking would cause misfires and undermine the objective.

- Status (2026-12-06): the repository does not document completion of the three-laptop spike due 2026-11-17. [`baseline-model-results.md`](../test-model/baseline-model-results.md) contains one limited live-stream sample: 334 predictions over about 43.3 seconds, with a provisional 12/15 attempt estimate for `Closed_Fist`; the other gesture rows are estimates. The log lacks attempt IDs and presentation timestamps, and it does not measure end-to-end latency or results across multiple laptops. The committed evidence is insufficient to determine whether the spike was completed elsewhere.
- Owner: Farzaan Wadiwalla
- Mitigate: repeat the [baseline test plan](../test-model/baseline-test-plan.md) on three laptops, recording attempt-level results and timestamps without saving camera frames.
- Contingency: shrink the gesture set to the most separable poses.
- Trigger: the spike is not done by 2026-11-17, or it shows poses the classifier cannot separate.

**R-3** technical, M/H (no confirm step by design; closing a pane ends its process).
Gestures execute the moment they are recognized; a false positive on a destructive intent closes a pane and kills whatever was running in it.

- Status (2026-12-06): FR-8 is listed as open in [`requirements.md`](requirements.md), with the decision assigned to Havel. [`commands.md`](commands.md) describes a one-second `Closed_Fist` hold and a higher threshold; the Sprint 3 note reports that hold in the tmux prototype. I found no measured destructive threshold, controlled false-positive test, or report of unintended closes in the repository; this does not establish whether such testing or incidents occurred outside it.
- Owner: Farzaan Wadiwalla
- Mitigate: open-set rejection, so low-confidence or unknown poses emit no intent, and a higher confidence threshold for destructive intents than for navigation.
- Trigger: any unintended destructive intent during team testing.

**R-4** technical, M/H (three components build against it; expensive to reverse).
The intent schema is the contract between the recognizer and the multiplexer; an unreviewed change breaks one side silently and forces rework on both.

- Status (2026-12-06): the repository has no snapshot test for a canonical schema file, the gap identified by the 2026-11-10 trigger. The protocol is described in [`design.md`](design.md) and [`commands.md`](commands.md), and implemented in the C intent header; the header and command table have CODEOWNERS entries. The repository documentation does not confirm that GitHub's "Require review from Code Owners" setting is enabled, and the documented branch rule requires only one approval. The repository evidence therefore shows partial mitigation; it cannot establish whether additional controls were configured elsewhere.
- Owner: Farzaan Wadiwalla
- Mitigate: keep the schema in one versioned file, add a snapshot test that fails on any change to it, and require review from both component owners. CODEOWNERS routes reviews to both owners, but the current branch rule requires only one approval, so it does not enforce both-owner approval by itself.
- Trigger: no schema file with its snapshot test by 2026-11-10, or a schema change merged without both owners' review.

**R-5** technical, M/H (nobody on the team has written a VT parser; the C terminal core is the largest unknown in the winter systems work).
The custom C terminal core (PTY handling and VT parsing) is the largest unknown in the systems work. As of 2026-12-06, `terminal-emulator/main.c` runs one shell in a PTY and has no escape-sequence parser, so the 2026-11-24 trigger below fired. The fall walking skeleton now ships through the tmux companion, which takes the parser off the fall critical path; it becomes critical in winter, when our own multiplexer replaces tmux as the target.

- Owner: Justin Lee
- Mitigate: the fall skeleton targets tmux, so the parser is off the fall critical path.
- Contingency: vendor libvterm or libghostty-vt for parsing and keep custom C work in the PTY and layout layers.
- Trigger: the first winter sprint plan has no assigned work for the parser or for vendoring a library.

**R-7** team, M/M (one owner for the systems side; reviews spread the knowledge).
All multiplexer and terminal core work is owned by one person; if they are away, the systems side stalls and nobody else can review or fix it.

- Owner: Justin Lee
- Mitigate: a teammate reviews every systems pull request, and docs/design.md and AGENTS.md describe the systems layer well enough for someone else to continue. In sprint 4, Tobi Kohn reviewed and approved the extended command bus (PR #53), and AGENTS.md now lists the layout and the build and test commands for `terminal-emulator/`.
- Trigger: a systems pull request waits more than three days for a review.

**R-8** team, M/M (pretrained models cover the hard part; the classifier is still new to us).
No team member has prior computer vision or ML experience; if the classifier takes longer to learn than planned, gesture work slips behind the multiplexer.

- Status (2026-12-06): the original 2026-11-20 trigger date passed. Its wording predates the 2026-12-01 selection of a custom landmark classifier and does not distinguish it from MediaPipe's stock classifier. The repository contains stock-model baseline results but no evidence that the selected landmark classifier has been trained or evaluated; work outside the repository is not reflected here.
- Owner: Farzaan Wadiwalla
- Mitigate: reuse pretrained MediaPipe hand tracking and train a small classifier on landmarks under [RFC-002 Option B](adr/0003-landmark-gesture-classifier.md), selected 2026-12-01. Keep the stock classifier as the baseline and ask the mentor for reading on open-set rejection.
- Trigger: no classifier recognizing two poses by 2026-11-20.

**R-9** technical, M/M (macOS warns on or blocks unsigned apps; a workaround exists).
Unsigned macOS builds are blocked or warned against by Gatekeeper. The fall release runs from source (Node.js, tmux, and a model download), so it ships no `.app` and this risk does not affect the fall install. It returns when the team packages an installable app.

- Owner: Justin Lee
- Accept for fall, because the workaround is one documented step for the installer.
- Contingency: release notes give the steps to open an unsigned build.
- Start by: before the first packaged build in winter, decide whether to request an Apple Developer Program account ($99/year) for signing. The earlier date of 2026-12-04 passed without a decision.

**R-10** business, M/M (unconfirmed; the objective depends on it).
Nobody outside the team has tried gesture control of panes as of 2026-12-06; if gestures are slower or more tiring than keyboard shortcuts, users keep the keyboard and the project's value is unproven. The Definition of Shipped names the evaluators and the winter sessions that will test this.

- Owner: Havel Konda
- Mitigate: scope gestures to navigation and layout only; run a timed comparison against keyboard shortcuts in winter user sessions.
- Trigger: the first user session finds gestures slower for the core flow.

**R-11** team, H/L (holiday week; a release candidate a week early absorbs it).
Week 9 is Thanksgiving week, reducing team capacity right before the week 10 deployment.

- Owner: Havel Konda
- Mitigate: cut a release candidate by the end of week 8 and keep week 9 for fixes only. The first pre-release, built from the Repo Checkpoint 2 commit, is now the release candidate.
- Trigger: no release candidate by 2026-11-22. This fired: the GitHub Releases page was empty on 2026-12-06.

**R-12** business, L/H (the mentor is responsive; the checkpoint milestone depends on it).
The project is student-proposed, so the production target (the week 10 release installable from GitHub Releases on a machine outside the team) needs the mentor's agreement. Prof. Guyer reviews the team's sprints at the biweekly mentor meetings and has agreed to the target. The tmux companion, not the C multiplexer, is now the fall walking skeleton, as recorded in docs/design.md.

- Asked: Prof. Alexander Guyer, by Justin Lee, 2026-11-01, over Teams.
- Owner: Justin Lee
- Mitigate: keep a dated written record of the agreement (meeting note, email, or Teams message) for the Definition of Shipped.
- Trigger: the mentor changes the target, or the written record does not exist by the Definition of Shipped deadline in winter week 3.

**R-13** business, L/H (one volunteer needed; the deployment evidence depends on it).
Deployment evidence at Repo Checkpoint 2 requires someone outside the team to install the build on their own machine; without a volunteer, deployment cannot be shown. As of 2026-12-06 no outside install has happened; the install is the last step before submission.

- Start by: 2026-12-06, ask the mentor or a classmate outside the team. The earlier start-by of 2026-11-22 passed.
- Owner: Havel Konda
- Mitigate: line up two volunteers in case one is unavailable.
- Trigger: no confirmed volunteer by 2026-11-29.

**R-14** technical, L/H (exposure of camera data, datasets, or secrets).
The repository is public. Uploading a secret or dataset would expose it immediately, including a dataset that contains only landmarks.

- Owner: Tobi Kohn
- Status: open, reviewed 2026-12-06. The tmux companion processes camera frames in memory and has no capture export. GitHub secret scanning and push protection are enabled for the repository.
- Mitigate: if capture is added, save only MediaPipe landmark sequences. Keep all saved user data and training and test datasets out of Git, use ignored `data/` or `datasets/` directories for local data, and store secrets in ignored `.env` files. See [CONTRIBUTING.md](../CONTRIBUTING.md#security-data--secrets).
- Trigger: a secret-scanning alert, any credential, camera capture, or dataset staged for Git or found in a PR, or any app code path that saves or transmits a camera frame.

**R-15** business, L/M (rules for testing with people outside the team are unconfirmed; winter testing depends on them).
Winter user sessions involve people outside the team; if the course requires an approval for that and it is not requested in time, user testing slips.

- Start by: 2026-12-08, ask the course instructors what approval user testing needs. The earlier start-by of 2026-12-04 passed.
- Owner: Havel Konda
- Trigger: no answer from the instructors by the first week of winter term.

**R-17** technical, H/M (found in sprint 4; the end-to-end demo on our own multiplexer depends on it).
The tmux experiment showed that gesture control of a multiplexer works, but every finding comes from tmux. The C multiplexer's layout tree and pane focus are not built, and the Python recognizer has never been connected to the command bus. These pieces were built separately and have never run together. Winter break comes right before this step, so context could fade.

- Owner: Justin Lee
- Mitigate: connect the recognizer to the command bus early in winter, before adding commands, and keep docs/design.md and AGENTS.md current so context survives the break.
- Trigger: no gesture has moved focus in our own multiplexer by the end of the first winter sprint.

## Safety net plan

### Review gates on changes that are expensive to undo

| Gate                                                                                                   | Covers                  | Lands      |
| ------------------------------------------------------------------------------------------------------ | ----------------------- | ---------- |
| GitHub's [main ruleset](https://github.com/just1nlee/osu-capstone/rules/25840210) requires a PR and one approval and blocks force-pushes | Updates subject to the ruleset | Active. Actors with bypass permission can skip enforcement. |
| [Definition of Done](../CONTRIBUTING.md#definition-of-done) requires passing CI before merge           | Every change            | Team policy. GitHub does not enforce a required status check as of 2026-12-06. |
| CODEOWNERS entries on the intent source, header, and command table (`.github/CODEOWNERS`); enforcement setting not verified | Review routing for the intent protocol (R-4) | Entries added 2026-12-06 |
| CODEOWNERS on `.github/workflows/` and `CONTRIBUTING.md`, requiring the Quality Owner's review          | CI and release changes  | 2026-12-06 |

GitHub accepted the direct docs push in commit [`7d6e92c`](https://github.com/just1nlee/osu-capstone/commit/7d6e92c) while the local docs branch tracked `origin/main`. [PR #57](https://github.com/just1nlee/osu-capstone/pull/57) reverted it. The [contribution workflow](../CONTRIBUTING.md#pull-requests--reviews) requires feature branches and one approving review. The repository owner can enforce that workflow for everyone by removing bypass entries from the ruleset.

### Where changes are exercised before they reach users

1. **Every pull request:** Companion CI runs the companion's unit tests, real-tmux integration tests, Electron smoke test (synthetic recognizer) and settings migration tests on macOS, and a `c-tests` job builds `terminal-emulator/` and runs the 101 intent protocol checks. The [manual demo check](../playground/mediapipe_tmux_companion/README.md#verify) exercises the camera and embedded terminal on a disposable tmux session.
2. **Pre-release builds:** each release candidate is published to GitHub Releases marked as a pre-release and installed on a team laptop other than the author's before it is promoted to a full release. The first pre-release is the Repo Checkpoint 2 build.

### How a bad change is undone

1. **Bad merge on `main`:** revert the pull request with `git revert`, open the revert as its own pull request, and merge once CI passes. Nobody force-pushes `main`. In place.
2. **Bad release:** mark the release as a pre-release so it is no longer the latest, and point the release notes at the previous good tag. Tags and release builds are never deleted or rewritten. In effect from the first pre-release.
3. **Bad intent schema change:** the schema carries a version, and each side rejects messages with a version it does not know rather than guessing, so reverting the schema pull request rolls both components back together. The intent protocol carries a version today; the snapshot test of a schema file (R-4) is not built yet.

## Closed

**R-6** Architecture undecided: closed 2026-10-28. The team accepted RFC-001, the hybrid (C multiplexer, headless recognizer, optional Electron companion app), recorded in ADR-0001.

**R-16** Instruction team read access to the repository: not needed, because the repository is public.
