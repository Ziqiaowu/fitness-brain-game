import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../dist/world.js', import.meta.url), 'utf8');
function load() { const window = {}; vm.runInContext(source, vm.createContext({ window })); return window.FitnessWorld; }
const world = load();

test('weather is deterministic across reloads and only rain adds a five-minute commute', () => {
  const other = load(), seen = new Set();
  for (let day = 1; day <= 120; day++) {
    const weather = world.conditions('demo-run', day); seen.add(weather.weather);
    assert.deepEqual(JSON.parse(JSON.stringify(weather)), JSON.parse(JSON.stringify(other.conditions('demo-run', day))));
    assert.equal(weather.commuteExtra, weather.weather === 'rainy' ? 5 : 0);
    assert.ok(weather.label && weather.description);
  }
  assert.deepEqual([...seen].sort(), ['cloudy', 'rainy', 'sunny']);
  assert.ok(Array.from({ length: 50 }, (_, i) => world.conditions('one', i + 1).weather !== world.conditions('two', i + 1).weather).some(Boolean));
});

test('each complete week has exactly two spaced offers instead of a daily interruption', () => {
  for (const seed of ['a', 'b', 'c', 42, 'fitness-long-run']) {
    for (let week = 0; week < 12; week++) {
      const days = Array.from({ length: 7 }, (_, i) => week * 7 + i + 1).filter(day => world.lifeOffer(seed, day, { fatigue: 50 }));
      assert.equal(days.length, 2, 'two scheduled days for ' + seed + ' week ' + week);
      assert.ok(days[1] - days[0] >= 2);
    }
  }
});

test('all life stories have bounded choices and balanced is the unchanged baseline', () => {
  assert.equal(Object.keys(world.LIFE_EVENTS).length, 8);
  for (const event of Object.values(world.LIFE_EVENTS)) {
    assert.deepEqual([...event.choices.map(choice => choice.id)], ['cautious', 'balanced', 'aggressive']);
    assert.ok(event.title && event.description); assert.equal(event.terminal, undefined);
    const [cautious, balanced, aggressive] = event.choices;
    assert.ok(cautious.timeCost > balanced.timeCost); assert.ok(cautious.fatigueDelta < balanced.fatigueDelta);
    assert.ok(aggressive.fatigueDelta > balanced.fatigueDelta);
    assert.deepEqual([balanced.timeCost, balanced.fatigueDelta, balanced.cashDelta, balanced.recoveryMultiplier], [0, 0, 0, 1]);
    for (const choice of event.choices) {
      assert.ok(Number.isFinite(choice.timeCost) && choice.timeCost >= 0 && choice.timeCost <= 20);
      assert.ok(Number.isFinite(choice.fatigueDelta) && Math.abs(choice.fatigueDelta) <= 10);
      assert.ok(Number.isFinite(choice.cashDelta) && choice.cashDelta >= 0 && choice.cashDelta <= 35);
      assert.ok(choice.recoveryMultiplier >= .7 && choice.recoveryMultiplier <= 1.1);
      assert.ok(Number.isInteger(choice.illDays) && choice.illDays >= 0 && choice.illDays <= 4);
      assert.equal(choice.strengthBonus, undefined); assert.equal(choice.ending, undefined);
    }
  }
});

test('cold is an explicit recovery event with no strength reward or fatal roll', () => {
  const cold = world.LIFE_EVENTS.cold;
  assert.deepEqual([...cold.choices.map(choice => choice.illDays)], [1, 2, 3]);
  assert.ok(cold.description.includes('训练暂缓'));
  assert.ok(cold.choices.every(choice => choice.cashDelta === 0 && choice.strengthBonus === undefined));
  for (const event of Object.values(world.LIFE_EVENTS)) {
    if (event.id !== 'cold') assert.ok(event.choices.every(choice => choice.illDays === 0));
    assert.equal(event.fatalRisk, undefined);
  }
});

test('context filters inappropriate events, recent repeats and completed days', () => {
  const seen = new Set();
  for (let day = 1; day <= 700; day++) {
    const ordinary = world.lifeOffer('catalog', day, { fatigue: 50 });
    if (ordinary) seen.add(ordinary.id);
    const constrained = world.lifeOffer('catalog', day, { fatigue: 0, illDays: 2, trainingDay: false, recentIds: ['overtime', 'late_gaming'] });
    if (constrained) assert.ok(!['sore_day', 'cold', 'maintenance', 'overtime', 'late_gaming'].includes(constrained.id));
    assert.equal(world.lifeOffer('catalog', day, { done: true }), null);
  }
  assert.equal(seen.size, 8, 'every authored story is reachable');
});

test('ordinary gameplay only offers life choices; bad endings require separate confirmed stories', () => {
  for (const kind of ['accident', 'sudden']) {
    const story = world.dangerStory(kind);
    assert.equal(story.ending, kind); assert.equal(story.requiresConfirmation, true);
    assert.ok(story.warning.includes('虚构')); assert.ok(story.abortLabel && story.continueLabel && story.description);
    assert.equal(world.ENDINGS[kind].terminal, true);
  }
  assert.equal(world.dangerStory('__proto__'), null); assert.equal(world.dangerStory('other'), null);
  assert.equal(world.dangerStory(null), null);
  assert.equal(world.LIFE_EVENTS.maintenance.dangerKind, 'accident');
});

test('cold starts after the tutorial week, at most once per chapter and at least fourteen days apart', () => {
  let totalCold = 0;
  for (const seed of ['a', 'b', 'cold-boundary', 'long-story']) {
    const history = [], chapters = new Map(); let lastCold = -100;
    for (let day = 1; day <= 280; day++) {
      const offer = world.lifeOffer(seed, day, { fatigue: 45, recentEvents: history, recentIds: history.slice(-2).map(row => row.id) });
      if (!offer) continue;
      if (offer.id === 'cold') {
        assert.ok(day >= 8); assert.ok(day - lastCold >= 14);
        const chapter = Math.floor((day - 1) / 28); chapters.set(chapter, (chapters.get(chapter) || 0) + 1);
        assert.equal(chapters.get(chapter), 1); lastCold = day; totalCold++;
      }
      history.push({ id: offer.id, day });
    }
    assert.equal(history.length, 80, 'cooldown substitutes a life story instead of deleting event days');
  }
  assert.ok(totalCold >= 4, 'cold remains reachable across different campaigns');
});

test('eight collectible outcomes distinguish achievements and bad endings, with hidden requiring all eight', () => {
  assert.deepEqual(Object.keys(world.ENDINGS), ['thin', 'habit', 'pr', 'charity', 'powder', 'traps', 'accident', 'sudden']);
  assert.deepEqual([...world.HIDDEN_ENDING.required], Object.keys(world.ENDINGS));
  assert.ok(Object.values(world.ENDINGS).every(ending => ending.id && ending.name && ending.title && ending.description && ending.unlockHint));
  assert.equal(world.ENDINGS.habit.kind, 'achievement'); assert.equal(world.ENDINGS.thin.kind, 'ending');
  assert.equal(world.HIDDEN_ENDING.name, '脑袋尖尖'); assert.equal(world.HIDDEN_ENDING.terminal, false);
});

test('pure catalog is deeply immutable and malformed context is harmless', () => {
  assert.throws(() => { world.LIFE_EVENTS.cold.choices[0].illDays = 0; }, TypeError);
  assert.throws(() => { world.ENDINGS.accident.terminal = false; }, TypeError);
  assert.throws(() => { world.HIDDEN_ENDING.required.push('invented'); }, { name: 'TypeError' });
  for (const day of [NaN, -3, Infinity, null, '4', {}, 0]) {
    assert.equal(world.conditions({}, day).weather, world.conditions(null, 1).weather);
    for (const context of [null, [], 'x', { fatigue: NaN, recentIds: {}, illDays: Infinity }]) assert.doesNotThrow(() => world.lifeOffer({}, day, context));
  }
});
