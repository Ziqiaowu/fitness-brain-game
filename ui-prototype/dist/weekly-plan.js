(function (root) {
  'use strict';
  // Weekly configuration only. Execution state stays with the week controller.
  const SLEEPS = Object.freeze(['short', 'balanced', 'long']);
  const POLICIES = Object.freeze(['cautious', 'balanced', 'aggressive']);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  function defaultDay(defaults = {}) {
    const input = object(defaults) ? defaults : {};
    return { meal: inRange(input.meal, 0, 2) ? input.meal : 0,
      portion: inRange(input.portion, 0, 2) ? input.portion : 1,
      sleep: SLEEPS.includes(input.sleep) ? input.sleep : 'balanced', supplements: [0, 0] };
  }
  function normalizeDay(raw, defaults = {}) {
    const fallback = defaultDay(defaults), input = object(raw) ? raw : {};
    return { meal: inRange(input.meal, 0, 2) ? input.meal : fallback.meal,
      portion: inRange(input.portion, 0, 2) ? input.portion : fallback.portion,
      sleep: SLEEPS.includes(input.sleep) ? input.sleep : fallback.sleep,
      supplements: [0, 1].map(index => inRange(input.supplements?.[index], 0, 2) ? input.supplements[index] : 0) };
  }
  function normalize(raw, defaults = {}) {
    const input = object(raw) ? raw : {};
    return { version: 1, dietPlan: Array.from({ length: 7 }, (_, day) => normalizeDay(input.dietPlan?.[day], defaults)),
      eventPolicy: POLICIES.includes(input.eventPolicy) ? input.eventPolicy : 'balanced' };
  }
  function snapshot(raw) {
    if (!object(raw) || !Array.isArray(raw.dietPlan) || raw.dietPlan.length !== 7 || !POLICIES.includes(raw.eventPolicy)) {
      throw new Error('请配置完整的七天饮食与事件策略。');
    }
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = raw.dietPlan[index];
      if (!object(day) || !inRange(day.meal, 0, 2) || !inRange(day.portion, 0, 2) || !SLEEPS.includes(day.sleep) ||
        !Array.isArray(day.supplements) || day.supplements.length !== 2 || ![0, 1].every(i => inRange(day.supplements[i], 0, 2))) {
        throw new Error('第 ' + (index + 1) + ' 天的饮食或作息配置无效。');
      }
      return Object.freeze({ meal: day.meal, portion: day.portion, sleep: day.sleep, supplements: Object.freeze([...day.supplements]) });
    });
    return Object.freeze({ version: 1, dietPlan: Object.freeze(days), eventPolicy: raw.eventPolicy });
  }
  function dayTotals(day, catalog) {
    const plan = normalizeDay(day), meal = catalog?.meals?.[plan.meal], portion = catalog?.portions?.[plan.portion], products = catalog?.products;
    if (!meal || !portion || !Array.isArray(products) || products.length < 2) throw new Error('饮食目录未准备好。');
    const nutrient = key => Number(meal[key]) + Number(portion[key]) + plan.supplements.reduce((total, count, index) => total + count * Number(products[index][key]), 0);
    const result = { kcal: nutrient('kcal'), protein: nutrient('protein'), foodCost: Number(meal.price) + Number(portion.price),
      mealMinutes: Number(catalog.mealMinutes?.[plan.meal] || 0), sleepMinutes: plan.sleep === 'long' ? 10 : 0,
      supplements: [...plan.supplements] };
    if (['kcal', 'protein', 'foodCost', 'mealMinutes'].some(key => !Number.isFinite(result[key]) || result[key] < 0)) throw new Error('饮食目录包含无效数值。');
    return Object.freeze({ ...result, supplements: Object.freeze(result.supplements) });
  }
  function summarize(dietPlan, catalog) {
    const plan = snapshot({ dietPlan, eventPolicy: 'balanced' });
    const days = plan.dietPlan.map(day => dayTotals(day, catalog));
    return Object.freeze({ days: Object.freeze(days), foodCost: days.reduce((sum, row) => sum + row.foodCost, 0),
      kcal: days.reduce((sum, row) => sum + row.kcal, 0), protein: days.reduce((sum, row) => sum + row.protein, 0),
      supplements: Object.freeze([0, 1].map(index => days.reduce((sum, row) => sum + row.supplements[index], 0))) });
  }
  root.FitnessWeeklyPlan = Object.freeze({ version: 1, SLEEPS, POLICIES, defaultDay, normalizeDay, normalize, snapshot, dayTotals, summarize });
})(typeof window !== 'undefined' ? window : globalThis);
