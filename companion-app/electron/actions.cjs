// The launcher's command list. 'snap' actions move this window; 'soon' actions are placeholders
// until the app is connected to the multiplexer.
const snap = (id, title, keywords = '') => ({ id, title, group: 'Window', kind: 'snap', subtitle: 'Snap this window', keywords });
const soon = (id, title, keywords = '') => ({ id, title, group: 'Multiplexer', kind: 'soon', subtitle: 'Coming soon', keywords });

const ACTIONS = Object.freeze([
  snap('left-half', 'Left Half', 'snap tile'),
  snap('right-half', 'Right Half', 'snap tile'),
  snap('top-half', 'Top Half', 'snap tile'),
  snap('bottom-half', 'Bottom Half', 'snap tile'),
  snap('top-left', 'Top Left', 'snap tile corner quarter'),
  snap('top-right', 'Top Right', 'snap tile corner quarter'),
  snap('bottom-left', 'Bottom Left', 'snap tile corner quarter'),
  snap('bottom-right', 'Bottom Right', 'snap tile corner quarter'),
  snap('left-third', 'Left Third', 'snap tile'),
  snap('center-third', 'Center Third', 'snap tile'),
  snap('right-third', 'Right Third', 'snap tile'),
  snap('maximize', 'Maximize', 'snap fill full'),
  snap('center', 'Center', 'snap middle'),
  soon('mux-next-pane', 'Next Pane', 'focus tmux'),
  soon('mux-split-right', 'Split Right', 'pane tmux'),
]);

const findAction = id => ACTIONS.find(action => action.id === id);

module.exports = { ACTIONS, findAction };
