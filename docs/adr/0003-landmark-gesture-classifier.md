# 3. Train a still-gesture classifier on hand landmarks

- Status: accepted
- Deciders: Farzaan Wadiwalla, Havel Konda, Justin Lee, Tobias Kohn
- Date: 2026-12-01

## Context

The tmux companion demonstrates remapping MediaPipe's stock poses to pane actions. Expanding the pose vocabulary requires a classifier that can distinguish the shapes the team wants to support. [RFC-002](../rfcs/2026-11-22-rfc-final-tobias.md) compares a pretrained full-image classifier, a still-pose classifier on hand landmarks, still and motion classifiers, and retaining the stock model.

## Decision

The team accepted **Option B** for the first expansion at the biweekly mentor meeting with Prof. Guyer on 2026-12-01. Reuse MediaPipe for hand tracking and train a still-pose classifier on HaGRIDv2 landmarks. Keep the stock MediaPipe recognizer as the baseline and fallback. Consider **Option C** later if motion gestures provide a measurable benefit and meet the reliability and latency requirements. See the [Sprint 4 decision record](../assignments/sprint-notes-4.md#3-top-risk-and-decisions).

Still poses cover the initial pane-focus action and give the team control over the pose vocabulary. A pretrained full-image classifier would tie the available poses to its existing labels. Adding motion now would require gesture segmentation, coordinate history, and rules for handling overlapping still and motion predictions.

## Consequences

- Normalize live and training landmarks consistently. Evaluate with held-out people, include normal typing and other negative examples, and measure unintended actions and end-to-end latency.
- Keep pose labels and bindings inside the recognizer. The multiplexer continues receiving the same pane intents.
- Keep datasets outside Git. Confirm the data terms and the right to redistribute trained weights before packaging them. The [tmux companion](../../playground/mediapipe_tmux_companion/docs/MEDIAPIPE_RECOGNITION.md) continues to use the stock checkpoint.
