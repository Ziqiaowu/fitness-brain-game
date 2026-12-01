(function (root) {
  'use strict';
  // Fictional game probabilities, minutes and recovery counters. These are not
  // medical risk estimates or recommendations for training through an injury.
  const CHOICES = Object.freeze({
    cautious: Object.freeze({ id: 'cautious', label: '谨慎处理', risk: 0.01, prepMinutes: 15, extraTrainingMinutes: 0, extraFatigue: 0, bonusRate: 0 }),
    balanced: Object.freeze({ id: 'balanced', label: '按计划来', risk: 0.02, prepMinutes: 0, extraTrainingMinutes: 0, extraFatigue: 0, bonusRate: 0 }),
    aggressive: Object.freeze({ id: 'aggressive', label: '额外挑战', risk: 0.06, prepMinutes: 0, extraTrainingMinutes: 5, extraFatigue: 3, bonusRate: 0.05 })
  });
  const EVENTS = Object.freeze(Object.fromEntries([
    ['compensation', '斜方肌代偿提醒'], ['good_day', '今天状态不错'], ['last_set', '最后一组的取舍'],
    ['equipment_busy', '器械正忙'], ['friend_challenge', '朋友的挑战']
  ].map(([id, label]) => [id, Object.freeze({ id, label })])));
  const BUDGET = Object.freeze({ dailyMinutes: 150, mealReservation: Object.freeze([30, 10, 10]), minutesPerSet: 5,
    commute: Object.freeze([40, 10]), pr: 10 });
  const own = (object, key) => !!object && Object.prototype.hasOwnProperty.call(object, key);
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const number = value => typeof value === 'number' && Number.isFinite(value);
  const dayNumber = (value, fallback = 1) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
  const safeKey = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(value);
  const exerciseId = value => safeKey(value) && /^[a-z][a-z0-9_]{0,63}$/.test(value);
  const choiceFor = choice => typeof choice === 'string' && own(CHOICES, choice) ? CHOICES[choice] : null;
  const seedValue = seed => typeof seed === 'string' && seed.length ? seed.slice(0, 128) : number(seed) ? String(seed) : 'fitness-events-v1';
  function muscleList(input) {
    return Array.isArray(input) ? [...new Set(input.filter(value => typeof value === 'string' && /^[a-z][a-z -]{0,40}$/.test(value)))].slice(0, 32) : [];
  }
  function riskFor(choice) { return choiceFor(choice)?.risk ?? null; }
  function roll(seed, day, eventId, movement) {
    const text = JSON.stringify([seedValue(seed), dayNumber(day), String(eventId), String(movement)]);
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
    hash ^= hash >>> 16; hash = Math.imul(hash, 0x7feb352d);
    hash ^= hash >>> 15; hash = Math.imul(hash, 0x846ca68b); hash ^= hash >>> 16;
    return (hash >>> 0) / 4294967296;
  }
  function createState(seed, day = 1) {
    const current = dayNumber(day);
    return { version: 1, seed: seedValue(seed), day: current,
      daily: { day: current, selected: null, spending: {}, recoveryCompleted: false }, history: [], injuries: [] };
  }
  function outcomeFor(selection, completed, successful, eligible) {
    const profile = CHOICES[selection.choice], hurt = completed && selection.roll < profile.risk;
    const bonusEligible = completed && successful && eligible && !hurt && profile.bonusRate > 0;
    return { resolved: completed, completed, successful: completed && successful, day: selection.day,
      eventId: selection.eventId, exerciseId: selection.exerciseId, choice: selection.choice, roll: selection.roll,
      risk: profile.risk, hurt, bonusEligible, bonusRate: bonusEligible ? profile.bonusRate : 0,
      extraTrainingMinutes: completed ? profile.extraTrainingMinutes : 0, extraFatigue: completed ? profile.extraFatigue : 0 };
  }
  function normalizedSelection(raw, seed, maxDay) {
    const source = object(raw), day = dayNumber(source.day, 0);
    if (!day || day > maxDay || !own(EVENTS, source.eventId) || !exerciseId(source.exerciseId) || !choiceFor(source.choice)) return null;
    const selection = { key: day + ':' + source.eventId + ':' + source.exerciseId, day, eventId: source.eventId,
      exerciseId: source.exerciseId, choice: source.choice, roll: roll(seed, day, source.eventId, source.exerciseId),
      status: 'selected', outcome: null };
    if (source.status === 'resolved' && source.outcome?.completed === true) {
      selection.status = 'resolved';
      selection.outcome = outcomeFor(selection, true, source.outcome.successful === true, source.outcome.bonusEligible === true);
    }
    return selection;
  }
  function normalizedSpending(raw) {
    const result = {}; let total = 0;
    for (const [key, value] of Object.entries(object(raw))) {
      if (!safeKey(key) || !number(value) || value < 0) continue;
      const minutes = Math.min(BUDGET.dailyMinutes - total, Math.floor(value));
      result[key] = minutes; total += minutes;
    }
    return result;
  }
  function normalizeState(raw, day) {
    const source = object(raw), current = dayNumber(day, dayNumber(source.day)), seed = seedValue(source.seed);
    const oldDaily = object(source.daily), sameDay = dayNumber(oldDaily.day, dayNumber(source.day)) === current;
    const selected = sameDay ? normalizedSelection(oldDaily.selected, seed, current) : null;
    const rows = new Map();
    if (Array.isArray(source.history)) source.history.forEach(row => {
      const saved = normalizedSelection(row, seed, current); if (saved) rows.set(saved.key, saved);
    });
    if (selected && selected.day === current) rows.set(selected.key, selected);
    const injuries = [], injuryKeys = new Set();
    if (Array.isArray(source.injuries)) source.injuries.forEach(rawInjury => {
      const injury = object(rawInjury), injuryDay = dayNumber(injury.day, 0), muscles = muscleList(injury.muscles);
      if (!safeKey(injury.key) || injuryKeys.has(injury.key) || !injuryDay || injuryDay > current || !exerciseId(injury.exerciseId) || !muscles.length) return;
      injuryKeys.add(injury.key);
      injuries.push({ key: injury.key, day: injuryDay, exerciseId: injury.exerciseId, muscles,
        remainingTrainingDays: number(injury.remainingTrainingDays) ? Math.max(0, Math.min(2, Math.floor(injury.remainingTrainingDays))) : 2,
        lastRecoveryDay: Number.isSafeInteger(injury.lastRecoveryDay) ? Math.max(0, Math.min(current, injury.lastRecoveryDay)) : 0 });
    });
    return { ...source, version: 1, seed, day: current,
      daily: { ...oldDaily, day: current, selected: selected?.day === current ? selected : null,
        spending: sameDay ? normalizedSpending(oldDaily.spending) : {}, recoveryCompleted: sameDay && oldDaily.recoveryCompleted === true },
      history: Array.from(rows.values()).slice(-28), injuries };
  }
  function spentMinutes(state) { return Object.values(normalizedSpending(object(state?.daily).spending)).reduce((sum, minutes) => sum + minutes, 0); }
  function remainingMinutes(state, meal = 0) {
    const index = Number.isInteger(meal) && meal >= 0 && meal < 3 ? meal : 0;
    return Math.max(0, BUDGET.dailyMinutes - spentMinutes(state) - BUDGET.mealReservation[index]);
  }
  function spend(raw, key, minutes, availableMinutes) {
    const state = normalizeState(raw);
    if (!safeKey(key) || !Number.isInteger(minutes) || minutes < 0 || minutes > BUDGET.dailyMinutes)
      return { state, ok: false, reason: 'invalid_cost', charged: 0 };
    if (own(state.daily.spending, key)) return { state, ok: true, reason: 'already_spent', charged: 0 };
    if (!number(availableMinutes) || minutes > Math.max(0, availableMinutes) || minutes > BUDGET.dailyMinutes - spentMinutes(state))
      return { state, ok: false, reason: 'insufficient_time', charged: 0 };
    state.daily.spending[key] = minutes;
    return { state, ok: true, reason: '', charged: minutes };
  }
  function saveHistory(state, selection) {
    const history = state.history.filter(row => row.key !== selection.key);
    history.push(selection); state.history = history.slice(-28);
  }
  function chooseEvent(raw, input = {}) {
    let state = normalizeState(raw);
    const options = object(input), profile = choiceFor(options.choice);
    const reject = reason => ({ state, ok: false, reason, selection: state.daily.selected, charged: 0 });
    if (options.day !== state.day) return reject('invalid_day');
    if (!own(EVENTS, options.eventId)) return reject('invalid_event');
    if (!exerciseId(options.exerciseId)) return reject('invalid_exercise');
    if (!profile) return reject('invalid_choice');
    if (state.daily.selected) {
      const previous = state.daily.selected;
      const identical = previous.eventId === options.eventId && previous.exerciseId === options.exerciseId && previous.choice === options.choice;
      return { state, ok: identical, reason: identical ? 'already_selected' : 'choice_locked', selection: previous, charged: 0 };
    }
    if (state.daily.recoveryCompleted) return reject('day_finished');
    const paid = spend(state, 'event-prep:' + options.day + ':' + options.exerciseId, profile.prepMinutes, options.availableMinutes);
    if (!paid.ok) return reject(paid.reason);
    state = paid.state;
    const selection = { key: options.day + ':' + options.eventId + ':' + options.exerciseId, day: options.day,
      eventId: options.eventId, exerciseId: options.exerciseId, choice: options.choice,
      roll: roll(state.seed, options.day, options.eventId, options.exerciseId), status: 'selected', outcome: null };
    state.daily.selected = selection; saveHistory(state, selection);
    return { state, ok: true, reason: '', selection, charged: paid.charged };
  }
  function resolveEvent(raw, input = {}) {
    const state = normalizeState(raw), options = object(input), selection = state.daily.selected;
    if (!selection || options.day !== state.day || options.exerciseId !== selection.exerciseId)
      return { state, outcome: null, applied: false };
    if (selection.status === 'resolved') return { state, outcome: selection.outcome, applied: false };
    if (options.completed !== true) return { state, outcome: outcomeFor(selection, false, false, false), applied: false };
    const muscles = muscleList(options.primaryMuscles);
    // Missing muscle tags cannot create a meaningful injury restriction. Leave
    // the event unresolved so a corrected completion can still settle it once.
    if (!muscles.length) return { state, outcome: null, applied: false };
    const relatedInjury = hasRestriction(state, muscles, options.day);
    const outcome = outcomeFor(selection, true, options.successful === true, !relatedInjury);
    selection.status = 'resolved'; selection.outcome = outcome; saveHistory(state, selection);
    if (outcome.hurt) state.injuries.push({ key: selection.key, day: options.day, exerciseId: options.exerciseId,
      muscles, remainingTrainingDays: 2, lastRecoveryDay: 0 });
    return { state, outcome, applied: true };
  }
  function hasRestriction(state, muscles, current) {
    const requested = new Set(muscleList(muscles));
    // Completing the last recovery day consumes its counter, not the rest of
    // that day's restriction. Related workouts and PR unlock on the next day.
    return state.injuries.some(injury => injury.day <= current &&
      (injury.remainingTrainingDays > 0 || injury.lastRecoveryDay === current) &&
      injury.muscles.some(muscle => requested.has(muscle)));
  }
  function isRestricted(raw, muscles, day) {
    const state = normalizeState(raw), current = dayNumber(day, state.day);
    return hasRestriction(state, muscles, current);
  }
  function finishRecoveryDay(raw, input = {}) {
    const state = normalizeState(raw), options = object(input);
    if (options.day !== state.day || options.train !== true || state.daily.recoveryCompleted) return state;
    state.daily.recoveryCompleted = true;
    state.injuries = state.injuries.map(injury => injury.day < options.day && injury.lastRecoveryDay < options.day && injury.remainingTrainingDays > 0 ?
      { ...injury, remainingTrainingDays: injury.remainingTrainingDays - 1, lastRecoveryDay: options.day } : injury);
    return state;
  }
  function advanceDay(raw, newDay) {
    const state = normalizeState(raw), next = dayNumber(newDay, state.day);
    return next > state.day ? normalizeState(state, next) : state;
  }
  function growthBonus(baseIncrement, choice, outcome) {
    const profile = choiceFor(choice);
    if (!number(baseIncrement) || baseIncrement <= 0 || !profile || outcome?.choice !== choice || outcome?.resolved !== true ||
        outcome?.completed !== true || outcome?.successful !== true || outcome?.hurt !== false || outcome?.bonusEligible !== true) return 0;
    return Math.round(baseIncrement * profile.bonusRate * 1e8) / 1e8;
  }
  root.FitnessEvents = Object.freeze({ CHOICES, EVENTS, BUDGET, createState, normalizeState, riskFor, roll,
    chooseEvent, resolveEvent, isRestricted, finishRecoveryDay, spend, advanceDay, growthBonus, spentMinutes, remainingMinutes });
})(typeof window !== 'undefined' ? window : globalThis);
