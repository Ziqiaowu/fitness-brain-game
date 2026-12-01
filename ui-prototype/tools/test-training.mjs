import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const catalogCode = await readFile(new URL('../dist/data/exercise-muscles.js', import.meta.url), 'utf8');
const trainingCode = await readFile(new URL('../dist/training.js', import.meta.url), 'utf8');
const context = vm.createContext({ window: {} });
vm.runInContext(catalogCode, context, { filename: 'exercise-muscles.js' });
const muscles = context.window.FitnessMuscles;
// The catalog must work before the subsequently loaded training module exists.
const legacy = muscles.recordWorkout([], 'bodyweight_squat', 'manual');
vm.runInContext(trainingCode, context, { filename: 'training.js' });
const api = context.window.FitnessTraining;
const plain = value => JSON.parse(JSON.stringify(value));
const chest = 'machine_chest_press';

test('all 19 profiles distinguish bodyweight from kg and dumbbell kg per hand', () => {
  assert.equal(muscles.exercises.length, 19);
  for (const exercise of muscles.exercises) {
    const profile = api.profile(exercise.id);
    assert.ok(profile);
    const prescription = api.defaultPrescription(exercise.id);
    assert.deepEqual(plain(prescription), { sets: 3, reps: 8, load: profile.defaultLoad, rir: 2 });
    if (['Bodyweight_Squat', 'Pushups', 'Crunches', 'Pullups'].includes(exercise.sourceId)) {
      assert.equal(profile.kind, 'bodyweight');
      assert.equal(prescription.load, 0);
      assert.equal(api.estimateMax(exercise.id, {}), null);
    } else {
      assert.equal(profile.kind, 'weighted');
      assert.equal(profile.unitLabel, exercise.equipmentZh === '哑铃' ? 'kg/手' : 'kg');
      assert.equal(api.estimateMax(exercise.id, { body: 0 }), profile.baseStrength);
    }
  }
  for (const id of ['unknown', '__proto__', 'constructor', null, []]) {
    assert.equal(api.profile(id), null);
    assert.equal(api.normalizePrescription(id, {}), null);
    assert.equal(api.simulate(id, {}, {}), null);
    assert.equal(api.normalizeResult(id, {}), null);
  }
  assert.throws(() => { api.profile(chest).defaultLoad = 0; }, TypeError);
});

test('prescriptions recover malformed inputs, align kilograms and never invent bodyweight kg', () => {
  const input = Object.freeze({ sets: 99, reps: -2, load: 21.1, rir: 8 });
  assert.deepEqual(plain(api.normalizePrescription(chest, input)), { sets: 4, reps: 6, load: 20, rir: 4 });
  assert.deepEqual(plain(api.normalizePrescription(chest, { sets: 1.6, reps: 9.5, load: -1, rir: -5 })),
    { sets: 2, reps: 10, load: 2.5, rir: 0 });
  assert.deepEqual(plain(api.normalizePrescription(chest, { sets: NaN, reps: Infinity, load: '30', rir: null })),
    plain(api.defaultPrescription(chest)));
  assert.equal(api.normalizePrescription('dumbbell_bench_press', { load: 8.7 }).load, 9);
  assert.equal(api.normalizePrescription('pushups', { load: 80 }).load, 0);
  for (const value of [null, undefined, [], 'broken', 12]) {
    assert.deepEqual(plain(api.normalizePrescription(chest, value)), plain(api.defaultPrescription(chest)));
  }
});

test('seven-day prescription recovery creates independent complete daily maps', () => {
  const input = [{ [chest]: { sets: 2, reps: 12, load: 15, rir: 3 }, unknown: {} }];
  const snapshot = plain(input);
  const plan = api.normalizePrescriptionPlan(input);
  assert.equal(plan.length, 7);
  for (const day of plan) assert.deepEqual(Object.keys(day), Array.from(muscles.exercises, exercise => exercise.id));
  assert.deepEqual(plain(plan[0][chest]), input[0][chest]);
  assert.deepEqual(input, snapshot);
  plan[0][chest].sets = 4;
  assert.equal(plan[1][chest].sets, 3);
  assert.equal(input[0][chest].sets, 2);
  assert.deepEqual(plain(api.normalizePrescriptionPlan(plan)), plain(plan));
});

test('default balanced weighted training succeeds at the actual starting fatigue and shares capacity with PR', () => {
  for (const exercise of muscles.exercises.filter(exercise => api.profile(exercise.id).kind === 'weighted')) {
    const result = api.simulate(exercise.id, undefined, { body: 0, fatigue: 18, strength: 1 });
    assert.equal(result.success, true, exercise.id);
    assert.equal(result.feedbackCode, 'on_target');
    assert.equal(result.totalReps, 24);
    assert.ok(api.estimateMax(exercise.id, {}) > result.prescription.load);
    assert.deepEqual(plain(api.normalizeResult(exercise.id, result)), plain(result));
  }
  assert.ok(api.estimateMax(chest, { strength: 1.5 }) > api.estimateMax(chest, { strength: 1 }));
  assert.ok(api.estimateMax(chest, { fatigue: 70 }) < api.estimateMax(chest, { fatigue: 0 }));
});

test('body indices match app templates: balanced zero, skinny one, obese two', () => {
  const balanced = api.estimateMax(chest, { body: 0 });
  assert.equal(api.estimateMax(chest, {}), balanced);
  assert.ok(api.estimateMax(chest, { body: 1 }) < balanced);
  assert.ok(api.estimateMax(chest, { body: 2 }) > balanced);
  const normalPushups = api.simulate('pushups', { sets: 1, reps: 15, rir: 0 }, { body: 0 });
  const skinnyPushups = api.simulate('pushups', { sets: 1, reps: 15, rir: 0 }, { body: 1 });
  const obesePushups = api.simulate('pushups', { sets: 1, reps: 15, rir: 0 }, { body: 2 });
  assert.ok(normalPushups.totalReps > skinnyPushups.totalReps);
  assert.ok(skinnyPushups.totalReps > obesePushups.totalReps);
});

test('equal completed repetitions and reserve do not earn a bonus for kg; fatigue uses integer points', () => {
  const completed = plain(api.simulate(chest, { load: 20 }, { body: 0, fatigue: 18 }));
  const heavier = { ...completed, prescription: { ...completed.prescription, load: 30 },
    setResults: completed.setResults.map(set => ({ ...set, load: 30 })) };
  const normalized = api.normalizeResult(chest, heavier);
  assert.equal(normalized.stimulus, completed.stimulus);
  assert.ok(normalized.fatigueCost > completed.fatigueCost);
  assert.ok(Number.isInteger(normalized.fatigueCost));
  assert.ok(Number.isInteger(completed.fatigueCost));
});

test('load, fatigue, volume and reserve create distinct outcomes with no stochastic reward', () => {
  const normal = api.simulate(chest, { load: 20 }, {});
  const light = api.simulate(chest, { load: 5 }, {});
  const heavy = api.simulate(chest, { load: 30 }, {});
  const tired = api.simulate(chest, { load: 20 }, { fatigue: 70 });
  assert.equal(light.feedbackCode, 'too_light');
  assert.ok(light.stimulus > 0 && light.stimulus < normal.stimulus);
  assert.equal(heavy.feedbackCode, 'too_heavy');
  assert.ok(heavy.totalReps < normal.totalReps);
  assert.equal(tired.feedbackCode, 'fatigued');
  assert.ok(tired.totalReps < normal.totalReps);
  const three = api.simulate(chest, { sets: 3, load: 15 }, {});
  const four = api.simulate(chest, { sets: 4, load: 15 }, {});
  assert.ok(four.stimulus > three.stimulus);
  assert.ok(four.fatigueCost > three.fatigueCost);
  const far = api.simulate(chest, { sets: 1, load: 25, rir: 2 }, {});
  const close = api.simulate(chest, { sets: 1, load: 25, rir: 1 }, {});
  const failure = api.simulate(chest, { sets: 1, load: 25, rir: 0 }, {});
  assert.ok(failure.stimulus > close.stimulus && close.stimulus > far.stimulus);
  assert.ok(failure.fatigueCost / close.fatigueCost > failure.stimulus / close.stimulus);
  assert.deepEqual(plain(api.simulate(chest, { load: 20 }, {})), plain(normal));
});

test('extra repetitions never reduce any completed set, stimulus or fatigue across boundary cases', () => {
  for (const exercise of muscles.exercises) {
    const profile = api.profile(exercise.id);
    for (const body of [0, 1, 2]) for (const fatigue of [0, 35, 60, 100]) {
      for (const strength of [1, 1.5]) for (const rir of [0, 1, 2, 3, 4]) {
        for (const load of [profile.min, profile.defaultLoad, profile.max]) {
          const prescription = { sets: 4, reps: 8, load, rir };
          const base = api.simulate(exercise.id, prescription, { body, fatigue, strength });
          const extra = api.simulate(exercise.id, prescription, { body, fatigue, strength, extraReps: 2 });
          const label = JSON.stringify({ id: exercise.id, body, fatigue, strength, rir, load });
          assert.ok(extra.setResults.length >= base.setResults.length, label);
          base.setResults.forEach((set, index) => assert.ok(extra.setResults[index].reps >= set.reps, label));
          assert.ok(extra.stimulus >= base.stimulus, label);
          assert.ok(extra.fatigueCost >= base.fatigueCost, label);
          assert.ok(Number.isInteger(base.fatigueCost) && Number.isInteger(extra.fatigueCost), label);
          assert.deepEqual(plain(api.normalizeResult(exercise.id, extra)), plain(extra), label);
        }
      }
    }
  }
});

test('normalizing saved results rejects invalid source data and rebuilds derived totals without mutation', () => {
  const result = plain(api.simulate(chest, undefined, {}));
  const corruptedTotals = { ...result, totalReps: 99999, avgRir: -10, stimulus: Infinity, fatigueCost: -99, success: false };
  assert.deepEqual(plain(api.normalizeResult(chest, corruptedTotals)), result);
  const snapshot = JSON.stringify(result);
  const restored = api.normalizeResult(chest, result);
  restored.setResults[0].reps = 1;
  restored.prescription.load = 100;
  assert.equal(JSON.stringify(result), snapshot);
  for (const invalid of [
    null, [], {}, { ...result, version: 2 }, { ...result, feedbackCode: 'free_money' },
    { ...result, prescription: { ...result.prescription, load: 21 } },
    { ...result, prescription: { ...result.prescription, rir: 10 } },
    { ...result, setResults: [...result.setResults, ...result.setResults] },
    { ...result, setResults: [{ reps: 0, rir: 2, load: 20 }] },
    { ...result, setResults: [{ reps: 8.5, rir: 2, load: 20 }] },
    { ...result, setResults: [{ reps: 11, rir: 2, load: 20 }] },
    { ...result, setResults: [{ reps: 8, rir: 2, load: 30 }] },
    { ...result, setResults: [{ reps: 8, rir: -1, load: 20 }] }
  ]) assert.equal(api.normalizeResult(chest, invalid), null);
});

test('records use actual sets, preserve legacy data and keep PR separate', () => {
  const twoSets = api.simulate(chest, { sets: 2 }, {});
  const records = muscles.recordWorkout(legacy, chest, 'auto', twoSets);
  assert.equal(records[0].sets, 3);
  assert.equal(records[1].sets, 2);
  assert.deepEqual(plain(records[1].training), plain(twoSets));
  const summary = muscles.summarize(muscles.recordPR(records, chest));
  assert.equal(summary.totalSets, 5);
  assert.equal(summary.primary.find(muscle => muscle.id === 'chest').sets, 2);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'triceps').sets, 2);
  assert.equal(summary.prCount, 1);
  assert.deepEqual(plain(muscles.recordWorkout(records, chest, 'manual', twoSets)), plain(records));
  const restored = muscles.normalizeRecords(plain(records).map(record => ({ ...record, sets: 999 })));
  assert.deepEqual(plain(restored), plain(records));
  assert.deepEqual(plain(muscles.normalizeRecords(restored)), plain(records));
});

test('empty and corrupt results never create completed exercise sets; partial completion counts actual sets', () => {
  const empty = api.simulate(chest, { load: 100 }, {});
  assert.equal(empty.setResults.length, 0);
  assert.equal(empty.success, false);
  assert.deepEqual(plain(muscles.recordWorkout([], chest, 'manual', empty)), []);
  assert.deepEqual(plain(muscles.recordWorkout([], chest, 'manual', {})), []);
  const partial = api.simulate(chest, { sets: 4, reps: 8, load: 30, rir: 0 }, {});
  assert.ok(partial.setResults.length > 0 && partial.setResults.length < partial.prescription.sets);
  const records = muscles.recordWorkout([], chest, 'manual', partial);
  assert.equal(records[0].sets, partial.setResults.length);
  assert.equal(muscles.summarize(records).totalSets, partial.setResults.length);
  const malformed = { type: 'workout', exerciseId: chest, mode: 'manual', sets: 99, training: {} };
  assert.deepEqual(plain(muscles.normalizeRecords([malformed, ...records])), plain(records));
});

test('module works without a browser global or DOM', () => {
  const standalone = vm.createContext({});
  vm.runInContext(catalogCode, standalone);
  vm.runInContext(trainingCode, standalone);
  assert.equal(standalone.FitnessTraining.simulate(chest, undefined, {}).totalReps, 24);
});
