import { gestureLabels, poseNames } from '/shared/config.js';

const emptyMapping = { enabled: false, actionId: null };

function make(tag, text, properties = {}) {
  const element = Object.assign(document.createElement(tag), properties);
  if (text) element.textContent = text;
  return element;
}

function showMessage(element, text = '', error = false) {
  if (element.textContent !== text) element.textContent = text;
  element.dataset.error = String(error);
}

function selectTab(tabs, selected) {
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', String(tab === selected));
    tab.tabIndex = tab === (selected ?? tabs[0]) ? 0 : -1;
  }
}

function wireTabKeys(tablist, autoActivate = false) {
  tablist.addEventListener('keydown', event => {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[index].tabIndex = -1;
    tabs[next].tabIndex = 0;
    tabs[next].focus();
    if (autoActivate) tabs[next].click();
  });
}

async function request(operation, message) {
  try {
    return await operation();
  } catch {
    return { ok: false, message };
  }
}

function sameMapping(left, right) {
  return left.enabled === right.enabled && left.actionId === right.actionId;
}

export function mountSettings(root, api, onState) {
  const get = id => root.querySelector('#' + id);
  const viewTabs = [...root.querySelectorAll('.settings-tabs [role="tab"]')];
  const sessionTabs = get('session-tabs');
  const sessionTabMessage = get('session-tab-message');
  const sessionProfile = get('session-profile');
  const sessionEnabled = get('session-enabled');
  const gestureRows = get('gesture-rows');
  const save = get('save-mappings');
  const settingsMessage = get('settings-message');
  const form = get('function-form');
  const functionName = get('function-name');
  const functionCommand = get('function-command');
  const functionMessage = get('function-message');
  const functionList = get('function-list');
  const saveFunction = get('save-function');
  const cancelEdit = get('cancel-function-edit');

  const rows = new Map();
  const drafts = new Map();
  const pendingProfiles = new Map();
  let functions = new Map();
  let functionSignature, sessionSignature, state, mappingFeedback;
  let selecting = false;
  let managerPending = false;
  let editingFunction;

  const selectedKey = () => state?.sessions.selectedKey;
  const currentTarget = () => state?.sessions.targetToken;
  const storedMapping = gesture => state?.profile?.gestures?.[gesture] ?? emptyMapping;
  const currentMapping = gesture => drafts.get(selectedKey())?.get(gesture) ?? storedMapping(gesture);
  const apply = result => {
    if (result.ok && result.sessions) (onState ?? render)(result);
  };

  for (const tab of viewTabs) {
    tab.addEventListener('click', () => {
      selectTab(viewTabs, tab);
      for (const view of viewTabs) get(view.getAttribute('aria-controls')).hidden = view !== tab;
    });
  }
  wireTabKeys(root.querySelector('.settings-tabs'), true);
  wireTabKeys(sessionTabs);

  sessionTabs.addEventListener('click', async event => {
    const key = event.target.closest('[data-session-key]')?.dataset.sessionKey;
    if (!key || key === selectedKey() || selecting) return;
    selecting = true;
    sessionTabs.setAttribute('aria-busy', 'true');
    showMessage(sessionTabMessage);
    const result = await request(() => api.selectSession(key), 'Could not select this tmux session.');
    selecting = false;
    sessionTabs.removeAttribute('aria-busy');
    if (result.ok) apply(result);
    else showMessage(sessionTabMessage, result.message, true);
  });

  function showSessionTabs() {
    const { list, selectedKey } = state.sessions;
    const signature = JSON.stringify([list, selectedKey]);
    if (signature === sessionSignature) return;
    sessionSignature = signature;
    const focusedKey = root.ownerDocument.activeElement?.dataset.sessionKey;
    const tabs = list.map(({ key, name, attachedClients }, index) => {
      const tab = make('button', name, {
        type: 'button',
        id: 'session-tab-' + index,
        title: attachedClients ? name + ' (attached)' : name + ' (detached)',
      });
      tab.dataset.sessionKey = key;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', sessionProfile.id);
      return tab;
    });
    const active = tabs.find(tab => tab.dataset.sessionKey === selectedKey);
    selectTab(tabs, active);
    sessionTabs.replaceChildren(...tabs);
    sessionTabs.hidden = !tabs.length;
    sessionProfile.hidden = !active;
    if (active) sessionProfile.setAttribute('aria-labelledby', active.id);
    else sessionProfile.removeAttribute('aria-labelledby');
    if (focusedKey) (tabs.find(tab => tab.dataset.sessionKey === focusedKey) ?? active ?? tabs[0])?.focus();
  }

  function clearCheck(row) {
    row.pending = undefined;
    showMessage(row.message);
  }

  function createRow(gesture) {
    const caption = poseNames[gesture];
    const group = make('fieldset', '', { className: 'gesture-row' });
    group.dataset.gesture = gesture;
    const picker = make('select');
    picker.setAttribute('aria-label', caption + ' function');
    const enabled = make('input', '', { type: 'checkbox' });
    enabled.setAttribute('aria-label', 'Enable ' + caption);
    const label = make('label', '', { className: 'enabled' });
    label.append(enabled, ' Enabled');
    const controls = make('div', '', { className: 'row-controls' });
    controls.append(picker, label);
    const check = make('button', 'Check', { type: 'button' });
    check.setAttribute('aria-label', 'Check ' + caption + ' function');
    const hint = make('span', '', { className: 'field-hint' });
    const status = make('div', '', { className: 'row-status' });
    status.append(check, hint);
    const message = make('p', '', { className: 'settings-message row-message' });
    message.setAttribute('role', 'status');
    group.append(make('legend', caption), controls, status, message);
    gestureRows.append(group);

    const row = { picker, enabled, check, status, hint, message };
    picker.addEventListener('change', () => {
      const before = currentMapping(gesture);
      const actionId = picker.value || null;
      editMapping(gesture, { actionId, enabled: Boolean(actionId && (!before.actionId || before.enabled)) });
    });
    enabled.addEventListener('change', () => {
      editMapping(gesture, { ...currentMapping(gesture), enabled: enabled.checked });
    });
    check.addEventListener('click', async () => {
      const targetToken = currentTarget();
      const actionId = currentMapping(gesture).actionId;
      if (!targetToken || !functions.has(actionId) || row.pending) return;
      const pending = {};
      row.pending = pending;
      check.disabled = true;
      showMessage(message);
      const result = await request(() => api.checkMapping({ actionId, targetToken }), 'Could not check this function.');
      if (row.pending !== pending || currentTarget() !== targetToken) return;
      row.pending = undefined;
      showMessage(message, result.ok ? (result.target ? 'Ready for ' + result.target : 'Function is ready.') : result.message, !result.ok);
      showMappings();
    });
    return row;
  }

  for (const gesture of gestureLabels) rows.set(gesture, createRow(gesture));

  function editMapping(gesture, mapping) {
    const key = selectedKey();
    if (!currentTarget() || pendingProfiles.has(key)) return;
    const edits = drafts.get(key) ?? new Map();
    if (sameMapping(mapping, storedMapping(gesture))) edits.delete(gesture);
    else edits.set(gesture, mapping);
    if (edits.size) drafts.set(key, edits);
    else drafts.delete(key);
    mappingFeedback = undefined;
    clearCheck(rows.get(gesture));
    showMappings();
  }

  function showMappings() {
    const targetToken = currentTarget();
    const edits = drafts.get(selectedKey());
    const pending = pendingProfiles.get(selectedKey());
    const unavailable = !targetToken || Boolean(pending);
    sessionEnabled.checked = pending?.enabled ?? Boolean(state?.profile?.enabled);
    sessionEnabled.disabled = unavailable;
    save.disabled = unavailable || !edits?.size;

    for (const [gesture, row] of rows) {
      const { actionId, enabled } = currentMapping(gesture);
      const definition = functions.get(actionId);
      const missing = actionId && !definition ? actionId : null;
      if (row.functionSignature !== functionSignature || row.missing !== missing) {
        const options = [new Option('No action', '')];
        if (missing) options.push(new Option('Unavailable function', missing));
        for (const { id, label } of functions.values()) options.push(new Option(label, id));
        row.picker.replaceChildren(...options);
        row.functionSignature = functionSignature;
        row.missing = missing;
      }
      row.picker.value = actionId ?? '';
      row.picker.disabled = unavailable;
      row.enabled.checked = enabled;
      row.enabled.disabled = unavailable || !definition;
      row.status.hidden = !actionId;
      row.check.hidden = !definition;
      row.check.disabled = unavailable || Boolean(row.pending);
      row.hint.textContent = missing ? 'Choose an available function to replace this mapping.' : '';
    }
    const feedback = mappingFeedback?.targetToken === targetToken ? mappingFeedback : undefined;
    showMessage(settingsMessage, feedback?.message ?? (edits?.size ? 'Unsaved changes.' : state?.notice), feedback?.error);
  }

  sessionEnabled.addEventListener('change', async () => {
    const key = selectedKey();
    const targetToken = currentTarget();
    if (!targetToken || pendingProfiles.has(key)) return;
    const enabled = sessionEnabled.checked;
    pendingProfiles.set(key, { enabled });
    showMappings();
    const result = await request(() => api.setSessionEnabled({ targetToken, enabled }), 'Could not update gestures for this session.');
    if (result.ok) apply(result);
    if (targetToken === currentTarget()) {
      mappingFeedback = { targetToken, message: result.ok
        ? (enabled ? 'Gestures enabled for this session.' : 'Gestures disabled for this session.')
        : result.message, error: !result.ok };
    }
    pendingProfiles.delete(key);
    showMappings();
  });

  save.addEventListener('click', async () => {
    const key = selectedKey();
    const targetToken = currentTarget();
    const edits = drafts.get(key);
    if (!targetToken || !edits?.size || pendingProfiles.has(key)) return;
    const gestures = Object.fromEntries(gestureLabels.map(gesture => [gesture, currentMapping(gesture)]));
    const revision = state.revision;
    pendingProfiles.set(key, {});
    showMappings();
    const result = await request(() => api.saveMappings({ targetToken, revision, gestures }), 'Could not save these gesture mappings.');
    if (result.ok) {
      drafts.delete(key);
      apply(result);
    }
    // A profile save can finish after the user chooses a different session.
    if (targetToken === currentTarget()) {
      mappingFeedback = { targetToken, message: result.ok ? 'Mappings saved.' : result.message, error: !result.ok };
    }
    pendingProfiles.delete(key);
    showMappings();
  });

  function showManagerControls() {
    saveFunction.disabled = cancelEdit.disabled = functionName.disabled = functionCommand.disabled = !state || managerPending;
    for (const button of functionList.querySelectorAll('button')) button.disabled = managerPending;
  }

  function showFunctions() {
    const builtIn = [];
    const custom = [];
    for (const definition of functions.values()) {
      const { id, label, command } = definition;
      const item = make('li', '', { className: 'function-item' });
      item.dataset.functionId = id;
      const template = definition.custom || command.startsWith('tmux ') ? command : 'tmux ' + command;
      item.append(make('strong', label), make('code', template));
      if (definition.custom) {
        const controls = make('div', '', { className: 'function-actions' });
        for (const operation of ['Edit', 'Remove']) {
          const button = make('button', operation, { type: 'button' });
          button.dataset.operation = operation;
          button.setAttribute('aria-label', operation + ' ' + label);
          controls.append(button);
        }
        item.append(controls);
        custom.push(item);
      } else builtIn.push(item);
    }
    get('built-in-functions').replaceChildren(...builtIn);
    get('custom-functions').replaceChildren(...custom);
    showManagerControls();
  }

  function editFunction(definition) {
    editingFunction = definition?.id;
    functionName.value = definition?.label ?? '';
    functionCommand.value = definition?.command ?? '';
    get('function-form-heading').textContent = definition ? 'Edit custom function' : 'Add a custom function';
    saveFunction.textContent = definition ? 'Save function' : 'Add function';
    cancelEdit.hidden = !definition;
    showMessage(functionMessage);
    functionName.focus();
  }

  form.addEventListener('input', () => showMessage(functionMessage));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!state || managerPending) return;
    const label = functionName.value.trim();
    const command = functionCommand.value;
    if (!label || !command.trim()) {
      showMessage(functionMessage, 'Enter a name and a tmux command.', true);
      (label ? functionCommand : functionName).focus();
      return;
    }
    const id = editingFunction;
    managerPending = true;
    showManagerControls();
    showMessage(functionMessage);
    const result = await request(() => api.saveFunction({ ...(id && { id }), label, command }), 'Could not save the custom function.');
    managerPending = false;
    if (result.ok) apply(result);
    showManagerControls();
    if (result.ok) editFunction();
    showMessage(functionMessage, result.ok ? (id ? 'Function updated.' : 'Function added.') : result.message, !result.ok);
  });

  cancelEdit.addEventListener('click', () => editFunction());
  functionList.addEventListener('click', async event => {
    const button = event.target.closest('[data-operation]');
    if (!button || managerPending) return;
    const id = button.closest('[data-function-id]').dataset.functionId;
    if (button.dataset.operation === 'Edit') {
      editFunction(functions.get(id));
      return;
    }
    managerPending = true;
    showManagerControls();
    showMessage(functionMessage);
    const result = await request(() => api.deleteFunction(id), 'Could not remove the custom function.');
    managerPending = false;
    if (result.ok) apply(result);
    showManagerControls();
    if (result.ok && editingFunction === id) editFunction();
    showMessage(functionMessage, result.ok ? 'Function removed.' : result.message, !result.ok);
  });

  function render(next) {
    if (next.sequence < state?.sequence) return;
    const targetChanged = next.sessions.targetToken !== currentTarget();
    const signature = JSON.stringify(next.functions);
    const functionsChanged = signature !== functionSignature;
    state = next;
    showSessionTabs();
    if (functionsChanged) {
      functionSignature = signature;
      const nextFunctions = new Map(next.functions.map(definition => [definition.id, definition]));
      for (const [key, edits] of drafts) {
        for (const [gesture, { actionId }] of edits) {
          if (functions.has(actionId) && !nextFunctions.has(actionId)) edits.delete(gesture);
        }
        if (!edits.size) drafts.delete(key);
      }
      functions = nextFunctions;
      showFunctions();
    }
    const key = selectedKey();
    const edits = drafts.get(key);
    if (edits) {
      for (const [gesture, mapping] of edits) {
        if (sameMapping(mapping, storedMapping(gesture))) edits.delete(gesture);
      }
      if (!edits.size) drafts.delete(key);
    }
    if (targetChanged) {
      mappingFeedback = undefined;
      showMessage(sessionTabMessage);
    }
    if (targetChanged || functionsChanged) {
      for (const row of rows.values()) clearCheck(row);
    }
    showMappings();
  }

  showManagerControls();
  showMappings();
  return { render };
}
