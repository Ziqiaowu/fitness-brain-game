(function (root) {
  'use strict';
  const data = root.FitnessMuscles;
  const anatomy = root.FitnessMuscleMap;
  const groups = {
    quadriceps: ['QUADS'], glutes: ['GLUTES'], hamstrings: ['HAMSTRINGS'],
    chest: ['CHEST'], shoulders: ['SHOULDERS_FRONT', 'SHOULDERS_SIDE', 'SHOULDERS_REAR'],
    triceps: ['TRICEPS'], lats: ['LATS'], biceps: ['BICEPS'],
    'middle back': ['RHOMBOIDS'], 'lower back': ['BACK_LOWER'], traps: ['TRAPEZIUS'],
    abdominals: ['CORE'], forearms: ['FOREARMS'], calves: ['CALVES']
  };
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const names = ids => ids.map(id => data.labels[id] || id).join('、');
  function bodyMap(primary = [], secondary = [], warnings = []) {
    const expand = ids => new Set(ids.flatMap(id => groups[id] || []));
    const main = expand(primary), support = expand(secondary), warn = expand(warnings);
    const description = [primary.length ? '主练：' + names(primary) : '', secondary.length ? '辅助：' + names(secondary) : '', warnings.length ? '代偿提醒：' + names(warnings) : ''].filter(Boolean).join('；') || '尚无已完成的力量动作';
    return `<div class="muscle-map" role="group" aria-label="${esc(description)}">${['front','back'].map(side => {
      const view = anatomy[side], title = side === 'front' ? '正面' : '背面';
      return `<figure><svg viewBox="${esc(view.viewBox)}" role="img" aria-label="${title}肌群示意：${esc(description)}">${view.paths.map(path => {
        const status = path.kind === 'outline' ? 'body-outline' : warn.has(path.group) ? 'compensation' : main.has(path.group) ? 'primary-muscle' : support.has(path.group) ? 'secondary-muscle' : 'inactive-muscle';
        return `<path class="${status}" data-muscle-group="${esc(path.group || '')}" d="${esc(path.d)}"${path.transform ? ` transform="${esc(path.transform)}"` : ''}/>`;
      }).join('')}</svg><figcaption>${title}</figcaption></figure>`;
    }).join('')}</div><div class="muscle-legend"><span class="main-key">◆ 主练</span><span class="support-key">● 辅助</span>${warnings.length ? '<span class="warning-key">! 代偿提醒</span>' : ''}</div>`;
  }
  function targetLabels(exercise) {
    return `<div class="target-labels"><p><b class="gold">主练</b> ${esc(names(exercise.primaryMuscles))}</p><p><b class="mint">辅助</b> ${exercise.secondaryMuscles.length?esc(names(exercise.secondaryMuscles)):'未单列辅助肌群'}</p></div>`;
  }
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const number = value => String(Math.round(value * 10) / 10);
  function loadLabel(id, load) {
    const profile = root.FitnessTraining?.profile(id);
    if (profile?.kind === 'bodyweight') return '自重';
    if (!finite(load) || load < 0) return '负重未记录';
    return `${number(load)} ${profile?.unitLabel || 'kg'}`;
  }
  function recordTraining(record) {
    return record.training && root.FitnessTraining?.normalizeResult
      ? root.FitnessTraining.normalizeResult(record.exerciseId, record.training) : null;
  }
  function prescriptionLabel(id, prescription) {
    if (!prescription) return '';
    const rir = finite(prescription.rir) ? `目标余力 RIR ${number(prescription.rir)}` : '目标余力未配置';
    return `${loadLabel(id, prescription.load)} · ${rir}`;
  }
  function exercisePanel(exercise, {prescription, completed = false, pr = false} = {}) {
    const sets = Number.isInteger(prescription?.sets) && prescription.sets > 0 ? prescription.sets : exercise.sets;
    const reps = Number.isInteger(prescription?.reps) && prescription.reps > 0 ? prescription.reps : exercise.reps;
    return `<section class="muscle-panel" data-exercise-panel="${esc(exercise.id)}"><div class="card-heading"><h3>${esc(exercise.nameZh)}</h3><span class="tag ${completed ? 'gold-tag' : ''}">${pr ? 'PR · 1 次' : `${sets} 组 × ${reps} 次`}</span></div>${!pr && prescription ? `<p class="muscle-note">计划：${esc(prescriptionLabel(exercise.id, prescription))}</p>` : ''}${bodyMap(exercise.primaryMuscles, exercise.secondaryMuscles)}${targetLabels(exercise)}<p class="muscle-note">${completed ? pr ? 'PR 单独计次，不折算为常规训练组。' : '已记入今日训练，实际完成量请看每组记录。手操与自动做组使用相同结算。' : '此处展示动作目标，实际完成后才计入今日训练。'}</p></section>`;
  }
  function setList(items, tone) {
    return `<ul class="muscle-totals ${tone}">${items.map(item => `<li><span>${esc(item.name)}</span><strong>${item.sets} <small>组</small></strong></li>`).join('')}</ul>`;
  }
  function workoutDetails(record) {
    const exercise = data.exercises.find(x => x.id === record.exerciseId);
    const training = recordTraining(record);
    return `<article class="completed-training" data-training-exercise="${esc(record.exerciseId)}"><div class="list-row"><span>${esc(exercise.nameZh)}<small>${record.mode === 'auto' ? '自动做组' : record.mode === 'manual' ? '手动练习' : '原存档记录'}</small></span><strong>${record.sets} 组</strong></div>${training ? `<p class="muscle-note">计划 ${training.prescription.sets} 组 × ${training.prescription.reps} 次 · ${esc(prescriptionLabel(record.exerciseId, training.prescription))}<br>实际 ${training.totalReps} 次 · 平均估计余力 RIR ${number(training.avgRir)}</p><ol class="training-set-results">${training.setResults.map((set, index) => `<li>第 ${index + 1} 组：${set.reps} 次 · ${esc(loadLabel(record.exerciseId, set.load))} · 估计余力 RIR ${number(set.rir)}</li>`).join('')}</ol>` : '<p class="muscle-note">旧记录：未记录次数、负重或余力，仅保留已记录组数。</p>'}</article>`;
  }
  function trainingTotals(workouts) {
    const detailed = workouts.map(recordTraining).filter(Boolean);
    if (!detailed.length) return '';
    const stimulus = detailed.reduce((sum, result) => sum + result.stimulus, 0);
    const fatigue = detailed.reduce((sum, result) => sum + result.fatigueCost, 0);
    return `<section class="training-summary"><h3 class="muscle-section-title">训练反馈 · 游戏分</h3><p>训练刺激 ${number(stimulus)} 分 · 疲劳成本 ${number(fatigue)} 分</p><p class="muscle-note">这两个分数用于游戏结算，不是实际肌肉增长量或身体疲劳的测量值。${detailed.length < workouts.length ? `仅汇总有详细记录的 ${detailed.length} 个动作；旧记录不补算分数。` : ''}</p></section>`;
  }
  function dailyPanel(snapshot = {}) {
    const records = data.normalizeRecords(snapshot.records), summary = data.summarize(records);
    const warnings = snapshot.events?.some(event => event.kind === 'compensation') ? ['traps'] : [];
    const workouts = records.filter(record => record.type === 'workout');
    const prRecords = records.filter(record => record.type === 'pr');
    const plannedCount = snapshot.planType === 'rest' ? 0 : Array.isArray(snapshot.plannedExercises) ? snapshot.plannedExercises.length : 3;
    return `<section class="daily-muscles" data-total-sets="${summary.totalSets}" data-pr-count="${summary.prCount}"><div class="muscle-score"><div><b>${summary.exerciseCount}<small> / ${plannedCount}</small></b><span>已练动作</span></div><div><b>${summary.totalSets}<small> 组</small></b><span>常规训练</span></div><div><b>${summary.prCount}<small> 次</small></b><span>PR 挑战</span></div></div>${bodyMap(summary.primary.map(x => x.id), summary.secondary.map(x => x.id), warnings)}${summary.totalSets ? `<h3 class="muscle-section-title gold">◆ 今日主练</h3>${setList(summary.primary,'main-totals')}<h3 class="muscle-section-title mint">● 辅助参与</h3>${setList(summary.secondary,'support-totals')}<p class="muscle-note">同一组可涉及多个肌群，各肌群组数不相加为总组数。</p>${trainingTotals(workouts)}<details class="completed-moves"><summary>已记录动作 · ${summary.exerciseCount} 项</summary>${workouts.map(workoutDetails).join('')}</details>` : `<p class="empty-muscles">${snapshot.planType === 'rest' ? '今天按计划恢复。恢复不计为力量训练组。' : '还没有完成力量动作。完成一个动作后，这里就会亮起来。'}</p>`}${prRecords.length ? `<section class="pr-muscle-note"><h3>PR · 单独记一笔</h3>${prRecords.map(record => {
      const exercise = data.exercises.find(x => x.id === record.exerciseId);
      return `<p>${esc(exercise.nameZh)} · 1 次</p>${targetLabels(exercise)}`;
    }).join('')}<p class="muscle-note">PR 肌群在此单列，上方人体图展示常规训练与代偿提醒；同动作每天仅记一次 PR 完成。</p></section>` : ''}${warnings.length ? '<div class="compensation-note"><strong>! 斜方肌代偿提醒</strong><p>下拉时留意耸肩，先降低负荷、重新找动作。此提醒不增加训练组数或肌肉成长。</p></div>' : ''}<p class="muscle-note">肌群分区示意，不表示实际激活强度。图中中背部以肩胛间区域表示，肩部为整体分类。</p></section>`;
  }
  function normalizeEvents(input) {
    return Array.isArray(input) && input.some(event => event?.kind === 'compensation' && event?.muscle === 'traps') ? [{kind:'compensation',muscle:'traps',exerciseId:data.exercises[2].id}] : [];
  }
  function weeklyPanel(history, todaySnapshot) {
    const validDay = day => Number.isSafeInteger(day?.day) && day.day > 0;
    const past = Array.isArray(history) ? history.filter(validDay) : [];
    const end = validDay(todaySnapshot) ? todaySnapshot.day : past.reduce((latest, day) => Math.max(latest, day.day), 1);
    const start = Math.max(1, end - 6);
    const days = new Map();
    past.forEach(day => { if (day.day >= start && day.day <= end) days.set(day.day, day); });
    if (validDay(todaySnapshot)) days.set(todaySnapshot.day, todaySnapshot);
    const primary = new Map(), secondary = new Map();
    let totalSets = 0, trainingDays = 0;
    days.forEach(day => {
      const summary = data.summarize(day.records);
      totalSets += summary.totalSets;
      if (summary.totalSets > 0) trainingDays += 1;
      [[primary, summary.primary], [secondary, summary.secondary]].forEach(([totals, items]) => items.forEach(item => {
        totals.set(item.id, (totals.get(item.id) || 0) + item.sets);
      }));
    });
    const items = totals => Object.keys(data.labels).filter(id => totals.has(id)).map(id => ({id, name:data.labels[id], sets:totals.get(id)}));
    return `<section class="weekly-muscles" data-week-start="${start}" data-week-end="${end}" data-total-sets="${totalSets}" data-training-days="${trainingDays}"><div class="card-heading"><h3>最近 7 天肌群台账</h3><span class="tag">第 ${start}–${end} 天</span></div><p class="muscle-note">已记录 ${trainingDays} 个训练日，共 ${totalSets} 组常规训练；按实际游戏日统计。</p>${totalSets ? `<h3 class="muscle-section-title gold">◆ 主练组</h3>${setList(items(primary),'main-totals')}<h3 class="muscle-section-title mint">● 辅助参与组</h3>${setList(items(secondary),'support-totals')}` : '<p class="empty-muscles">这段时间还没有力量训练记录。</p>'}<p class="muscle-note">只汇总已保存的实际完成记录，不补算缺失日期；PR 不折算为常规组。主练与辅助分列，同一组可涉及多个肌群，不能相加当作总训练组数，也不代表实际增肌量。</p></section>`;
  }
  function normalizeProgress(input) {
    const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    return Object.fromEntries(data.exercises.map(exercise => {
      const raw = Object.prototype.hasOwnProperty.call(source, exercise.id) ? source[exercise.id] : null;
      const factor = finite(raw?.factor) ? Math.max(1, Math.min(1.5, raw.factor)) : 1;
      const qualityStreak = finite(raw?.qualityStreak) ? Math.max(0, Math.min(1, Math.floor(raw.qualityStreak))) : 0;
      const sessions = finite(raw?.sessions) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(raw.sessions))) : 0;
      const progress = {factor, qualityStreak, sessions};
      if (finite(raw?.growthCredit)) progress.growthCredit = Math.max(0, Math.min(1.9999, raw.growthCredit));
      return [exercise.id, progress];
    }));
  }
  function restoreState(saved, defaults) {
    if (![1,2,3,4].includes(saved?.version) || !Array.isArray(saved.week) || saved.week.length !== 7 || !saved.week.every(x=>x==='train'||x==='rest') || !Array.isArray(saved.skills)) return defaults;
    const state = {...defaults, ...saved, version:4};
    state.week = [...saved.week];
    state.day = Number.isSafeInteger(saved.day) && saved.day > 0 ? saved.day : defaults.day;
    state.skills = root.FitnessPlans.normalizeSkills(saved.skills);
    state.exercisePlan = root.FitnessPlans.normalizePlan(saved.version >= 3 ? saved.exercisePlan : undefined);
    state.prescriptionPlan = root.FitnessTraining?.normalizePrescriptionPlan
      ? root.FitnessTraining.normalizePrescriptionPlan(saved.prescriptionPlan) : Array.from({length:7}, () => ({}));
    state.trainingProgress = normalizeProgress(saved.trainingProgress);
    const legacy = Array.isArray(saved.finishedMoves) ? saved.finishedMoves.filter(x => Number.isInteger(x) && x >= 0 && x < 3) : [];
    state.trainingRecords = saved.version === 1 ? legacy.reduce((records,index) => data.recordWorkout(records,data.exercises[index].id,'migrated'),[]) : data.normalizeRecords(saved.trainingRecords);
    state.finishedMoves = data.exercises.flatMap((exercise,index) => state.trainingRecords.some(record => record.type==='workout' && record.exerciseId===exercise.id) ? [index] : []);
    state.muscleEvents = normalizeEvents(saved.muscleEvents);
    state.trainingHistory = Array.isArray(saved.trainingHistory) ? saved.trainingHistory.filter(day => Number.isInteger(day?.day) && day.day > 0 && day.day < state.day).slice(-28).map(day => ({day:day.day,planType:day.planType==='train'?'train':'rest',planCompleted:!!day.planCompleted,recoveryAdjusted:!!day.recoveryAdjusted,plannedExercises:day.planType==='train'?(root.FitnessPlans.validateDay(day.plannedExercises).valid?[...day.plannedExercises]:root.FitnessPlans.defaultIds):[],records:data.normalizeRecords(day.records),events:normalizeEvents(day.events)})) : [];
    return state;
  }
  root.FitnessMuscleUI = {bodyMap,targetLabels,exercisePanel,dailyPanel,weeklyPanel,restoreState};
})(typeof window !== 'undefined' ? window : globalThis);
