const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SNAP_ACTIONS, computeSnap, zoneForPoint } = require('../electron/snap.cjs');

// Odd sizes and a non-zero origin (a second display, or one below the menu bar) catch rounding and offset bugs.
const areas = [
  { x: 0, y: 25, width: 1440, height: 875 },
  { x: 1440, y: 0, width: 1921, height: 1081 },
  { x: -1280, y: 23, width: 1279, height: 777 },
];

const right = b => b.x + b.width;
const bottom = b => b.y + b.height;
const inside = (b, a) => b.x >= a.x && b.y >= a.y && right(b) <= right(a) && bottom(b) <= bottom(a);

test('every snap action stays inside the display area', () => {
  for (const area of areas) {
    for (const action of SNAP_ACTIONS) {
      const bounds = computeSnap(action, area, { width: 720, height: 460 });
      assert.ok(inside(bounds, area), action + ' left the area ' + JSON.stringify(area));
      assert.ok(bounds.width > 0 && bounds.height > 0, action + ' has no size');
    }
  }
});

test('left and right halves tile the area exactly', () => {
  for (const area of areas) {
    const left = computeSnap('left-half', area);
    const rightHalf = computeSnap('right-half', area);
    assert.equal(right(left), rightHalf.x, 'gap or overlap between halves');
    assert.equal(left.width + rightHalf.width, area.width);
    assert.equal(right(rightHalf), right(area));
  }
});

test('top and bottom halves tile the area exactly', () => {
  for (const area of areas) {
    const top = computeSnap('top-half', area);
    const bottomHalf = computeSnap('bottom-half', area);
    assert.equal(bottom(top), bottomHalf.y);
    assert.equal(top.height + bottomHalf.height, area.height);
    assert.equal(bottom(bottomHalf), bottom(area));
  }
});

test('four corners tile the area exactly', () => {
  for (const area of areas) {
    const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(a => computeSnap(a, area));
    const total = corners.reduce((sum, b) => sum + b.width * b.height, 0);
    assert.equal(total, area.width * area.height);
  }
});

test('three thirds cover the width without gaps', () => {
  for (const area of areas) {
    const [a, b, c] = ['left-third', 'center-third', 'right-third'].map(x => computeSnap(x, area));
    assert.equal(right(a), b.x);
    assert.equal(right(b), c.x);
    assert.equal(right(c), right(area));
  }
});

test('maximize fills the usable area', () => {
  for (const area of areas) assert.deepEqual(computeSnap('maximize', area), area);
});

test('center keeps the current size and centers it', () => {
  const area = { x: 0, y: 25, width: 1440, height: 875 };
  const bounds = computeSnap('center', area, { width: 720, height: 460 });
  assert.equal(bounds.width, 720);
  assert.equal(bounds.height, 460);
  assert.equal(bounds.x, 360);
  assert.equal(bounds.y, 25 + Math.floor((875 - 460) / 2));
});

test('center caps a window that is larger than the area', () => {
  const area = { x: 0, y: 0, width: 800, height: 600 };
  assert.deepEqual(computeSnap('center', area, { width: 2000, height: 2000 }), area);
});

test('an unknown action throws', () => {
  assert.throws(() => computeSnap('diagonal', areas[0]), /Unknown snap action/);
});

// Drag zones, like macOS: edges give halves, corners give quarters, the top edge maximizes.
const screen = { x: 0, y: 0, width: 1440, height: 900 };

test('dragging to a side edge previews a half', () => {
  assert.equal(zoneForPoint({ x: 0, y: 450 }, screen), 'left-half');
  assert.equal(zoneForPoint({ x: 1439, y: 450 }, screen), 'right-half');
});

test('dragging to the top edge maximizes, and near a corner makes a quarter', () => {
  assert.equal(zoneForPoint({ x: 700, y: 0 }, screen), 'maximize');
  assert.equal(zoneForPoint({ x: 40, y: 0 }, screen), 'top-left');
  assert.equal(zoneForPoint({ x: 1400, y: 0 }, screen), 'top-right');
});

test('dragging into a corner on a side edge makes a quarter', () => {
  assert.equal(zoneForPoint({ x: 0, y: 30 }, screen), 'top-left');
  assert.equal(zoneForPoint({ x: 0, y: 880 }, screen), 'bottom-left');
  assert.equal(zoneForPoint({ x: 1439, y: 880 }, screen), 'bottom-right');
});

test('the middle of the screen and the middle of the bottom edge do not snap', () => {
  assert.equal(zoneForPoint({ x: 700, y: 450 }, screen), null);
  assert.equal(zoneForPoint({ x: 700, y: 899 }, screen), null);
});

test('an edge that touches another display does not snap', () => {
  assert.equal(zoneForPoint({ x: 0, y: 450 }, screen, { left: true }), null);
  assert.equal(zoneForPoint({ x: 1439, y: 450 }, screen, { right: true }), null);
});

test('drag zones work on a display with an offset origin', () => {
  const second = { x: 1440, y: -200, width: 1920, height: 1080 };
  assert.equal(zoneForPoint({ x: 1440, y: 300 }, second), 'left-half');
  assert.equal(zoneForPoint({ x: 2000, y: -200 }, second), 'maximize');
});
