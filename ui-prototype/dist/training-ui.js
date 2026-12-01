// Training decisions share one deterministic game model in manual and auto mode.
// These values teach tradeoffs; they are not an estimate of a real person's body.
let pendingTraining = null;
function progressFor(id) {
  return state.trainingProgress[id] || {factor:1,qualityStreak:0,sessions:0};
}
function workoutContext(id) {
  return {fatigue:state.fatigue,body:state.body,strength:progressFor(id).factor};
}
function prescriptionFor(id, day=dayIndex()) {
  return TRAINING.normalizePrescription(id,state.prescriptionPlan[day]?.[id]);
}
function loadLabel(id, load) {
  const profile=TRAINING.profile(id);
  return profile.kind==='bodyweight'?'自重':`${load} ${profile.unitLabel}`;
}
function canCompleteMove(i) {
  return Number.isInteger(i)&&!!EXERCISES[i]&&!state.done&&todayTrain()&&todayIndices().includes(i)&&!state.finishedMoves.includes(i);
}
function trainingFeedback(result) {
  const messages={
    on_target:['这次负重比较合适','次数与余力接近计划。先积累稳定记录，再考虑增加次数或重量。'],
    too_light:['还能再做不少次','这次偏轻，仍有练习价值。下次可小幅加重或增加次数，不必把每组都练到力竭。'],
    too_heavy:['次数没有跟上计划','当前负重或疲劳让你提前停组。下次可以减轻负重，先保住动作与计划次数。'],
    fatigued:['后面的组，开始吃力了','恢复状态影响了后续表现。先调整当天负担，别用更多组数补偿次数下降。']
  };
  return messages[result.feedbackCode]||messages.on_target;
}
function prepareMove(i) {
  if(!canCompleteMove(i))return;
  if(!eventTrainingGate(i,prescriptionFor(EXERCISES[i].id)))return;
  pendingTraining={day:state.day,i,prescription:prescriptionFor(EXERCISES[i].id),extraReps:0};
  showPreparedMove();
}
function showPreparedMove() {
  if(!pendingTraining||pendingTraining.day!==state.day||!canCompleteMove(pendingTraining.i))return;
  const {i,prescription:p}=pendingTraining, exercise=EXERCISES[i], profile=TRAINING.profile(exercise.id);
  const familiar=weeklyLearned(exercise.id);
  openSheet(`${MOVES[i]} · 这次怎么练`, `<div class="workout-intro"><span class="tag gold-tag">负重与余力</span><button class="text-button" data-action="rir-help">RIR 是什么？</button></div><p class="hint">主练 ${exercise.primaryMuscles.map(id=>MUSCLES.labels[id]).join('、')} · ${p.sets} 组。先选负重，再判断该在哪停组。</p>${eventMoveNote(exercise.id)}
    <div class="load-picker">${profile.kind==='weighted'?`<label class="form-label" for="session-load">本次负重 <span>${escapeHTML(profile.unitLabel)}</span></label><div class="load-stepper"><button data-session-load="-1" aria-label="减轻负重">−</button><input id="session-load" type="number" inputmode="decimal" min="${profile.min}" max="${profile.max}" step="${profile.step}" value="${p.load}" required><button data-session-load="1" aria-label="增加负重">+</button></div>`:'<div class="selfweight-label"><strong>自重动作</strong><span>通过次数与余力调整难度</span></div>'}</div>
    <div class="session-fields"><label for="session-reps">计划每组次数<select id="session-reps">${Array.from({length:10},(_,n)=>n+6).map(n=>`<option value="${n}" ${n===p.reps?'selected':''}>${n} 次</option>`).join('')}</select></label><label for="session-rir">目标余力 RIR<select id="session-rir">${[0,1,2,3,4].map(n=>`<option value="${n}" ${n===p.rir?'selected':''}>${n===0?'0 · 不留余力':`${n} · 还能做 ${n} 次`}</option>`).join('')}</select></label></div>
    <div class="effort-choice" role="group" aria-label="本次停组策略"><button data-session-extra="0" class="selected" aria-pressed="true">按目标余力收住</button><button data-session-extra="2" aria-pressed="false">每组多尝试 2 次</button></div><p class="hint">先完成计划次数，或在达到目标余力时停组。追加会尝试突破停组点，但不超过角色当下能力。</p>
    <button class="text-button full" data-action="suggest-session">按当前状态建议参数</button><div id="workout-preview" class="workout-preview" aria-live="polite"></div><p class="model-caption">以上是游戏角色的训练预演；RIR 在现实中需要估计。本次调整不覆盖周计划。</p>
    <div class="sheet-actions">${familiar?`<button class="primary" data-auto-move="${i}">按这份安排自动做组</button>`:`<button class="primary" data-manual-move="${i}">开始练习 · 短手操</button>`}<button class="text-button full" data-action="close">先不练，返回安排</button></div>`);
  updateWorkoutPreview();
}
function readPreparedPrescription(report=false) {
  if(!pendingTraining)return null;
  const exercise=EXERCISES[pendingTraining.i], profile=TRAINING.profile(exercise.id), load=$('#session-load');
  if(load&&(!load.checkValidity()||!Number.isFinite(load.valueAsNumber))){if(report)load.reportValidity();return null;}
  return TRAINING.normalizePrescription(exercise.id,{...pendingTraining.prescription,load:profile.kind==='bodyweight'?0:load.valueAsNumber,reps:Number($('#session-reps').value),rir:Number($('#session-rir').value)});
}
function updateWorkoutPreview() {
  if(!pendingTraining||!$('#workout-preview'))return;
  const p=readPreparedPrescription();
  const buttons=$$('[data-auto-move],[data-manual-move]',$('#overlay'));
  buttons.forEach(button=>button.disabled=!p);
  if(!p){$('#workout-preview').textContent='请输入范围内的负重，并按器械步长调整。';return;}
  pendingTraining.prescription=p;
  const id=EXERCISES[pendingTraining.i].id;
  const aggressive=currentEventForMove(id)?.choice==='aggressive';
  if(aggressive)pendingTraining.extraReps=2;
  $$('[data-session-extra]',$('#overlay')).forEach(button=>button.disabled=aggressive&&button.dataset.sessionExtra==='0');
  const result=TRAINING.simulate(id,p,{...workoutContext(id),extraReps:pendingTraining.extraReps});
  const [title,explanation]=trainingFeedback(result);
  $('#workout-preview').innerHTML=`<strong>${title}</strong><div class="preview-numbers"><span>预计次数 <b>${result.setResults.map(set=>set.reps).join(' / ')}</b></span><span>平均余力 <b>${Number(result.avgRir).toFixed(1)}</b></span></div><p>${explanation}</p>${pendingTraining.extraReps?'<p class="extra-warning">追加是一次取舍，刺激不会按次数等比增加，恢复成本也会提高。</p>':''}`;
  $$('[data-session-extra]',$('#overlay')).forEach(button=>{const selected=Number(button.dataset.sessionExtra)===pendingTraining.extraReps;button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));});
}
function stepSessionLoad(direction) {
  if(!pendingTraining)return;
  const profile=TRAINING.profile(EXERCISES[pendingTraining.i].id), input=$('#session-load');
  if(!input)return;
  const current=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:profile.defaultLoad;
  input.value=Math.max(profile.min,Math.min(profile.max,Math.round((current+direction*profile.step)/profile.step)*profile.step));
  updateWorkoutPreview();
}
function beginPreparedMove(i,mode) {
  if(!pendingTraining||pendingTraining.day!==state.day||pendingTraining.i!==i||!canCompleteMove(i))return;
  const prescription=readPreparedPrescription(true);
  if(!prescription)return;
  if(mode==='auto'&&!weeklyLearned(EXERCISES[i].id))return;
  if(mode==='manual'&&weeklyLearned(EXERCISES[i].id))mode='auto';
  if(!eventTrainingGate(i,prescription))return;
  if(currentEventForMove(EXERCISES[i].id)?.choice==='aggressive')pendingTraining.extraReps=2;
  pendingTraining.prescription=prescription;
  pendingTraining.result=TRAINING.simulate(EXERCISES[i].id,prescription,{...workoutContext(EXERCISES[i].id),extraReps:pendingTraining.extraReps});
  if(mode==='auto')finishMove(i,'auto');else showTraining(i);
}
function resultTable(id,result) {
  return `<div class="session-result"><div class="result-load"><strong>${loadLabel(id,result.prescription.load)}</strong><span>计划 ${result.prescription.reps} 次 · RIR ${result.prescription.rir}</span></div><table class="set-results"><thead><tr><th>组</th><th>实际次数</th><th>剩余次数 RIR</th></tr></thead><tbody>${result.setResults.map((set,n)=>`<tr><td>${n+1}</td><td>${set.reps}</td><td>${set.rir}</td></tr>`).join('')}</tbody></table><div class="training-scores"><div><b>${result.stimulus.toFixed(1)}</b><span>训练刺激 · 游戏分</span></div><div><b>+${result.fatigueCost}</b><span>疲劳 · 已计入</span></div></div></div>`;
}
function recordTrainingProgress(id,result,bonusRate=0) {
  const previous=progressFor(id), eligible=result.success&&result.feedbackCode==='on_target';
  // Bonus changes only this session's accumulation, never the strength factor.
  const accumulated=eligible?(previous.growthCredit??previous.qualityStreak)+1+Math.max(0,Math.min(.05,bonusRate)):0;
  const gained=accumulated>=2&&previous.factor<1.5;
  const growthCredit=Math.round((accumulated>=2?accumulated-2:accumulated)*10000)/10000;
  state.trainingProgress[id]={sessions:previous.sessions+1,qualityStreak:Math.floor(growthCredit),growthCredit,factor:gained?Math.min(1.5,Math.round(previous.factor*1.02*10000)/10000):previous.factor};
  return gained;
}
function trainingLogPanel() {
  const latest=new Map();
  for(const day of [...state.trainingHistory,daySnapshot()])for(const record of day.records||[])if(record.type==='workout'&&record.training)latest.set(record.exerciseId,{...record,day:day.day});
  return `<section class="paper-card training-log"><div class="card-heading"><h3>负重与余力记录</h3><button class="text-button" data-action="rir-help">看懂 RIR</button></div>${latest.size?[...latest.values()].map(record=>{
    const exercise=EXERCISES.find(x=>x.id===record.exerciseId), result=record.training, progress=progressFor(record.exerciseId);
    return `<div class="training-log-row"><strong>${exercise.nameZh}</strong><span>第 ${record.day} 天 · ${loadLabel(record.exerciseId,result.prescription.load)}</span><p>${result.setResults.map(set=>`${set.reps}次 / RIR ${set.rir}`).join(' · ')}</p><small>${trainingFeedback(result)[0]} · 已练 ${progress.sessions} 次${progress.factor>1?` · 模拟动作力量 +${((progress.factor-1)*100).toFixed(1)}%`:""}</small></div>`;
  }).join(''):'<p class="hint">完成一次负重与余力训练后，这里会记录每组次数、余力和负重。旧存档不会补造这些数据。</p>'}<p class="model-caption">适配训练积累成长，通常两次带来小幅进步。事件只微调本次积累量；当前进步与刺激分为游戏规则，不预测真实肌肉增长。</p></section>${MUSCLE_UI.weeklyPanel?MUSCLE_UI.weeklyPanel(state.trainingHistory,daySnapshot()):''}`;
}
function rirHelpSheet() {
  const returnToWorkout=!!document.querySelector('#session-rir')&&!!pendingTraining;
  openSheet('余力 RIR，与极限 RM', `<div class="rir-definition"><b>RIR 2</b><p>保持同样动作标准，估计还能再做 2 次。</p></div><p><strong>8RM</strong> 则是最多能完成 8 次的负重。1RM 是最大单次负重。RIR 描述还剩多少次，RM 描述某个次数的极限重量。</p><div class="hint-block">例如：30 kg 做了 8 次，还能再做 2 次。记录为「30 kg × 8 次，RIR 2」，不能直接记成 8RM。</div><h3 class="lesson-heading">这一版，练习三个判断</h3><ol class="rir-lessons"><li>做完计划次数仍很轻松：下次小幅加重量或次数。</li><li>没做到计划次数就吃力：减轻负重，或先调整恢复。</li><li>次数与余力都接近目标：先稳定重复，再逐步增加。</li></ol><p class="hint">接近力竭有训练价值，但每组力竭不是必需条件。默认 RIR 2 只是教学入口；现实余力是估计，也会随当天状态变化。</p><details class="model-details"><summary>研究依据与游戏简化</summary><p>本版将负重、次数、组数和余力分开计算。游戏中的能力、刺激分、疲劳和进步速度均为设计参数；没有用它们预测肌肉 kg、伤病或死亡风险。辅助肌群只统计参与，不固定折算为真实增长。</p><p><a href="https://pubmed.ncbi.nlm.nih.gov/38970765/" target="_blank" rel="noopener noreferrer">Robinson 2024 · 接近力竭的研究</a><br><a href="https://pubmed.ncbi.nlm.nih.gov/41843416/" target="_blank" rel="noopener noreferrer">ACSM 2026 · 抗阻训练立场文件</a></p></details><button class="primary" data-action="${returnToWorkout?'back-to-workout':'close'}">${returnToWorkout?'回到这次训练':'明白了'}</button>`);
}
