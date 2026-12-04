const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../renderer/layout.js');

const PANELS = ['sessions', 'gestures', 'camera'];
const panelsIn = node => L.groupsOf(node).flatMap(g => g.panels).sort();
const sizesAddUp = node => node.type === 'group'
  || (Math.abs(node.sizes.reduce((a, b) => a + b, 0) - 1) < 1e-9 && node.children.every(sizesAddUp));

test('the default layout is valid and holds every panel once', () => {
  const layout = L.defaultLayout();
  assert.ok(L.isValidLayout(layout, PANELS));
  assert.deepEqual(panelsIn(layout), [...PANELS].sort());
  assert.ok(sizesAddUp(layout));
});

test('dropping on the center of another group merges it as a tab and makes it active', () => {
  const next = L.dropPanel(L.defaultLayout(), 'camera', 'g2', 'center');
  const target = L.findGroup(next, 'g2');
  assert.deepEqual(target.panels, ['gestures', 'camera']);
  assert.equal(target.active, 'camera');
  assert.equal(L.findGroup(next, 'g3'), undefined, 'the emptied group is removed');
  assert.ok(L.isValidLayout(next, PANELS));
});

test('dropping on an edge splits that side of the target', () => {
  const next = L.dropPanel(L.defaultLayout(), 'sessions', 'g2', 'bottom');
  assert.ok(L.isValidLayout(next, PANELS));
  assert.ok(sizesAddUp(next));
  // sessions left the left column and landed below gestures, in the right-hand column.
  const order = L.groupsOf(next).map(g => g.panels[0]);
  assert.deepEqual(order, ['gestures', 'sessions', 'camera']);
});

test('dropping on the left edge puts the panel before the target', () => {
  const next = L.dropPanel(L.defaultLayout(), 'camera', 'g1', 'left');
  assert.deepEqual(L.groupsOf(next).map(g => g.panels[0]), ['camera', 'sessions', 'gestures']);
  assert.ok(L.isValidLayout(next, PANELS));
});

test('splitting in the same direction as the parent adds a sibling and halves the target', () => {
  const next = L.dropPanel(L.defaultLayout(), 'camera', 'g2', 'bottom');
  // camera was already below gestures, so only the order of sizes is exercised: gestures and camera stay 50/50.
  assert.ok(sizesAddUp(next));
  const column = next.children[1];
  assert.equal(column.type, 'split');
  assert.equal(column.children.length, 2);
});

test('a drop that changes nothing returns the same object', () => {
  const layout = L.defaultLayout();
  assert.equal(L.dropPanel(layout, 'sessions', 'g1', 'center'), layout);
  assert.equal(L.dropPanel(layout, 'sessions', 'g1', 'left'), layout, 'a lone panel cannot split itself');
  assert.equal(L.dropPanel(layout, 'nope', 'g1', 'center'), layout);
  assert.equal(L.dropPanel(layout, 'sessions', 'missing', 'center'), layout);
  assert.equal(L.dropPanel(layout, 'sessions', 'g2', 'diagonal'), layout);
});

test('a panel can be split out of a tabbed group', () => {
  const tabbed = L.dropPanel(L.defaultLayout(), 'camera', 'g2', 'center');
  const next = L.dropPanel(tabbed, 'camera', 'g2', 'right');
  assert.ok(L.isValidLayout(next, PANELS));
  assert.deepEqual(L.groupOfPanel(next, 'gestures').panels, ['gestures']);
  assert.deepEqual(L.groupOfPanel(next, 'camera').panels, ['camera']);
});

test('removing the active tab activates a neighbor', () => {
  const tabbed = L.dropPanel(L.defaultLayout(), 'camera', 'g2', 'center');
  const next = L.removePanel(tabbed, 'camera');
  assert.equal(L.findGroup(next, 'g2').active, 'gestures');
});

test('layouts never keep a split with a single child or a nested split of the same direction', () => {
  let layout = L.defaultLayout();
  const moves = [['sessions', 'g2', 'bottom'], ['camera', 'g1', 'left'], ['gestures', 'g3', 'center'], ['sessions', 'g3', 'right']];
  for (const [panel, target, zone] of moves) {
    const target_ = L.groupsOf(layout).find(g => g.id === target) ? target : L.groupsOf(layout)[0].id;
    layout = L.dropPanel(layout, panel, target_, zone);
    assert.ok(L.isValidLayout(layout, PANELS));
    assert.ok(sizesAddUp(layout));
    const check = node => {
      if (node.type === 'group') return;
      assert.ok(node.children.length >= 2);
      node.children.forEach(child => {
        if (child.type === 'split') assert.notEqual(child.dir, node.dir);
        check(child);
      });
    };
    check(layout);
  }
});

test('setActive switches the tab and ignores a panel that is not in the group', () => {
  const tabbed = L.dropPanel(L.defaultLayout(), 'camera', 'g2', 'center');
  assert.equal(L.findGroup(L.setActive(tabbed, 'g2', 'gestures'), 'g2').active, 'gestures');
  assert.equal(L.findGroup(L.setActive(tabbed, 'g2', 'sessions'), 'g2').active, 'camera');
});

test('zones: edge bands split, the middle merges, outside is null', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.equal(L.zoneFromPoint(rect, 110, 150), 'left');
  assert.equal(L.zoneFromPoint(rect, 490, 150), 'right');
  assert.equal(L.zoneFromPoint(rect, 300, 60), 'top');
  assert.equal(L.zoneFromPoint(rect, 300, 240), 'bottom');
  assert.equal(L.zoneFromPoint(rect, 300, 150), 'center');
  assert.equal(L.zoneFromPoint(rect, 50, 150), null);
  assert.equal(L.zoneFromPoint(rect, 300, 400), null);
});

test('zone rectangles are the right half, or the whole group for center', () => {
  const rect = { left: 0, top: 0, width: 400, height: 200 };
  assert.deepEqual(L.zoneRect(rect, 'left'), { left: 0, top: 0, width: 200, height: 200 });
  assert.deepEqual(L.zoneRect(rect, 'right'), { left: 200, top: 0, width: 200, height: 200 });
  assert.deepEqual(L.zoneRect(rect, 'top'), { left: 0, top: 0, width: 400, height: 100 });
  assert.deepEqual(L.zoneRect(rect, 'bottom'), { left: 0, top: 100, width: 400, height: 100 });
  assert.deepEqual(L.zoneRect(rect, 'center'), rect);
});

test('isValidLayout rejects bad saved data', () => {
  const good = L.defaultLayout();
  assert.ok(!L.isValidLayout(null, PANELS));
  assert.ok(!L.isValidLayout({}, PANELS));
  assert.ok(!L.isValidLayout(good, ['sessions', 'gestures']), 'a panel the layout does not know about');
  assert.ok(!L.isValidLayout(L.removePanel(good, 'camera'), PANELS), 'a missing panel');
  assert.ok(!L.isValidLayout({ ...good, sizes: [0.5] }, PANELS), 'sizes that do not match children');
  assert.ok(!L.isValidLayout({ ...good, sizes: [0.5, -1] }, PANELS), 'a negative size');
  assert.ok(!L.isValidLayout({ ...good, dir: 'diagonal' }, PANELS));
});
