import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const scripts = await Promise.all([
  'data/exercise-muscles.js', 'data/muscle-map.js', 'training.js', 'plans.js', 'muscles.js'
].map(async file => ({ file, code: await readFile(new URL('../dist/' + file, import.meta.url), 'utf8') })));
const originalIds = [
  'bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown', 'pushups',
  'dumbbell_bench_press', 'seated_cable_row', 'dumbbell_shoulder_press', 'dumbbell_bicep_curl',
  'triceps_pushdown', 'dumbbell_lunges', 'lying_leg_curl', 'crunches'
];
const addedIds = ['dumbbell_lateral_raise', 'face_pull', 'barbell_romanian_deadlift',
  'barbell_hip_thrust', 'leg_extensions', 'standing_calf_raise'];
const week = ['train', 'rest', 'train', 'rest', 'train', 'rest', 'rest'];
const plain = value => JSON.parse(JSON.stringify(value));
const share = payload => 'JN3-' + Buffer.from(JSON.stringify(payload), 'ascii').toString('base64url');

function fixture() {
  const context = vm.createContext({ window: {} });
  scripts.forEach(({ file, code }) => vm.runInContext(code, context, { filename: file }));
  const root = context.window;
  return { muscles: root.FitnessMuscles, training: root.FitnessTraining,
    plans: root.FitnessPlans, ui: root.FitnessMuscleUI };
}

function oldPlan(training) {
  const p = Array.from({ length: 7 }, (_, day) => [originalIds[day], originalIds[11 - day]]);
  const q = Array.from({ length: 7 }, (_, day) => Object.fromEntries(originalIds.map((id, index) => [id, {
    sets: (day + index) % 4 + 1, reps: (day + index) % 10 + 6,
    load: training.profile(id).kind === 'bodyweight' ? 0 : training.profile(id).step * (index + 1),
    rir: (day + index) % 5
  }])));
  return { w: 'TRTRTRR', p, q };
}

test('six appended exercises preserve original indices and exact pinned source classifications', () => {
  const { muscles } = fixture();
  assert.deepEqual(Array.from(muscles.exercises, exercise => exercise.id), [...originalIds, ...addedIds]);
  // Independently checked against this pinned primary-source JSON, not inferred
  // from exercise names or from a different equipment variation:
  // https://raw.githubusercontent.com/yuhonas/free-exercise-db/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/dist/exercises.json
  assert.deepEqual(plain(muscles.exercises.slice(12).map(exercise => [
    exercise.sourceId, exercise.primaryMuscles, exercise.secondaryMuscles, exercise.equipmentZh
  ])), [
    ['Side_Lateral_Raise', ['shoulders'], [], '哑铃'],
    ['Face_Pull', ['shoulders'], ['middle back'], '绳索器械'],
    ['Romanian_Deadlift', ['hamstrings'], ['calves', 'glutes', 'lower back'], '杠铃'],
    ['Barbell_Hip_Thrust', ['glutes'], ['calves', 'hamstrings'], '杠铃'],
    ['Leg_Extensions', ['quadriceps'], [], '固定器械'],
    ['Standing_Calf_Raises', ['calves'], [], '固定器械']
  ]);
});

test('a complete 12-exercise v4 save retains skills, prescriptions, progress, records and selected order', () => {
  const { training, ui } = fixture();
  const legacy = oldPlan(training);
  const saved = {
    version: 4, day: 9, week: [...week], skills: originalIds.map((_, index) => index * 7),
    exercisePlan: legacy.p, prescriptionPlan: legacy.q,
    trainingProgress: Object.fromEntries(originalIds.map((id, index) => [id, {
      factor: 1 + index / 100, qualityStreak: index % 2, sessions: index + 2, growthCredit: 0.25 + index % 2
    }])),
    trainingRecords: [{ type: 'workout', exerciseId: 'crunches', mode: 'manual', sets: 3 }],
    trainingHistory: []
  };
  const original = JSON.stringify(saved);
  const restored = ui.restoreState(saved, { version: 4, day: 1, week: [...week], skills: [] });
  assert.equal(JSON.stringify(saved), original);
  assert.deepEqual(plain(restored.skills.slice(0, 12)), saved.skills);
  assert.deepEqual(plain(restored.skills.slice(12)), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(plain(restored.exercisePlan), legacy.p);
  assert.deepEqual(plain(restored.trainingRecords), saved.trainingRecords);
  assert.deepEqual(plain(restored.finishedMoves), [11]);
  originalIds.forEach(id => {
    assert.deepEqual(plain(restored.trainingProgress[id]), saved.trainingProgress[id]);
    for (let day = 0; day < 7; day++) assert.deepEqual(plain(restored.prescriptionPlan[day][id]), legacy.q[day][id]);
  });
  addedIds.forEach(id => {
    assert.deepEqual(plain(restored.trainingProgress[id]), { factor: 1, qualityStreak: 0, sessions: 0 });
    for (let day = 0; day < 7; day++) assert.deepEqual(plain(restored.prescriptionPlan[day][id]), plain(training.defaultPrescription(id)));
  });
  restored.prescriptionPlan[0][addedIds[0]].sets = 1;
  assert.equal(restored.prescriptionPlan[1][addedIds[0]].sets, 3);
});

test('new exercises train, record and highlight their source muscles including lower back', () => {
  const { muscles, training, ui } = fixture();
  let records = [];
  for (const id of addedIds) {
    const exercise = muscles.exercises.find(value => value.id === id);
    const result = training.simulate(id, { sets: 2, reps: 10, rir: 2 }, { body: 0, fatigue: 0 });
    assert.ok(result.success, id);
    assert.equal(result.totalReps, 20, id);
    records = muscles.recordWorkout(records, id, 'manual', result);
    const panel = ui.exercisePanel(exercise, { prescription: result.prescription });
    assert.ok(panel.includes(exercise.primaryMuscles.map(muscle => muscles.labels[muscle]).join('、')), id);
    assert.ok(panel.includes(id === 'dumbbell_lateral_raise' ? 'kg/手' : 'kg'), id);
  }
  assert.equal(muscles.summarize(records).exerciseCount, 6);
  assert.equal(muscles.summarize(records).totalSets, 12);
  const html = ui.dailyPanel({ planType: 'train', plannedExercises: addedIds, records });
  for (const id of addedIds) assert.ok(html.includes(muscles.exercises.find(value => value.id === id).nameZh));
  assert.match(html, /下背部/);
  assert.match(html, /class="secondary-muscle" data-muscle-group="BACK_LOWER"/);
});

test('complete original JN3 shares preserve all old choices and values while adding six defaults', () => {
  const { plans, training } = fixture();
  const legacy = oldPlan(training);
  const before = JSON.stringify(legacy);
  const imported = plans.parseShare(share(legacy));
  assert.deepEqual(plain(imported.week), week);
  assert.deepEqual(plain(imported.exercisePlan), legacy.p);
  for (let day = 0; day < 7; day++) {
    assert.deepEqual(Object.keys(imported.prescriptionPlan[day]), [...originalIds, ...addedIds]);
    originalIds.forEach(id => assert.deepEqual(plain(imported.prescriptionPlan[day][id]), legacy.q[day][id]));
    addedIds.forEach(id => assert.deepEqual(plain(imported.prescriptionPlan[day][id]), plain(training.defaultPrescription(id))));
  }
  const upgraded = plans.encodeShare(imported.week, imported.exercisePlan, imported.prescriptionPlan);
  assert.deepEqual(plain(plans.parseShare(upgraded)), plain(imported));
  assert.equal(JSON.stringify(legacy), before);
  assert.throws(() => plans.encodeShare(week, legacy.p, legacy.q), /训练配置/);
});

test('JN3 compatibility rejects damaged, mixed or unknown catalogs and new choices without their prescriptions', () => {
  const { plans, training } = fixture();
  const corruptions = [
    data => { delete data.q[0][originalIds[0]]; },
    data => { delete data.q[0][originalIds[0]]; data.q[0].unknown = training.defaultPrescription(originalIds[0]); },
    data => { data.q[0][addedIds[0]] = training.defaultPrescription(addedIds[0]); },
    data => { data.q[0] = plain(training.normalizePrescriptionPlan()[0]); },
    data => { data.p[0] = [addedIds[0]]; },
    data => { data.q[1][originalIds[4]].load = 8.5; },
    data => { data.q[1][originalIds[4]].rir = '2'; },
    data => { data.q[1][originalIds[4]].extra = true; },
    data => { data.q.pop(); }
  ];
  for (const corrupt of corruptions) {
    const data = oldPlan(training);
    corrupt(data);
    assert.throws(() => plans.parseShare(share(data)), /训练配置/);
  }
  const current = plain(training.normalizePrescriptionPlan());
  current.forEach(day => { delete day[addedIds[0]]; });
  assert.throws(() => plans.parseShare(share({ w: 'TRTRTRR', p: plans.normalizePlan(), q: current })), /训练配置/);
});

test('fullest current JN3 stays within the import limit and includes selectable new exercises', () => {
  const { muscles, plans, training } = fixture();
  const longestIds = Array.from(muscles.exercises, exercise => exercise.id).sort((a, b) => b.length - a.length).slice(0, 5);
  const exercisePlan = Array.from({ length: 7 }, () => [...longestIds]);
  exercisePlan[0] = addedIds.slice(0, 5);
  exercisePlan[2] = [addedIds[5], addedIds[2]];
  const prescriptions = training.normalizePrescriptionPlan();
  prescriptions.forEach(day => Object.keys(day).forEach(id => {
    day[id] = { sets: 4, reps: 15, load: training.profile(id).max, rir: 4 };
  }));
  const code = plans.encodeShare(week, exercisePlan, prescriptions);
  assert.ok(code.length > 10000, 'Expanded full plans exercise the previous import limit');
  assert.ok(code.length <= plans.maxShareLength);
  assert.deepEqual(plain(plans.parseShare(code)), { week, exercisePlan, prescriptionPlan: plain(prescriptions) });
});
