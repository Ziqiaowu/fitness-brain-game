import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const code = await readFile(new URL('../dist/data/exercise-muscles.js', import.meta.url), 'utf8');
const context = vm.createContext({ window: {} });
vm.runInContext(code, context, { filename: 'exercise-muscles.js' });
const api = context.window.FitnessMuscles;
const [squat, chest, pull] = api.exercises.map(exercise => exercise.id);
// Convert VM-realm objects for strict assertions without changing production code.
const plain = value => JSON.parse(JSON.stringify(value));
const emptySummary = {
  exerciseCount: 0, totalSets: 0, primary: [], secondary: [], prCount: 0, prMuscles: []
};

test('published classifications, order, provenance and license are self-contained', async () => {
  assert.deepEqual(plain(api.exercises.slice(0, 3).map(exercise => ({
    id: exercise.id,
    nameZh: exercise.nameZh,
    sourceId: exercise.sourceId,
    primaryMuscles: exercise.primaryMuscles,
    secondaryMuscles: exercise.secondaryMuscles
  }))), [
    { id: 'bodyweight_squat', nameZh: '徒手深蹲', sourceId: 'Bodyweight_Squat', primaryMuscles: ['quadriceps'], secondaryMuscles: ['glutes', 'hamstrings'] },
    { id: 'machine_chest_press', nameZh: '坐姿器械推胸', sourceId: 'Machine_Bench_Press', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders', 'triceps'] },
    { id: 'wide_grip_lat_pulldown', nameZh: '宽握颈前高位下拉', sourceId: 'Wide-Grip_Lat_Pulldown', primaryMuscles: ['lats'], secondaryMuscles: ['biceps', 'middle back', 'shoulders'] }
  ]);
  assert.equal(api.source.repository, 'https://github.com/yuhonas/free-exercise-db');
  assert.equal(api.source.commit, 'f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5');
  assert.equal(api.source.license, 'Unlicense');
  assert.equal(api.labels.traps, '斜方肌');
  assert.equal(api.exercises.length, 12);
  assert.equal(new Set(api.exercises.map(exercise => exercise.id)).size, 12);
  assert.equal(new Set(api.exercises.map(exercise => exercise.sourceId)).size, 12);
  assert.deepEqual([...new Set(api.exercises.map(exercise => exercise.category))].sort(), ['胸', '背', '腿臀', '肩', '手臂', '核心'].sort());
  for (const exercise of api.exercises) {
    assert.match(exercise.id, /^[a-z][a-z_]+$/);
    assert.ok(exercise.nameZh && exercise.shortName && exercise.sourceId && exercise.equipmentZh);
    assert.ok(exercise.primaryMuscles.length > 0);
    assert.equal(new Set(exercise.primaryMuscles).size, exercise.primaryMuscles.length);
    assert.equal(new Set(exercise.secondaryMuscles).size, exercise.secondaryMuscles.length);
    for (const muscle of [...exercise.primaryMuscles, ...exercise.secondaryMuscles]) {
      assert.ok(Object.hasOwn(api.labels, muscle), `Missing Chinese label for ${muscle}`);
    }
  }
  assert.ok(api.exercises.every(exercise => exercise.sets === 3 && exercise.reps === 8));
  const shippedLicense = await readFile(
    new URL('../dist/licenses/free-exercise-db-Unlicense.txt', import.meta.url), 'utf8'
  );
  assert.match(shippedLicense, /This is free and unencumbered software released into the public domain\./);
  assert.match(shippedLicense, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.match(shippedLicense, /https:\/\/unlicense\.org/);
});

test('cancelled or uncompleted training contributes no exercise, set or muscle', () => {
  const records = Object.freeze([]); // Cancel leaves the day's records untouched.
  assert.deepEqual(plain(api.summarize(records)), emptySummary);
  assert.equal(records.length, 0);
});

test('repeated completion is idempotent, preserves the first mode and never mutates input', () => {
  const original = Object.freeze([]);
  const once = api.recordWorkout(original, squat, 'manual');
  Object.freeze(once[0]);
  Object.freeze(once);
  const twice = api.recordWorkout(once, squat, 'auto');
  assert.notEqual(once, twice);
  assert.deepEqual(plain(twice), [{ type: 'workout', exerciseId: squat, mode: 'manual', sets: 3 }]);
  assert.equal(original.length, 0);
  assert.equal(api.summarize(twice).totalSets, 3);
});

test('partial day counts only finished exercises; completing all three yields nine sets', () => {
  let records = api.recordWorkout([], chest, 'auto');
  assert.deepEqual(plain(api.summarize(records)), {
    exerciseCount: 1,
    totalSets: 3,
    primary: [{ id: 'chest', name: '胸肌', sets: 3 }],
    secondary: [
      { id: 'shoulders', name: '肩部', sets: 3 },
      { id: 'triceps', name: '肱三头肌', sets: 3 }
    ],
    prCount: 0,
    prMuscles: []
  });
  records = api.recordWorkout(records, pull, 'auto');
  records = api.recordWorkout(records, squat, 'manual');
  const summary = plain(api.summarize(records));
  assert.equal(summary.exerciseCount, 3);
  assert.equal(summary.totalSets, 9);
  assert.deepEqual(summary.primary, [
    { id: 'quadriceps', name: '股四头肌', sets: 3 },
    { id: 'chest', name: '胸肌', sets: 3 },
    { id: 'lats', name: '背阔肌', sets: 3 }
  ]);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'shoulders').sets, 6);
  assert.ok(!summary.primary.some(muscle => muscle.id === 'shoulders'));
  assert.ok(!summary.primary.some(muscle => muscle.id === 'traps'));
  assert.deepEqual(plain(api.summarize([...records].reverse())), summary);
});

test('PR is separate, once per exercise per day, and can be recorded on a new day', () => {
  let records = api.recordPR([], chest);
  records = api.recordPR(records, chest);
  assert.deepEqual(plain(api.summarize(records)), {
    ...emptySummary,
    prCount: 1,
    prMuscles: [
      { id: 'chest', name: '胸肌', count: 1 },
      { id: 'shoulders', name: '肩部', count: 1 },
      { id: 'triceps', name: '肱三头肌', count: 1 }
    ]
  });
  records = api.recordWorkout(records, chest, 'manual');
  records = api.recordPR(records, pull);
  const summary = api.summarize(records);
  assert.equal(summary.exerciseCount, 1);
  assert.equal(summary.totalSets, 3);
  assert.equal(summary.prCount, 2);
  assert.equal(summary.prMuscles.find(muscle => muscle.id === 'shoulders').count, 2);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'shoulders').sets, 3);
  assert.equal(api.summarize(api.recordPR([], chest)).prCount, 1);
});

test('invalid save containers, unknown IDs and unrelated records are ignored', () => {
  [null, undefined, '', 0, true, {}, { records: [] }].forEach(input => {
    assert.deepEqual(plain(api.normalizeRecords(input)), []);
    assert.deepEqual(plain(api.summarize(input)), emptySummary);
  });
  const invalid = [
    null, undefined, 42, 'workout', [], {},
    { type: 'workout', exerciseId: 'unknown' },
    { type: 'workout', exerciseId: '__proto__' },
    { type: 'workout', exerciseId: ['bodyweight_squat'] },
    { type: 'cancelled', exerciseId: squat },
    { type: 'rest', exerciseId: squat },
    { exerciseId: squat }
  ];
  assert.deepEqual(plain(api.normalizeRecords(invalid)), []);
  assert.deepEqual(plain(api.recordWorkout(invalid, 'unknown', 'auto')), []);
  assert.deepEqual(plain(api.recordPR(invalid, '__proto__')), []);
});

test('corrupt quantities are rebuilt, unknown modes migrate, and normalization is idempotent', () => {
  const input = [
    { type: 'workout', exerciseId: squat, mode: 'old-mode', sets: 999, extra: 'discard' },
    { type: 'workout', exerciseId: squat, mode: 'auto', sets: -3 },
    { type: 'workout', exerciseId: chest, mode: { invalid: true }, sets: 'infinite' },
    { type: 'pr', exerciseId: squat, attempts: 999, sets: 999 },
    { type: 'pr', exerciseId: squat, attempts: 2 }
  ];
  const snapshot = JSON.stringify(input);
  const normalized = plain(api.normalizeRecords(input));
  assert.deepEqual(normalized, [
    { type: 'workout', exerciseId: squat, mode: 'migrated', sets: 3 },
    { type: 'workout', exerciseId: chest, mode: 'migrated', sets: 3 },
    { type: 'pr', exerciseId: squat, attempts: 1 }
  ]);
  assert.equal(JSON.stringify(input), snapshot);
  assert.deepEqual(plain(api.normalizeRecords(normalized)), normalized);
  assert.equal(api.summarize(input).totalSets, 6);
  assert.equal(api.recordWorkout([], pull)[0].mode, 'migrated');
});

test('public classifications stay immutable and summaries do not share mutable results', () => {
  assert.throws(() => { api.exercises[0].sets = 99; }, { name: 'TypeError' });
  assert.throws(() => { api.exercises[0].primaryMuscles.push('traps'); }, { name: 'TypeError' });
  assert.throws(() => { api.labels.traps = 'changed'; }, { name: 'TypeError' });
  const records = api.recordWorkout([], squat, 'manual');
  const summary = api.summarize(records);
  summary.primary[0].sets = 999;
  assert.equal(api.summarize(records).primary[0].sets, 3);
});

test('expanded exercises record independently and preserve primary versus auxiliary roles', () => {
  let records = [];
  for (const exercise of api.exercises.slice(3)) {
    records = api.recordWorkout(records, exercise.id, 'manual');
    records = api.recordWorkout(records, exercise.id, 'auto');
  }
  const summary = plain(api.summarize(records));
  assert.equal(summary.exerciseCount, 9);
  assert.equal(summary.totalSets, 27);
  assert.equal(summary.prCount, 0);
  assert.equal(summary.primary.find(muscle => muscle.id === 'chest').sets, 6);
  assert.equal(summary.primary.find(muscle => muscle.id === 'middle back').sets, 3);
  assert.equal(summary.primary.find(muscle => muscle.id === 'abdominals').name, '腹肌');
  assert.equal(summary.secondary.find(muscle => muscle.id === 'forearms').name, '前臂');
  assert.equal(summary.secondary.find(muscle => muscle.id === 'calves').name, '小腿肌群');
  assert.ok(!summary.primary.some(muscle => muscle.id === 'calves' || muscle.id === 'forearms'));
  assert.equal(summary.primary.find(muscle => muscle.id === 'shoulders').sets, 3);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'shoulders').sets, 9);
  assert.equal(api.summarize(api.recordPR(records, 'crunches')).totalSets, 27);
  assert.equal(api.summarize(api.recordPR(records, 'crunches')).prCount, 1);
  assert.deepEqual(plain(api.summarize(api.recordWorkout([], 'crunches', 'manual')).secondary), []);
});
