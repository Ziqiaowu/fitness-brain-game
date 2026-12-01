'use strict';
let weeklyWorker=null, weeklyInternal=false;
const seenWeeklyRuns=new WeakSet();
const validWeeklyStatus=['running','learning','paused','complete'];
function initializeWeeklyState(){
  const saved=state.weekly&&typeof state.weekly==='object'&&!Array.isArray(state.weekly)?state.weekly:{};
  const settings=window.FitnessWeeklyPlan.normalize(saved,{meal:state.meal,portion:state.campaign.portion,sleep:state.campaign.sleep});
  Object.assign(saved,settings);state.weekly=saved;
  const known=new Set(EXERCISES.map(e=>e.id));
  saved.learnedIds=[...new Set([...(Array.isArray(saved.learnedIds)?saved.learnedIds:[]),...EXERCISES.filter((e,i)=>state.skills[i]>0||progressFor(e.id).sessions>0||state.trainingRecords.some(row=>row.exerciseId===e.id&&row.type==='workout')).map(e=>e.id)])].filter(id=>known.has(id));
  const run=saved.run;
  if(!run||typeof run!=='object'||Array.isArray(run)||typeof run.id!=='string'||!validWeeklyStatus.includes(run.status)||!Number.isSafeInteger(run.startDay)||!Number.isSafeInteger(run.targetDay)||run.startDay<1||run.targetDay<run.startDay||run.targetDay-run.startDay>7||state.day<run.startDay||state.day>run.targetDay){saved.run=null;}
  else{
    run.dietPlan=window.FitnessWeeklyPlan.normalize({dietPlan:run.dietPlan}).dietPlan;
    run.policy=window.FitnessWeeklyPlan.POLICIES.includes(run.policy)?run.policy:'balanced';
    run.logs=Array.isArray(run.logs)?run.logs.filter(row=>Number.isSafeInteger(row?.day)&&typeof row?.text==='string').slice(-160).map(row=>({day:row.day,text:row.text.slice(0,250)})):[];
    run.initialBody=normalizeWeeklyBody(run.initialBody)||window.FitnessGrowth.body(state.growth);
    if(!seenWeeklyRuns.has(run)){seenWeeklyRuns.add(run);if(run.status==='running'||run.status==='learning'){run.status='paused';run.reason='进度已保留，继续执行本周即可。';}}
  }
  saved.dayApplied=Number.isSafeInteger(saved.dayApplied)?saved.dayApplied:0;
  saved.pendingLogs=Array.isArray(saved.pendingLogs)?saved.pendingLogs.filter(row=>Number.isSafeInteger(row?.day)&&typeof row?.text==='string').slice(-160).map(row=>({day:row.day,text:row.text.slice(0,250)})):[];
  if(saved.lastReport){const r=saved.lastReport;if(!Number.isSafeInteger(r.startDay)||!Number.isSafeInteger(r.endDay)||!normalizeWeeklyBody(r.before)||!normalizeWeeklyBody(r.after)||!Array.isArray(r.logs))saved.lastReport=null;else r.logs=r.logs.filter(row=>Number.isSafeInteger(row?.day)&&typeof row.text==='string').slice(-160);}
}
function normalizeWeeklyBody(value){return value&&['weight','fat','muscle'].every(key=>typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=0&&value[key]<300)?{weight:value.weight,fat:value.fat,muscle:value.muscle}:null;}
function weeklyLearned(id){return !!state.weekly?.learnedIds?.includes(id);}
function weeklyIsRunning(){return !!state.weekly?.run&&state.weekly.run.status!=='complete';}
function weeklyExecuting(){return !!state.weekly?.run&&['running','learning'].includes(state.weekly.run.status);}
function weeklyLog(text){const run=state.weekly?.run,row={day:state.day,text};if(!run||run.status==='complete'){state.weekly.pendingLogs=[...(state.weekly.pendingLogs||[]),row].slice(-160);return;}if(run.logs.at(-1)?.day!==row.day||run.logs.at(-1)?.text!==row.text)run.logs.push(row);run.logs=run.logs.slice(-160);}
function weeklyPause(reason='已暂停，完成的日期与动作都会保留。'){
  const run=state.weekly?.run;if(!run||run.status==='complete')return;
  if(weeklyWorker?.run===run)weeklyWorker=null;
  run.status='paused';run.reason=reason;run.currentExercise=null;save();
  if(!weeklyInternal&&training&&!training.pr)closeOverlay();
  render(true);
}
function weeklyEditRemaining(){
  weeklyPause();
  const run=state.weekly.run;
  if(run&&run.status!=='complete')state.weekly.pendingLogs=[...(state.weekly.pendingLogs||[]),...run.logs].slice(-160);
  state.weekly.run=null;pendingTraining=null;closeOverlay();resetPlanDraft();selectedDay=dayIndex();tab='plan';save();render();
}
function weeklySyncDiet(){
  const day=(state.weekly?.run?.status!=='complete'&&state.weekly?.run?state.weekly.run.dietPlan:state.weekly?.dietPlan)?.[dayIndex()];if(!day)return;
  state.meal=day.meal;state.campaign.portion=day.portion;state.campaign.sleep=day.sleep;
}
function weeklyApplyToday(){
  if(state.weekly.dayApplied===state.day)return;
  const p=state.weekly.run.dietPlan[dayIndex()];
  // A partly executed migrated day keeps its selected meal and consumed items.
  if(!state.done&&!state.trainingRecords.length&&!state.eventState.daily.selected)weeklySyncDiet();
  if(!eventMealAffordable()){state.meal=0;state.campaign.portion=1;weeklyLog('预算不足，今天改用基础备餐，保留后续餐费。');}
  if(state.campaign.sleep==='long'&&!eventSpendEntries([['sleep-prep',10]])){state.campaign.sleep='balanced';weeklyLog('时间不足，提前休息改为按时睡觉。');}
  p.supplements.forEach((planned,index)=>{
    const needed=Math.max(0,planned-state.consumed[index]),taken=Math.min(needed,state.inventory[index]);
    state.inventory[index]-=taken;state.consumed[index]+=taken;
    if(taken&&index===1)collectEnding('powder');
    if(taken)weeklyLog(`${PRODUCTS[index].name} ${taken} 份已计入当天饮食。`);
    if(taken<needed)weeklyLog(`${PRODUCTS[index].name}库存不足，跳过 ${needed-taken} 份；没有自动购买。`);
  });
  state.weekly.dayApplied=state.day;save();
}
function weeklyResolveLife(){
  const offer=campaignLifeOffer();if(!offer)return;
  const policy=weeklyIsRunning()?state.weekly.run.policy:state.weekly.eventPolicy;let choice=offer.choices.find(row=>row.id===policy);
  if(choice.timeCost>eventRemainingMinutes()||state.money+choice.cashDelta<foodReserve()){choice=offer.choices.find(row=>row.id==='balanced');weeklyLog('事件准备时间或预算不足，本次改用均衡处理。');}
  if(!eventSpendEntries([['life:'+offer.id,choice.timeCost]]))return;
  state.fatigue=Math.max(0,Math.min(100,state.fatigue+choice.fatigueDelta));state.money+=choice.cashDelta;
  if(choice.illDays)state.campaign.illUntil=Math.max(state.campaign.illUntil,state.day+choice.illDays-1);
  const row={day:state.day,id:offer.id,title:offer.title,choice:choice.id,recoveryMultiplier:choice.recoveryMultiplier};
  state.campaign.life=row;state.campaign.lifeHistory=[...state.campaign.lifeHistory,row].slice(-56);state.campaign.lifeOffer=null;
  weeklyLog(`${offer.title}：${{cautious:'谨慎',balanced:'均衡',aggressive:'激进'}[choice.id]}处理。${choice.illDays?'身体不适，接下来按恢复安排。':''}`);
  if(offer.id==='maintenance')weeklyLog('避开停用器械；自动计划不会进入危险剧情。');
  save();
}
function weeklyResolveTrainingEvent(){
  const offer=currentEventOffer();if(!offer||currentEventSelection())return;
  let choice=state.weekly.run.policy;
  if(choice==='cautious'&&eventRemainingMinutes()<15){choice='balanced';weeklyLog('准备时间不够，本次训练事件改用均衡处理。');}
  const selected=eventApi().chooseEvent(state.eventState,{day:state.day,eventId:offer.eventId,exerciseId:offer.exerciseId,choice,availableMinutes:eventRemainingMinutes()});
  if(!selected.ok)return;
  state.eventState=selected.state;state.eventSeen=true;
  if(offer.eventId==='compensation')state.muscleEvents=[{kind:'compensation',muscle:'traps',exerciseId:offer.exerciseId}];
  weeklyLog(`${offer.title}：按${eventApi().CHOICES[choice].label}执行。`);save();
}
function weeklyFinishDay(train){weeklyInternal=true;try{finishDay(train);}finally{weeklyInternal=false;}}
function weeklyAdvanceDay(){weeklyInternal=true;try{advanceDay();}finally{weeklyInternal=false;}}
function weeklyComplete(run){
  run.status='complete';run.currentExercise=null;
  const after=window.FitnessGrowth.body(state.growth),before=run.initialBody;
  const latest=state.growth.weeks.at(-1);
  state.weekly.lastReport={startDay:latest?.startDay||run.startDay,endDay:state.day-1,executionStartDay:run.startDay,before,after:{weight:after.weight,fat:after.fat,muscle:after.muscle},logs:run.logs.map(row=>({...row}))};
  save();render();weeklyReportSheet();
}
async function weeklyStart(){
  if(state.campaign.ended){campaignEndingsSheet();return;}
  initializeWeeklyState();
  if(training){if(!training.pr&&state.weekly.run?.status==='learning')return;toast('先结束当前手操，再执行周计划。');return;}
  if(weeklyWorker?.run===state.weekly.run)return;
  let run=state.weekly.run;
  if(!run||run.status==='complete'){
    if(planIsDirty()){await action('save-plan');if(planIsDirty())return;}
    const remaining=7-state.growth.completedDays%7;
    run={id:state.day+':'+Date.now(),startDay:state.day,targetDay:state.day+remaining,status:'running',initialBody:window.FitnessGrowth.body(state.growth),dietPlan:window.FitnessWeeklyPlan.normalize(state.weekly).dietPlan,policy:state.weekly.eventPolicy,logs:[...(state.weekly.pendingLogs||[])],currentExercise:null};state.weekly.pendingLogs=[];
    state.weekly.run=run;seenWeeklyRuns.add(run);
  }
  run.status='running';run.reason='';closeOverlay();tab='home';save();
  return weeklyDrive(run);
}
async function weeklyDrive(run){
  if(weeklyWorker?.run===run)return;
  const owner=state,worker={run};weeklyWorker=worker;
  const active=()=>weeklyWorker===worker&&state===owner&&state.weekly.run===run&&run.status==='running'&&!document.hidden;
  try{
    for(let step=0;step<90&&active();step++){
      if(state.day>=run.targetDay){weeklyComplete(run);return;}
      weeklyApplyToday();weeklyResolveLife();
      if(state.campaign.danger){state.campaign.danger=null;weeklyLog('停止危险挑战，保留当前培养进度。');weeklyFinishDay(false);}
      if(!state.done){
        const unavailable=state.campaign.illUntil>=state.day||state.day>state.campaign.paidThrough||!eventMealAffordable();
        if(!todayTrain()||unavailable){
          if(unavailable)weeklyLog(state.campaign.illUntil>=state.day?'身体不适，今天自动改为恢复。':state.day>state.campaign.paidThrough?'会籍待续费，今天按恢复安排。':'预算不足，今天先恢复。');
          run.currentExercise=null;weeklyFinishDay(false);
        }else{
          weeklyResolveTrainingEvent();
          const available=eventTrainingIndices().filter(i=>!state.finishedMoves.includes(i));
          if(!available.length){
            const complete=todayIndices().every(i=>state.finishedMoves.includes(i));
            if(!complete)weeklyLog('相关肌群恢复中，剩余动作暂停，已练组数保留。');
            run.currentExercise=null;weeklyFinishDay(complete);
          }else{
            const i=available[0],id=EXERCISES[i].id,p=prescriptionFor(id);
            if(eventCostForMove(i,p)>eventRemainingMinutes()){weeklyLog('剩余时间不足，今天收工恢复，不追加训练。');weeklyFinishDay(false);}
            else{
              const extraReps=currentEventForMove(id)?.choice==='aggressive'?2:0,result=TRAINING.simulate(id,p,{...workoutContext(id),extraReps});
              if(!result.setResults.length){weeklyLog(`${EXERCISES[i].nameZh}负重超出当前能力，本日改为恢复；下周可调整参数。`);weeklyFinishDay(false);}
              else{
                pendingTraining={day:state.day,i,prescription:p,extraReps,result};run.currentExercise=id;
                if(!weeklyLearned(id)){run.status='learning';run.reason='首次动作：'+EXERCISES[i].nameZh;save();render(true);showTraining(i);return;}
                weeklyInternal=true;try{finishMove(i,'auto');}finally{weeklyInternal=false;}
                if(!state.finishedMoves.includes(i)){weeklyPause('这个动作需要重新检查，已完成进度保留。');return;}
              }
            }
          }
        }
      }else{
        const previous=state.day;weeklyLog(`${todayTrain()?'训练日':'恢复日'}完成 · ${campaignNutrition().kcal} kcal / 蛋白质 ${campaignNutrition().protein} g。`);
        weeklyAdvanceDay();if(state.day===previous){weeklyPause('预算暂时不足，请调整剩余计划后继续。');return;}
      }
      save();render(true);
      if(state.day>=run.targetDay){weeklyComplete(run);return;}
      await new Promise(resolve=>setTimeout(resolve,360));
    }
    if(active())weeklyPause('已暂存本周进度，点击继续执行。');
  }catch(error){weeklyPause('本周已暂停，已完成进度保留。');throw error;}
  finally{if(weeklyWorker===worker)weeklyWorker=null;}
}
function weeklyAfterMove(i,mode,result){
  const id=EXERCISES[i].id;if(!state.weekly.learnedIds.includes(id))state.weekly.learnedIds.push(id);
  const run=state.weekly.run;
  if(!run||!['running','learning'].includes(run.status))return false;
  weeklyLog(`${EXERCISES[i].nameZh}：${result.setResults.length} 组，${mode==='manual'?'首次手操完成，以后自动训练':'自动完成'}。`);
  if(currentEventSelection()?.outcome?.hurt)weeklyLog('训练事件触发局部恢复，后续自动避开相关肌群。');
  if(run.status==='learning'){
    run.status='running';run.reason='';closeOverlay();save();render(true);
    const owner=state;setTimeout(()=>{if(state===owner&&state.weekly.run===run&&run.status==='running')weeklyDrive(run);},0);
  }
  save();return true;
}
function weeklyHomeView(){
  const run=state.weekly.run,active=weeklyIsRunning(),completed=run?Math.min(run.targetDay-run.startDay,state.day-run.startDay):0,total=run?run.targetDay-run.startDay:7-state.growth.completedDays%7;
  const inProgress=run?.status==='running',learn=run?.status==='learning';
  const exercise=run?.currentExercise&&EXERCISES.find(e=>e.id===run.currentExercise);
  const scene=exercise&&inProgress?`<section class="weekly-actor-stage"><img src="${ASSETS.gym}" alt="">${SCENES.ambient({kind:'gym',weather:campaignSceneWeather()})}${ACTOR.markup({exerciseId:exercise.id,mode:'preview',label:exercise.nameZh+'自动训练'})}<span>${escapeHTML(exercise.nameZh)} · 自动进行</span></section>`:SCENES.home({day:state.day,done:state.done,train:todayTrain(),gym:state.gym,assets:ASSETS,weather:campaignSceneWeather(),chapter:Math.floor(state.growth.completedDays/28)+1});
  return `${scene}<div class="home-content"><section class="chapter-card weekly-dashboard"><div class="card-heading"><h2>${state.campaign.ended?'这一轮故事已收录':inProgress?'这一周，正在发生':learn?'第一次，亲手试一试':run?.status==='paused'?'本周已暂停':'安排一周，看看变化'}</h2><span class="tag">${active?`${completed} / ${total} 天`:'按周养成'}</span></div><p>${state.campaign.ended?'图鉴会保留，开始新的角色继续探索。':active?escapeHTML(run.reason||'饮食、训练和恢复按计划进行，普通事件自动处理。'):'训练和饮食一次设置。每个动作仅首次手操，之后自动完成；周末集中看身体变化。'}</p><div class="cycle-progress"><i style="width:${active?completed/Math.max(1,total)*100:run?.status==='complete'?100:0}%"></i></div>${state.campaign.ended?'<button class="primary" data-action="new-campaign">开始新的养成</button>':inProgress?'<button class="secondary full" data-action="weekly-pause">暂停执行</button>':`<button class="primary" data-action="weekly-start">${run?.status==='paused'?'继续本周':run?.status==='complete'?'按当前安排开始下一周':'开始执行本周'}</button>`}<button class="text-button full" data-action="weekly-edit">${active?'暂停并调整剩余安排':'配置训练与饮食计划'}</button>${state.growth.completedDays===0&&!state.trainingRecords.length&&!active?'<button class="text-button full" data-action="new-campaign">选择初始体型</button>':''}${state.weekly.lastReport?'<button class="text-button full" data-action="weekly-report">查看上一周身体变化</button>':''}</section><section class="paper-card weekly-current"><div class="card-heading"><h3>第 ${state.day} 天 · 周${DAYS[dayIndex()]}</h3><span class="tag">${todayTrain()?'训练日':'恢复日'}</span></div><p class="cycle-note">${todayTrain()?todayIndices().map(i=>EXERCISES[i].shortName).join(' · '):'按计划恢复，不追加力量训练'}<br>疲劳 ${state.fatigue} / 100 · 习惯 ${state.habit} / 100</p><p class="cycle-note">${MEALS[state.meal].short} · ${campaignNutrition().kcal} kcal · ${SLEEP_OPTIONS[state.campaign.sleep].label}</p>${run?.logs?.length?`<div class="weekly-live-log" aria-live="polite">${run.logs.slice(-3).map(row=>`<p>第 ${row.day} 天 · ${escapeHTML(row.text)}</p>`).join('')}</div>`:''}</section><button class="secondary full" data-action="pr" ${inProgress||learn?'disabled':''}>挑战 PR · 自选重量，亲手突破</button><p class="hint">不适或时间不足时自动调整为恢复，补剂缺货时跳过；具体情况写入周报。自动计划不会选择危险终局。</p>${muscleEntry()}</div>`;
}
function weeklyDietView(){
  const summary=window.FitnessWeeklyPlan.summarize(state.weekly.dietPlan,weeklyPlanCatalog());
  return `<section class="paper-card"><div class="card-heading"><h3>七天饮食与作息</h3><span class="tag">预计 ¥${summary.foodCost} / 周</span></div><p class="hint">执行时按每天计划吃饭。补剂只从背包取用，不足会记入周报。</p>${state.weekly.dietPlan.map((p,day)=>{const n=summary.days[day];return `<button class="weekly-diet-row" data-weekly-edit-day="${day}"><strong>周${DAYS[day]} · ${MEALS[p.meal].short}</strong><span>${PORTIONS[p.portion].label} · ${SLEEP_OPTIONS[p.sleep].label}</span><small>${n.kcal} kcal · 蛋白质 ${n.protein} g · ¥${n.foodCost}</small></button>`;}).join('')}<button class="primary" data-action="weekly-edit">调整本周饮食与训练</button></section>`;
}
function weeklyReportSheet(){
  const r=state.weekly.lastReport;if(!r){campaignReportSheet();return;}
  const signed=(value,digits=1)=>(value>0?'+':'')+value.toFixed(digits),body=r.after,rows=state.growth.days.filter(day=>day.day>=r.startDay&&day.day<=r.endDay);
  openSheet('一周结束，看看发生了什么',`<section class="weekly-report"><span class="tag gold-tag">第 ${r.startDay}–${r.endDay} 天 · 本周已完成</span><p class="report-quote">“把日常交给计划，<br>把变化留到周末。”</p><div class="stat-grid">${[['weight','体重','kg',1],['fat','体脂率','%',1],['muscle','骨骼肌量','kg',2]].map(([key,label,unit,digits])=>`<div class="stat-item"><b>${body[key].toFixed(digits)}<small>${unit}</small></b><span>${label}</span><small class="cycle-stat-note">${signed(body[key]-r.before[key],digits)} ${key==='fat'?'百分点':unit}</small></div>`).join('')}</div><p class="cycle-note">从 ${r.before.weight.toFixed(1)} kg / ${r.before.fat.toFixed(1)}% / ${r.before.muscle.toFixed(2)} kg 到本周结果。变化来自实际执行的训练、摄入与恢复。</p><div class="list-row"><span>有训练记录</span><b>${rows.filter(day=>day.sets>0).length} 天 / ${rows.reduce((sum,day)=>sum+day.sets,0)} 组</b></div><div class="list-row"><span>平均每日摄入</span><b>${rows.length?Math.round(rows.reduce((sum,day)=>sum+day.kcal,0)/rows.length):0} kcal</b></div><h3>下周的调整方向</h3><ul class="cycle-advice">${window.FitnessGrowth.guidance(state.growth).map(line=>`<li>${escapeHTML(line)}</li>`).join('')}</ul><details class="weekly-story-log"><summary>本周训练、饮食与随机插曲 · ${r.logs.length} 条</summary>${r.logs.map(row=>`<p><b>第 ${row.day} 天</b> ${escapeHTML(row.text)}</p>`).join('')}</details><p class="model-caption">身体变化与 PR 能力都是游戏模型，不用于预测现实个体结果。</p><button class="primary" data-action="weekly-edit">调整下一周计划</button><button class="secondary full" data-action="weekly-start">沿用计划，开始下一周</button><button class="text-button full" data-action="report">查看长期成长报告</button></section>`,'growth');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&weeklyExecuting())weeklyPause('离开页面后已暂停，回来可继续本周。');});
window.addEventListener('pagehide',()=>{if(weeklyExecuting()){state.weekly.run.status='paused';save();}});
document.addEventListener('click',event=>{const el=event.target.closest('[data-weekly-edit-day]');if(!el||el.disabled)return;weeklyEditRemaining();selectedDay=Number(el.dataset.weeklyEditDay);render();});
