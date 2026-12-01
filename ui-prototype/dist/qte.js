(function (root) {
  'use strict';
  // Visual feedback only. The training controller owns timing and outcomes.
  const WINDOW = Object.freeze({ start: 57, center: 68, end: 79, durationMs: 1800 });
  const VARIABLES = ['--qte-edge', '--qte-glow', '--qte-color'];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const smooth = value => value * value * (3 - 2 * value);
  const round = value => Math.round(value * 100) / 100;
  function normalizeWindow(input) {
    if (!input || typeof input !== 'object' || !['start', 'center', 'end'].every(key => typeof input[key] === 'number' && Number.isFinite(input[key])) ||
      input.start < 0 || input.end >= 100 || input.start >= input.center || input.center >= input.end) return WINDOW;
    return Object.freeze({ start: input.start, center: input.center, end: input.end,
      durationMs: typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) ? clamp(input.durationMs, 100, 10000) : WINDOW.durationMs });
  }
  function sample(input, timing) {
    const window = normalizeWindow(timing);
    const value = typeof input === 'number' && Number.isFinite(input) ? clamp(input, 0, 100) : 0;
    const progress = clamp(value / window.center, 0, 1);
    const late = clamp((value - window.end) / (100 - window.end), 0, 1);
    const afterCenter = clamp((value - window.center) / (window.end - window.center), 0, 1);
    const strength = smooth(progress) * (1 - afterCenter * .13) * (1 - late * .92);
    const warmStart = Math.min(window.center * .28, window.start * .5);
    const warmth = smooth(clamp((value - warmStart) / Math.max(.0001, window.start - warmStart), 0, 1));
    const rgb = [245, 248, 242].map((base, index) => Math.round(base + ([255, 205, 83][index] - base) * warmth));
    const alpha = round(1 - late * .85);
    return Object.freeze({ value, phase: value < window.start ? 'hold' : value <= window.end ? 'release' : 'late',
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
  function update(stage, value, timing) {
    const state = sample(value, timing);
    if (validStage(stage)) {
      stage.dataset.qte = 'holding'; stage.dataset.qtePhase = state.phase; apply(stage, state);
    }
    return state;
  }
  function begin(stage, timing) { reset(stage); return update(stage, 0, timing); }
  function finish(stage, kind, timing) {
    if (!validStage(stage)) return;
    if (!['success', 'early', 'late'].includes(kind)) { reset(stage); return; }
    // Even a direct finish() call has a defined color. No retained callbacks or
    // animation loop survive removal of the training dialog.
    const window = normalizeWindow(timing);
    const state = sample(kind === 'success' ? window.center : kind === 'early' ? 0 : 100, window);
    apply(stage, state); stage.dataset.qte = kind; delete stage.dataset.qtePhase;
  }
  root.FitnessQTE = Object.freeze({ WINDOW, normalizeWindow, sample, begin, update, finish, reset });
})(typeof window !== 'undefined' ? window : globalThis);
