import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const code = await readFile(new URL('../dist/events.js', import.meta.url), 'utf8');
const deterministicMath = Object.create(Math);
deterministicMath.random = () => { throw new Error('Event settlement must never call Math.random'); };
const context = vm.createContext({ window: {}, Math: deterministicMath });
vm.runInContext(code, context, { filename: 'events.js' });
const api = context.window.FitnessEvents;
const movement = 'machine_chest_press', eventId = 'good_day';
const plain = value => JSON.parse(JSON.stringify(value));
const choose = (state, choice = 'aggressive', overrides = {}) => api.chooseEvent(state,
  { day: state.day, eventId, exerciseId: movement, choice, availableMinutes: api.remainingMinutes(state, 0), ...overrides });
const complete = (state, overrides = {}) => api.resolveEvent(state,
  { day: state.day, exerciseId: movement, successful: true, completed: true, primaryMuscles: ['chest'], ...overrides });
function findSeed(test, day = 8, event = eventId, exercise = movement) {
  for (let index = 0; index < 100000; index++) {
    const seed = 'event-test-' + index;
    if (test(api.roll(seed, day, event, exercise))) return seed;
  }
  throw new Error('No matching deterministic seed');
}
const hurtSeed = findSeed(value => value < .01), safeSeed = findSeed(value => value >= .06);
function injuredState(day = 8, muscles = ['chest']) {
  const seed = findSeed(value => value < .01, day);
  return complete(choose(api.createState(seed, day)).state, { primaryMuscles: muscles }).state;
}
function frozen(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}

test('three choices and time budget are explicit immutable game constants', () => {
  assert.deepEqual(plain(Object.fromEntries(Object.entries(api.CHOICES).map(([id, value]) => [id,
    [value.risk, value.prepMinutes, value.extraTrainingMinutes, value.extraFatigue, value.bonusRate]]))), {
    cautious: [.01, 15, 0, 0, 0], balanced: [.02, 0, 0, 0, 0], aggressive: [.06, 0, 5, 3, .05]
  });
  assert.deepEqual(Object.keys(api.EVENTS), ['compensation', 'good_day', 'last_set', 'equipment_busy', 'friend_challenge']);
  assert.deepEqual(plain(api.BUDGET), { dailyMinutes: 150, mealReservation: [30, 10, 10], minutesPerSet: 5, commute: [40, 10], pr: 10 });
  assert.equal(api.riskFor('__proto__'), null); assert.equal(api.riskFor('unknown'), null);
  assert.throws(() => { api.CHOICES.aggressive.risk = 1; }, TypeError);
});

test('seed roll is stable, bounded, option-independent and changes with event identity', () => {
  const first = api.roll('存档 seed', 8, eventId, movement);
  assert.equal(api.roll('存档 seed', 8, eventId, movement), first);
  assert.notEqual(api.roll('存档 seed', 9, eventId, movement), first);
  assert.notEqual(api.roll('存档 seed', 8, 'last_set', movement), first);
  assert.notEqual(api.roll('存档 seed', 8, eventId, 'pushups'), first);
  let cautious = 0, balanced = 0, aggressive = 0;
  for (let index = 0; index < 10000; index++) {
    const value = api.roll('scan-' + index, 8, eventId, movement);
    assert.ok(value >= 0 && value < 1);
    if (value < .01) cautious++; if (value < .02) balanced++; if (value < .06) aggressive++;
  }
  assert.ok(cautious > 50 && cautious < 160, cautious);
  assert.ok(balanced > 120 && balanced < 300, balanced);
  assert.ok(aggressive > 450 && aggressive < 800, aggressive);
});

test('one choice locks the whole game day, including target and event changes, across reload', () => {
  const input = frozen(api.createState(safeSeed, 8)), snapshot = JSON.stringify(input);
  const selected = choose(input, 'cautious');
  assert.equal(selected.ok, true); assert.equal(selected.charged, 15);
  assert.equal(selected.selection.choice, 'cautious'); assert.equal(api.spentMinutes(selected.state), 15);
  const restored = api.normalizeState(plain(selected.state), 8);
  assert.equal(restored.daily.selected.roll, selected.selection.roll);
  const repeated = choose(restored, 'cautious');
  assert.equal(repeated.ok, true); assert.equal(repeated.charged, 0);
  for (const changes of [{ choice: 'aggressive' }, { eventId: 'last_set' }, { exerciseId: 'pushups' }]) {
    const locked = choose(restored, 'cautious', changes);
    assert.equal(locked.ok, false); assert.equal(locked.reason, 'choice_locked');
    assert.deepEqual(plain(locked.state), plain(restored));
  }
  assert.equal(JSON.stringify(input), snapshot);
});

test('cautious preparation checks the current spendable budget and is never charged twice', () => {
  const initial = api.createState(safeSeed, 8);
  const unavailable = choose(initial, 'cautious', { availableMinutes: 14 });
  assert.equal(unavailable.ok, false); assert.equal(unavailable.state.daily.selected, null);
  assert.equal(api.spentMinutes(unavailable.state), 0); assert.equal(unavailable.state.history.length, 0);
  const exact = choose(initial, 'cautious', { availableMinutes: 15 });
  assert.equal(exact.ok, true); assert.equal(exact.charged, 15);
  const abandoned = complete(exact.state, { completed: false, successful: false });
  assert.equal(abandoned.applied, false); assert.equal(api.spentMinutes(abandoned.state), 15);
});

test('every completed event uses its exact risk threshold, including an unsuccessful workout', () => {
  const bands = [findSeed(value => value < .01), findSeed(value => value >= .01 && value < .02),
    findSeed(value => value >= .02 && value < .06), findSeed(value => value >= .06)];
  for (const seed of bands) for (const choice of Object.keys(api.CHOICES)) {
    const state = choose(api.createState(seed, 8), choice).state;
    const result = complete(state, { successful: false });
    assert.equal(result.applied, true);
    assert.equal(result.outcome.hurt, api.roll(seed, 8, eventId, movement) < api.riskFor(choice));
    assert.equal(result.outcome.bonusEligible, false);
    assert.equal(result.state.injuries.length, result.outcome.hurt ? 1 : 0);
  }
});

test('cancelled or zero-set attempts cannot roll an injury, resolve, spend effort or grant growth', () => {
  const selected = choose(api.createState(hurtSeed, 8)).state;
  const empty = complete(selected, { completed: false });
  assert.equal(empty.applied, false); assert.equal(empty.outcome.resolved, false);
  assert.equal(empty.outcome.hurt, false); assert.equal(empty.outcome.extraFatigue, 0);
  assert.equal(empty.outcome.extraTrainingMinutes, 0); assert.equal(empty.state.injuries.length, 0);
  assert.equal(empty.state.daily.selected.status, 'selected');
  assert.equal(api.growthBonus(1, 'aggressive', empty.outcome), 0);
  const later = complete(empty.state); assert.equal(later.applied, true); assert.equal(later.outcome.hurt, true);
});

test('settlement and injury are applied only once even after JSON save and repeated callbacks', () => {
  const first = complete(choose(api.createState(hurtSeed, 8)).state);
  const restored = api.normalizeState(plain(first.state), 8), repeated = complete(restored, { successful: false });
  assert.equal(first.applied, true); assert.equal(repeated.applied, false);
  assert.equal(repeated.state.injuries.length, 1); assert.equal(repeated.state.history.length, 1);
  assert.deepEqual(plain(repeated.state), plain(restored));
  assert.deepEqual(plain(repeated.outcome), plain(first.outcome));
});

test('aggressive growth returns only an eligible extra increment, with effort costs even on failure or injury', () => {
  const successful = complete(choose(api.createState(safeSeed, 8)).state);
  assert.equal(successful.outcome.bonusEligible, true);
  assert.equal(api.growthBonus(1, 'aggressive', successful.outcome), .05);
  assert.equal(api.growthBonus(.02, 'aggressive', successful.outcome), .001);
  assert.equal(api.growthBonus(1, 'balanced', successful.outcome), 0);
  const unsuccessful = complete(choose(api.createState(safeSeed, 8)).state, { successful: false });
  const hurt = complete(choose(api.createState(hurtSeed, 8)).state);
  for (const result of [successful, unsuccessful, hurt]) {
    assert.equal(result.outcome.extraTrainingMinutes, 5); assert.equal(result.outcome.extraFatigue, 3);
    assert.equal(api.spentMinutes(result.state), 0, 'root owns the atomic workout cost transaction');
  }
  for (const result of [unsuccessful, hurt]) assert.equal(api.growthBonus(1, 'aggressive', result.outcome), 0);
  for (const invalid of [NaN, Infinity, -1, 0, '1']) assert.equal(api.growthBonus(invalid, 'aggressive', successful.outcome), 0);
});

test('an unrelated existing injury permits eligible growth, but a matching restriction cannot', () => {
  for (const [muscles, eligible] of [[['quadriceps'], true], [['chest'], false]]) {
    const state = api.createState(safeSeed, 8);
    state.injuries = [{ key: 'older', day: 7, exerciseId: 'bodyweight_squat', muscles, remainingTrainingDays: 2, lastRecoveryDay: 0 }];
    const settled = complete(choose(state).state);
    assert.equal(settled.outcome.bonusEligible, eligible);
  }
});

test('injury limits only overlapping primary muscles and lasts two later completed training days', () => {
  let state = injuredState();
  assert.equal(api.isRestricted(state, ['chest'], 8), true);
  assert.equal(api.isRestricted(state, ['lats'], 8), false);
  assert.equal(api.isRestricted(state, ['chest'], 7), false);
  state = api.finishRecoveryDay(state, { day: 8, train: true });
  assert.equal(state.injuries[0].remainingTrainingDays, 2, 'injury day is not a recovery credit');
  state = api.advanceDay(state, 9);
  assert.equal(api.isRestricted(state, ['chest'], 9), true);
  state = api.finishRecoveryDay(state, { day: 9, train: false });
  assert.equal(state.injuries[0].remainingTrainingDays, 2, 'rest day does not consume planned-training-day counter');
  state = api.advanceDay(state, 10);
  assert.equal(state.injuries[0].remainingTrainingDays, 2, 'navigation alone is not completion');
  state = api.finishRecoveryDay(state, { day: 10, train: true });
  assert.equal(state.injuries[0].remainingTrainingDays, 1);
  state = api.finishRecoveryDay(state, { day: 10, train: true });
  assert.equal(state.injuries[0].remainingTrainingDays, 1, 'duplicate completion does not consume another day');
  state = api.advanceDay(state, 12); assert.equal(api.isRestricted(state, ['chest'], 12), true);
  state = api.finishRecoveryDay(state, { day: 12, train: true });
  assert.equal(state.injuries[0].remainingTrainingDays, 0); assert.equal(api.isRestricted(state, ['chest'], 12), true);
  state = api.normalizeState(plain(state), 12);
  assert.equal(api.isRestricted(state, ['chest'], 12), true, 'save/reload keeps the final recovery day restricted');
  state = api.finishRecoveryDay(state, { day: 12, train: true });
  assert.equal(state.injuries[0].remainingTrainingDays, 0);
  state = api.advanceDay(state, 13);
  assert.equal(api.isRestricted(state, ['chest'], 13), false, 'unlock starts on the next game day');
});

test('last-day recovery restriction also excludes related bonus growth without blocking other muscles', () => {
  for (const [muscles, eligible] of [[['chest'], false], [['quadriceps'], true]]) {
    let state = api.createState(findSeed(value => value >= .06, 12), 12);
    state.injuries = [{ key: 'older', day: 8, exerciseId: movement, muscles, remainingTrainingDays: 1, lastRecoveryDay: 10 }];
    state = choose(state).state;
    state = api.finishRecoveryDay(state, { day: 12, train: true });
    assert.equal(state.injuries[0].remainingTrainingDays, 0);
    const settled = complete(api.normalizeState(plain(state), 12));
    assert.equal(settled.outcome.hurt, false);
    assert.equal(settled.outcome.bonusEligible, eligible);
    assert.equal(api.growthBonus(1, 'aggressive', settled.outcome), eligible ? .05 : 0);
  }
  const uninjured = api.finishRecoveryDay(api.createState(safeSeed, 12), { day: 12, train: true });
  assert.equal(api.isRestricted(uninjured, ['chest'], 12), false, 'normal completed training does not restrict PR');
});

test('preview, save normalization, jumping days and wrong-day completion never heal an injury', () => {
  const source = frozen(injuredState()), snapshot = JSON.stringify(source);
  api.isRestricted(source, ['chest'], 9); api.normalizeState(source, 8);
  assert.equal(api.finishRecoveryDay(source, { day: 9, train: true }).injuries[0].remainingTrainingDays, 2);
  assert.equal(api.advanceDay(source, 100).injuries[0].remainingTrainingDays, 2);
  assert.equal(JSON.stringify(source), snapshot);
});

test('the daily time ledger reserves meals and charges unique keys once', () => {
  let state = api.createState(safeSeed, 8);
  assert.equal(api.remainingMinutes(state, 0), 120); assert.equal(api.remainingMinutes(state, 1), 140);
  for (const [key, cost] of [['commute', 40], ['training:chest', 15], ['event-extra', 5], ['pr', 10]]) {
    const payment = api.spend(state, key, cost, api.remainingMinutes(state, 0)); assert.equal(payment.ok, true); state = payment.state;
  }
  assert.equal(api.spentMinutes(state), 70); assert.equal(api.remainingMinutes(state, 0), 50);
  const repeated = api.spend(state, 'commute', 40, 0);
  assert.equal(repeated.ok, true); assert.equal(repeated.charged, 0); assert.equal(api.spentMinutes(repeated.state), 70);
  assert.equal(api.spend(state, 'excess', 51, api.remainingMinutes(state, 0)).ok, false);
  const exact = api.spend(state, 'last', 50, api.remainingMinutes(state, 0));
  assert.equal(exact.ok, true); assert.equal(api.remainingMinutes(exact.state, 0), 0);
  assert.equal(api.spentMinutes(exact.state), 120);
});

test('advance resets daily charges and choice, retains history and never silently moves backwards', () => {
  let state = choose(api.createState(safeSeed, 8), 'cautious').state;
  state = api.finishRecoveryDay(state, { day: 8, train: true });
  const next = api.advanceDay(state, 9);
  assert.equal(next.day, 9); assert.equal(next.daily.selected, null); assert.equal(api.spentMinutes(next), 0);
  assert.equal(next.daily.recoveryCompleted, false); assert.equal(next.history.length, 1); assert.equal(next.seed, state.seed);
  assert.equal(api.advanceDay(next, 8).day, 9); assert.equal(choose(next, 'balanced').ok, true);
  assert.equal(choose(state, 'aggressive').ok, false);
});

test('history is bounded at 28 event rows while current locks and injuries remain independent', () => {
  let state = api.createState(safeSeed, 1);
  for (let day = 1; day <= 40; day++) {
    state = api.advanceDay(state, day); state = choose(state, 'balanced').state;
    assert.ok(state.history.length <= 28);
  }
  assert.equal(state.history.length, 28); assert.equal(state.history[0].day, 13);
  assert.equal(state.daily.selected.day, 40); assert.equal(choose(state, 'aggressive').reason, 'choice_locked');
});

test('normalization is detached and idempotent, preserves extension fields and rejects corrupt fields', () => {
  const source = plain(choose(api.createState(safeSeed, 8), 'cautious').state);
  source.extension = 'keep me'; source.daily.extension = 'keep daily'; source.daily.selected.roll = -1;
  source.daily.spending.bad = Infinity; source.daily.spending.negative = -20;
  source.injuries.push({ key: 'invalid', day: -1, exerciseId: movement, muscles: [], remainingTrainingDays: 100 });
  const normalized = api.normalizeState(frozen(source), 8);
  assert.equal(normalized.extension, 'keep me'); assert.equal(normalized.daily.extension, 'keep daily');
  assert.equal(normalized.daily.selected.roll, api.roll(safeSeed, 8, eventId, movement));
  assert.equal(api.spentMinutes(normalized), 15); assert.equal(normalized.injuries.length, 0);
  assert.deepEqual(plain(api.normalizeState(normalized, 8)), plain(normalized));
  normalized.daily.spending.extra = 10; assert.equal(source.daily.spending.extra, undefined);
  for (const invalid of [null, undefined, 3, '', []]) assert.equal(api.normalizeState(invalid, 8).day, 8);
});

test('invalid choices, missing completion muscle tags and unsafe payment keys leave effects unapplied', () => {
  const state = api.createState(hurtSeed, 8);
  for (const override of [{ choice: 'bad' }, { eventId: '__proto__' }, { exerciseId: '__proto__' }, { day: 7 }]) {
    const result = choose(state, 'aggressive', override); assert.equal(result.ok, false); assert.equal(result.state.daily.selected, null);
  }
  for (const [key, amount] of [['__proto__', 15], ['constructor', 1], ['key', Infinity], ['key', -1], ['key', 1.5]])
    assert.equal(api.spend(state, key, amount, 150).ok, false);
  const selected = choose(state).state;
  assert.equal(complete(selected, { primaryMuscles: [] }).applied, false);
  assert.equal(complete(selected, { exerciseId: 'pushups' }).applied, false);
  assert.equal(complete(selected, { day: 9 }).applied, false);
});
