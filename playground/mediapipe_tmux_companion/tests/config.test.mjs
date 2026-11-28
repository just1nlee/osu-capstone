import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, unlink, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gestureLabels } from '../shared/config.js';
import { openSettings } from '../electron/settings.cjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'companion-settings-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('FR-15: each session saves its own mappings and recognition preference', async t => {
  const directory = await fixture(t);
  const store = await openSettings(directory);
  const work = store.read('work');
  const side = store.read('side');
  assert.deepEqual(Object.keys(work.profile.gestures), gestureLabels);
  assert.ok(Object.values(work.profile.gestures).every(row => !row.enabled && row.actionId === null));
  work.profile.gestures.Thumb_Up = { enabled: true, actionId: 'next_pane' };
  assert.equal((await store.saveGestures('work', work.revision, work.profile.gestures)).ok, true);
  assert.equal((await store.saveGestures('side', side.revision, side.profile.gestures)).code, 'stale_mapping');
  assert.equal((await store.setEnabled('side', false)).ok, true);

  const reopened = await openSettings(directory);
  assert.deepEqual(reopened.read('work').profile.gestures.Thumb_Up, { enabled: true, actionId: 'next_pane' });
  assert.equal(reopened.read('work').profile.enabled, true);
  assert.deepEqual(reopened.read('side').profile.gestures.Thumb_Up, { enabled: false, actionId: null });
  assert.equal(reopened.read('side').profile.enabled, false);
});

test('FR-15: custom functions survive restart and deleting one clears its mappings', async t => {
  const directory = await fixture(t);
  const store = await openSettings(directory);
  const created = await store.saveFunction({ label: 'Tile', command: 'tmux select-layout tiled' });
  assert.equal(created.ok, true);
  const work = store.read('work');
  const definition = work.functions.find(item => item.custom);
  assert.equal(definition.label, 'Tile');
  work.profile.gestures.Victory = { enabled: true, actionId: definition.id };
  assert.equal((await store.saveGestures('work', work.revision, work.profile.gestures)).ok, true);
  const reopened = await openSettings(directory);
  assert.equal(reopened.read('side').functions.find(item => item.id === definition.id).command, 'tmux select-layout tiled');
  assert.equal((await reopened.saveFunction({ ...definition, label: 'Tile panes' })).ok, true);
  assert.equal(reopened.read('work').profile.gestures.Victory.actionId, definition.id);
  assert.equal(reopened.read('work').functions.find(item => item.id === definition.id).label, 'Tile panes');
  assert.equal((await reopened.deleteFunction(definition.id)).ok, true);
  assert.deepEqual(reopened.read('work').profile.gestures.Victory, { enabled: false, actionId: null });
  assert.deepEqual((await openSettings(directory)).read('work').profile.gestures.Victory,
    { enabled: false, actionId: null });
});

test('FR-15: existing mappings are imported as disabled suggestions and the old file is retained', async t => {
  const directory = await fixture(t);
  const filename = join(directory, 'gesture-mappings.v1.json');
  const gestures = Object.fromEntries(gestureLabels.map(label => [label, { enabled: false, binding: null }]));
  gestures.Thumb_Up = { enabled: true, binding: { command: 'select-pane', mode: 'guided', options: {}, args: [] } };
  gestures.Thumb_Down = { enabled: true, binding: { command: 'run-shell', mode: 'advanced', options: {}, args: ['echo hello'] } };
  const contents = JSON.stringify({ version: 1, gestures });
  await writeFile(filename, contents);
  const store = await openSettings(directory);
  assert.deepEqual(store.read('work').profile.gestures.Thumb_Up, { enabled: false, actionId: 'next_pane' });
  assert.deepEqual(store.read('work').profile.gestures.Thumb_Down, { enabled: false, actionId: null });
  assert.equal((await store.setEnabled('work', false)).ok, true);
  assert.equal(await readFile(filename, 'utf8'), contents);
});

test('FR-15: an invalid saved file or a failed write preserves the prior settings', async t => {
  const directory = await fixture(t);
  const filename = join(directory, 'gesture-mappings.v2.json');
  await writeFile(filename, '{broken');
  const store = await openSettings(directory);
  assert.ok(store.read('work').notice);
  assert.equal(await readFile(filename, 'utf8'), '{broken');
  const saved = await store.setEnabled('work', false);
  assert.equal(saved.ok, true);
  await unlink(filename);
  await mkdir(filename);
  assert.equal((await store.setEnabled('work', true)).ok, false);
  assert.equal(store.read('work').profile.enabled, false);
  assert.equal(store.read('work').revision, saved.revision);
});
