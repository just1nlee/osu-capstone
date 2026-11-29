const { mkdir, readFile, writeFile, rename, unlink } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { gestureLabels, validateMappings } = require('../shared/config.js');
const { builtInFunctions, validateCustomFunction } = require('../shared/functions.js');

const fail = (code, message) => ({ ok: false, code, message });
const defaultSettings = () => ({ version: 2, profiles: {}, customFunctions: [] });
const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const allFunctions = state => [...builtInFunctions, ...state.customFunctions.map(item => ({ ...item, custom: true }))];

function validateGestures(value, functions) {
  if (!isObject(value) || Object.keys(value).length !== gestureLabels.length) {
    return fail('invalid_mappings', 'Expected one mapping for each gesture.');
  }
  const entries = [];
  for (const label of gestureLabels) {
    const row = value[label];
    if (!isObject(row) || typeof row.enabled !== 'boolean'
        || (row.actionId === null ? row.enabled : !functions.some(item => item.id === row.actionId))) {
      return fail('invalid_mapping', 'Choose an available function for ' + label + '.');
    }
    entries.push([label, { enabled: row.enabled, actionId: row.actionId }]);
  }
  return { ok: true, gestures: Object.fromEntries(entries) };
}

function validateSettings(value) {
  if (value?.version !== 2 || !Array.isArray(value.customFunctions) || !isObject(value.profiles)) return null;
  const state = defaultSettings();
  const ids = new Set();
  for (const item of value.customFunctions) {
    const result = validateCustomFunction(item);
    if (!result.ok || ids.has(result.definition.id)) return null;
    ids.add(result.definition.id);
    state.customFunctions.push(result.definition);
  }
  const functions = allFunctions(state);
  const profiles = [];
  for (const [key, profile] of Object.entries(value.profiles)) {
    if (typeof profile?.enabled !== 'boolean') return null;
    const result = validateGestures(profile.gestures, functions);
    if (!result.ok) return null;
    profiles.push([key, { enabled: profile.enabled, gestures: result.gestures }]);
  }
  state.profiles = Object.fromEntries(profiles);
  return state;
}

const legacyActions = new Map([
  ['select-pane', 'next_pane'], ['split-window', 'split_below'], ['next-layout', 'cycle_layout'],
  ['new-window', 'new_window'], ['next-window', 'next_window'], ['previous-window', 'previous_window'],
  ['kill-pane', 'close_pane'], ['kill-window', 'close_window'], ['break-pane', 'break_pane'],
]);

function legacyAction(binding) {
  if (binding?.mode !== 'guided') return null;
  if (['move-pane', 'join-pane'].includes(binding.command) && binding.options.destination === 'next-window') {
    // Both spellings referred to the same tmux operation.
    return 'move_pane_next_window';
  }
  return Object.keys(binding.options).length ? null : legacyActions.get(binding.command) ?? null;
}

async function readLegacy(directory) {
  try {
    const saved = JSON.parse(await readFile(join(directory, 'gesture-mappings.v1.json'), 'utf8'));
    const result = validateMappings(saved);
    if (result.ok) return result.mappings.gestures;
  } catch {
    // With no readable old settings, brand-new profiles start unassigned.
  }
  return null;
}

async function openSettings(directory) {
  await mkdir(directory, { recursive: true });
  const filename = join(directory, 'gesture-mappings.v2.json');
  let state = defaultSettings();
  let revision = 0;
  let notice;
  const legacy = await readLegacy(directory);
  // The old file had no session identity, so migrated suggestions start disabled.
  const newProfile = () => ({
    enabled: true,
    gestures: Object.fromEntries(gestureLabels.map(label => [
      label, { enabled: false, actionId: legacyAction(legacy?.[label].binding) },
    ])),
  });
  try {
    const loaded = validateSettings(JSON.parse(await readFile(filename, 'utf8')));
    if (!loaded) throw new Error('Invalid settings');
    state = loaded;
  } catch (error) {
    if (error.code !== 'ENOENT') notice = 'Saved settings could not be read. The saved file is still on disk.';
  }

  function profileFor(key) {
    return Object.hasOwn(state.profiles, key) ? state.profiles[key] : newProfile();
  }

  const read = key => ({
    profile: key ? structuredClone(profileFor(key)) : null,
    functions: structuredClone(allFunctions(state)),
    revision,
    ...(notice && { notice }),
  });

  let pending = Promise.resolve();

  function update(makeChange) {
    const result = pending.then(async () => {
      const change = makeChange();
      if (!change.ok) return change;
      const temporary = join(directory, '.mappings-' + randomUUID() + '.tmp');
      try {
        await writeFile(temporary, JSON.stringify(change.state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
        await rename(temporary, filename);
      } catch {
        await unlink(temporary).catch(() => {});
        return fail('save_failed', 'Could not save settings. Your previous settings are still active.');
      }
      state = change.state;
      revision++;
      notice = undefined;
      return { ok: true, revision };
    });
    pending = result.catch(() => {});
    return result;
  }

  const changeProfile = (key, profile) => ({
    ok: true, state: { ...state, profiles: { ...state.profiles, [key]: profile } },
  });

  return {
    read,
    setEnabled: (key, enabled) => update(() => changeProfile(key, { ...profileFor(key), enabled })),
    saveGestures: (key, expectedRevision, value) => update(() => {
      if (expectedRevision !== revision) return fail('stale_mapping', 'Settings changed. Review the current mappings and save again.');
      const result = validateGestures(value, allFunctions(state));
      return result.ok ? changeProfile(key, { ...profileFor(key), gestures: result.gestures }) : result;
    }),
    saveFunction: value => update(() => {
      const existing = value?.id === undefined ? -1 : state.customFunctions.findIndex(item => item.id === value.id);
      if (value?.id !== undefined && existing === -1) return fail('unknown_function', 'That custom function no longer exists.');
      const result = validateCustomFunction({ ...value, id: value?.id ?? 'custom-' + randomUUID() });
      if (!result.ok) return result;
      const customFunctions = [...state.customFunctions];
      if (existing < 0) customFunctions.push(result.definition);
      else customFunctions[existing] = result.definition;
      return { ok: true, state: { ...state, customFunctions } };
    }),
    deleteFunction: id => update(() => {
      if (!state.customFunctions.some(item => item.id === id)) return fail('unknown_function', 'That custom function no longer exists.');
      const profiles = Object.fromEntries(Object.entries(state.profiles).map(([key, profile]) => {
        const gestures = Object.fromEntries(Object.entries(profile.gestures).map(([label, row]) => [
          label, row.actionId === id ? { enabled: false, actionId: null } : row,
        ]));
        return [key, { ...profile, gestures }];
      }));
      return { ok: true, state: {
        ...state, profiles, customFunctions: state.customFunctions.filter(item => item.id !== id),
      } };
    }),
  };
}

module.exports = { openSettings };
