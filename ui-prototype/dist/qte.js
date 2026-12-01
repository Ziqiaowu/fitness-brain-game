(function (root) {
  'use strict';
  // Visual feedback only. The training controller owns timing and outcomes.
  const WINDOW = Object.freeze({ start: 57, center: 68, end: 79, durationMs: 1800 });
  const VARIABLES = ['--qte-edge', '--qte-glow', '--qte-color'];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const smooth = value => value * value * (3 - 2 * value);
  const round = value => Math.round(value * 100) / 100;
  function sample(input) {
    const value = typeof input === 'number' && Number.isFinite(input) ? clamp(input, 0, 100) : 0;
    const progress = clamp(value / WINDOW.center, 0, 1);
    const late = clamp((value - WINDOW.end) / (100 - WINDOW.end), 0, 1);
    const afterCenter = clamp((value - WINDOW.center) / (WINDOW.end - WINDOW.center), 0, 1);
    const strength = smooth(progress) * (1 - afterCenter * .13) * (1 - late * .92);
    const warmth = smooth(clamp((progress - .28) / .56, 0, 1));
    const rgb = [245, 248, 242].map((base, index) => Math.round(base + ([255, 205, 83][index] - base) * warmth));
    const alpha = round(1 - late * .85);
    return Object.freeze({ value, phase: value < WINDOW.start ? 'hold' : value <= WINDOW.end ? 'release' : 'late',
      edgePx: round(.6 + 3.2 * strength), glowPx: round(1 + 13 * strength),
      color: 'rgba(' + rgb.join(',') + ',' + alpha + ')' });
  }
  function validStage(stage) { return stage && stage.dataset && stage.style?.setProperty && stage.style?.removeProperty; }
  function apply(stage, state) {
    stage.style.setProperty('--qte-edge', state.edgePx + 'px');
    stage.style.setProperty('--qte-glow', state.glowPx + 'px');
    stage.style.setProperty('--qte-color', state.color);
  }
  function reset(stage) {
    if (!validStage(stage)) return;
    delete stage.dataset.qte; delete stage.dataset.qtePhase;
    VARIABLES.forEach(name => stage.style.removeProperty(name));
  }
  function update(stage, value) {
    const state = sample(value);
    if (validStage(stage)) {
      stage.dataset.qte = 'holding'; stage.dataset.qtePhase = state.phase; apply(stage, state);
    }
    return state;
  }
  function begin(stage) { reset(stage); return update(stage, 0); }
  function finish(stage, kind) {
    if (!validStage(stage)) return;
    if (!['success', 'early', 'late'].includes(kind)) { reset(stage); return; }
    // Even a direct finish() call has a defined color. No retained callbacks or
    // animation loop survive removal of the training dialog.
    const state = sample(kind === 'success' ? WINDOW.center : kind === 'early' ? 0 : 100);
    apply(stage, state); stage.dataset.qte = kind; delete stage.dataset.qtePhase;
  }
  root.FitnessQTE = Object.freeze({ WINDOW, sample, begin, update, finish, reset });
})(typeof window !== 'undefined' ? window : globalThis);
