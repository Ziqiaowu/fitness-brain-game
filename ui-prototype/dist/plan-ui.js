// Plan editing uses drafts; only Save applies a draft to the active game.
let pickerState = null;
let prescriptionEditorState = null;
function resetPlanDraft() {
  draftPlan = [...state.week];
  draftExercisePlan = state.exercisePlan.map(ids => [...ids]);
  draftPrescriptionPlan = TRAINING.normalizePrescriptionPlan(state.prescriptionPlan);
  prescriptionEditorState = null;
  if(typeof resetWeeklyDraft==='function')resetWeeklyDraft();
}
function planIsDirty() {
  return JSON.stringify([draftPlan,draftExercisePlan,draftPrescriptionPlan]) !== JSON.stringify([state.week,state.exercisePlan,state.prescriptionPlan])||(typeof weeklyPlanDirty==='function'&&weeklyPlanDirty());
}
function todayDraftDiffers() {
  const day=dayIndex();
  return draftPlan[day]!==state.week[day]||JSON.stringify(draftExercisePlan[day])!==JSON.stringify(state.exercisePlan[day])||JSON.stringify(draftPrescriptionPlan[day])!==JSON.stringify(state.prescriptionPlan[day])||(typeof weeklyDietTodayDiffers==='function'&&weeklyDietTodayDiffers());
}
function keepTodayDraft() {
  const day=dayIndex();
  draftPlan[day]=state.week[day];
  draftExercisePlan[day]=[...state.exercisePlan[day]];
  draftPrescriptionPlan[day]=TRAINING.normalizePrescriptionPlan(state.prescriptionPlan)[day];
  if(typeof keepTodayWeeklyDraft==='function')keepTodayWeeklyDraft();
}
function pendingPlanSheet(nextAction) {
  openSheet('今天的安排还没保存', `<p>你改过今天的计划。先确认动作、负重与余力安排，再开始执行。</p><button class="primary" data-action="review-today-plan">检查今日安排</button><button class="text-button full" data-execute-saved="${nextAction}">按已保存的安排执行</button>`);
}
function planDayLocked(day) {
  return (typeof weeklyPlanDayLocked==='function'&&weeklyPlanDayLocked(day))||(day === dayIndex() && (state.done || !!state.eventState?.daily?.selected || state.trainingRecords.some(record => record.type === 'workout')));
}
function planView() {
  const train = draftPlan[selectedDay] === 'train';
  const ids = draftExercisePlan[selectedDay];
  const totalSets = ids.reduce((sum,id)=>sum+TRAINING.normalizePrescription(id,draftPrescriptionPlan[selectedDay][id]).sets,0);
  const locked = planDayLocked(selectedDay);
  const dirty = planIsDirty();
  const running=typeof weeklyPlanIsExecuting==='function'&&weeklyPlanIsExecuting();
  const waiting=state.weekly?.run&&['learning','paused'].includes(state.weekly.run.status);
  return `<div class="page plan-page">${head('YOUR WEEK', '把这一周，一次安排好', '训练、饮食和恢复一起保存，之后让计划自动进行。', '<button class="text-button" data-action="share">分享训练</button>')}
    <section class="paper-card panel-corners"><div class="card-heading"><h3>我的周计划</h3><span class="tag ${dirty?'gold-tag':''}">${dirty?'草稿未保存':'已保存'}</span></div>
    <div class="week-grid" role="group" aria-label="选择一周中的某一天">${DAYS.map((day,i)=>`<button class="day-cell ${draftPlan[i]} ${i===selectedDay?'selected':''}" data-day="${i}" aria-pressed="${i===selectedDay}"><span>周${day}</span><span class="day-type">${draftPlan[i]==='train'?'练':'休'}</span><span class="day-dot"></span></button>`).join('')}</div>
    <div class="week-summary"><span>${draftPlan.filter(day=>day==='train').length} 天训练 / ${draftPlan.filter(day=>day==='rest').length} 天恢复</span><span>每周重复</span></div>
    <div class="plan-detail"><div class="plan-day-heading"><h3>周${DAYS[selectedDay]}的安排</h3>${train?`<button class="text-button" data-action="choose-exercises" ${locked?'disabled':''}>选择动作</button>`:''}</div><div class="segmented"><button class="${train?'selected':''}" data-plan-type="train" aria-pressed="${train}" ${locked?'disabled':''}>训练日</button><button class="${!train?'selected':''}" data-plan-type="rest" aria-pressed="${!train}" ${locked?'disabled':''}>恢复休息</button></div>
    ${locked?`<p class="plan-lock">${running?'本周计划已开始执行，训练和饮食保持锁定。需要更改时，先在周执行面板选择暂停并调整。':'今天已开始执行，动作、饮食与训练配置已锁定。可以继续调整其他日期。'}</p>`:''}
    ${train?`<div class="plan-actions-heading"><div><strong>${ids.length} 个动作 · ${totalSets} 组</strong><p>按每个动作的安排逐组完成</p></div></div>
    <ol class="planned-exercises">${ids.map((id,position)=>{
      const index=EXERCISES.findIndex(exercise=>exercise.id===id), exercise=EXERCISES[index];
      const prescription=TRAINING.normalizePrescription(id,draftPrescriptionPlan[selectedDay][id]), profile=TRAINING.profile(id);
      const loadLabel=profile.kind==='bodyweight'?'自重':`${prescription.load} ${profile.unitLabel}`;
      const learned=typeof weeklyLearned==='function'?weeklyLearned(id):state.skills[index]>0;
      return `<li class="planned-exercise" data-planned-id="${id}"><div class="planned-exercise-heading"><span class="plan-rank">${position+1}</span><div><button class="exercise-link" data-exercise="${index}">${exercise.nameZh}</button><p class="plan-target">主练 · ${exercise.primaryMuscles.map(muscle=>MUSCLES.labels[muscle]).join('、')}</p><p class="plan-exercise-meta prescription-meta">${escapeHTML(loadLabel)} · ${prescription.sets} 组 × ${prescription.reps} 次 · RIR ${prescription.rir}</p><p class="plan-exercise-meta">熟练度 ${state.skills[index]} / 100 · ${learned?'已学会 · 自动训练':'首次出现时手操一次'}</p></div></div><div class="plan-row-actions"><button class="prescription-edit" data-edit-prescription="${id}" ${locked?'disabled':''}>负重与余力</button><button data-move-up="${position}" aria-label="将${exercise.nameZh}上移" ${locked||position===0?'disabled':''}>↑ 上移</button><button data-move-down="${position}" aria-label="将${exercise.nameZh}下移" ${locked||position===ids.length-1?'disabled':''}>↓ 下移</button><button data-remove-exercise="${id}" aria-label="移除${exercise.nameZh}" ${locked?'disabled':''}>移除</button></div></li>`;
    }).join('')}</ol><p class="hint">每次可选 1～5 个动作。每个新动作只需首次手操，之后自动执行；冲 PR 保留手操挑战。</p>`:'<p class="hint">恢复日照常吃饭、按计划休息，自动进行。切回训练日时，会保留这一天之前选好的动作。</p>'}
    </div></section>
    ${typeof weeklyPlanFields==='function'?weeklyPlanFields():''}
    ${typeof weeklyTrainingAdvice==='function'?weeklyTrainingAdvice():campaignPlanAdvice()}
    ${typeof weeklyPlanOverview==='function'?weeklyPlanOverview():''}
    <section class="paper-card"><h3>把操作留给值得参与的时刻</h3><p class="hint-block">计划保存后自动训练、用餐与恢复，不再逐天确认。遇见从未练过的动作时学一次；每周结束，集中查看体重、体脂率和骨骼肌量变化。</p><p class="hint">熟练度与习惯继续积累，但不再要求达到 40 / 60 才能自动进行。</p></section>
    <button class="text-button full" data-action="import">导入朋友的训练计划</button><p class="hint">JN3 分享码包含训练日、动作与参数；饮食和作息保持自己的安排。</p>${dirty?'<button class="text-button full" data-action="reset-plan-draft">恢复已保存的计划</button>':''}<div class="plan-savebar"><p class="plan-save-hint">${dirty?'训练、饮食和作息仍是草稿，保存后共同生效。':running?'本周计划已经锁定，完成后再安排下一周。':'计划每七天重复，可在周末根据变化调整。'}</p><button class="primary" data-action="weekly-start" ${state.weekly?.run?.status==='running'?'disabled':''}>${waiting?'继续本周':running?'查看本周进度':'保存并开始本周'}</button><button class="text-button full" data-action="save-plan" ${running?'disabled':''}>只保存计划，稍后开始</button></div></div>`;
}
function openPrescriptionEditor(id) {
  if(draftPlan[selectedDay]!=='train'||planDayLocked(selectedDay)||!draftExercisePlan[selectedDay].includes(id))return;
  const exercise=EXERCISES.find(value=>value.id===id);
  if(!exercise)return;
  const profile=TRAINING.profile(id), value=TRAINING.normalizePrescription(id,draftPrescriptionPlan[selectedDay][id]);
  prescriptionEditorState={day:selectedDay,id};
  const options=(min,max,current,suffix='')=>Array.from({length:max-min+1},(_,i)=>{const n=min+i;return `<option value="${n}" ${n===current?'selected':''}>${n}${suffix}</option>`;}).join('');
  openSheet(`${exercise.nameZh} · 负重与余力`, `<p class="hint">周${DAYS[selectedDay]}的动作配置。先应用到草稿，再保存周计划。</p><div class="prescription-fields"><label for="prescription-sets">计划组数<select id="prescription-sets">${options(1,4,value.sets,' 组')}</select></label><label for="prescription-reps">每组目标次数<select id="prescription-reps">${options(6,15,value.reps,' 次')}</select></label>${profile.kind==='weighted'?`<label class="prescription-wide" for="prescription-load">负重 · ${escapeHTML(profile.unitLabel)}<input id="prescription-load" type="number" inputmode="decimal" min="${profile.min}" max="${profile.max}" step="${profile.step}" value="${value.load}" required><small>可选 ${profile.min}～${profile.max} ${escapeHTML(profile.unitLabel)}，每次调整 ${profile.step} ${escapeHTML(profile.unitLabel)}。</small></label>`:'<div class="prescription-bodyweight prescription-wide"><span>负重</span><strong>自重</strong><p>以动作质量、次数和余力调整安排，不填写器械公斤数。</p></div>'}<label class="prescription-wide" for="prescription-rir">目标余力 RIR<select id="prescription-rir">${options(0,4,value.rir)}</select></label></div><p class="hint-block">RIR 表示按相同动作标准，还能再做几次。例如 RIR 2，就是预计还能做 2 次。RIR 0 不是必需目标。</p><details class="prescription-help"><summary>RIR 和 RM 有什么区别？</summary><p>RIR 是这组结束时还剩几次余力。1RM 是按该动作标准最多完成 1 次的负重，8RM 则是最多完成 8 次的负重。计划写 8 次，不代表每组都要做到 8RM。</p></details><div class="sheet-actions"><button class="primary" data-action="apply-prescription">应用到计划草稿</button><button class="text-button full" data-action="close">取消，保留原配置</button></div>`);
}
function applyPrescriptionEditor() {
  if(!prescriptionEditorState)return;
  const {day,id}=prescriptionEditorState;
  if(planDayLocked(day)||draftPlan[day]!=='train'||!draftExercisePlan[day].includes(id))return;
  const fields=['sets','reps','rir'];
  if(fields.some(field=>!$(`#prescription-${field}`)))return;
  const profile=TRAINING.profile(id), loadInput=$('#prescription-load');
  if(profile.kind==='weighted'&&(!loadInput||!loadInput.reportValidity()))return;
  const value={sets:Number($('#prescription-sets').value),reps:Number($('#prescription-reps').value),load:profile.kind==='bodyweight'?0:Number(loadInput.value),rir:Number($('#prescription-rir').value)};
  const normalized=TRAINING.normalizePrescription(id,value);
  if(Object.keys(value).some(field=>!Number.isFinite(value[field])||value[field]!==normalized[field])){toast('请使用有效的组数、次数、负重与余力');return;}
  draftPrescriptionPlan[day][id]={...normalized};
  prescriptionEditorState=null;
  closeOverlay();render(true);
  $(`[data-edit-prescription="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  toast('已更新训练配置草稿，保存周计划后生效');
}
function openExercisePicker() {
  if(draftPlan[selectedDay]!=='train'||planDayLocked(selectedDay))return;
  pickerState={day:selectedDay,ids:[...draftExercisePlan[selectedDay]],category:'全部',query:''};
  const categories=['全部',...new Set(EXERCISES.map(exercise=>exercise.category))];
  openSheet(`周${DAYS[selectedDay]} · 选择动作`, `<p class="hint">从 ${EXERCISES.length} 个动作中选 1～5 个。点击可添加或取消，返回计划后可以调整顺序。</p><label class="form-label" for="exercise-search">搜索动作或肌群</label><input class="exercise-search" id="exercise-search" type="search" placeholder="例如：胸、哑铃、卷腹" autocomplete="off"><div class="exercise-filters" role="group" aria-label="按部位筛选">${categories.map(category=>`<button data-exercise-filter="${category}" class="${category==='全部'?'selected':''}" aria-pressed="${category==='全部'}">${category}</button>`).join('')}</div><p class="picker-count" aria-live="polite"></p><div class="picker-results"></div><div class="sheet-actions"><button class="primary" data-action="apply-exercises"></button><button class="text-button full" data-action="close">取消，保留原安排</button></div>`);
  updateExercisePicker();
}
function updateExercisePicker() {
  if(!pickerState||!$('.picker-results'))return;
  const query=pickerState.query.trim().toLowerCase();
  const filtered=EXERCISES.filter(exercise=>{
    const words=[exercise.nameZh,exercise.shortName,exercise.equipmentZh,exercise.category,...exercise.primaryMuscles.map(id=>MUSCLES.labels[id]),...exercise.secondaryMuscles.map(id=>MUSCLES.labels[id])].join(' ').toLowerCase();
    return (pickerState.category==='全部'||pickerState.category===exercise.category)&&(!query||words.includes(query));
  });
  $('.picker-results').innerHTML=filtered.length?filtered.map(exercise=>{
    const selected=pickerState.ids.includes(exercise.id), index=EXERCISES.indexOf(exercise);
    return `<button class="picker-exercise ${selected?'selected':''}" data-pick-exercise="${exercise.id}" aria-pressed="${selected}"><span class="picker-check" aria-hidden="true">${selected?'✓':'+'}</span><span class="picker-exercise-copy"><strong>${exercise.nameZh}</strong><small>${exercise.category} · ${exercise.equipmentZh} · 熟练度 ${state.skills[index]}</small><span class="picker-target">主练 ${exercise.primaryMuscles.map(id=>MUSCLES.labels[id]).join('、')}</span><span class="picker-support">辅助 ${exercise.secondaryMuscles.length?exercise.secondaryMuscles.map(id=>MUSCLES.labels[id]).join('、'):'未单列'}</span></span></button>`;
  }).join(''):'<p class="picker-empty">没找到这个动作，换个动作名、器械或肌群试试。</p>';
  $('.picker-count').textContent=`已选 ${pickerState.ids.length} / 5 · 当前显示 ${filtered.length} 个动作`;
  const apply=$('[data-action="apply-exercises"]');
  apply.textContent=pickerState.ids.length?`使用这 ${pickerState.ids.length} 个动作`:'至少选择 1 个动作';
  apply.disabled=!PLANS.validateDay(pickerState.ids).valid;
  $$('[data-exercise-filter]').forEach(button=>{const selected=button.dataset.exerciseFilter===pickerState.category;button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));});
}
function togglePickerExercise(id) {
  if(!pickerState||!EXERCISES.some(exercise=>exercise.id===id))return;
  if(pickerState.ids.includes(id))pickerState.ids=pickerState.ids.filter(value=>value!==id);
  else if(pickerState.ids.length>=5){toast('每个训练日最多安排 5 个动作');return;}
  else pickerState.ids.push(id);
  const scroll=$('.sheet').scrollTop;
  updateExercisePicker();
  $(`[data-pick-exercise="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  $('.sheet').scrollTop=scroll;
}
function applyPickerExercises() {
  if(!pickerState||planDayLocked(pickerState.day))return;
  const check=PLANS.validateDay(pickerState.ids);
  if(!check.valid){toast(check.message);return;}
  draftExercisePlan[pickerState.day]=[...pickerState.ids];
  pickerState=null;
  closeOverlay();render(true);
  $('[data-action="choose-exercises"]')?.focus({preventScroll:true});
  toast('已更新动作草稿，保存周计划后生效');
}
function movePlannedExercise(position,delta) {
  if(planDayLocked(selectedDay))return;
  const ids=draftExercisePlan[selectedDay], next=position+delta;
  if(!Number.isInteger(position)||position<0||position>=ids.length||next<0||next>=ids.length)return;
  [ids[position],ids[next]]=[ids[next],ids[position]];
  render(true);
}
function removePlannedExercise(id) {
  if(planDayLocked(selectedDay))return;
  if(draftExercisePlan[selectedDay].length<=1){toast('训练日至少保留 1 个动作，也可以改成恢复日');return;}
  draftExercisePlan[selectedDay]=draftExercisePlan[selectedDay].filter(value=>value!==id);
  render(true);$('[data-action="choose-exercises"]')?.focus({preventScroll:true});
}
