'use strict';
let weeklyWorker=null, weeklyInternal=false;
const seenWeeklyRuns=new WeakSet();
const validWeeklyStatus=['running','learning','paused','event','complete'];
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
    const cinema=run.cinema&&typeof run.cinema==='object'&&!Array.isArray(run.cinema)?run.cinema:{};
    Object.assign(cinema,window.FitnessWeeklyCinema.normalize(cinema,{startDay:run.startDay,targetDay:run.targetDay,currentDay:state.day}));run.cinema=cinema;
    if(!['meal','activity','recovery'].includes(cinema.phase))cinema.phase='meal';
    const event=cinema.pendingEvent;
    if(event&&(!['life','training'].includes(event.kind)||event.day!==state.day||typeof event.token!=='string'||!['scheduled','available','opened'].includes(event.status)||!Number.isFinite(event.atMs)||!Number.isFinite(event.expiresMs)||event.atMs<0||event.expiresMs>300000||event.expiresMs<event.atMs))cinema.pendingEvent=null;
    if(!seenWeeklyRuns.has(run)){seenWeeklyRuns.add(run);if(['running','learning','event'].includes(run.status)){run.status='paused';run.reason='播放进度已保留，继续本周即可。';if(cinema.pendingEvent?.status==='opened')cinema.pendingEvent.status='available';}}
  }
  saved.dayApplied=Number.isSafeInteger(saved.dayApplied)?saved.dayApplied:0;
  saved.pendingLogs=Array.isArray(saved.pendingLogs)?saved.pendingLogs.filter(row=>Number.isSafeInteger(row?.day)&&typeof row?.text==='string').slice(-160).map(row=>({day:row.day,text:row.text.slice(0,250)})):[];
  if(saved.lastReport){const r=saved.lastReport;if(!Number.isSafeInteger(r.startDay)||!Number.isSafeInteger(r.endDay)||!normalizeWeeklyBody(r.before)||!normalizeWeeklyBody(r.after)||!Array.isArray(r.logs))saved.lastReport=null;else r.logs=r.logs.filter(row=>Number.isSafeInteger(row?.day)&&typeof row.text==='string').slice(-160);}
}
function normalizeWeeklyBody(value){return value&&['weight','fat','muscle'].every(key=>typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=0&&value[key]<300)?{weight:value.weight,fat:value.fat,muscle:value.muscle}:null;}
function weeklyLearned(id){return !!state.weekly?.learnedIds?.includes(id);}
function weeklyIsRunning(){return !!state.weekly?.run&&state.weekly.run.status!=='complete';}
function weeklyExecuting(){return !!state.weekly?.run&&['running','learning','event'].includes(state.weekly.run.status);}
function weeklyLog(text){const run=state.weekly?.run,row={day:state.day,text};if(!run||run.status==='complete'){state.weekly.pendingLogs=[...(state.weekly.pendingLogs||[]),row].slice(-160);return;}if(run.logs.at(-1)?.day!==row.day||run.logs.at(-1)?.text!==row.text)run.logs.push(row);run.logs=run.logs.slice(-160);}
function weeklyPause(reason='已暂停，完成的日期与动作都会保留。'){
  const run=state.weekly?.run;if(!run||run.status==='complete')return;
  weeklyStopDriver();
  run.status='paused';run.reason=reason;
  if(run.cinema?.pendingEvent?.status==='opened')run.cinema.pendingEvent.status='available';
  if(!weeklyInternal&&(training&&!training.pr||document.querySelector('[data-weekly-event-sheet]')))closeOverlay();
  save();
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
function weeklyResolveLife(policy='balanced',automatic=true){
  const offer=campaignLifeOffer();if(!offer)return true;
  let choice=offer.choices.find(row=>row.id===policy);if(!choice)return false;
  if(choice.timeCost>eventRemainingMinutes()||state.money+choice.cashDelta<foodReserve()){if(!automatic){toast('准备时间或预算不足，请换一种选择。');return false;}choice=offer.choices.find(row=>row.id==='balanced');}
  if(!eventSpendEntries([['life:'+offer.id,choice.timeCost]]))return false;
  state.fatigue=Math.max(0,Math.min(100,state.fatigue+choice.fatigueDelta));state.money+=choice.cashDelta;
  if(choice.illDays)state.campaign.illUntil=Math.max(state.campaign.illUntil,state.day+choice.illDays-1);
  const row={day:state.day,id:offer.id,title:offer.title,choice:choice.id,recoveryMultiplier:choice.recoveryMultiplier};
  state.campaign.life=row;state.campaign.lifeHistory=[...state.campaign.lifeHistory,row].slice(-56);state.campaign.lifeOffer=null;
  weeklyLog(`${offer.title}：${automatic?'未介入，默认':''}${{cautious:'谨慎',balanced:'均衡',aggressive:'激进'}[choice.id]}处理。${choice.illDays?'身体不适，接下来按恢复安排。':''}`);
  save();return true;
}
function weeklyResolveTrainingEvent(choice='balanced',automatic=true){
  const offer=currentEventOffer();if(!offer||currentEventSelection())return true;
  if(choice==='cautious'&&eventRemainingMinutes()<15){if(!automatic){toast('谨慎准备需要15游戏分钟。');return false;}choice='balanced';}
  const selected=eventApi().chooseEvent(state.eventState,{day:state.day,eventId:offer.eventId,exerciseId:offer.exerciseId,choice,availableMinutes:eventRemainingMinutes()});
  if(!selected.ok)return false;
  state.eventState=selected.state;state.eventSeen=true;
  if(offer.eventId==='compensation')state.muscleEvents=[{kind:'compensation',muscle:'traps',exerciseId:offer.exerciseId}];
  weeklyLog(`${offer.title}：${automatic?'未介入，默认':''}${eventApi().CHOICES[choice].label}。`);save();return true;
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
function weeklyStopDriver(){weeklyWorker=null;}
function weeklyEventSchedule(run,kind,bounds){
  const c=run.cinema,key=kind+'Checked';if(c[key])return;
  c[key]=true;
  const offer=kind==='life'?campaignLifeOffer():currentEventSelection()?null:currentEventOffer();
  if(!offer)return;
  // Leave enough of the activity scene for the actual exercise animation.
  const eventEnd=kind==='training'?bounds.start+Math.min(12000,(bounds.end-bounds.start)/2):bounds.end;
  const timing=window.FitnessWeeklyCinema.eventTiming(run.id,state.day,kind,bounds.start,eventEnd);
  c.pendingEvent={token:run.id+':'+state.day+':'+kind,day:state.day,kind,title:offer.title,atMs:timing.at,expiresMs:timing.expires,status:'scheduled'};
  save();
}
function weeklyEventBoundary(run){
  const c=run.cinema,e=c.pendingEvent;if(!e)return null;
  if(c.elapsedMs<e.atMs)return e.atMs;
  if(e.status==='scheduled'){e.status='available';save();}
  if(c.elapsedMs<e.expiresMs)return e.expiresMs;
  const ok=e.kind==='life'?weeklyResolveLife():weeklyResolveTrainingEvent();
  if(!ok){weeklyPause('这项安排暂时无法执行，请调整剩余计划。');return null;}
  c.pendingEvent=null;save();return null;
}
function weeklyEventOpen(){
  const run=state.weekly.run,e=run?.cinema?.pendingEvent;
  if(!run||run.status!=='running'||!e||e.status!=='available'||run.cinema.elapsedMs>=e.expiresMs)return;
  weeklyStopDriver();run.status='event';e.status='opened';run.reason='正在处理一件小事，播放计时已暂停。';save();render(true);
  weeklyEventSheet(run,e);
}
function weeklyEventSheet(run,e){
  const offer=e.kind==='life'?campaignLifeOffer():currentEventOffer();
  if(!offer){weeklyChooseEvent('balanced',e.token);return;}
  const names={cautious:'谨慎',balanced:'均衡 · 推荐',aggressive:'激进 · 不推荐'};
  const choices=e.kind==='life'?offer.choices.map(choice=>({id:choice.id,title:choice.title,description:choice.description,
    detail:`${choice.timeCost?'准备 '+choice.timeCost+' 游戏分钟':'无额外准备时间'}${choice.fatigueDelta?' · 疲劳 '+(choice.fatigueDelta>0?'+':'')+choice.fatigueDelta:''}${choice.cashDelta?' · 资金 '+(choice.cashDelta>0?'+':'')+'¥'+choice.cashDelta:''}`,
    disabled:choice.timeCost>eventRemainingMinutes()||state.money+choice.cashDelta<foodReserve()})):[
    {id:'cautious',title:offer.cautious,description:'先花准备时间，把风险降下来。',detail:'准备 +15 游戏分钟 · 本次受伤概率 1%',disabled:eventRemainingMinutes()<15},
    {id:'balanced',title:offer.balanced,description:'沿用原安排，收益与消耗保持基准。',detail:'无额外准备时间 · 本次受伤概率 2%'},
    {id:'aggressive',title:offer.aggressive,description:'每组多尝试2次；实际追加、成功且未伤时，本次成长积累最多 +5%。',detail:'额外5游戏分钟 · 疲劳 +3 · 本次受伤概率 6%'}];
  openSheet(offer.title,`<section data-weekly-event-sheet><span class="tag gold-tag">${e.kind==='life'?'生活插曲':'训练插曲'} · 过场已暂停</span><p class="event-story">${escapeHTML(offer.description)}</p><div class="event-choices">${choices.map(choice=>`<button class="event-choice event-choice-${choice.id}" data-weekly-event-choice="${choice.id}" data-weekly-event-token="${escapeHTML(e.token)}" ${choice.disabled?'disabled':''}><span class="event-choice-tag">${names[choice.id]}</span><strong>${escapeHTML(choice.title)}</strong><span>${escapeHTML(choice.description)}</span><small>${escapeHTML(choice.detail)}</small>${choice.disabled?'<small>当天可用时间或预算不足</small>':''}</button>`).join('')}</div><p class="hint">选择后继续播放。关闭此面板也会按均衡处理。这里的准备分钟属于角色的游戏时间，不增加五分钟过场。</p><button class="secondary full" data-weekly-event-choice="balanced" data-weekly-event-token="${escapeHTML(e.token)}">均衡处理，继续这一周</button></section>`,'event');
}
function weeklyChooseEvent(choice,token){
  const run=state.weekly.run,e=run?.cinema?.pendingEvent;
  if(!run||run.status!=='event'||!e||e.status!=='opened'||e.token!==token||e.day!==state.day||!['cautious','balanced','aggressive'].includes(choice))return false;
  const offer=e.kind==='life'?campaignLifeOffer():currentEventOffer();
  const ok=e.kind==='life'?weeklyResolveLife(choice,false):weeklyResolveTrainingEvent(choice,false);if(!ok)return false;
  run.cinema.pendingEvent=null;run.status='running';run.reason='';closeOverlay();save();render(true);
  const danger=e.kind==='life'&&(offer?.id==='maintenance'&&choice==='aggressive'?'accident':state.fatigue>=80&&state.campaign.sleep==='short'?'sudden':null);
  if(danger){weeklyPause('危险剧情已暂停播放，请先决定是否停止挑战。');campaignDangerSheet(danger);return true;}
  weeklyDrive(run);return true;
}
function weeklyDismissEvent(){
  const run=state.weekly?.run,e=run?.cinema?.pendingEvent;
  if(run?.status!=='event'||e?.status!=='opened')return false;
  return weeklyChooseEvent('balanced',e.token);
}
async function weeklyStart(){
  if(state.campaign.ended){campaignEndingsSheet();return;}
  if(state.campaign.danger){campaignDangerSheet(state.campaign.danger);return;}
  initializeWeeklyState();
  if(training){if(!training.pr&&state.weekly.run?.status==='learning')return;toast('先结束当前手操，再执行周计划。');return;}
  if(state.weekly.run?.status==='event'){weeklyEventSheet(state.weekly.run,state.weekly.run.cinema.pendingEvent);return;}
  if(weeklyWorker?.run===state.weekly.run)return;
  let run=state.weekly.run;
  if(!run||run.status==='complete'){
    if(planIsDirty()){await action('save-plan');if(planIsDirty())return;}
    const remaining=7-state.growth.completedDays%7;
    run={id:state.day+':'+Date.now(),startDay:state.day,targetDay:state.day+remaining,status:'running',initialBody:window.FitnessGrowth.body(state.growth),dietPlan:window.FitnessWeeklyPlan.normalize(state.weekly).dietPlan,policy:'balanced',logs:[...(state.weekly.pendingLogs||[])],currentExercise:null,cinema:{version:1,durationMs:300000,elapsedMs:0,phase:'meal',pendingEvent:null}};state.weekly.pendingLogs=[];
    state.weekly.run=run;seenWeeklyRuns.add(run);
  }
  run.status='running';run.reason='';closeOverlay();tab='home';save();render();
  return weeklyDrive(run);
}
function weeklyActivityUnavailable(){return state.campaign.illUntil>=state.day||state.day>state.campaign.paidThrough||!eventMealAffordable();}
function weeklyNextBoundary(run){
  const c=run.cinema,clock=window.FitnessWeeklyCinema;
  if(state.campaign.ended||state.campaign.danger){weeklyPause('故事已暂停本周播放。');return null;}
  if(state.day>=run.targetDay){if(c.elapsedMs>=clock.DURATION_MS)weeklyComplete(run);return clock.DURATION_MS;}
  const bounds=clock.dayBounds(run,state.day);
  if(c.stageDay!==state.day){
    c.stageDay=state.day;c.phase='meal';c.lifeChecked=false;c.trainingChecked=false;c.activity=null;c.pendingEvent=null;run.currentExercise=null;
    weeklyApplyToday();save();
  }
  if(c.phase==='meal'){
    weeklyEventSchedule(run,'life',bounds.meal);
    const eventAt=weeklyEventBoundary(run);if(run.status!=='running')return null;if(eventAt!==null)return eventAt;
    if(c.elapsedMs<bounds.meal.end)return bounds.meal.end;
    c.phase='activity';save();
  }
  if(c.phase==='activity'){
    if(!state.done&&todayTrain()&&!weeklyActivityUnavailable())weeklyEventSchedule(run,'training',bounds.activity);
    const eventAt=weeklyEventBoundary(run);if(run.status!=='running')return null;if(eventAt!==null)return eventAt;
    if(!c.activity){
      const unavailable=weeklyActivityUnavailable();
      if(unavailable)weeklyLog(state.campaign.illUntil>=state.day?'身体不适，今天按恢复安排。':state.day>state.campaign.paidThrough?'会籍待续费，今天按恢复安排。':'预算不足，今天先恢复。');
      c.activity={ids:!state.done&&todayTrain()&&!unavailable?eventTrainingIndices().filter(i=>!state.finishedMoves.includes(i)).map(i=>EXERCISES[i].id):[],cursor:0,startMs:c.elapsedMs};save();
    }
    const a=c.activity;
    while(a.cursor<a.ids.length){
      const id=a.ids[a.cursor],i=EXERCISES.findIndex(row=>row.id===id);
      run.currentExercise=id;
      const end=a.startMs+(bounds.activity.end-a.startMs)*(a.cursor+1)/a.ids.length;
      if(c.elapsedMs<end)return end;
      if(i<0||state.finishedMoves.includes(i)){a.cursor++;continue;}
      if(eventMoveRestricted(id)){weeklyLog(`${EXERCISES[i].nameZh}涉及恢复中的肌群，本次跳过。`);a.cursor++;continue;}
      const p=prescriptionFor(id);
      if(eventCostForMove(i,p)>eventRemainingMinutes()){weeklyLog('剩余时间不足，保留已完成训练，今天收工恢复。');a.cursor=a.ids.length;break;}
      const extraReps=currentEventForMove(id)?.choice==='aggressive'?2:0,result=TRAINING.simulate(id,p,{...workoutContext(id),extraReps});
      if(!result.setResults.length){weeklyLog(`${EXERCISES[i].nameZh}负重超出当前能力，本次跳过；周末可调整参数。`);a.cursor++;continue;}
      pendingTraining={day:state.day,i,prescription:p,extraReps,result};
      if(!weeklyLearned(id)){run.status='learning';run.reason='首次动作：'+EXERCISES[i].nameZh;save();render(true);showTraining(i);return null;}
      weeklyInternal=true;try{finishMove(i,'auto');}finally{weeklyInternal=false;}
      if(!state.finishedMoves.includes(i)){weeklyPause('这个动作需要重新检查，进度已保留。');return null;}
      a.cursor++;
    }
    run.currentExercise=null;
    if(c.elapsedMs<bounds.activity.end)return bounds.activity.end;
    if(!state.done){const complete=todayTrain()&&todayIndices().every(i=>state.finishedMoves.includes(i));weeklyFinishDay(complete);}
    c.phase='recovery';save();
  }
  if(c.elapsedMs<bounds.recovery.end)return bounds.recovery.end;
  const previous=state.day;
  weeklyLog(`${todayTrain()?'训练日':'恢复日'}完成 · ${campaignNutrition().kcal} kcal / 蛋白质 ${campaignNutrition().protein} g。`);
  weeklyAdvanceDay();if(state.day===previous){weeklyPause('预算暂时不足，请调整剩余计划后继续。');return null;}
  if(state.day>=run.targetDay){weeklyComplete(run);return null;}
  return c.elapsedMs;
}
function weeklyTick(run,deltaMs){
  if(state.weekly.run!==run||run.status!=='running'||document.hidden)return;
  const c=run.cinema,clock=window.FitnessWeeklyCinema,target=clock.advance(c.elapsedMs,deltaMs);
  // Each boundary is processed in order: no skipped events, workouts or days,
  // even if a foreground frame is delayed. Teaching/choices stop the clock.
  for(let step=0;step<250&&run.status==='running';step++){
    const next=weeklyNextBoundary(run);if(next===null||run.status!=='running')break;
    if(next>target){c.elapsedMs=target;break;}
    if(next<c.elapsedMs){weeklyPause('播放进度需要重新检查，已保存当前安排。');break;}
    c.elapsedMs=next;
  }
  if(run.status==='running'){weeklyCinematicUpdate(run);syncSceneMusic();}
}
async function weeklyDrive(run){
  if(weeklyWorker?.run===run)return;
  const owner=state,worker={run,last:performance.now(),saved:performance.now()};weeklyWorker=worker;
  const active=()=>weeklyWorker===worker&&state===owner&&state.weekly.run===run&&run.status==='running'&&!document.hidden;
  try{
    while(active()){
      const now=performance.now(),delta=now-worker.last;worker.last=now;weeklyTick(run,delta);
      if(now-worker.saved>=1000){save();worker.saved=now;}
      if(active())await new Promise(resolve=>setTimeout(resolve,100));
    }
  }catch(error){weeklyPause('播放已暂停，已完成的进度保留。');throw error;}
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
  const run=state.weekly.run,active=weeklyIsRunning(),busy=weeklyExecuting();
  const scene=active?weeklyCinematicScene(run):SCENES.home({day:state.day,done:state.done,train:todayTrain(),gym:state.gym,assets:ASSETS,weather:campaignSceneWeather(),chapter:Math.floor(state.growth.completedDays/28)+1});
  const dashboard=active?weeklyCinematicPanel(run):`<section class="chapter-card weekly-dashboard"><div class="card-heading"><h2>${state.campaign.ended?'这一轮故事已收录':'安排一周，慢慢看它发生'}</h2><span class="tag">五分钟过场</span></div><p>${state.campaign.ended?'图鉴会保留，开始新的角色继续探索。':'训练与饮食一次安排。看角色吃饭、训练和休息；出现感叹号时，可以点进去做个选择。'}</p>${state.campaign.ended?'<button class="primary" data-action="new-campaign">开始新的养成</button>':`<button class="primary" data-action="weekly-start">${run?.status==='complete'?'沿用安排，播放下一周':'开始本周 · 五分钟过场'}</button>`}<p class="hint">不点击的事件默认均衡处理。首次动作学习与 PR 保留手操，其他时刻自由观看。</p></section>`;
  return `${scene}<div class="home-content">${dashboard}<button class="text-button full" data-action="weekly-edit">${active?'暂停并调整剩余安排':'配置训练与饮食计划'}</button>${state.growth.completedDays===0&&!state.trainingRecords.length&&!active?'<button class="text-button full" data-action="new-campaign">选择初始体型</button>':''}${state.weekly.lastReport?'<button class="text-button full" data-action="weekly-report">查看上一周身体变化</button>':''}<section class="paper-card weekly-current"><div class="card-heading"><h3>第 ${state.day} 天 · 周${DAYS[dayIndex()]}</h3><span class="tag">${todayTrain()?'训练日':'恢复日'}</span></div><p class="cycle-note">${todayTrain()?todayIndices().map(i=>EXERCISES[i].shortName).join(' · '):'按计划恢复，不追加力量训练'}<br>疲劳 ${state.fatigue} / 100 · 习惯 ${state.habit} / 100</p><p class="cycle-note">${MEALS[state.meal].short} · ${campaignNutrition().kcal} kcal · ${SLEEP_OPTIONS[state.campaign.sleep].label}</p>${run?.logs?.length?`<div class="weekly-live-log" aria-live="polite">${run.logs.slice(-3).map(row=>`<p>第 ${row.day} 天 · ${escapeHTML(row.text)}</p>`).join('')}</div>`:''}</section><button class="secondary full" data-action="pr" ${busy?'disabled':''}>挑战 PR · 自选重量，亲手突破</button><p class="hint">不适或游戏内时间不足时调整为恢复，补剂缺货时跳过，结果写入周报。未介入的事件不会进入危险终局。</p>${muscleEntry()}</div>`;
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
window.addEventListener('pagehide',()=>{if(weeklyExecuting())weeklyPause('播放进度已保存，回来可以继续。');});
document.addEventListener('click',event=>{const el=event.target.closest('[data-weekly-edit-day]');if(!el||el.disabled)return;weeklyEditRemaining();selectedDay=Number(el.dataset.weeklyEditDay);render();});

document.addEventListener('click',event=>{const el=event.target.closest('[data-weekly-event-choice]');if(el&&!el.disabled)weeklyChooseEvent(el.dataset.weeklyEventChoice,el.dataset.weeklyEventToken);});
