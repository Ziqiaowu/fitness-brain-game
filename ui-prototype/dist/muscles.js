(function (root) {
  'use strict';
  const data = root.FitnessMuscles;
  const anatomy = root.FitnessMuscleMap;
  const groups = {
    quadriceps: ['QUADS'], glutes: ['GLUTES'], hamstrings: ['HAMSTRINGS'],
    chest: ['CHEST'], shoulders: ['SHOULDERS_FRONT', 'SHOULDERS_SIDE', 'SHOULDERS_REAR'],
    triceps: ['TRICEPS'], lats: ['LATS'], biceps: ['BICEPS'],
    'middle back': ['RHOMBOIDS'], traps: ['TRAPEZIUS'],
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
  function exercisePanel(exercise, {completed = false, pr = false} = {}) {
    return `<section class="muscle-panel" data-exercise-panel="${exercise.id}"><div class="card-heading"><h3>${esc(exercise.nameZh)}</h3><span class="tag ${completed ? 'gold-tag' : ''}">${pr ? 'PR · 1 次' : `${exercise.sets} 组 × ${exercise.reps} 次`}</span></div>${bodyMap(exercise.primaryMuscles, exercise.secondaryMuscles)}${targetLabels(exercise)}<p class="muscle-note">${completed ? pr ? 'PR 单独计次，不折算为常规训练组。' : '已记入今日训练。手操与自动做组使用相同记录。' : '此处展示动作目标，完成后才计入今日训练。'}</p></section>`;
  }
  function setList(items, tone) {
    return `<ul class="muscle-totals ${tone}">${items.map(item => `<li><span>${esc(item.name)}</span><strong>${item.sets} <small>组</small></strong></li>`).join('')}</ul>`;
  }
  function dailyPanel(snapshot) {
    const records = data.normalizeRecords(snapshot.records), summary = data.summarize(records);
    const warnings = snapshot.events?.some(event => event.kind === 'compensation') ? ['traps'] : [];
    const workouts = records.filter(record => record.type === 'workout');
    const prRecords = records.filter(record => record.type === 'pr');
    const plannedCount = snapshot.planType === 'rest' ? 0 : Array.isArray(snapshot.plannedExercises) ? snapshot.plannedExercises.length : 3;
    return `<section class="daily-muscles" data-total-sets="${summary.totalSets}" data-pr-count="${summary.prCount}"><div class="muscle-score"><div><b>${summary.exerciseCount}<small> / ${plannedCount}</small></b><span>完成动作</span></div><div><b>${summary.totalSets}<small> 组</small></b><span>常规训练</span></div><div><b>${summary.prCount}<small> 次</small></b><span>PR 挑战</span></div></div>${bodyMap(summary.primary.map(x => x.id), summary.secondary.map(x => x.id), warnings)}${summary.totalSets ? `<h3 class="muscle-section-title gold">◆ 今日主练</h3>${setList(summary.primary,'main-totals')}<h3 class="muscle-section-title mint">● 辅助参与</h3>${setList(summary.secondary,'support-totals')}<p class="muscle-note">同一组可涉及多个肌群，各肌群组数不相加为总组数。</p><details class="completed-moves"><summary>已完成动作 · ${summary.exerciseCount} 项</summary>${workouts.map(record => {
      const exercise = data.exercises.find(x => x.id === record.exerciseId);
      return `<div class="list-row"><span>${esc(exercise.nameZh)}<small>${record.mode === 'auto' ? '自动做组' : record.mode === 'manual' ? '手动练习' : '原存档记录'}</small></span><strong>${record.sets} 组</strong></div>`;
    }).join('')}</details>` : `<p class="empty-muscles">${snapshot.planType === 'rest' ? '今天按计划恢复。恢复不计为力量训练组。' : '还没有完成力量动作。完成一个动作后，这里就会亮起来。'}</p>`}${prRecords.length ? `<section class="pr-muscle-note"><h3>PR · 单独记一笔</h3>${prRecords.map(record => {
      const exercise = data.exercises.find(x => x.id === record.exerciseId);
      return `<p>${esc(exercise.nameZh)} · 1 次</p>${targetLabels(exercise)}`;
    }).join('')}<p class="muscle-note">PR 肌群在此单列，上方人体图展示常规训练与代偿提醒；同动作每天仅记一次 PR 完成。</p></section>` : ''}${warnings.length ? '<div class="compensation-note"><strong>! 斜方肌代偿提醒</strong><p>下拉时留意耸肩，先降低负荷、重新找动作。此提醒不增加训练组数或肌肉成长。</p></div>' : ''}<p class="muscle-note">肌群分区示意，不表示实际激活强度。图中中背部以肩胛间区域表示，肩部为整体分类。</p></section>`;
  }
  function normalizeEvents(input) {
    return Array.isArray(input) && input.some(event => event?.kind === 'compensation' && event?.muscle === 'traps') ? [{kind:'compensation',muscle:'traps',exerciseId:data.exercises[2].id}] : [];
  }
  function restoreState(saved, defaults) {
    if (![1,2,3].includes(saved?.version) || !Array.isArray(saved.week) || saved.week.length !== 7 || !saved.week.every(x=>x==='train'||x==='rest') || !Array.isArray(saved.skills)) return defaults;
    const state = {...defaults, ...saved, version:3};
    state.skills = root.FitnessPlans.normalizeSkills(saved.skills);
    state.exercisePlan = root.FitnessPlans.normalizePlan(saved.version === 3 ? saved.exercisePlan : undefined);
    const legacy = Array.isArray(saved.finishedMoves) ? saved.finishedMoves.filter(x => Number.isInteger(x) && x >= 0 && x < 3) : [];
    state.trainingRecords = saved.version === 1 ? legacy.reduce((records,index) => data.recordWorkout(records,data.exercises[index].id,'migrated'),[]) : data.normalizeRecords(saved.trainingRecords);
    state.finishedMoves = data.exercises.flatMap((exercise,index) => state.trainingRecords.some(record => record.type==='workout' && record.exerciseId===exercise.id) ? [index] : []);
    state.muscleEvents = normalizeEvents(saved.muscleEvents);
    state.trainingHistory = Array.isArray(saved.trainingHistory) ? saved.trainingHistory.filter(day => Number.isInteger(day?.day) && day.day > 0 && day.day < state.day).slice(-28).map(day => ({day:day.day,planType:day.planType==='train'?'train':'rest',planCompleted:!!day.planCompleted,plannedExercises:day.planType==='train'?(root.FitnessPlans.validateDay(day.plannedExercises).valid?[...day.plannedExercises]:root.FitnessPlans.defaultIds):[],records:data.normalizeRecords(day.records),events:normalizeEvents(day.events)})) : [];
    return state;
  }
  root.FitnessMuscleUI = {bodyMap,targetLabels,exercisePanel,dailyPanel,restoreState};
})(typeof window !== 'undefined' ? window : globalThis);
