# Commands, Modes, and Gestures

**Status:** accepted by the team on 2026-12-01. This file answers the Sprint 3 decision "which commands the multiplexer accepts and which gestures map to them." The wire format is in [`design.md`, "Intent protocol"](design.md#intent-protocol-recognizer-to-multiplexer). Any later change to the command list changes that protocol, so it needs review from both container owners (risk R-4).

## Design goals

- **Anyone can learn it in a minute.** There are six commands, four directions, and two modes. The status line always shows the current mode.
- **Keyboard and gesture share one grammar.** Each command is a verb plus an optional direction. On the keyboard, the verb is a key and the direction is `w a s d`. For a gesture, the verb is the hand shape and the direction is where the hand points.
- **Navigation and layout only.** No gesture types, scrolls, or edits text (see Non-goals in [`requirements.md`](requirements.md)).

## Commands

| `cmd` | `dir` | Effect | Requirement |
| --- | --- | --- | --- |
| `focus` | required | Move focus to the nearest pane in `dir`. | FR-5 |
| `split_pane` | required | Split the focused pane so the new pane opens on the `dir` side, start a login shell in it, and focus it. | FR-6 |
| `close_pane` | ignored | Close the focused pane and end its process. Guarded. | FR-8 |
| `swap_pane` | required | Swap the focused pane with its nearest neighbor in `dir`. Focus follows the moved pane. | FR-17 |
| `resize_pane` | required | Move the focused pane's border in `dir` by one step: 5% of the parent split, at least 2 cells. | FR-18 |
| `zoom` | ignored | Toggle the focused pane between full-window and its place in the layout. Any layout-changing command unzooms first. | FR-16 |

`dir` is one of `left`, `right`, `up`, or `down`. A directional command with no pane in that direction does nothing and still replies `ok`.

**Not included:** `next_layout` (FR-7, Should) was left out to keep the first set minimal. FR-7 stays unmet until the team adds it back or downgrades it.

## Modes (keyboard, inside the multiplexer)

The input router holds the mode. Modes never cross the intent socket: a gesture intent runs in any mode, so the user can type, point, and keep typing. A gesture that arrives during a pending state (SPAWN, MOVE, CONFIRM) cancels that state first.

```mermaid
stateDiagram-v2
    [*] --> INSERT
    INSERT --> NAVIGATE: Shift+Tab
    NAVIGATE --> INSERT: i, Esc, or Shift+Tab
    NAVIGATE --> SPAWN: n
    SPAWN --> NAVIGATE: w/a/s/d (split_pane), any other key cancels
    NAVIGATE --> MOVE: m
    MOVE --> NAVIGATE: w/a/s/d (swap_pane), any other key cancels
    NAVIGATE --> RESIZE: r
    RESIZE --> RESIZE: w/a/s/d (resize_pane)
    RESIZE --> NAVIGATE: Esc or Enter
    NAVIGATE --> CONFIRM: x
    CONFIRM --> NAVIGATE: y (close_pane), any other key cancels
```

### INSERT (default)

Every key goes to the focused pane except **Shift+Tab**, which enters NAVIGATE.

### NAVIGATE

| Key | Action |
| --- | --- |
| `w` `a` `s` `d` | `focus` up, left, down, right |
| `n`, then `w a s d` | `split_pane` in that direction ("new") |
| `m`, then `w a s d` | `swap_pane` in that direction ("move") |
| `r`, then `w a s d` repeatedly | `resize_pane`. `Esc` or `Enter` leaves RESIZE. |
| `z` | `zoom` |
| `x`, then `y` | `close_pane`, after the status line asks `close pane? y/n` |
| `g` | Toggle gesture recognition on or off (FR-13; the owner of this toggle is open in ADR-0002) |
| `?` | Help overlay listing these keys |
| `i`, `Esc`, or Shift+Tab | Back to INSERT |

The multiplexer stays in NAVIGATE after each action, so the user can make several moves in a row. In NAVIGATE, no key reaches the pane.

### Status line

The status line always shows one of `-- INSERT --`, `-- NAVIGATE --`, `-- SPAWN: wasd --`, `-- MOVE: wasd --`, `-- RESIZE: wasd, Esc --`, or `-- close pane? y/n --`. After each command it also shows the command for at least 1 second (FR-12).

## Gestures (recognizer)

**Grammar:** the hand shape picks the command, and the direction the hand points picks `dir`. A gesture is one held pose with no sequence, so it fires within the NFR-1 latency budget. Each gesture goes through the existing state machine (stable time, release, one command per hold: FR-3 and FR-4).

| Gesture | Command | Notes |
| --- | --- | --- |
| Index finger pointed left, right, up, or down | `focus(dir)` | MediaPipe's built-in `Pointing_Up` covers only up. The direction comes from landmarks. |
| Two fingers (V) pointed in a direction | `split_pane(dir)` | The V opens into a new pane. |
| Thumb pointed in a direction | `swap_pane(dir)` | The thumb pushes the pane over. Up and down are the built-in `Thumb_Up` and `Thumb_Down`. |
| Flat open hand, fingers pointed in a direction | `resize_pane(dir)` | One step per gesture. An upright open palm is a common rest pose, so `up` uses a higher threshold (NFR-4). |
| `ILoveYou` (🤟) | `zoom` | Rarely made by accident, which helps NFR-4. |
| `Closed_Fist` held 1 s, higher threshold | `close_pane` | Depends on the open FR-8 question about whether closing by gesture belongs in the product. |

### Direction rule

1. Take the finger vector from base to tip: landmarks 5 to 8 for the index finger, 1 to 4 for the thumb, and the wrist (0) to the middle fingertip (12) for a flat hand.
2. Mirror x for the front-facing camera, so "right" is the user's right.
3. Snap the vector's angle to the nearest of the four axes. If the angle is within ±20° of a diagonal, emit nothing (FR-2).

This is geometry on landmarks the recognizer already has, so no custom model training is needed for direction. Which shape is held (one finger, V, thumb, flat hand) can come from MediaPipe's built-in labels where they exist, or from finger-extension rules on landmarks (risk R-8).

## Known sharp edges

- **Shift+Tab is taken by the multiplexer.** It sends `ESC [ Z`. zsh reverse-completion and some TUIs use that sequence, and they cannot receive it in INSERT mode. The mode key must be configurable.
- **Cmd-key bindings are impossible.** The multiplexer runs inside the user's terminal (FR-11), and macOS terminals keep Cmd shortcuts for themselves.
- **Resize fires once per hold.** Large resizes need repeated gestures. Auto-repeat while the hand is held would break FR-3 as written.

## Open items

- FR-7 (`next_layout`) is not covered.
- FR-8: whether `close_pane` gets a gesture at all (owner Havel Konda).
- ADR-0002: which process owns the recognition toggle bound to `g`.
