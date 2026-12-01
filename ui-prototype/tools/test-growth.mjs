import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({ window: {} });
for (const file of ['data/exercise-muscles.js', 'training.js', 'growth.js']) {
  vm.runInContext(await readFile(new URL('../dist/' + file, import.meta.url), 'utf8'), context, { filename: file });
}
const G = context.window.FitnessGrowth, T = context.window.FitnessTraining, M = context.window.FitnessMuscles;
const plain = value => JSON.parse(JSON.stringify(value));
function records(body = 0, fatigue = 15, daily = false) {
  let result = [];
  for (const id of ['bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown']) {
    const prescription = { sets: daily ? 4 : 3, reps: 8, rir: 2, load: body === 1 ? 17.5 : 20 };
    const simulated = T.simulate(id, prescription, { body, fatigue, strength: 1.08 });
    if (simulated.setResults.length) result = M.recordWorkout(result, id, 'auto', simulated);
  }
  return result;
}
function input(day, body = 0, overrides = {}) {
  const train = [0, 2, 4].includes((day - 1) % 7);
  return { day, kcal: 2200, protein: 140, fatigue: train ? 38 : 20, recoveryQuality: 1,
    trainingRecords: train ? records(body) : [], plannedTrain: train, planCompleted: true, habit: Math.min(100, day * 4), ...overrides };
}
function simulate(body = 0, length = 28, options = {}) {
  let growth = G.create(body);
  for (let day = 1; day <= length; day++) {
    const changes = typeof options === 'function' ? options(day, growth) : options;
    growth = G.settleDay(growth, input(day, body, changes));
  }
  return growth;
}
function invariant(growth) {
  const b = G.body(growth), c = growth.composition;
  assert.ok(Object.values(b).every(Number.isFinite));
  assert.ok(Math.abs(b.weight - c.fatMass - c.muscleMass - c.otherLean) <= .0011);
  assert.ok(Math.abs(b.fat - c.fatMass / (c.fatMass + c.muscleMass + c.otherLean) * 100) <= .00051);
  assert.ok(b.fat >= 7.999 && b.fat <= 50.001);
  assert.ok(b.muscle >= 18 && b.muscle <= 55);
  assert.equal(c.otherLean, G.create(growth.bodyIndex).composition.otherLean);
}

test('three templates preserve real units and the fat/lean/muscle partition', () => {
  for (let i = 0; i < 3; i++) {
    const b = G.body(G.create(i));
    assert.equal(b.weight, G.templates[i].weight);
    assert.equal(b.fat, G.templates[i].fat);
    assert.equal(b.muscle, G.templates[i].muscle);
    invariant(G.create(i));
  }
});
test('nothing changes before seven actually settled days; no arbitrary click-to-muscle reward', () => {
  const g = simulate(0, 6), start = G.body(G.create(0));
  assert.deepEqual(plain(G.body(g)), plain(start));
  assert.equal(g.weeks.length, 0);
  const end = G.settleDay(g, input(7));
  assert.equal(end.weeks.length, 1);
  assert.ok(G.body(end).muscle > start.muscle);
  invariant(end);
});
test('day settlement is idempotent, ignores old days, does not mutate callers', () => {
  const original = G.create(0), day = input(1), originalJSON = JSON.stringify(original), dayJSON = JSON.stringify(day);
  const once = G.settleDay(original, day);
  assert.equal(JSON.stringify(original), originalJSON);
  assert.equal(JSON.stringify(day), dayJSON);
  assert.deepEqual(plain(G.settleDay(once, { ...day, kcal: 6000 })), plain(once));
  const week = simulate(0, 7);
  assert.deepEqual(plain(G.settleDay(week, day)), plain(week));
});
test('old saves and game-day gaps do not fabricate weeks or body changes', () => {
  let g = G.normalize(undefined, 1, 22);
  assert.equal(g.startDay, 22); assert.equal(g.completedDays, 0);
  g = G.settleDay(g, input(25, 1));
  assert.equal(g.completedDays, 1); assert.equal(g.days.length, 1); assert.equal(g.weeks.length, 0);
  assert.equal(G.body(g).muscle, 25);
});
test('four weeks produce actual history, differences, completed counts and a checkpoint', () => {
  const g = simulate(), r = G.report(g);
  assert.equal(r.completedDays, 28); assert.equal(r.week, 4); assert.equal(r.weeks.length, 4);
  assert.equal(r.totals.trainingDays, 12); assert.equal(r.totals.plannedDays, 12);
  assert.equal(r.totals.completedTrainingDays, 12); assert.equal(r.totals.recoveryDays, 16);
  assert.equal(r.latestWeek.startDay, 22); assert.equal(r.latestWeek.endDay, 28);
  assert.equal(r.checkpointDue, true); assert.equal(r.goal.reached, false);
  assert.ok(r.change.muscle > 0 && r.change.muscle < .8);
  assert.equal(G.report(G.settleDay(g, input(29))).checkpointDue, false);
});
test('body switching resets the model instead of mixing two body templates', () => {
  const g = G.normalize(simulate(0), 1, 29);
  assert.equal(g.completedDays, 0); assert.equal(g.startDay, 29);
  assert.equal(G.body(g).weight, 55);
});
test('reload normalizes and preserves a legitimate progress state', () => {
  const g = simulate(2, 35), restored = G.normalize(plain(g), 2, 36);
  assert.deepEqual(plain(restored), plain(g));
  assert.deepEqual(plain(G.settleDay(restored, input(36, 2))), plain(G.settleDay(g, input(36, 2))));
});
test('PR and legacy sets cannot create made-up muscle stimulus', () => {
  const legacy = M.recordWorkout([], 'bodyweight_squat', 'manual');
  const prs = M.recordPR(legacy, 'machine_chest_press');
  const g = simulate(0, 7, { trainingRecords: prs });
  assert.equal(g.weeks[0].actualSets, 0);
  assert.equal(G.body(g).muscle, 31);
});
test('actual recorded sets deduplicate by exercise; mode has no growth multiplier', () => {
  const rows = records(), duplicate = [...rows, ...rows];
  const normal = simulate(0, 7, { trainingRecords: rows });
  const doubled = simulate(0, 7, { trainingRecords: duplicate });
  const manual = simulate(0, 7, { trainingRecords: rows.map(row => ({ ...row, mode: 'manual' })) });
  assert.deepEqual(plain(G.body(normal)), plain(G.body(doubled)));
  assert.deepEqual(plain(G.body(normal)), plain(G.body(manual)));
});
test('adding protein above the game saturation point does not create infinite gains', () => {
  assert.deepEqual(plain(G.body(simulate(0, 28, { protein: 140 }))), plain(G.body(simulate(0, 28, { protein: 300 }))));
});
test('food alone changes weight without training-driven muscle growth', () => {
  const g = simulate(0, 28, { trainingRecords: [], kcal: 2650, protein: 150 });
  assert.ok(G.body(g).fatMass > G.body(G.create(0)).fatMass);
  assert.ok(G.body(g).muscle <= 31);
  assert.ok(G.guidance(g).some(text => text.includes('实际完成')));
});
test('repeated mass-gainer surplus increases fat; one purchase is not an instant failed run', () => {
  const normal = simulate(0, 28, { kcal: 2200 }), extra = simulate(0, 28, { kcal: 2580 });
  assert.ok(G.body(extra).fatMass > G.body(normal).fatMass + .8);
  assert.ok(G.body(extra).muscle - G.body(normal).muscle < .2);
  const oneServing = simulate(0, 28, day => ({ kcal: day === 1 ? 2580 : 2200 }));
  assert.ok(Math.abs(G.body(oneServing).weight - G.body(normal).weight) < .1);
});
test('large deficit is not an optimal muscle strategy; recovery constrains high volume', () => {
  const normal = simulate(), hungry = simulate(0, 28, { kcal: 1300, protein: 50 });
  const exhausted = simulate(0, 28, { trainingRecords: records(0, 15, true), fatigue: 90, recoveryQuality: .45 });
  assert.ok(G.body(hungry).muscle < G.body(normal).muscle);
  assert.ok(G.body(exhausted).muscle < G.body(normal).muscle);
  assert.ok(G.guidance(hungry).some(text => text.includes('缺口偏大')));
  assert.ok(G.guidance(exhausted).some(text => text.includes('疲劳')));
});
test('longer recovery modestly helps without guaranteeing growth or breaking resource units', () => {
  const rested = simulate(0, 28, { recoveryQuality: 1.1 }), short = simulate(0, 28, { recoveryQuality: .65 });
  assert.ok(G.body(rested).muscle > G.body(short).muscle);
  assert.ok(G.body(rested).muscle - G.body(short).muscle < .2);
});
test('single-muscle spam gives less whole-body growth than a balanced plan', () => {
  const curls = T.simulate('dumbbell_bicep_curl', { sets: 4, reps: 15, load: 3, rir: 2 }, { fatigue: 10 });
  const rows = M.recordWorkout([], 'dumbbell_bicep_curl', 'auto', curls);
  const balanced = simulate(0, 28), spam = simulate(0, 28, day => ({ trainingRecords: [0, 2, 4].includes((day - 1) % 7) ? rows : [] }));
  assert.ok(G.body(balanced).muscle > G.body(spam).muscle);
  assert.ok(G.guidance(spam).some(text => text.includes('肌群')));
});
test('goal requires both muscle and a bounded fat range; very low fat alone cannot win', () => {
  const g = G.create(0); g.composition.muscleMass = 32;
  g.composition.fatMass = (32 + g.composition.otherLean) * .15 / .85;
  assert.equal(G.report(g).goal.reached, true);
  g.composition.muscleMass = 25;
  assert.equal(G.report(g).goal.reached, false);
  g.composition.muscleMass = 32; g.composition.fatMass = 4;
  assert.equal(G.report(g).goal.reached, false);
});
test('input NaNs and corrupted saves cannot introduce non-finite numbers or double-count lean tissue', () => {
  const g = G.create(0); g.composition = { muscleMass: NaN, fatMass: Infinity, otherLean: -100 };
  g.days = [{ day: 2, kcal: NaN }]; g.lastSettledDay = 2; g.completedDays = 2;
  const restored = G.normalize(g, 0, 3); invariant(restored);
  const updated = G.settleDay(restored, input(3, 0, { kcal: NaN, protein: Infinity, fatigue: -20, recoveryQuality: NaN }));
  invariant(updated); assert.ok(Number.isFinite(updated.days.at(-1).balance));
});
test('malformed reports and missing daily history cannot fabricate a complete checkpoint', () => {
  const original = simulate(0, 7);
  original.weeks = [{ number: 1, startDay: 1, endDay: 7, current: {}, change: {} }];
  const normalized = G.normalize(original, 0, 8);
  assert.equal(normalized.weeks.length, 0);
  const broken = simulate(0, 28); broken.days = broken.days.slice(-2);
  const repaired = G.normalize(broken, 0, 29);
  assert.equal(repaired.completedDays, 2); assert.equal(G.report(repaired).checkpointDue, false);
  assert.equal(G.settleDay(G.create(0), input(0)).completedDays, 0);
});
test('three four-week routes differ while preserving coherent body composition', () => {
  const outcomes = [];
  for (let body = 0; body < 3; body++) {
    const g = simulate(body, 28, { kcal: body === 1 ? 2220 : 2200, protein: 144 });
    invariant(g); outcomes.push({ body: G.templates[body].name, ...plain(G.report(g).change) });
    assert.equal(g.weeks.length, 4);
    assert.ok(Math.abs(G.report(g).change.muscle) < 1);
  }
  assert.ok(outcomes[1].weight > outcomes[0].weight);
  assert.ok(outcomes[2].fat < outcomes[0].fat);
  console.log('Four-week game calibration:', JSON.stringify(outcomes));
});
test('long play keeps bounded history and finite state, with no infinite bulking or extreme dieting exploit', () => {
  for (let body = 0; body < 3; body++) {
    for (const kcal of [800, 2200, 6000]) {
      const g = simulate(body, 756, { kcal, protein: kcal === 800 ? 40 : 144 });
      invariant(g); assert.equal(g.days.length, 364); assert.equal(g.weeks.length, 104);
      assert.equal(g.completedDays, 756);
      assert.equal(G.report(g).totals.recordedDays, 364);
      assert.ok(g.weeks.every(week => Math.abs(week.change.muscle) <= .201));
    }
  }
});
test('every starting route can eventually reach the shared goal without a guaranteed four-week win', () => {
  const finishDays = [];
  for (let body = 0; body < 3; body++) {
    let g = G.create(body), finished = null;
    for (let day = 1; day <= 728; day++) {
      const current = G.body(g), daily = input(day, body), sets = daily.trainingRecords.reduce((n, row) => n + row.sets, 0);
      const balance = current.fat > 16 ? -250 : current.fat < 12.5 ? 100 : 30;
      g = G.settleDay(g, { ...daily, kcal: 1100 + 16 * current.weight + 12 * sets + balance, protein: current.weight * 1.6 });
      if (G.report(g).goal.reached) { finished = day; break; }
    }
    assert.ok(finished && finished > 28);
    assert.equal(g.goalReachedDay, finished);
    assert.equal(G.report(g).goal.everReached, true);
    invariant(g); finishDays.push(finished);
  }
  assert.ok(finishDays[0] < finishDays[1] && finishDays[0] < finishDays[2]);
  console.log('Authored goal reachability, game days only:', JSON.stringify(finishDays));
});
test('four-week evaluation rewards sustainable milestones without silently granting extra growth', () => {
  const g = simulate(0, 28), before = JSON.stringify(g), evaluation = G.report(g).chapterEvaluation;
  assert.equal(evaluation.number, 1); assert.equal(evaluation.completeDays, 28); assert.equal(evaluation.complete, true);
  assert.equal(evaluation.achieved, 4); assert.equal(evaluation.milestones.length, 4);
  assert.deepEqual(plain(evaluation.change), plain(G.report(g).change));
  assert.equal(JSON.stringify(g), before);
  assert.equal(G.report(g).goal.reached, false);
  assert.ok(evaluation.title.includes('基础养成'));
});
test('chapter boundaries retain day-28 evaluation and start day29 from the previous checkpoint', () => {
  const g = simulate(0, 28), next = G.settleDay(g, input(29));
  const r = G.report(next).chapterEvaluation;
  assert.equal(r.number, 2); assert.equal(r.completeDays, 1); assert.equal(r.complete, false);
  assert.deepEqual(plain(r.change), { weight: 0, fat: 0, muscle: 0 });
  assert.equal(r.milestones.find(x => x.id === 'execution').met, false);
  const nextChapter = G.report(simulate(0, 56)).chapterEvaluation;
  assert.equal(nextChapter.number, 2); assert.equal(nextChapter.completeDays, 28); assert.equal(nextChapter.complete, true);
  assert.ok(nextChapter.change.muscle > 0 && nextChapter.change.muscle < G.report(simulate(0, 56)).change.muscle);
});
test('all-rest chapters cannot receive a training milestone and missed planned days remain visible', () => {
  const rested = simulate(0, 28, { plannedTrain: false, trainingRecords: [] });
  const missed = simulate(0, 28, day => ({ planCompleted: ![0, 2, 4].includes((day - 1) % 7), trainingRecords: [] }));
  for (const g of [rested, missed]) assert.equal(G.report(g).chapterEvaluation.milestones.find(x => x.id === 'execution').met, false);
  assert.ok(G.report(missed).chapterEvaluation.milestones.find(x => x.id === 'execution').detail.includes('0 / 12'));
  assert.equal(G.report(G.create(0)).chapterEvaluation.completeDays, 0);
});
test('illness and injury pauses get recovery guidance rather than a failed-plan accusation', () => {
  for (const recoveryReason of ['illness', 'injury']) {
    const g = simulate(0, 7, { recoveryReason, planCompleted: false, trainingRecords: [], fatigue: 20 });
    assert.ok(G.guidance(g).some(text => text.includes('合理的计划调整')));
    assert.ok(!G.guidance(g).some(text => text.startsWith('计划多次没有完成')));
    assert.ok(G.report(g).chapterEvaluation.milestones[0].detail.includes('不补记训练完成'));
  }
  const chosen = simulate(0, 7, { recoveryReason: 'choice', planCompleted: false, trainingRecords: [] });
  assert.ok(G.guidance(chosen).some(text => text.startsWith('计划多次没有完成')));
  const malformed = G.settleDay(G.create(0), input(1, 0, { recoveryReason: '<script>' }));
  assert.equal(malformed.days[0].recoveryReason, null);
  const legacy = simulate(0, 7); legacy.days.forEach(row => delete row.recoveryReason);
  assert.ok(G.normalize(legacy, 0, 8).days.every(row => row.recoveryReason === null));
  const manyIssues = simulate(0, 7, { recoveryReason: 'illness', planCompleted: false, trainingRecords: [], kcal: 900, protein: 20, fatigue: 90 });
  assert.ok(G.guidance(manyIssues)[0].includes('合理的计划调整'));
});
