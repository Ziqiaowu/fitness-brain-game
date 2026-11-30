import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const exerciseCode = await readFile(new URL('../dist/data/exercise-muscles.js', import.meta.url), 'utf8');
const planCode = await readFile(new URL('../dist/plans.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const week = ['train', 'rest', 'train', 'rest', 'train', 'rest', 'rest'];
const legacyIds = ['bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown'];

function fixture({ extend = true, window = true } = {}) {
  const context = vm.createContext(window ? { window: {} } : {});
  vm.runInContext(exerciseCode, context, { filename: 'exercise-muscles.js' });
  const root = window ? context.window : context;
  const catalog = Array.from(root.FitnessMuscles.exercises);
  if (extend) {
    while (catalog.length < 12) catalog.push({ id: 'test_extra_' + catalog.length });
    root.FitnessMuscles = { ...root.FitnessMuscles, exercises: catalog };
  }
  vm.runInContext(planCode, context, { filename: 'plans.js' });
  return { api: root.FitnessPlans, root, catalog, context };
}

function share(payload) {
  // Node's independent implementation makes malformed/foreign payload tests
  // independent from the production codec.
  return 'JN2-' + Buffer.from(JSON.stringify(payload), 'ascii').toString('base64url');
}

test('default IDs preserve the first three exercises and are returned independently', () => {
  const { api } = fixture();
  assert.deepEqual(plain(api.defaultIds), legacyIds);
  const ids = api.defaultIds;
  ids.reverse();
  assert.deepEqual(plain(api.defaultIds), legacyIds);
  assert.equal(api.maxShareLength, 10000);
  assert.equal(api.maxDailyExercises, 5);
});

test('normalization preserves valid order and repairs each invalid day separately', () => {
  const { api, catalog } = fixture();
  const ordered = [catalog[4].id, catalog[0].id, catalog[3].id];
  const input = [ordered, [], ['unknown'], [legacyIds[0], legacyIds[0]], null, [legacyIds[2]], catalog.slice(0, 6).map(x => x.id)];
  const original = plain(input);
  const normalized = api.normalizePlan(input);
  assert.equal(normalized.length, 7);
  assert.deepEqual(plain(normalized[0]), ordered);
  assert.deepEqual(plain(normalized[5]), [legacyIds[2]]);
  for (const day of [1, 2, 3, 4, 6]) assert.deepEqual(plain(normalized[day]), legacyIds);
  assert.deepEqual(input, original);
  normalized[0].pop();
  assert.deepEqual(input, original);
  normalized[1].reverse();
  assert.deepEqual(plain(normalized[2]), legacyIds);
  assert.equal(new Set(normalized).size, 7);
});

test('missing or short persisted plans recover to seven independently editable days', () => {
  const { api } = fixture();
  for (const input of [undefined, null, {}, 'bad', [], new Array(7)]) {
    const recovered = api.normalizePlan(input);
    assert.deepEqual(plain(recovered), Array.from({ length: 7 }, () => legacyIds));
    assert.equal(new Set(recovered).size, 7);
  }
  const partial = api.normalizePlan([[legacyIds[1]]]);
  assert.deepEqual(plain(partial[0]), [legacyIds[1]]);
  assert.deepEqual(plain(partial[6]), legacyIds);
});

test('day validation accepts one through five known unique IDs and rejects invalid choices', () => {
  const { api, catalog } = fixture();
  for (let count = 1; count <= 5; count++) {
    assert.deepEqual(plain(api.validateDay(catalog.slice(0, count).map(x => x.id))), { valid: true, message: '' });
  }
  const invalid = [[], null, 'squat', ['missing'], [legacyIds[0], legacyIds[0]], [1], [null], new Array(1), catalog.slice(0, 6).map(x => x.id)];
  for (const ids of invalid) {
    const result = api.validateDay(ids);
    assert.equal(result.valid, false);
    assert.match(result.message, /[\u4e00-\u9fff]/);
  }
});

test('JN1 imports retain training/rest days and receive the legacy three-move plan', () => {
  const { api } = fixture();
  const parsed = api.parseShare(' \njn1-trtrtrr\t ');
  assert.deepEqual(plain(parsed.week), week);
  assert.deepEqual(plain(parsed.exercisePlan), Array.from({ length: 7 }, () => legacyIds));
  parsed.exercisePlan[0].reverse();
  assert.deepEqual(plain(parsed.exercisePlan[1]), legacyIds);
});

test('JN2 round trip preserves selected order and rest-day choices without mutating inputs', () => {
  const { api, catalog } = fixture();
  const ids = catalog.map(x => x.id);
  const plan = [[ids[3], ids[0]], [ids[7]], [ids[11], ids[4], ids[1]], [ids[8], ids[6]], [ids[10], ids[9], ids[5], ids[2], ids[0]], [ids[1]], [ids[2], ids[0]]];
  const before = JSON.stringify({ week, plan });
  const code = api.encodeShare(week, plan);
  assert.match(code, /^JN2-[A-Za-z0-9_-]+$/);
  assert.ok(code.length <= 10000);
  assert.equal(JSON.stringify({ week, plan }), before);
  const independentPayload = JSON.parse(Buffer.from(code.slice(4), 'base64url').toString('ascii'));
  assert.deepEqual(independentPayload, { w: 'TRTRTRR', p: plan });
  const restored = api.parseShare(' \n' + code + '\t');
  assert.deepEqual(plain(restored), { week, exercisePlan: plan });
  assert.deepEqual(plain(api.parseShare('jn2-' + code.slice(4))), plain(restored));
  assert.equal(api.encodeShare(restored.week, restored.exercisePlan), code);
  restored.exercisePlan[1].push(ids[2]);
  assert.deepEqual(plan[1], [ids[7]]);
});

test('weekly one-to-four training day limits apply to legacy, new imports and encoding', () => {
  const { api } = fixture();
  const plan = api.normalizePlan();
  for (let count = 0; count <= 7; count++) {
    const flags = 'T'.repeat(count) + 'R'.repeat(7 - count);
    const days = flags.split('').map(flag => flag === 'T' ? 'train' : 'rest');
    if (count >= 1 && count <= 4) {
      assert.deepEqual(plain(api.parseShare('JN1-' + flags).week), days);
      assert.deepEqual(plain(api.parseShare(share({ w: flags, p: plan })).week), days);
      assert.ok(api.encodeShare(days, plan).startsWith('JN2-'));
    } else {
      assert.throws(() => api.parseShare('JN1-' + flags), /1～4/);
      assert.throws(() => api.parseShare(share({ w: flags, p: plan })), /1～4/);
      assert.throws(() => api.encodeShare(days, plan), /1～4/);
    }
  }
});

test('malformed or unsupported sharing data is rejected with a Chinese error', () => {
  const { api } = fixture();
  const plan = api.normalizePlan();
  const bad = [undefined, null, 3, '', ' ', 'JN3-TRTRTRR', 'JN1-TRTRTR', 'JN1-TRTRTRRX', 'JN2-', 'JN2-A', 'JN2-@@@', 'JN2-e30=', 'JN2-e31',
    'JN2-' + Buffer.from('{', 'ascii').toString('base64url'),
    share(null), share([]), share({}), share({ w: 'TRTRTRR' }), share({ w: 'TRTRTR', p: plan }),
    share({ w: 'trtrtrr', p: plan }), share({ w: 'TRTRTRR', p: plan, extra: true }),
    share({ w: 'TRTRTRR', p: plan.slice(0, 6) }), share({ w: 'TRTRTRR', p: [...plan, plan[0]] })];
  for (const code of bad) assert.throws(() => api.parseShare(code), /[\u4e00-\u9fff]/);
});

test('share import and encoding reject unknown, duplicate, empty and oversized days even on rest days', () => {
  const { api, catalog } = fixture();
  for (const invalidDay of [['unknown'], [legacyIds[0], legacyIds[0]], [], null, catalog.slice(0, 6).map(x => x.id)]) {
    const plan = api.normalizePlan();
    plan[1] = invalidDay; // Rest-day choices must also remain valid for later reuse.
    assert.throws(() => api.parseShare(share({ w: 'TRTRTRR', p: plan })), /第 2 天/);
    assert.throws(() => api.encodeShare(week, plan), /第 2 天/);
  }
});

test('invalid week shapes are rejected rather than silently rewritten', () => {
  const { api } = fixture();
  const plan = api.normalizePlan();
  for (const invalid of [null, 'TRTRTRR', week.slice(0, 6), [...week, 'rest'], new Array(7), ['train', 'bad', ...week.slice(2)]]) {
    assert.throws(() => api.encodeShare(invalid, plan), /[\u4e00-\u9fff]/);
    assert.throws(() => api.snapshotPlan(invalid, plan), /[\u4e00-\u9fff]/);
  }
});

test('oversized share strings and oversized encoded plans both fail before acceptance', () => {
  const { api, root, catalog } = fixture();
  assert.throws(() => api.parseShare('JN2-' + 'A'.repeat(10000)), /10000/);
  assert.throws(() => api.parseShare(' '.repeat(10000) + 'JN1-TRTRTRR'), /10000/);
  const longId = 'long_' + 'a'.repeat(8000);
  root.FitnessMuscles = { ...root.FitnessMuscles, exercises: [...catalog, { id: longId }] };
  const plan = api.normalizePlan();
  plan[0] = [longId];
  assert.throws(() => api.encodeShare(week, plan), /10000/);
});

test('skills extend old three-item saves, clamp finite values, and ignore invalid/extra entries', () => {
  const { api, catalog } = fixture();
  const old = Object.freeze([20, 40, 100]);
  const extended = api.normalizeSkills(old);
  assert.equal(extended.length, catalog.length);
  assert.deepEqual(plain(extended.slice(0, 3)), [20, 40, 100]);
  assert.ok(extended.slice(3).every(value => value === 0));
  const corrupt = [-20, 120, 33.5, '40', NaN, Infinity, -Infinity, null, undefined, {}, 0, 80];
  const normalized = api.normalizeSkills(corrupt.concat([99, 99]));
  assert.equal(normalized.length, catalog.length);
  assert.deepEqual(plain(normalized.slice(0, 12)), [0, 100, 33.5, 0, 0, 0, 0, 0, 0, 0, 0, 80]);
  for (const input of [null, undefined, '20,40,60', {}]) assert.ok(api.normalizeSkills(input).every(value => value === 0));
});

test('plan snapshots are deeply frozen detached copies with no day-to-day sharing', () => {
  const { api } = fixture();
  const editableWeek = [...week];
  const sharedDay = [...legacyIds];
  const editablePlan = Array(7).fill(sharedDay);
  const snapshot = api.snapshotPlan(editableWeek, editablePlan);
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.week));
  assert.ok(Object.isFrozen(snapshot.exercisePlan));
  assert.ok(snapshot.exercisePlan.every(day => Object.isFrozen(day)));
  assert.equal(new Set(snapshot.exercisePlan).size, 7);
  editableWeek[0] = 'rest';
  sharedDay.reverse();
  assert.deepEqual(plain(snapshot.week), week);
  assert.deepEqual(plain(snapshot.exercisePlan[0]), legacyIds);
  assert.throws(() => snapshot.exercisePlan[0].push('bad'), /./);
});

test('the catalog is read dynamically after the module has loaded', () => {
  const { api, root, catalog } = fixture();
  const addedId = 'future_exercise';
  assert.equal(api.validateDay([addedId]).valid, false);
  root.FitnessMuscles = { ...root.FitnessMuscles, exercises: [...catalog, { id: addedId }] };
  assert.equal(api.validateDay([addedId]).valid, true);
  assert.equal(api.normalizeSkills([]).length, catalog.length + 1);
  const plan = api.normalizePlan();
  plan[6] = [addedId];
  assert.deepEqual(plain(api.parseShare(api.encodeShare(week, plan)).exercisePlan[6]), [addedId]);
  assert.deepEqual(plain(api.defaultIds), legacyIds);
});

test('ASCII sharing remains portable for future non-ASCII IDs without browser encoding APIs', () => {
  const { api, root, catalog } = fixture();
  const id = '新增动作_💪';
  root.FitnessMuscles = { ...root.FitnessMuscles, exercises: [...catalog, { id }] };
  const plan = api.normalizePlan();
  plan[0] = [id];
  const code = api.encodeShare(week, plan);
  assert.match(code, /^JN2-[A-Za-z0-9_-]+$/);
  assert.deepEqual(plain(api.parseShare(code).exercisePlan[0]), [id]);
});

test('the module also runs with globalThis and no DOM, Buffer, or base64 globals', () => {
  const { api, context } = fixture({ window: false });
  assert.equal(vm.runInContext('typeof document', context), 'undefined');
  assert.equal(vm.runInContext('typeof Buffer', context), 'undefined');
  assert.equal(vm.runInContext('typeof atob', context), 'undefined');
  const restored = api.parseShare(api.encodeShare(week, api.normalizePlan()));
  assert.deepEqual(plain(restored.week), week);
});
