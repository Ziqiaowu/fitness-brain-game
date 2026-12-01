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
const eighteenIds = [...originalIds, ...addedIds];
const currentIds = [...eighteenIds, 'pullups'];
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

function oldPlan(training, ids = originalIds) {
  const p = Array.from({ length: 7 }, (_, day) => [ids[day], ids[ids.length - 1 - day]]);
  const q = Array.from({ length: 7 }, (_, day) => Object.fromEntries(ids.map((id, index) => [id, {
    sets: (day + index) % 4 + 1, reps: (day + index) % 10 + 6,
    load: training.profile(id).kind === 'bodyweight' ? 0 : training.profile(id).step * (index + 1),
    rir: (day + index) % 5
  }])));
  return { w: 'TRTRTRR', p, q };
}

test('six appended exercises preserve original indices and exact pinned source classifications', () => {
  const { muscles } = fixture();
  assert.deepEqual(Array.from(muscles.exercises, exercise => exercise.id), currentIds);
  // Independently checked against this pinned primary-source JSON, not inferred
  // from exercise names or from a different equipment variation:
  // https://raw.githubusercontent.com/yuhonas/free-exercise-db/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/dist/exercises.json
  assert.deepEqual(plain(muscles.exercises.slice(12, 18).map(exercise => [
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
  assert.deepEqual(plain(restored.skills.slice(12)), Array(currentIds.length - 12).fill(0));
  assert.deepEqual(plain(restored.exercisePlan), legacy.p);
  assert.deepEqual(plain(restored.trainingRecords), saved.trainingRecords);
  assert.deepEqual(plain(restored.finishedMoves), [11]);
  originalIds.forEach(id => {
    assert.deepEqual(plain(restored.trainingProgress[id]), saved.trainingProgress[id]);
    for (let day = 0; day < 7; day++) assert.deepEqual(plain(restored.prescriptionPlan[day][id]), legacy.q[day][id]);
  });
  [...addedIds, 'pullups'].forEach(id => {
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

test('complete original JN3 shares preserve all old choices and values while adding current defaults', () => {
  const { plans, training } = fixture();
  const legacy = oldPlan(training);
  const before = JSON.stringify(legacy);
  const imported = plans.parseShare(share(legacy));
  assert.deepEqual(plain(imported.week), week);
  assert.deepEqual(plain(imported.exercisePlan), legacy.p);
  for (let day = 0; day < 7; day++) {
    assert.deepEqual(Object.keys(imported.prescriptionPlan[day]), currentIds);
    originalIds.forEach(id => assert.deepEqual(plain(imported.prescriptionPlan[day][id]), legacy.q[day][id]));
    [...addedIds, 'pullups'].forEach(id => assert.deepEqual(plain(imported.prescriptionPlan[day][id]), plain(training.defaultPrescription(id))));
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

test('pullups match the pinned overhand source and use selfweight with actual, attainable repetitions', () => {
  const { muscles, training, ui } = fixture();
  const exercise = muscles.exercises[18];
  // https://raw.githubusercontent.com/yuhonas/free-exercise-db/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/exercises/Pullups.json
  assert.deepEqual(plain([exercise.id, exercise.sourceId, exercise.category, exercise.equipmentZh,
    exercise.primaryMuscles, exercise.secondaryMuscles]),
  ['pullups', 'Pullups', '背', '单杠（自重）', ['lats'], ['biceps', 'middle back']]);
  assert.equal(training.profile('pullups').kind, 'bodyweight');
  assert.equal(training.profile('pullups').unitLabel, '自重');
  assert.equal(training.estimateMax('pullups', {}), null);
  assert.deepEqual(plain(training.defaultPrescription('pullups')), { sets: 3, reps: 8, load: 0, rir: 2 });
  assert.equal(training.normalizePrescription('pullups', { load: 100 }).load, 0);
  const results = [0, 1, 2].map(body => training.simulate('pullups', undefined, { body, fatigue: 18 }));
  results.forEach((result, body) => {
    assert.ok(result.setResults.length > 0, 'Every initial body can build skill through actual completed sets');
    assert.ok(result.totalReps > 0 && result.totalReps < 24, 'Actual reps stop below the target when capacity is lower');
    assert.ok(result.setResults.every(set => set.load === 0));
    assert.ok(training.simulate('pullups', { sets: 1, reps: 6, rir: 2 }, { body, fatigue: 0 }).success,
      'A recovered character can lower the plan and earn progress without being forced to RIR 0');
  });
  assert.ok(results[0].totalReps > results[1].totalReps && results[1].totalReps > results[2].totalReps);
  const panel = ui.exercisePanel(exercise, { prescription: results[0].prescription });
  assert.match(panel, /引体向上/); assert.match(panel, /自重/); assert.doesNotMatch(panel, /\bkg\b/);
  const summary = muscles.summarize(muscles.recordWorkout([], 'pullups', 'manual', results[0]));
  assert.equal(summary.totalSets, results[0].setResults.length);
  assert.deepEqual(plain(summary.primary.map(muscle => muscle.id)), ['lats']);
  assert.deepEqual(plain(summary.secondary.map(muscle => muscle.id)).sort(), ['biceps', 'middle back']);
});

test('a complete 18-exercise save adds pullups without changing old choices, skills, prescriptions or records', () => {
  const { training, ui } = fixture();
  const legacy = oldPlan(training, eighteenIds);
  const recorded = training.simulate('standing_calf_raise', { sets: 2 }, { fatigue: 0 });
  const saved = {
    version: 4, day: 8, week: [...week], money: 725, skills: eighteenIds.map((_, index) => index * 5),
    exercisePlan: legacy.p, prescriptionPlan: legacy.q,
    trainingProgress: Object.fromEntries(eighteenIds.map((id, index) => [id,
      { factor: 1 + index / 100, qualityStreak: index % 2, sessions: index + 1, growthCredit: .5 + index % 2 }])),
    trainingRecords: [{ type: 'workout', exerciseId: 'standing_calf_raise', mode: 'auto', sets: 2, training: recorded }],
    trainingHistory: [{ day: 7, planType: 'train', plannedExercises: ['leg_extensions'],
      records: [{ type: 'workout', exerciseId: 'leg_extensions', mode: 'manual', sets: 3 }], events: [] }]
  };
  const before = JSON.stringify(saved);
  const restored = ui.restoreState(saved, { version: 4, day: 1, week: [...week], skills: [] });
  assert.equal(JSON.stringify(saved), before);
  assert.equal(restored.money, 725);
  assert.deepEqual(plain(restored.skills), [...saved.skills, 0]);
  assert.deepEqual(plain(restored.exercisePlan), legacy.p);
  assert.deepEqual(plain(restored.trainingRecords), plain(saved.trainingRecords));
  assert.equal(restored.trainingHistory[0].records[0].exerciseId, 'leg_extensions');
  assert.deepEqual(plain(restored.finishedMoves), [17]);
  eighteenIds.forEach(id => {
    assert.deepEqual(plain(restored.trainingProgress[id]), saved.trainingProgress[id]);
    for (let day = 0; day < 7; day++) assert.deepEqual(plain(restored.prescriptionPlan[day][id]), legacy.q[day][id]);
  });
  assert.deepEqual(plain(restored.trainingProgress.pullups), { factor: 1, qualityStreak: 0, sessions: 0 });
  for (const day of restored.prescriptionPlan) assert.deepEqual(plain(day.pullups), plain(training.defaultPrescription('pullups')));
});

test('complete 18-entry JN3 imports backfill pullups only and re-export as a complete current plan', () => {
  const { training, plans } = fixture();
  const legacy = oldPlan(training, eighteenIds);
  const before = JSON.stringify(legacy);
  const imported = plans.parseShare(share(legacy));
  assert.deepEqual(plain(imported.exercisePlan), legacy.p);
  for (let day = 0; day < 7; day++) {
    assert.deepEqual(Object.keys(imported.prescriptionPlan[day]), currentIds);
    eighteenIds.forEach(id => assert.deepEqual(plain(imported.prescriptionPlan[day][id]), legacy.q[day][id]));
    assert.deepEqual(plain(imported.prescriptionPlan[day].pullups), plain(training.defaultPrescription('pullups')));
  }
  assert.equal(JSON.stringify(legacy), before);
  const upgraded = plans.encodeShare(imported.week, imported.exercisePlan, imported.prescriptionPlan);
  assert.deepEqual(plain(plans.parseShare(upgraded)), plain(imported));
  assert.throws(() => plans.encodeShare(week, legacy.p, legacy.q), /训练配置/);
  imported.exercisePlan[0] = ['pullups'];
  const withPullups = plans.encodeShare(imported.week, imported.exercisePlan, imported.prescriptionPlan);
  assert.deepEqual(plain(plans.parseShare(withPullups)), plain(imported));
});

test('18-entry JN3 compatibility rejects partial, mixed and unknown catalogs and pullups without a prescription', () => {
  const { training, plans } = fixture();
  const corruptions = [
    data => { data.p[0] = ['pullups']; },
    data => { delete data.q[0].face_pull; },
    data => { delete data.q[0].face_pull; data.q[0].unknown = training.defaultPrescription('face_pull'); },
    data => { data.q[0].pullups = training.defaultPrescription('pullups'); },
    data => { data.q[0] = oldPlan(training).q[0]; },
    data => { data.q[0].standing_calf_raise.load = 21; },
    data => { data.q[0].face_pull.rir = '2'; },
    data => { data.q[0].face_pull.extra = true; }
  ];
  for (const corrupt of corruptions) {
    const data = oldPlan(training, eighteenIds); corrupt(data);
    assert.throws(() => plans.parseShare(share(data)), /训练配置/);
  }
});
