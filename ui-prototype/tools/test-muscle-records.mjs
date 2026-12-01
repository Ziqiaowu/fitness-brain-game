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
  assert.equal(api.exercises.length, 18);
  assert.equal(new Set(api.exercises.map(exercise => exercise.id)).size, 18);
  assert.equal(new Set(api.exercises.map(exercise => exercise.sourceId)).size, 18);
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
  assert.equal(summary.exerciseCount, 15);
  assert.equal(summary.totalSets, 45);
  assert.equal(summary.prCount, 0);
  assert.equal(summary.primary.find(muscle => muscle.id === 'chest').sets, 6);
  assert.equal(summary.primary.find(muscle => muscle.id === 'middle back').sets, 3);
  assert.equal(summary.primary.find(muscle => muscle.id === 'abdominals').name, '腹肌');
  assert.equal(summary.secondary.find(muscle => muscle.id === 'forearms').name, '前臂');
  assert.equal(summary.secondary.find(muscle => muscle.id === 'calves').name, '小腿肌群');
  assert.equal(summary.primary.find(muscle => muscle.id === 'calves').sets, 3);
  assert.ok(!summary.primary.some(muscle => muscle.id === 'forearms'));
  assert.equal(summary.primary.find(muscle => muscle.id === 'shoulders').sets, 9);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'lower back').sets, 3);
  assert.equal(summary.secondary.find(muscle => muscle.id === 'shoulders').sets, 9);
  assert.equal(api.summarize(api.recordPR(records, 'crunches')).totalSets, 45);
  assert.equal(api.summarize(api.recordPR(records, 'crunches')).prCount, 1);
  assert.deepEqual(plain(api.summarize(api.recordWorkout([], 'crunches', 'manual')).secondary), []);
});

const planCode = await readFile(new URL('../dist/plans.js', import.meta.url), 'utf8');
const uiCode = await readFile(new URL('../dist/muscles.js', import.meta.url), 'utf8');
const trainingCode = await readFile(new URL('../dist/training.js', import.meta.url), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const week = ['train', 'rest', 'train', 'rest', 'train', 'rest', 'rest'];
const defaults = () => ({version:4, day:8, week:[...week], skills:[20,40,20], trainingRecords:[], trainingHistory:[]});
const exampleResult = (load = 8) => ({
  version:1, prescription:{sets:3,reps:10,load,rir:2},
  setResults:[{reps:10,rir:2,load},{reps:8,rir:1,load}],
  totalReps:18, avgRir:1.5, stimulus:4.5, fatigueCost:6, feedbackCode:'maintain', success:false
});

function uiHarness(withTraining = false) {
  // The renderer is tested against the public training contract; physiology and
  // result validation belong to training.js's own test suite.
  const calls = [];
  const training = {
    profile(id) {
      const kind = ['bodyweight_squat','pushups','crunches'].includes(id) ? 'bodyweight' : 'weighted';
      return {kind, unitLabel:id.startsWith('dumbbell_') ? 'kg/手' : kind === 'bodyweight' ? '徒手' : 'kg'};
    },
    normalizePrescriptionPlan(input) {
      calls.push(input);
      return Array.from({length:7}, (_, day) => Object.fromEntries(api.exercises.map(exercise => [exercise.id,
        {...(input?.[day]?.[exercise.id] || {sets:3,reps:8,load:0,rir:3})}
      ])));
    },
    normalizeResult(id, raw) {
      return raw?.version === 1 && Array.isArray(raw.setResults) ? plain(raw) : null;
    }
  };
  const anatomy = {
    front:{viewBox:'0 0 10 20',paths:[{group:'CHEST',d:'M0 0Z'}]},
    back:{viewBox:'0 0 10 20',paths:[{group:'LATS',d:'M0 0Z'}]}
  };
  const sandbox = vm.createContext({window:{FitnessMuscleMap:anatomy, ...(withTraining ? {FitnessTraining:training} : {})}});
  vm.runInContext(code, sandbox);
  if (withTraining === 'real') vm.runInContext(trainingCode, sandbox);
  vm.runInContext(planCode, sandbox);
  vm.runInContext(uiCode, sandbox);
  return {ui:sandbox.window.FitnessMuscleUI, muscles:sandbox.window.FitnessMuscles, training:sandbox.window.FitnessTraining, calls};
}

test('v1-v3 saves migrate to v4 without fabricating load, RIR or completed actions', () => {
  const {ui} = uiHarness(); // Legacy tools may load without the new model.
  const v1 = {version:1,day:8,week:[...week],skills:[21,42,63],finishedMoves:[1],done:true};
  const snapshot = JSON.stringify(v1);
  const restored = ui.restoreState(v1, defaults());
  assert.equal(restored.version, 4);
  assert.equal(restored.skills.length, 18);
  assert.deepEqual(plain(restored.skills.slice(0,4)), [21,42,63,0]);
  assert.deepEqual(plain(restored.finishedMoves), [1]);
  assert.equal(restored.trainingRecords[0].training, undefined);
  assert.equal(JSON.stringify(v1), snapshot);
  assert.notEqual(restored.week, v1.week);
  assert.equal(restored.prescriptionPlan.length, 7);
  assert.notEqual(restored.prescriptionPlan[0], restored.prescriptionPlan[1]);
  for (const version of [2,3]) {
    const custom = Array.from({length:7}, () => ['crunches']);
    const migrated = ui.restoreState({...v1,version,exercisePlan:custom,trainingRecords:[],finishedMoves:[1]}, defaults());
    assert.equal(migrated.trainingRecords.length, 0);
    assert.equal(migrated.finishedMoves.length, 0);
    assert.deepEqual(plain(migrated.exercisePlan[0]), version === 3 ? ['crunches'] : [squat,chest,pull]);
    assert.deepEqual(plain(migrated.trainingProgress.crunches), {factor:1,qualityStreak:0,sessions:0});
  }
});

test('v4 migration normalizes prescriptions and finite progress without sharing arrays', () => {
  const {ui,calls} = uiHarness(true);
  const prescriptionPlan = Array.from({length:7}, () => ({[chest]:{sets:5,reps:12,load:20,rir:2}}));
  const saved = {...defaults(), prescriptionPlan, exercisePlan:Array.from({length:7}, () => [chest]),
    trainingProgress:{
      [chest]:{factor:1.12,qualityStreak:1,sessions:9,extra:'drop'},
      [squat]:{factor:Infinity,qualityStreak:NaN,sessions:'12'},
      [pull]:{factor:7,qualityStreak:5,sessions:-9},
      unknown:{factor:1.5,qualityStreak:1,sessions:100}
    }
  };
  const restored = ui.restoreState(saved, defaults());
  assert.equal(calls[0], prescriptionPlan);
  assert.deepEqual(plain(restored.prescriptionPlan[0][chest]), prescriptionPlan[0][chest]);
  assert.notEqual(restored.prescriptionPlan[0][chest], prescriptionPlan[0][chest]);
  assert.deepEqual(plain(restored.exercisePlan[0]), [chest]);
  assert.deepEqual(plain(restored.trainingProgress[chest]), {factor:1.12,qualityStreak:1,sessions:9});
  assert.deepEqual(plain(restored.trainingProgress[squat]), {factor:1,qualityStreak:0,sessions:0});
  assert.deepEqual(plain(restored.trainingProgress[pull]), {factor:1.5,qualityStreak:1,sessions:0});
  assert.equal(Object.keys(restored.trainingProgress).length, 18);
  assert.equal(restored.trainingProgress.unknown, undefined);
});

test('legacy daily display keeps anatomy and actual recorded sets, not invented repetitions', () => {
  const {ui,muscles} = uiHarness();
  const html = ui.dailyPanel({planType:'train',plannedExercises:[chest],records:muscles.recordWorkout([],chest,'migrated')});
  assert.match(html, /data-total-sets="3"/);
  assert.match(html, /肌群示意/);
  assert.match(html, /未记录次数、负重或余力/);
  assert.doesNotMatch(html, /8 次|RIR [0-9]|训练刺激 [0-9]| kg/);
  assert.match(html, /已练动作/);
  assert.match(html, /已记录动作/);
});

test('exercise preview uses custom prescriptions and keeps self-weight and dumbbell units distinct', () => {
  const {ui} = uiHarness(true);
  const dumbbell = api.exercises.find(exercise => exercise.id === 'dumbbell_bench_press');
  const html = ui.exercisePanel(dumbbell, {prescription:{sets:5,reps:12,load:8,rir:3}});
  assert.match(html, /5 组 × 12 次/);
  assert.match(html, /8 kg\/手/);
  assert.match(html, /目标余力 RIR 3/);
  const selfWeight = ui.exercisePanel(api.exercises[0], {prescription:{sets:1,reps:15,load:0,rir:2}});
  assert.match(selfWeight, /1 组 × 15 次/);
  assert.match(selfWeight, /自重/);
  assert.doesNotMatch(selfWeight, /0 kg/);
  const pr = ui.exercisePanel(dumbbell, {pr:true,prescription:{sets:5,reps:12,load:8,rir:3}});
  assert.match(pr, /PR · 1 次/);
  assert.doesNotMatch(pr, /5 组 × 12 次|目标余力/);
});

test('detailed daily display preserves partial sets, actual repetitions and explicit game scores', () => {
  const {ui,muscles} = uiHarness(true);
  const id = 'dumbbell_bench_press';
  const training = exampleResult();
  const records = [{type:'workout',exerciseId:id,mode:'manual',sets:2,training}];
  const html = ui.dailyPanel({planType:'train',plannedExercises:[id],records});
  assert.match(html, /data-total-sets="2"/);
  assert.match(html, /计划 3 组 × 10 次/);
  assert.match(html, /第 1 组：10 次 · 8 kg\/手 · 估计余力 RIR 2/);
  assert.match(html, /第 2 组：8 次 · 8 kg\/手 · 估计余力 RIR 1/);
  assert.match(html, /实际 18 次/);
  assert.match(html, /平均估计余力 RIR 1.5/);
  assert.match(html, /训练刺激 4.5 分 · 疲劳成本 6 分/);
  assert.match(html, /不是实际肌肉增长量或身体疲劳/);
  const mixed = ui.dailyPanel({records:[...records,...muscles.recordWorkout([],squat,'migrated')]});
  assert.match(mixed, /仅汇总有详细记录的 1 个动作；旧记录不补算分数/);
  const restored = ui.restoreState({...defaults(),trainingRecords:records,trainingHistory:[{day:7,planType:'train',plannedExercises:[id],records}]}, defaults());
  assert.deepEqual(plain(restored.trainingRecords[0].training), training);
  assert.deepEqual(plain(restored.trainingHistory[0].records[0].training), training);
});

test('weekly ledger uses seven calendar game days, accumulates repeat exercises and never adds PR sets', () => {
  const {ui,muscles} = uiHarness();
  const workout = muscles.recordWorkout([],chest,'manual');
  const history = [
    {day:1,records:workout}, // Outside day 2–8.
    {day:2,records:workout},
    {day:4,records:workout},
    {day:4,records:workout}, // Repeated snapshots do not double-count.
    {day:6,records:muscles.recordPR([],chest)},
    {day:8,records:workout}, // Current snapshot replaces stale history.
    {day:9,records:workout},
    {day:'3',records:workout}
  ];
  const html = ui.weeklyPanel(history,{day:8,records:[]});
  assert.match(html, /data-week-start="2" data-week-end="8" data-total-sets="6" data-training-days="2"/);
  assert.match(html, /胸肌<\/span><strong>6/);
  assert.match(html, /肩部<\/span><strong>6/);
  assert.match(html, /不补算缺失日期/);
  assert.match(html, /PR 不折算为常规组/);
  assert.match(ui.weeklyPanel([], {day:3,planType:'rest',records:[]}), /data-week-start="1" data-week-end="3" data-total-sets="0"/);
  assert.match(ui.weeklyPanel(null), /还没有力量训练记录/);
});

test('real model records survive JSON migration and render their actual weekly volume', {skip:!trainingCode}, () => {
  const {ui,muscles,training} = uiHarness('real');
  const id = 'dumbbell_bench_press';
  const prescription = {sets:2,reps:10,load:8,rir:2};
  const result = training.simulate(id,prescription,{body:0,fatigue:0,strength:1});
  const records = muscles.normalizeRecords([{type:'workout',exerciseId:id,mode:'auto',training:result}]);
  assert.equal(records[0].sets, 2);
  const saved = plain({...defaults(),prescriptionPlan:training.normalizePrescriptionPlan(),trainingRecords:records,
    trainingHistory:[{day:7,planType:'train',plannedExercises:[id],records}]});
  const restored = ui.restoreState(saved,defaults());
  assert.deepEqual(plain(restored.trainingRecords[0].training), plain(result));
  assert.equal(restored.prescriptionPlan[0][chest].load, 20);
  assert.ok(ui.dailyPanel({planType:'train',plannedExercises:[id],records:restored.trainingRecords}).includes(`第 1 组：${result.setResults[0].reps} 次 · 8 kg/手`));
  assert.match(ui.weeklyPanel(restored.trainingHistory,{day:8,records:restored.trainingRecords}), /data-total-sets="4"/);
  const damaged = ui.restoreState({...saved,trainingRecords:[{type:'workout',exerciseId:id,training:{...plain(result),feedbackCode:'<script>'}}]},defaults());
  assert.equal(damaged.trainingRecords.length, 0);
  assert.equal(damaged.finishedMoves.length, 0);
});


test('event growth credit survives reload as a bounded fraction and does not invent legacy bonus', () => {
  const {ui} = uiHarness();
  const saved = {...defaults(), trainingProgress:{
    machine_chest_press:{factor:1.02,qualityStreak:0,sessions:2,growthCredit:0.05},
    bodyweight_squat:{factor:1,qualityStreak:1,sessions:1},
    crunches:{factor:1,qualityStreak:0,sessions:0,growthCredit:100}
  }};
  const restored=ui.restoreState(saved,defaults());
  assert.equal(restored.trainingProgress.machine_chest_press.growthCredit,0.05);
  assert.equal(restored.trainingProgress.bodyweight_squat.growthCredit,undefined);
  assert.ok(restored.trainingProgress.crunches.growthCredit<2);
  assert.equal(saved.trainingProgress.crunches.growthCredit,100);
});
