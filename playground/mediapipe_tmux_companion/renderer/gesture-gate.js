import { gestureLabels } from '../shared/config.js';

export const gestureDefaults = Object.freeze({ fps: 5, confidence: 0.70, frames: 2, cooldown: 1000 });

export function createGestureGate() {
  let state, candidate, frames, neutralFrames, cooldownUntil;
  function reset(requireRelease = false) {
    state = requireRelease ? 'WAIT_FOR_RELEASE' : 'READY';
    candidate = undefined;
    frames = neutralFrames = cooldownUntil = 0;
  }
  reset();

  function startCooldown(timestampMs, cooldown) {
    reset();
    state = 'COOLDOWN';
    cooldownUntil = timestampMs + cooldown;
  }

  function inspect(timestampMs) {
    return {
      state: state === 'COOLDOWN' && timestampMs >= cooldownUntil ? 'WAIT_FOR_RELEASE' : state,
      candidate,
      frames,
      neutralFrames,
      cooldownRemainingMs: Math.max(0, cooldownUntil - timestampMs),
    };
  }

  function step({ label, score, timestampMs, mapped, settings = gestureDefaults }) {
    const supported = gestureLabels.includes(label);
    const qualifies = mapped && supported && score >= settings.confidence;
    const previousState = state;
    let fired, decision;

    if (state === 'COOLDOWN' && timestampMs >= cooldownUntil) state = 'WAIT_FOR_RELEASE';
    if (state === 'COOLDOWN') {
      decision = 'Ignored during cooldown';
    } else if (state === 'WAIT_FOR_RELEASE') {
      neutralFrames = qualifies ? 0 : neutralFrames + 1;
      decision = qualifies ? 'Waiting for a neutral frame' : `Neutral frame ${neutralFrames} / 2`;
      if (neutralFrames === 2) {
        reset();
        decision = 'Released; ready for another gesture';
      }
    } else if (!qualifies) {
      reset();
      decision = !supported ? 'No supported gesture' : !mapped ? 'Unassigned gesture' : 'Below confidence threshold';
    } else {
      frames = label === candidate ? frames + 1 : 1;
      candidate = label;
      state = 'CANDIDATE';
      decision = `Candidate ${frames} / ${settings.frames}`;
      if (frames >= settings.frames) {
        fired = label;
        startCooldown(timestampMs, settings.cooldown);
        decision = 'Gesture accepted';
      }
    }
    // For a zero cooldown the firing frame still belongs to COOLDOWN.
    return { ...inspect(timestampMs), state, previousState, fired, decision };
  }

  return { reset, step, inspect };
}

export function createGestureDispatch({ getBinding, getSettings = () => gestureDefaults, canAct, onAction, onDecision }) {
  const gate = createGestureGate();
  gate.reset(true);

  return {
    reset() { gate.reset(true); },
    inspect: gate.inspect,
    sample(frame) {
      const settings = getSettings();
      const { label, timestampMs } = frame;
      if (!canAct()) {
        const previousState = gate.inspect(timestampMs).state;
        gate.reset(true);
        onDecision({ ...frame, ...gate.inspect(timestampMs), previousState, decision: 'Gesture actions paused' });
        return;
      }
      const binding = getBinding(label);
      const decision = gate.step({ ...frame, mapped: Boolean(binding), settings });
      onDecision({ ...frame, ...decision, action: decision.fired ? binding.label : undefined });
      if (decision.fired) return onAction(label);
    },
  };
}
