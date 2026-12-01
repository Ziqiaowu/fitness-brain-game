(function (root) {
  'use strict';
  // A deliberately bounded GAME simulation, not an individual physiology
  // predictor. Papers support directional relationships, not these equations,
  // kcal estimates, kg coefficients, recovery factors or the visual goal.
  const TEMPLATES = Object.freeze([
    Object.freeze({ name: '均衡', weight: 70, fat: 18, muscle: 31 }),
    Object.freeze({ name: '瘦猴', weight: 55, fat: 12, muscle: 25 }),
    Object.freeze({ name: '肥胖', weight: 95, fat: 32, muscle: 34 })
  ]);
  const SOURCES = Object.freeze([
    Object.freeze({ title: 'Morton 等，2018 · 蛋白质与抗阻训练', url: 'https://pubmed.ncbi.nlm.nih.gov/28698222/', lesson: '蛋白质摄入的收益会递减；研究中的去脂体重并不等于骨骼肌量。' }),
    Object.freeze({ title: 'Schoenfeld 等，2017 · 周训练量与肌肥大', url: 'https://pubmed.ncbi.nlm.nih.gov/27433992/', lesson: '训练量与增长存在剂量关系，不能据此推导无限加组的收益。' }),
    Object.freeze({ title: 'Murphy 与 Koehler，2022 · 能量缺口', url: 'https://pubmed.ncbi.nlm.nih.gov/34623696/', lesson: '持续能量不足会限制去脂体重增长；力量与体型变化需要分别观察。' }),
    Object.freeze({ title: 'Helms 等，2023 · 热量盈余实验', url: 'https://doi.org/10.1186/s40798-023-00651-y', lesson: '更快增重未必带来相应肌肉收益，也可能主要增加脂肪。' }),
    Object.freeze({ title: 'Schoenfeld 等，2017 · 负重、力量与肌肥大', url: 'https://pubmed.ncbi.nlm.nih.gov/28834797/', lesson: '力量和肌肥大并非同一指标；研究条件不能直接替换成个人处方。' })
  ]);
  const MAX_DAYS = 364, MAX_WEEKS = 104;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const finite = (n, fallback = 0) => typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  const round = (n, places = 3) => Math.round(n * Math.pow(10, places)) / Math.pow(10, places);
  const index = n => clamp(Math.round(finite(n)), 0, 2);
  const dayNumber = n => clamp(Math.round(finite(n, 1)), 1, 1000000);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const sum = (rows, key) => rows.reduce((total, row) => total + finite(row[key]), 0);
  const mean = (rows, key) => rows.length ? sum(rows, key) / rows.length : 0;
  const copy = value => JSON.parse(JSON.stringify(value));
  function templateComposition(bodyIndex) {
    const t = TEMPLATES[index(bodyIndex)], fatMass = t.weight * t.fat / 100;
    return { fatMass, muscleMass: t.muscle, otherLean: round(t.weight - fatMass - t.muscle) };
  }
  function create(bodyIndex, startDay = 1) {
    const i = index(bodyIndex), first = dayNumber(startDay);
    return { version: 1, bodyIndex: i, startDay: first, lastSettledDay: first - 1,
      completedDays: 0, baseline: { ...TEMPLATES[i] }, composition: templateComposition(i),
      days: [], weeks: [], goalReachedDay: null };
  }
  function body(growth) {
    const c = growth?.composition || templateComposition(growth?.bodyIndex);
    const weight = c.fatMass + c.muscleMass + c.otherLean;
    return { weight: round(weight), fat: round(c.fatMass / weight * 100), muscle: round(c.muscleMass), fatMass: round(c.fatMass), otherLean: round(c.otherLean) };
  }
  function normalizeDay(row) {
    if (!object(row) || !Number.isInteger(row.day) || row.day < 1) return null;
    const kcal = clamp(finite(row.kcal, 2100), 800, 6000), expenditure = clamp(finite(row.expenditure, 2200), 1000, 4500);
    return { day: dayNumber(row.day), kcal, protein: clamp(finite(row.protein), 0, 350), expenditure,
      balance: round(kcal - expenditure), fatigue: clamp(finite(row.fatigue), 0, 100), recoveryQuality: clamp(finite(row.recoveryQuality, 1), 0, 1.1),
      plannedTrain: row.plannedTrain === true, planCompleted: row.planCompleted === true, habit: clamp(finite(row.habit), 0, 100),
      recoveryReason: ['illness', 'injury', 'choice'].includes(row.recoveryReason) ? row.recoveryReason : null,
      sets: clamp(Math.round(finite(row.sets)), 0, 20), effectiveSets: clamp(finite(row.effectiveSets), 0, 20),
      groups: [...new Set(Array.isArray(row.groups) ? row.groups.filter(v => ['legs', 'push', 'pull', 'core'].includes(v)) : [])] };
  }
  function normalizeWeek(row, completedDays, lastSettledDay) {
    if (!object(row) || !Number.isInteger(row.number) || row.number < 1 || row.number > Math.floor(completedDays / 7) ||
      !Number.isInteger(row.startDay) || !Number.isInteger(row.endDay) || row.startDay < 1 || row.endDay < row.startDay || row.endDay > lastSettledDay ||
      !object(row.current) || !object(row.change)) return null;
    const current = {}, change = {};
    for (const key of ['weight', 'fat', 'muscle', 'fatMass', 'otherLean']) {
      if (typeof row.current[key] !== 'number' || !Number.isFinite(row.current[key]) || row.current[key] < 0 || row.current[key] > 300) return null;
      current[key] = row.current[key];
    }
    for (const key of ['weight', 'fat', 'muscle']) {
      if (typeof row.change[key] !== 'number' || !Number.isFinite(row.change[key]) || Math.abs(row.change[key]) > 20) return null;
      change[key] = row.change[key];
    }
    const result = { number: row.number, startDay: row.startDay, endDay: row.endDay, current, change };
    for (const key of ['trainingDays', 'plannedDays', 'completedTrainingDays', 'recoveryDays']) result[key] = clamp(Math.round(finite(row[key])), 0, 7);
    result.actualSets = clamp(Math.round(finite(row.actualSets)), 0, 140);
    result.avgKcal = clamp(Math.round(finite(row.avgKcal)), 800, 6000);
    result.avgProtein = clamp(finite(row.avgProtein), 0, 350);
    result.avgBalance = clamp(Math.round(finite(row.avgBalance)), -4000, 5000);
    result.avgFatigue = clamp(Math.round(finite(row.avgFatigue)), 0, 100);
    result.habit = clamp(finite(row.habit), 0, 100);
    result.groups = [...new Set(Array.isArray(row.groups) ? row.groups.filter(v => ['legs', 'push', 'pull', 'core'].includes(v)) : [])];
    result.factors = {};
    for (const key of ['volume', 'protein', 'recovery', 'energy', 'coverage']) result.factors[key] = clamp(finite(row.factors?.[key]), 0, 2);
    return result;
  }
  function normalize(saved, bodyIndex = 0, currentDay = 1) {
    const i = index(bodyIndex), result = create(i, currentDay);
    if (!object(saved) || saved.version !== 1 || saved.bodyIndex !== i || !object(saved.composition)) return result;
    result.startDay = dayNumber(saved.startDay);
    result.lastSettledDay = clamp(Math.round(finite(saved.lastSettledDay, result.startDay - 1)), result.startDay - 1, Math.max(result.startDay - 1, dayNumber(currentDay)));
    result.completedDays = clamp(Math.round(finite(saved.completedDays)), 0, result.lastSettledDay - result.startDay + 1);
    const initial = templateComposition(i), muscleMass = clamp(finite(saved.composition.muscleMass, initial.muscleMass), 18, 55);
    const lean = muscleMass + initial.otherLean;
    result.composition = { muscleMass, otherLean: initial.otherLean, fatMass: clamp(finite(saved.composition.fatMass, initial.fatMass), lean * .08 / .92, lean) };
    const seen = new Set();
    result.days = (Array.isArray(saved.days) ? saved.days : []).map(normalizeDay).filter(row => {
      if (!row || row.day < result.startDay || row.day > result.lastSettledDay || seen.has(row.day)) return false;
      seen.add(row.day); return true;
    }).sort((a, b) => a.day - b.day).slice(-MAX_DAYS);
    if (result.days.length < Math.min(result.completedDays, MAX_DAYS)) result.completedDays = result.days.length;
    // Weekly snapshots contain only derived display values. Never let imported
    // week rows feed the next simulation; only normalized daily entries do.
    const seenWeeks = new Set();
    result.weeks = (Array.isArray(saved.weeks) ? saved.weeks : []).map(row => normalizeWeek(row, result.completedDays, result.lastSettledDay)).filter(row => {
      if (!row || seenWeeks.has(row.number)) return false;
      seenWeeks.add(row.number); return true;
    }).sort((a, b) => a.number - b.number).slice(-MAX_WEEKS);
    result.goalReachedDay = Number.isInteger(saved.goalReachedDay) && saved.goalReachedDay >= result.startDay && saved.goalReachedDay <= result.lastSettledDay ? saved.goalReachedDay : null;
    return result;
  }
  function trainingDose(records) {
    const api = root.FitnessMuscles, normalized = api?.normalizeRecords ? api.normalizeRecords(records) : [];
    let sets = 0, effectiveSets = 0;
    const groups = new Set(), used = new Set();
    for (const row of normalized) {
      // A PR is a performance record, not a free hypertrophy session. Legacy
      // records without actual set results do not invent a physiological dose.
      if (row.type !== 'workout' || !row.training || used.has(row.exerciseId)) continue;
      used.add(row.exerciseId);
      const exercise = api.exercises.find(v => v.id === row.exerciseId);
      for (const set of row.training.setResults) {
        sets += 1;
        const effort = clamp(1 - .12 * Math.max(0, set.rir - 1), .22, 1);
        effectiveSets += effort * clamp(set.reps / 8, .25, 1.25);
      }
      for (const m of exercise.primaryMuscles) {
        if (['quadriceps', 'hamstrings', 'glutes', 'calves'].includes(m)) groups.add('legs');
        else if (['chest', 'shoulders', 'triceps'].includes(m)) groups.add('push');
        else if (['lats', 'middle back', 'lower back', 'biceps', 'traps', 'forearms'].includes(m)) groups.add('pull');
        else if (m === 'abdominals') groups.add('core');
      }
    }
    return { sets: Math.min(20, sets), effectiveSets: round(Math.min(20, effectiveSets)), groups: [...groups] };
  }
  function goal(growth) {
    const current = body(growth), baseline = TEMPLATES[growth.bodyIndex];
    const fatProgress = current.fat <= 16 && current.fat >= 12 ? 1 : current.fat > 16 ? clamp((baseline.fat - current.fat) / Math.max(.1, baseline.fat - 16), 0, 1) : clamp(current.fat / 12, 0, 1);
    const muscleProgress = baseline.muscle >= 32 ? clamp(current.muscle / 32, 0, 1) : clamp((current.muscle - baseline.muscle) / (32 - baseline.muscle), 0, 1);
    return { name: '薄肌初成', criteria: '本游戏 175 cm 成年男性模板：体脂率 12–16%，骨骼肌量至少 32 kg；不是现实薄肌的统一定义。',
      reached: current.fat >= 12 && current.fat <= 16 && current.muscle >= 32,
      everReached: growth.goalReachedDay !== null, progress: Math.round(100 * (fatProgress + muscleProgress) / 2), fatProgress: round(fatProgress), muscleProgress: round(muscleProgress) };
  }
  function weeklyChange(growth, rows) {
    const before = body(growth), avgBalance = mean(rows, 'balance'), avgProtein = mean(rows, 'protein');
    const groups = new Set(rows.flatMap(row => row.groups));
    const coverage = .55 + .15 * ['legs', 'push', 'pull'].filter(key => groups.has(key)).length;
    const volume = Math.min(1.15, 1.25 * (1 - Math.exp(-sum(rows, 'effectiveSets') / 18)));
    const protein = clamp(avgProtein / (before.weight * 1.6), 0, 1);
    const recovery = (.45 + .55 * mean(rows, 'recoveryQuality')) * clamp(1 - Math.max(0, mean(rows, 'fatigue') - 35) * .014, .25, 1);
    const energy = clamp(1 + avgBalance / 650, .12, 1.1);
    const experience = clamp(1 - Math.max(0, before.muscle - growth.baseline.muscle) / 10, .35, 1);
    const gain = .18 * volume * coverage * protein * recovery * energy * experience;
    const deficitLoss = Math.max(0, -avgBalance - 650) / 10000 * (1.2 - .6 * protein) + (avgProtein < before.weight * .6 && avgBalance < -100 ? .025 : 0);
    const inactivityLoss = sum(rows, 'sets') === 0 && growth.completedDays >= 21 ? .012 : 0;
    const muscleDelta = clamp(gain - deficitLoss - inactivityLoss, -.15, .20);
    // These energy-to-mass constants are explicit game approximations. Keeping
    // other lean mass fixed avoids double-counting muscle inside fat-free mass.
    const fatDelta = clamp((sum(rows, 'balance') - Math.max(0, muscleDelta) * 1800) / 7700, -before.weight * .0065, before.weight * .005);
    growth.composition.muscleMass = round(clamp(growth.composition.muscleMass + muscleDelta, 18, 55), 6);
    const lean = growth.composition.muscleMass + growth.composition.otherLean;
    growth.composition.fatMass = round(clamp(growth.composition.fatMass + fatDelta, lean * .08 / .92, lean), 6);
    const current = body(growth);
    return { number: Math.floor(growth.completedDays / 7), startDay: rows[0].day, endDay: rows[rows.length - 1].day,
      current, change: { weight: round(current.weight - before.weight), fat: round(current.fat - before.fat), muscle: round(current.muscle - before.muscle) },
      trainingDays: rows.filter(row => row.sets > 0).length, plannedDays: rows.filter(row => row.plannedTrain).length,
      completedTrainingDays: rows.filter(row => row.plannedTrain && row.planCompleted).length, recoveryDays: rows.filter(row => !row.plannedTrain && row.planCompleted).length,
      actualSets: sum(rows, 'sets'), avgKcal: Math.round(mean(rows, 'kcal')), avgProtein: round(avgProtein, 1), avgBalance: Math.round(avgBalance),
      avgFatigue: Math.round(mean(rows, 'fatigue')), habit: rows[rows.length - 1].habit, groups: [...groups],
      factors: { volume: round(volume), protein: round(protein), recovery: round(recovery), energy: round(energy), coverage: round(coverage) } };
  }
  function settleDay(saved, input) {
    const source = object(saved) ? saved : create(input?.bodyIndex, input?.day);
    const day = dayNumber(input?.day), growth = normalize(source, source.bodyIndex, Math.max(day, source.lastSettledDay || 1));
    if (!object(input) || !Number.isInteger(input.day) || input.day < 1 || day <= growth.lastSettledDay) return growth;
    const dose = trainingDose(input.trainingRecords), current = body(growth);
    const row = normalizeDay({ ...input, day, ...dose, expenditure: Math.round(1100 + 16 * current.weight + 12 * dose.sets) });
    growth.days.push(row); growth.days = growth.days.slice(-MAX_DAYS);
    growth.lastSettledDay = day; growth.completedDays += 1;
    if (growth.completedDays % 7 === 0) {
      growth.weeks.push(weeklyChange(growth, growth.days.slice(-7))); growth.weeks = growth.weeks.slice(-MAX_WEEKS);
      if (growth.goalReachedDay === null && goal(growth).reached) growth.goalReachedDay = day;
    }
    return growth;
  }
  function guidance(growth) {
    const rows = growth.days.slice(-7), current = body(growth), advice = [];
    if (!rows.length) return ['先完成一周训练、饮食与恢复。身体指标每 7 个已结算日更新，力量与动作熟练度单独记录。'];
    const balance = mean(rows, 'balance'), protein = mean(rows, 'protein'), fatigue = mean(rows, 'fatigue');
    if (balance < -500) advice.push('本周摄入持续低于游戏估算消耗，缺口偏大。先补足日常饮食，观察恢复与下一周趋势。');
    else if (balance > 250) advice.push('本周热量盈余较多。检查外卖与补剂是否重复叠加；增重不全是肌肉。');
    else if (current.muscle < 32 && balance < -150) advice.push('肌肉仍在积累，但持续缺口会拖慢增长。下一周可调整餐食，比较训练表现和身体趋势。');
    if (protein < current.weight * 1.3) advice.push('本周蛋白质供给偏少，优先检查三餐，再决定是否需要补剂；粉不是额外加分道具。');
    if (fatigue > 55 || mean(rows, 'recoveryQuality') < .65) advice.push('疲劳或恢复正在限制训练收益。下一周减少安排、留出恢复日，不用靠力竭追回进度。');
    const groups = new Set(rows.flatMap(row => row.groups));
    if (sum(rows, 'sets') === 0) advice.push('这段时间还没有实际完成的训练组。饮食可以改变体重，但不会自动生成训练带来的肌肉增长。');
    else if (['legs', 'push', 'pull'].some(key => !groups.has(key))) advice.push('本周训练集中在部分肌群。检查腿部、推与拉的安排，按自己的恢复能力逐步补齐。');
    if (rows.filter(row => row.plannedTrain && !row.planCompleted).length > 1) {
      if (rows.some(row => row.recoveryReason === 'illness' || row.recoveryReason === 'injury')) advice.unshift('身体不适或局部恢复期间暂停，是合理的计划调整。恢复后逐步回归，已完成记录仍然保留，不需要补练追回进度。');
      else advice.push('计划多次没有完成，可以先减少动作或组数，让计划匹配实际可用时间。');
    }
    if (!advice.length) advice.push('本周摄入、训练和恢复较稳定。先保持安排，等下一次评估；力量进步不要求体重每天上涨。');
    return advice.slice(0, 4);
  }
  function chapterEvaluation(growth) {
    const number = Math.max(1, Math.ceil(growth.completedDays / 28));
    const completeDays = growth.completedDays ? (growth.completedDays - 1) % 28 + 1 : 0;
    const rows = completeDays ? growth.days.slice(-completeDays) : [];
    const previous = number === 1 ? growth.baseline : growth.weeks.find(week => week.number === (number - 1) * 4)?.current;
    const current = body(growth), delta = previous ? {
      weight: round(current.weight - previous.weight), fat: round(current.fat - previous.fat), muscle: round(current.muscle - previous.muscle)
    } : null;
    const planned = rows.filter(row => row.plannedTrain).length;
    const completed = rows.filter(row => row.plannedTrain && row.planCompleted).length;
    const adjusted = rows.filter(row => row.plannedTrain && !row.planCompleted && ['illness', 'injury'].includes(row.recoveryReason)).length;
    const recoveryDays = rows.filter(row => !row.plannedTrain && row.planCompleted).length;
    const fatigue = Math.round(mean(rows.slice(-7), 'fatigue'));
    const habit = rows.length ? rows[rows.length - 1].habit : 0;
    const distance = fat => Math.max(12 - fat, fat - 16, 0);
    const trend = delta && (growth.bodyIndex === 1 ? delta.muscle >= .03 : growth.bodyIndex === 2 ? delta.fat <= -.2 && delta.muscle >= -.1 : delta.muscle >= .03 || distance(previous.fat) - distance(current.fat) >= .1);
    const signed = (value, places = 2) => (value > 0 ? '+' : '') + value.toFixed(places);
    const milestones = [
      { id: 'execution', label: '计划可以执行', met: planned >= 4 && completed / planned >= .75,
        detail: `本章按计划完成 ${completed} / ${planned} 个训练日；目标为至少安排 4 天且完成率达到 75%。${adjusted ? `其中 ${adjusted} 天因身体不适或局部恢复调整，休息合理，但不补记训练完成。` : ''}` },
      { id: 'habit', label: '习惯开始接班', met: habit >= 60,
        detail: `已结算记录中的习惯稳定度 ${habit} / 100；达到 60，动作熟练度仍单独检查。` },
      { id: 'recovery', label: '给恢复留位置', met: recoveryDays >= 4 && fatigue <= 55,
        detail: `本章完成 ${recoveryDays} 个计划恢复日，最近已记录的 ${Math.min(7, rows.length)} 天平均疲劳 ${fatigue}；目标为至少 4 个恢复日且平均疲劳不高于 55。` },
      { id: 'trend', label: growth.bodyIndex === 1 ? '肌肉开始积累' : growth.bodyIndex === 2 ? '减脂也保留肌肉' : '体型开始有回应', met: !!trend,
        detail: delta ? `本章骨骼肌 ${signed(delta.muscle)} kg、体脂率 ${signed(delta.fat)} 个百分点。${growth.bodyIndex === 2 ? '观察体脂下降，同时尽量保留肌肉。' : growth.bodyIndex === 1 ? '先看肌肉是否稳步增加，不要求四周达到终点。' : '观察肌肉积累，或体脂向本局目标靠近。'}` : '缺少本章开始时的完整评估记录，先继续记录，不补造变化。' }
    ];
    const achieved = milestones.filter(item => item.met).length, complete = completeDays === 28;
    return { number, completeDays, complete, achieved, milestones, change: delta,
      title: !complete ? '这一章，正在积累' : achieved >= 3 ? '基础养成完成，找到自己的节奏' : achieved >= 1 ? '已有进步，下章继续调整' : '完成第一次复盘，从更小的计划开始',
      note: '阶段里程碑用于反馈，不额外发放肌肉或力量。四周未达到薄肌不会结束角色培养。' };
  }
  function report(growth) {
    const current = body(growth), baseline = growth.baseline, days = growth.days;
    return { current, baseline: { ...baseline }, change: { weight: round(current.weight - baseline.weight), fat: round(current.fat - baseline.fat), muscle: round(current.muscle - baseline.muscle) },
      completedDays: growth.completedDays, week: Math.floor(growth.completedDays / 7), chapter: Math.max(1, Math.ceil(growth.completedDays / 28)),
      daysToWeek: 7 - growth.completedDays % 7, weeks: growth.weeks.map(copy), latestWeek: growth.weeks.length ? copy(growth.weeks[growth.weeks.length - 1]) : null,
      lastDay: days.length ? copy(days[days.length - 1]) : null, checkpointDue: growth.completedDays > 0 && growth.completedDays % 28 === 0,
      goal: goal(growth), chapterEvaluation: chapterEvaluation(growth), totals: { recordedDays: days.length, trainingDays: days.filter(row => row.sets > 0).length, plannedDays: days.filter(row => row.plannedTrain).length,
        completedTrainingDays: days.filter(row => row.plannedTrain && row.planCompleted).length, recoveryDays: days.filter(row => !row.plannedTrain && row.planCompleted).length,
        actualSets: sum(days, 'sets'), averageKcal: Math.round(mean(days, 'kcal')), averageProtein: round(mean(days, 'protein'), 1), habit: days.length ? days[days.length - 1].habit : 0 },
      advice: guidance(growth), note: '四周是评估节点，不保证达到薄肌。体重由脂肪、骨骼肌与其他去脂组织相加；数字为游戏模拟，不是现实身体预测。' };
  }
  root.FitnessGrowth = Object.freeze({ create, normalize, settleDay, report, body, guidance, sources: SOURCES, templates: TEMPLATES });
})(typeof window !== 'undefined' ? window : globalThis);
