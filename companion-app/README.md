# companion-app

A Raycast-style launcher for the gesture-controlled terminal multiplexer. This is the first step: a clean window plus window-snapping. It is separate from the `playground/mediapipe_tmux_companion` experiment and does not depend on it.

## Run

```bash
cd companion-app
npm install
npm start
```

Press `Ctrl+Option+Space` to show or hide the window. Type to filter, `↑`/`↓` to move, `Enter` to run, `Esc` to clear (then hide).

**Drag to snap.** Drag the panel by the strip at its top. Move the cursor to a screen edge and a preview shows where it will land: left or right edge for a half, a corner for a quarter, the top edge to maximize. Release to snap. Dragging a snapped window away gives back its original size. An edge shared with another display does not snap.

**Workspace.** The app opens on the Workspace tab, which (`Cmd+1` Workspace, `Cmd+2` Actions) holds dockable panels, like LeetCode's. Drag a panel's tab: the middle of another panel merges it as a tab, an edge splits. A blue box shows where it will land, `Esc` cancels, and Reset layout restores the default. The layout is saved between runs. The panels (Sessions, Gestures, Camera) are placeholders for now.

## Test

```bash
npm test
```

Covers the snapping math in `electron/snap.cjs` (halves, quarters, thirds, maximize, center) on odd sizes and offset displays, and the dock layout rules in `renderer/layout.js`.

## Layout

| Path | Role |
| --- | --- |
| `electron/main.cjs` | Window, global hotkey, IPC. Applies snaps with `setBounds` on the display the window is on. |
| `electron/snap.cjs` | Pure snapping math. No Electron imports. |
| `electron/actions.cjs` | The command list. `snap` actions work now; `soon` actions are placeholders. |
| `electron/preload.cjs` | The three methods the page can call. |
| `renderer/layout.js`, `dock.js` | Dock layout rules (pure) and the workspace UI. |
| `renderer/` | Plain HTML, CSS and JS. No build step. |

## Not built yet

- Snapping other apps' windows (needs macOS Accessibility permission).
- Multiplexer actions (Next Pane, Split Right) and gesture input.
