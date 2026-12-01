(function (root) {
  'use strict';
  // Authored game difficulty, not a real-world 1RM or medical load limit.
  // A precise QTE hit completes the fictional lift, even above this reference
  // capacity. There is no second random roll or hidden automatic failure.
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const finite = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
  const CURVE = Object.freeze([
    Object.freeze({ ratio: .50, durationMs: 2400, width: 34 }),
    Object.freeze({ ratio: .85, durationMs: 2000, width: 26 }),
    Object.freeze({ ratio: 1.00, durationMs: 1450, width: 18 }),
    Object.freeze({ ratio: 1.10, durationMs: 1100, width: 11 }),
    Object.freeze({ ratio: 1.25, durationMs: 800, width: 5 }),
    Object.freeze({ ratio: 1.40, durationMs: 650, width: 3 })
  ]);
  function interpolate(ratio) {
    if (ratio <= CURVE[0].ratio) return CURVE[0];
    for (let index = 1; index < CURVE.length; index++) {
      const lower = CURVE[index - 1], upper = CURVE[index];
      if (ratio <= upper.ratio) {
        const amount = (ratio - lower.ratio) / (upper.ratio - lower.ratio);
        return { durationMs: lower.durationMs + (upper.durationMs - lower.durationMs) * amount,
          width: lower.width + (upper.width - lower.width) * amount };
      }
    }
    return CURVE[CURVE.length - 1];
  }
  function profile(input = {}) {
    const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const muscle = clamp(finite(source.muscle, 31), 5, 100);
    const baselineMuscle = clamp(finite(source.baselineMuscle, 31), 5, 100);
    const baseStrength = clamp(finite(source.baseStrength, 33), 1, 1000);
    const strength = clamp(finite(source.strength, 1), .5, 2);
    const fatigue = clamp(finite(source.fatigue, 0), 0, 100);
    const load = clamp(finite(source.load, baseStrength), .5, 1000);
    const capacity = baseStrength * Math.pow(muscle / baselineMuscle, .75) * strength * (1 - fatigue * .004);
    const ratio = load / capacity, timing = interpolate(ratio), center = 68;
    const durationMs = Math.round(timing.durationMs), width = round(timing.width, 3);
    const start = round(center - width / 2), end = round(center + width / 2);
    const label = ratio < .85 ? '从容掌握' : ratio <= 1 ? '接近能力' : ratio < 1.15 ? '突破挑战' : ratio < 1.4 ? '明显超负荷' : '极限超负荷';
    return Object.freeze({ capacity: round(capacity), ratio: round(ratio, 4), durationMs, start, center, end,
      windowMs: round(durationMs * (end - start) / 100, 2), label, overload: ratio > 1 });
  }
  root.FitnessPR = Object.freeze({ profile, CURVE });
})(typeof window !== 'undefined' ? window : globalThis);
