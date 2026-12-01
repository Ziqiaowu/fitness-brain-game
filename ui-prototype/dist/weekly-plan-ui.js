'use strict';
let draftDietPlan=null, draftEventPolicy='balanced';
function weeklyPlanDefaults(){return {meal:state.meal,portion:state.campaign?.portion??1,sleep:state.campaign?.sleep||'balanced'};}
function weeklyPlanCatalog(){return {meals:MEALS,portions:PORTIONS,products:PRODUCTS,mealMinutes:window.FitnessEvents.BUDGET.mealReservation};}
function resetWeeklyDraft(){const next=window.FitnessWeeklyPlan.normalize(state.weekly,weeklyPlanDefaults());draftDietPlan=next.dietPlan;draftEventPolicy=next.eventPolicy;}
function ensureWeeklyDraft(){if(!Array.isArray(draftDietPlan)||draftDietPlan.length!==7)resetWeeklyDraft();}
function weeklyPlanDirty(){ensureWeeklyDraft();const saved=window.FitnessWeeklyPlan.normalize(state.weekly,weeklyPlanDefaults());return JSON.stringify([draftDietPlan,draftEventPolicy])!==JSON.stringify([saved.dietPlan,saved.eventPolicy]);}
function weeklyPlanIsExecuting(){return typeof weeklyIsRunning==='function'&&weeklyIsRunning();}
function weeklyPlanDayLocked(day){return weeklyPlanIsExecuting()||(day===dayIndex()&&(state.done||state.weekly?.dayApplied===state.day||!!state.eventState?.daily?.selected||state.trainingRecords.some(row=>row.type==='workout')));}
function weeklyDietTodayDiffers(){ensureWeeklyDraft();const saved=window.FitnessWeeklyPlan.normalize(state.weekly,weeklyPlanDefaults());return JSON.stringify(draftDietPlan[dayIndex()])!==JSON.stringify(saved.dietPlan[dayIndex()]);}
function keepTodayWeeklyDraft(){ensureWeeklyDraft();const saved=window.FitnessWeeklyPlan.normalize(state.weekly,weeklyPlanDefaults());draftDietPlan[dayIndex()]=saved.dietPlan[dayIndex()];}
function applyWeeklyPlanDraft(){
  ensureWeeklyDraft();
  if(weeklyPlanIsExecuting()){toast('本周正在执行，暂停后再修改安排。');return false;}
  if(weeklyPlanDayLocked(dayIndex())&&weeklyDietTodayDiffers()){toast('今天已开始执行，请保留今天的饮食与作息，只调整其他日期。');return false;}
  try{const checked=window.FitnessWeeklyPlan.snapshot({dietPlan:draftDietPlan,eventPolicy:draftEventPolicy});state.weekly={...state.weekly,...window.FitnessWeeklyPlan.normalize(checked)};return true;}catch(error){toast(error.message);return false;}
}
function weeklyPlanFields(){
  ensureWeeklyDraft();const day=draftDietPlan[selectedDay],locked=weeklyPlanDayLocked(selectedDay),n=window.FitnessWeeklyPlan.dayTotals(day,weeklyPlanCatalog());
  const selected=(actual,value)=>actual===value?'selected':'';
  return `<section class="paper-card weekly-diet-editor" aria-label="周${DAYS[selectedDay]}饮食计划"><div class="card-heading"><h3>周${DAYS[selectedDay]} · 吃饭与恢复</h3><span class="tag">与训练一起保存</span></div><div class="prescription-fields"><label class="prescription-wide" for="weekly-meal">全天三餐<select id="weekly-meal" data-weekly-field="meal" ${locked?'disabled':''}>${MEALS.map((meal,index)=>`<option value="${index}" ${selected(day.meal,index)}>${escapeHTML(meal.short)} · ¥${meal.price}/天</option>`).join('')}</select></label><label for="weekly-portion">餐食份量<select id="weekly-portion" data-weekly-field="portion" ${locked?'disabled':''}>${PORTIONS.map((portion,index)=>`<option value="${index}" ${selected(day.portion,index)}>${escapeHTML(portion.label)}</option>`).join('')}</select></label><label for="weekly-sleep">当晚作息<select id="weekly-sleep" data-weekly-field="sleep" ${locked?'disabled':''}>${Object.entries(SLEEP_OPTIONS).map(([id,sleep])=>`<option value="${id}" ${selected(day.sleep,id)}>${escapeHTML(sleep.label)}</option>`).join('')}</select></label>${PRODUCTS.map((product,index)=>`<label for="weekly-supplement-${index}">${escapeHTML(product.type)}<select id="weekly-supplement-${index}" data-weekly-supplement="${index}" ${locked?'disabled':''}>${[0,1,2].map(count=>`<option value="${count}" ${selected(day.supplements[index],count)}>${count===0?'不安排':count+' 份'}</option>`).join('')}</select></label>`).join('')}</div><p class="cycle-note weekly-day-totals">${n.kcal} kcal · 蛋白质 ${n.protein} g · 餐费 ¥${n.foodCost}<br>三餐预留 ${n.mealMinutes} 分钟${n.sleepMinutes?' · 提前休息另留 '+n.sleepMinutes+' 分钟':''}</p><button class="secondary full" data-weekly-copy-diet ${locked?'disabled':''}>把这份饮食与作息复制到其他可编辑日期</button><p class="hint">保存后由周计划逐日执行，补剂从背包取用。不会自动买粉；没有库存时跳过，并记入周报。</p></section>`;
}
function weeklyPlanOverview(){
  ensureWeeklyDraft();const summary=window.FitnessWeeklyPlan.summarize(draftDietPlan,weeklyPlanCatalog()),running=weeklyPlanIsExecuting();
  const missing=summary.supplements.map((count,index)=>Math.max(0,count-(state.inventory[index]||0)));
  const remaining=7-(state.growth?.completedDays||0)%7;
  return `<section class="paper-card weekly-plan-overview"><div class="card-heading"><h3>这一周，一次安排好</h3><span class="tag">本周待执行 ${remaining} 天</span></div>${remaining<7?'<p class="hint">已记录的日程保留；完成剩余日期后生成本周身体变化。</p>':''}<div class="list-row"><span>完整七天餐费预算</span><strong>¥${summary.foodCost}</strong></div><div class="list-row"><span>每日平均营养</span><strong>${Math.round(summary.kcal/7)} kcal<br>${Math.round(summary.protein/7)} g 蛋白质</strong></div><p class="cycle-note">补剂安排：${PRODUCTS.map((product,index)=>`${escapeHTML(product.type)} ${summary.supplements[index]} 份`).join(' · ')}。${missing.some(Boolean)?PRODUCTS.map((product,index)=>missing[index]?`${escapeHTML(product.type)}库存还差 ${missing[index]} 份。`:'').join(''):'当前库存足够本周安排。'}</p><label class="form-label" for="weekly-event-policy">日常事件怎么处理？</label><div class="prescription-fields"><label class="prescription-wide" for="weekly-event-policy"><select id="weekly-event-policy" data-weekly-policy ${running?'disabled':''}><option value="cautious" ${draftEventPolicy==='cautious'?'selected':''}>谨慎 · 多留准备时间</option><option value="balanced" ${draftEventPolicy==='balanced'?'selected':''}>均衡 · 沿用正常安排（推荐）</option><option value="aggressive" ${draftEventPolicy==='aggressive'?'selected':''}>激进 · 风险与疲劳更高</option></select></label></div><p class="hint">普通事件按策略自动处理，结果集中到周报。首次动作与 PR 才需要手操。会费另计，食物按实际执行扣款。</p></section>`;
}
function weeklyTrainingAdvice(){
  ensureWeeklyDraft();const train=draftPlan[selectedDay]==='train',day=draftDietPlan[selectedDay],n=window.FitnessWeeklyPlan.dayTotals(day,weeklyPlanCatalog());
  const sets=train?draftExercisePlan[selectedDay].reduce((sum,id)=>sum+TRAINING.normalizePrescription(id,draftPrescriptionPlan[selectedDay][id]).sets,0):0;
  const minutes=n.mealMinutes+n.sleepMinutes+(train?sets*5+(state.gym?10:40):0);
  return `<section class="paper-card"><h3>周${DAYS[selectedDay]}的时间够用吗？</h3><p class="cycle-note">基准预计 ${minutes} / 150 分钟：${train?`${sets} 组训练与通勤、`:''}三餐${n.sleepMinutes?'和提前休息准备':''}。${minutes>135?'时间排得较满，随机事件可能需要调整训练或恢复。':'还可以为天气和随机事件留出余量。'}</p>${train?`<button class="text-button full" data-action="suggest-plan" ${planDayLocked(selectedDay)?'disabled':''}>为这一天建议起步参数</button>`:''}<p class="hint">只修改草稿，确认后保存。建议按游戏角色状态计算，不是现实训练处方。</p></section>`;
}
function weeklyPlanChangeField(field,value){
  ensureWeeklyDraft();if(weeklyPlanDayLocked(selectedDay))return;
  const current=draftDietPlan[selectedDay];
  if(field==='sleep'&&window.FitnessWeeklyPlan.SLEEPS.includes(value))current.sleep=value;
  else if(['meal','portion'].includes(field)&&Number.isInteger(Number(value))&&Number(value)>=0&&Number(value)<=2)current[field]=Number(value);
  else return;
  render(true);
}
function weeklyPlanChangeSupplement(index,value){ensureWeeklyDraft();if(weeklyPlanDayLocked(selectedDay)||![0,1].includes(index)||![0,1,2].includes(Number(value)))return;draftDietPlan[selectedDay].supplements[index]=Number(value);render(true);}
function weeklyPlanCopyDiet(){
  ensureWeeklyDraft();if(weeklyPlanDayLocked(selectedDay))return;
  let copied=0;for(let day=0;day<7;day++)if(day!==selectedDay&&!weeklyPlanDayLocked(day)){draftDietPlan[day]=window.FitnessWeeklyPlan.normalizeDay(draftDietPlan[selectedDay]);copied++;}
  render(true);toast(copied?`已复制到 ${copied} 天的草稿，保存后生效。`:'其他日期正在执行，暂不能覆盖。');
}
document.addEventListener('change',event=>{
  const el=event.target;if(el.dataset.weeklyField)weeklyPlanChangeField(el.dataset.weeklyField,el.value);
  if(el.dataset.weeklySupplement!==undefined)weeklyPlanChangeSupplement(Number(el.dataset.weeklySupplement),el.value);
  if(el.hasAttribute('data-weekly-policy')&&!weeklyPlanIsExecuting()&&window.FitnessWeeklyPlan.POLICIES.includes(el.value)){draftEventPolicy=el.value;render(true);}
});
document.addEventListener('click',event=>{const el=event.target.closest('[data-weekly-copy-diet]');if(el&&!el.disabled)weeklyPlanCopyDiet();});
