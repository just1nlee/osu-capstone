// Pure docking-layout logic: no DOM, so it can be unit tested. Loaded as a plain script in the page
// (exposes window.DockLayout) and as a CommonJS module in the tests.
//
// A layout is a tree. A `group` is a stack of tabbed panels. A `split` lays out two or more children
// in a row or a column, with `sizes` as fractions that add up to 1.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DockLayout = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const group = (id, panels, active = panels[0]) => ({ type: 'group', id, panels, active });
  const split = (dir, children, sizes) => ({
    type: 'split', dir, children, sizes: sizes || children.map(() => 1 / children.length),
  });

  function defaultLayout() {
    return split('row', [
      group('g1', ['sessions']),
      split('column', [group('g2', ['gestures']), group('g3', ['camera'])], [0.5, 0.5]),
    ], [0.34, 0.66]);
  }

  const groupsOf = node => (node.type === 'group' ? [node] : node.children.flatMap(groupsOf));
  const findGroup = (node, id) => groupsOf(node).find(g => g.id === id);
  const groupOfPanel = (node, panelId) => groupsOf(node).find(g => g.panels.includes(panelId));
  const maxId = node => Math.max(0, ...groupsOf(node).map(g => Number(g.id.slice(1)) || 0));

  const mapGroup = (node, id, fn) => {
    if (node.type === 'group') return node.id === id ? fn(node) : node;
    return { ...node, children: node.children.map(child => mapGroup(child, id, fn)) };
  };

  // A split inside a split of the same direction is merged into its parent, so the tree stays flat.
  function flatten(node) {
    if (node.type !== 'split') return node;
    const children = [];
    const sizes = [];
    node.children.forEach((child, i) => {
      if (child.type === 'split' && child.dir === node.dir) {
        child.children.forEach((inner, j) => { children.push(inner); sizes.push(node.sizes[i] * child.sizes[j]); });
      } else {
        children.push(child);
        sizes.push(node.sizes[i]);
      }
    });
    return { ...node, children, sizes };
  }

  // Take a panel out. Empty groups disappear, and a split left with one child collapses into it.
  function removePanel(node, panelId) {
    if (node.type === 'group') {
      if (!node.panels.includes(panelId)) return node;
      const panels = node.panels.filter(id => id !== panelId);
      if (!panels.length) return null;
      const position = Math.min(node.panels.indexOf(panelId), panels.length - 1);
      return { ...node, panels, active: node.active === panelId ? panels[position] : node.active };
    }
    const children = [];
    const sizes = [];
    node.children.forEach((child, i) => {
      const next = removePanel(child, panelId);
      if (next) { children.push(next); sizes.push(node.sizes[i]); }
    });
    if (!children.length) return null;
    if (children.length === 1) return children[0];
    const total = sizes.reduce((sum, size) => sum + size, 0);
    return flatten({ ...node, children, sizes: sizes.map(size => size / total) });
  }

  // Put `fresh` next to the target group, splitting the target's space in half.
  function insertBeside(node, targetId, fresh, dir, before) {
    if (node.type === 'group') {
      return node.id === targetId ? split(dir, before ? [fresh, node] : [node, fresh], [0.5, 0.5]) : node;
    }
    const index = node.children.findIndex(child => child.type === 'group' && child.id === targetId);
    if (index >= 0 && node.dir === dir) {
      const children = node.children.slice();
      const sizes = node.sizes.slice();
      const half = sizes[index] / 2;
      sizes[index] = half;
      const at = before ? index : index + 1;
      children.splice(at, 0, fresh);
      sizes.splice(at, 0, half);
      return { ...node, children, sizes };
    }
    return { ...node, children: node.children.map(child => insertBeside(child, targetId, fresh, dir, before)) };
  }

  // Move a panel onto a group. zone: 'center' joins its tabs; an edge splits that side of the group.
  // Returns the same object when nothing would change, so callers can tell a no-op by identity.
  function dropPanel(layout, panelId, targetId, zone) {
    const source = groupOfPanel(layout, panelId);
    const target = findGroup(layout, targetId);
    if (!source || !target) return layout;
    if (source.id === target.id && (zone === 'center' || source.panels.length === 1)) return layout;
    const without = removePanel(layout, panelId);
    if (zone === 'center') {
      return mapGroup(without, targetId, g => ({ ...g, panels: [...g.panels, panelId], active: panelId }));
    }
    if (!['left', 'right', 'top', 'bottom'].includes(zone)) return layout;
    const fresh = group('g' + (maxId(layout) + 1), [panelId]);
    const dir = zone === 'left' || zone === 'right' ? 'row' : 'column';
    return insertBeside(without, targetId, fresh, dir, zone === 'left' || zone === 'top');
  }

  const setActive = (layout, groupId, panelId) =>
    mapGroup(layout, groupId, g => (g.panels.includes(panelId) ? { ...g, active: panelId } : g));

  // Which part of a group the cursor is over: an edge band splits, the middle merges.
  // `rect` is { left, top, width, height }.
  function zoneFromPoint(rect, x, y, band = 0.25) {
    const fx = (x - rect.left) / rect.width;
    const fy = (y - rect.top) / rect.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
    const [edge, distance] = Object.entries({ left: fx, right: 1 - fx, top: fy, bottom: 1 - fy })
      .sort((a, b) => a[1] - b[1])[0];
    return distance < band ? edge : 'center';
  }

  // The area to highlight for a zone: the whole group for center, one half for an edge.
  function zoneRect(rect, zone) {
    const { left, top, width, height } = rect;
    const halfW = width / 2;
    const halfH = height / 2;
    switch (zone) {
      case 'left': return { left, top, width: halfW, height };
      case 'right': return { left: left + halfW, top, width: width - halfW, height };
      case 'top': return { left, top, width, height: halfH };
      case 'bottom': return { left, top: top + halfH, width, height: height - halfH };
      default: return { left, top, width, height };
    }
  }

  // Saved layouts come from disk, so check them before use. Every panel must appear exactly once.
  function isValidLayout(node, panelIds) {
    const seen = [];
    const ids = new Set();
    const walk = (current, depth) => {
      if (!current || typeof current !== 'object' || depth > 12) return false;
      if (current.type === 'group') {
        if (typeof current.id !== 'string' || ids.has(current.id)) return false;
        ids.add(current.id);
        if (!Array.isArray(current.panels) || !current.panels.length || !current.panels.includes(current.active)) return false;
        seen.push(...current.panels);
        return true;
      }
      if (current.type !== 'split' || !['row', 'column'].includes(current.dir)) return false;
      if (!Array.isArray(current.children) || current.children.length < 2) return false;
      if (!Array.isArray(current.sizes) || current.sizes.length !== current.children.length) return false;
      if (!current.sizes.every(size => Number.isFinite(size) && size > 0)) return false;
      return current.children.every(child => walk(child, depth + 1));
    };
    if (!walk(node, 0)) return false;
    return seen.length === panelIds.length && panelIds.every(id => seen.filter(s => s === id).length === 1);
  }

  return {
    defaultLayout, groupsOf, findGroup, groupOfPanel, removePanel, dropPanel, setActive,
    zoneFromPoint, zoneRect, isValidLayout,
  };
});
