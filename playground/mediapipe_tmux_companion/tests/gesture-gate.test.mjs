import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestureDispatch, createGestureGate, gestureDefaults } from '../renderer/gesture-gate.js';

test('FR-2/3: short or low-confidence poses do not fire, held poses fire once', () => {
  const gate = createGestureGate();
  const pose = { label: 'Thumb_Up', score: 0.9, mapped: true };
  const step = (timestampMs, sample = pose) => gate.step({ ...sample, timestampMs }).fired;
  const neutral = { label: 'None', score: 1, mapped: false };
  assert.equal(step(0, { ...pose, score: 0.69 }), undefined);
  assert.equal(step(100), undefined);
  assert.equal(step(300), 'Thumb_Up');
  assert.equal(step(1600), undefined);
  assert.equal(step(1800, neutral), undefined);
  assert.equal(step(2000, neutral), undefined);
  assert.equal(step(2200), undefined);
  assert.equal(step(2400), 'Thumb_Up');
});

test('FR-8: a close gesture fires once on stabilization and needs release after a reset', () => {
  const fired = [];
  const router = createGestureDispatch({
    getBinding: label => label === 'Closed_Fist' ? { label: 'Close Pane' } : null,
    getSettings: () => ({ ...gestureDefaults, cooldown: 0 }),
    canAct: () => true,
    onAction: (...args) => fired.push(args),
    onDecision: () => {},
  });
  const neutral = timestampMs => router.sample({ timestampMs, score: 0 });
  const pose = timestampMs => router.sample({ timestampMs, label: 'Closed_Fist', score: 0.99 });
  neutral(0); neutral(200);
  pose(400);
  assert.deepEqual(fired, []);
  pose(600);
  assert.deepEqual(fired, [['Closed_Fist']]);
  router.reset();
  pose(800); pose(1000);
  assert.equal(fired.length, 1);
  neutral(1200); neutral(1400);
  pose(1600); pose(1800);
  assert.deepEqual(fired, [['Closed_Fist'], ['Closed_Fist']]);
});
