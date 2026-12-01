(function (root) {
  'use strict';

  // All capacities, curves and points in this file are GAME PARAMETERS.
  // They do not predict a person's 1RM, hypertrophy, injury risk or safe load.
  // Dumbbell loads (including a pair of dumbbells) are always kg PER HAND.
  // Body indices match the app: 0 balanced, 1 skinny, 2 obese.
  const definitions = {
    bodyweight_squat: { bodyweight: [14, 14, 9] },
    machine_chest_press: { load: 20, step: 2.5, max: 100 },
    wide_grip_lat_pulldown: { load: 20, step: 2.5, max: 100 },
    pushups: { bodyweight: [12, 10, 6] },
    dumbbell_bench_press: { load: 8, step: 1, max: 50, dumbbell: true },
    seated_cable_row: { load: 20, step: 2.5, max: 100 },
    dumbbell_shoulder_press: { load: 6, step: 1, max: 40, dumbbell: true },
    dumbbell_bicep_curl: { load: 5, step: 1, max: 30, dumbbell: true },
    triceps_pushdown: { load: 10, step: 2.5, max: 70 },
    dumbbell_lunges: { load: 6, step: 1, max: 40, dumbbell: true },
    lying_leg_curl: { load: 15, step: 2.5, max: 100 },
    crunches: { bodyweight: [14, 13, 9] },
    dumbbell_lateral_raise: { load: 3, step: 1, max: 20, dumbbell: true },
    face_pull: { load: 10, step: 2.5, max: 70 },
    barbell_romanian_deadlift: { load: 20, step: 2.5, max: 160 },
    barbell_hip_thrust: { load: 20, step: 2.5, max: 160 },
    leg_extensions: { load: 15, step: 2.5, max: 100 },
    standing_calf_raise: { load: 20, step: 2.5, max: 120 },
    // Authored rep capacity: selfweight pullups are harder than the initial
    // bodyweight movements; actual reps can stop below the planned target.
    pullups: { bodyweight: [11, 9, 8], unitLabel: '自重' }
  };
  const profiles = Object.create(null);
  Object.keys(definitions).forEach(function (id) {
    const definition = definitions[id];
    profiles[id] = Object.freeze(definition.bodyweight ? {
      kind: 'bodyweight', unitLabel: definition.unitLabel || '徒手', step: 0, min: 0, max: 0,
      defaultLoad: 0, baseStrength: null
    } : {
      kind: 'weighted', unitLabel: definition.dumbbell ? 'kg/手' : 'kg',
      step: definition.step, min: definition.step, max: definition.max,
      defaultLoad: definition.load, baseStrength: round(definition.load * 1.65)
    });
  });

  function round(value) { return Math.round(value * 100) / 100; }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function finite(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }
  function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function profile(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(profiles, id) ? profiles[id] : null;
  }
  function defaultPrescription(id) {
    const spec = profile(id);
    return spec ? { sets: 3, reps: 8, load: spec.defaultLoad, rir: 2 } : null;
  }
  function normalizePrescription(id, input) {
    const spec = profile(id);
    if (!spec) return null;
    const saved = object(input) ? input : {};
    const load = clamp(finite(saved.load, spec.defaultLoad), spec.min, spec.max);
    return {
      sets: clamp(Math.round(finite(saved.sets, 3)), 1, 4),
      reps: clamp(Math.round(finite(saved.reps, 8)), 6, 15),
      load: spec.kind === 'bodyweight' ? 0 : round(Math.round(load / spec.step) * spec.step),
      rir: clamp(Math.round(finite(saved.rir, 2)), 0, 4)
    };
  }
  function normalizePrescriptionPlan(input) {
    const catalog = root.FitnessMuscles && root.FitnessMuscles.exercises;
    const ids = Array.isArray(catalog) ? catalog.map(function (exercise) { return exercise.id; }) : Object.keys(profiles);
    return Array.from({ length: 7 }, function (_, index) {
      const day = Array.isArray(input) && object(input[index]) ? input[index] : {};
      const result = {};
      ids.forEach(function (id) {
        if (profile(id)) result[id] = normalizePrescription(id, day[id]);
      });
      return result;
    });
  }
  function state(input) {
    const saved = object(input) ? input : {};
    return {
      fatigue: clamp(finite(saved.fatigue, 0), 0, 100),
      body: clamp(Math.round(finite(saved.body, 0)), 0, 2),
      strength: clamp(finite(saved.strength, 1), 1, 1.5),
      extraReps: saved.extraReps === 2 ? 2 : 0
    };
  }
  // A game-only maximum single repetition. Bodyweight exercises have no kg PR.
  // This exact capability also drives simulated repetitions, so the two screens
  // do not invent unrelated strength values for the same character.
  function estimateMax(id, input) {
    const spec = profile(id);
    if (!spec || spec.kind === 'bodyweight') return null;
    const current = state(input);
    return round(spec.baseStrength * [1, 0.85, 1.05][current.body] * current.strength * (1 - current.fatigue * 0.004));
  }

  function summarizeSets(id, prescription, sets) {
    const spec = profile(id);
    let totalReps = 0;
    let sumRir = 0;
    let stimulus = 0;
    let fatigueCost = 0;
    sets.forEach(function (set, index) {
      totalReps += set.reps;
      sumRir += set.rir;
      // Near failure the last reserve repetition gives little extra stimulus,
      // but fatigue rises sharply. Easy sets retain a small practice stimulus.
      const effort = [1, 0.96, 0.88, 0.76, 0.62, 0.5, 0.4][Math.min(set.rir, 6)] *
        (set.rir > 6 ? Math.max(0.375, 1 - (set.rir - 6) * 0.1) : 1);
      const volume = Math.min(1.5, set.reps / 8);
      const loadFactor = spec.kind === 'weighted' ? clamp(Math.sqrt(set.load / spec.defaultLoad), 0.5, 1.4) : 1;
      // Load already changes achievable reps and reserve. Do not award a second
      // stimulus bonus simply for selecting more kg; this factor only costs fatigue.
      stimulus += 5 * volume * effort / (1 + index * 0.12);
      fatigueCost += (1.25 + volume * 1.5 + 5 / Math.pow(set.rir + 1, 1.35)) * loadFactor;
    });
    return {
      totalReps: totalReps,
      avgRir: sets.length ? round(sumRir / sets.length) : 0,
      stimulus: round(stimulus),
      fatigueCost: Math.round(fatigueCost),
      success: sets.length === prescription.sets && sets.every(function (set) { return set.reps >= prescription.reps; })
    };
  }

  function simulate(id, input, options) {
    const prescription = normalizePrescription(id, input);
    if (!prescription) return null;
    const current = state(options);
    const spec = profile(id);
    const definition = definitions[id];
    // The 20-point curve is an authored game curve, not a published 1RM formula.
    const capacity = spec.kind === 'weighted' ?
      clamp(1 + 20 * (estimateMax(id, current) / prescription.load - 1), 0, 30) :
      clamp(definition.bodyweight[current.body] * current.strength * (1 - current.fatigue * 0.004), 0, 30);
    const targetRir = Math.max(0, prescription.rir - current.extraReps);
    const setLoss = 0.4 + (4 - targetRir) * 0.2;
    const sets = [];
    for (let index = 0; index < prescription.sets; index++) {
      const available = Math.max(0, Math.floor(capacity - index * setLoss + 1e-8));
      const reps = Math.min(prescription.reps + current.extraReps, Math.max(0, available - targetRir));
      if (!reps) break;
      sets.push({ reps: reps, rir: available - reps, load: prescription.load });
    }
    const summary = summarizeSets(id, prescription, sets);
    const feedback = current.fatigue >= 60 ? 'fatigued' : !summary.success ? 'too_heavy' :
      summary.avgRir > Math.max(4, prescription.rir + 2) ? 'too_light' : 'on_target';
    return Object.assign({ version: 1, prescription: prescription, setResults: sets }, summary, { feedbackCode: feedback });
  }

  function normalizeResult(id, input) {
    if (!profile(id) || !object(input) || input.version !== 1 || !object(input.prescription)) return null;
    const prescription = normalizePrescription(id, input.prescription);
    if (['sets', 'reps', 'load', 'rir'].some(function (key) { return input.prescription[key] !== prescription[key]; })) return null;
    if (!Array.isArray(input.setResults) || input.setResults.length > prescription.sets) return null;
    if (!['on_target', 'too_light', 'too_heavy', 'fatigued'].includes(input.feedbackCode)) return null;
    const sets = [];
    for (const set of input.setResults) {
      if (!object(set) || !Number.isInteger(set.reps) || set.reps < 1 || set.reps > prescription.reps + 2 ||
          !Number.isInteger(set.rir) || set.rir < 0 || set.rir > 29 || set.load !== prescription.load) return null;
      sets.push({ reps: set.reps, rir: set.rir, load: set.load });
    }
    // Derived saved totals are never trusted, and returned objects do not alias
    // the save. Context (fatigue/body/strength) is not needed to restore a result.
    return Object.assign({ version: 1, prescription: prescription, setResults: sets },
      summarizeSets(id, prescription, sets), { feedbackCode: input.feedbackCode });
  }

  root.FitnessTraining = Object.freeze({
    profile: profile, defaultPrescription: defaultPrescription,
    normalizePrescription: normalizePrescription, normalizePrescriptionPlan: normalizePrescriptionPlan,
    estimateMax: estimateMax, simulate: simulate, normalizeResult: normalizeResult
  });
})(typeof window !== 'undefined' ? window : globalThis);
