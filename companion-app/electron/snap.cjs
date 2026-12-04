// Pure window-snapping math. No Electron imports, so it can be unit tested.
// `area` is a display's usable area ({ x, y, width, height }), which excludes the menu bar and Dock.

const SNAP_ACTIONS = Object.freeze([
  'left-half', 'right-half', 'top-half', 'bottom-half',
  'top-left', 'top-right', 'bottom-left', 'bottom-right',
  'left-third', 'center-third', 'right-third',
  'maximize', 'center',
]);

// The second piece always takes the remainder, so two halves tile the area with no gap or overlap.
function computeSnap(action, area, current = {}) {
  const { x, y, width: w, height: h } = area;
  const lw = Math.floor(w / 2);
  const lh = Math.floor(h / 2);
  const tw = Math.floor(w / 3);

  switch (action) {
    case 'left-half': return { x, y, width: lw, height: h };
    case 'right-half': return { x: x + lw, y, width: w - lw, height: h };
    case 'top-half': return { x, y, width: w, height: lh };
    case 'bottom-half': return { x, y: y + lh, width: w, height: h - lh };
    case 'top-left': return { x, y, width: lw, height: lh };
    case 'top-right': return { x: x + lw, y, width: w - lw, height: lh };
    case 'bottom-left': return { x, y: y + lh, width: lw, height: h - lh };
    case 'bottom-right': return { x: x + lw, y: y + lh, width: w - lw, height: h - lh };
    case 'left-third': return { x, y, width: tw, height: h };
    case 'center-third': return { x: x + tw, y, width: tw, height: h };
    case 'right-third': return { x: x + 2 * tw, y, width: w - 2 * tw, height: h };
    case 'maximize': return { x, y, width: w, height: h };
    case 'center': {
      // Keep the current size (capped to the area) and center it.
      const width = Math.min(current.width ?? Math.round(w * 0.6), w);
      const height = Math.min(current.height ?? Math.round(h * 0.7), h);
      return { x: x + Math.floor((w - width) / 2), y: y + Math.floor((h - height) / 2), width, height };
    }
    default:
      throw new Error('Unknown snap action: ' + action);
  }
}

// Which snap zone a dragged window should preview, from the cursor position on a display.
// `bounds` is the full display bounds (the cursor can reach the very edge, including the menu bar).
// `blocked` marks an edge that touches another display, so crossing to it does not snap.
const EDGE = 8;
const CORNER = 120;

function zoneForPoint(point, bounds, blocked = {}, edge = EDGE, corner = CORNER) {
  const { x, y, width, height } = bounds;
  const atLeft = !blocked.left && point.x <= x + edge;
  const atRight = !blocked.right && point.x >= x + width - 1 - edge;
  const atTop = !blocked.top && point.y <= y + edge;
  const atBottom = !blocked.bottom && point.y >= y + height - 1 - edge;
  const nearTop = point.y <= y + corner;
  const nearBottom = point.y >= y + height - 1 - corner;
  const nearLeft = point.x <= x + corner;
  const nearRight = point.x >= x + width - 1 - corner;

  if (atLeft) return nearTop ? 'top-left' : nearBottom ? 'bottom-left' : 'left-half';
  if (atRight) return nearTop ? 'top-right' : nearBottom ? 'bottom-right' : 'right-half';
  if (atTop) return nearLeft ? 'top-left' : nearRight ? 'top-right' : 'maximize';
  if (atBottom) return nearLeft ? 'bottom-left' : nearRight ? 'bottom-right' : null;
  return null;
}

module.exports = { SNAP_ACTIONS, computeSnap, zoneForPoint };
