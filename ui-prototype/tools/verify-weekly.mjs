import assert from 'node:assert/strict';
import {browserFixture,pause} from './browser-fixture.mjs';

const preload=`try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}`;
const b=await browserFixture('weekly',preload);
const {evaluate,check,equal,click,tap,waitFor,scenario,shot,viewport,cdp}=b;
const sessions=[];
async function setSelect(selector,value){await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.disabled)throw Error('Unavailable editor '+${JSON.stringify(selector)});el.value=${JSON.stringify(String(value))};el.dispatchEvent(new Event('change',{bubbles:true}))})()`);}
async function point(){await evaluate(`document.querySelector('#hold-button').scrollIntoView({block:'center',behavior:'instant'})`);return evaluate(`(()=>{const e=document.querySelector('#hold-button'),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))}})()`);}
async function touchHold(milliseconds){const p=await point();assert.ok(p.hit,'Manual training hold reachable');await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y,id:1,force:1}]});await pause(milliseconds);await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
async function finishFirstLesson(){
  const before=await evaluate('({day:state.day,i:training.i,rep:training.rep,id:EXERCISES[training.i].id})');
  sessions.push(before);
  await touchHold(1210);await pause(110);
  if(await evaluate(`!!training&&!training.pr&&!training.resolving&&training.i===${before.i}&&state.day===${before.day}`))await touchHold(1210);
  await waitFor(`!training||training.i!==${before.i}||state.day!==${before.day}`,'first lesson settles and resumes automatically',5000);
}
async function runUntil(completedDays,timeout=65000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    const state=await evaluate('({completed:state.growth.completedDays,training:training?{pr:training.pr,resolving:training.resolving}:null,manual:!!document.querySelector("[data-manual-move]")})');
    if(state.completed>=completedDays)return;
    if(state.training&&!state.training.pr&&!state.training.resolving){await finishFirstLesson();continue;}
    if(state.manual){await click('[data-manual-move]');continue;}
    await pause(60);
  }
  throw Error('Weekly execution stalled: '+await evaluate('JSON.stringify({day:state.day,growth:state.growth.completedDays,weekly:state.weekly,overlay:document.querySelector("#overlay").textContent.slice(0,1500)})'));
}
async function startWeek(){await evaluate('closeOverlay();tab="plan";render()');await click('[data-action="weekly-start"]');}

try{
  await waitFor('!!window.FitnessWeeklyPlan&&!!window.FitnessPR&&typeof weeklyIsRunning==="function"','weekly game runtime');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await scenario('configure all seven days without immediate mutation',async()=>{
    await evaluate('startNewCampaign(0);state.eventState=FitnessEvents.createState("weekly-flow-safe",1);state.inventory=[7,0];save();tab="plan";render()');
    const before=await evaluate('JSON.stringify(state.weekly.dietPlan)');
    for(let day=0;day<7;day++){
      await click(`[data-day="${day}"]`);
      await setSelect('#weekly-meal',day%2);
      await setSelect('#weekly-portion',day%3);
      await setSelect('#weekly-sleep',day===0?'long':'balanced');
      await setSelect('#weekly-supplement-0',1);
    }
    await equal('JSON.stringify(state.weekly.dietPlan)',before,'Seven-day editor changes remain drafts until saving');
    await check(evaluate('weeklyPlanDirty()'),'Diet changes participate in plan dirty state');
    await click('[data-action="save-plan"]');
    await equal('state.weekly.dietPlan.map(row=>row.meal)',[0,1,0,1,0,1,0],'Saved meal choices cover all seven days');
    await equal('state.weekly.dietPlan.map(row=>row.portion)',[0,1,2,0,1,2,0],'Saved portions preserve day-by-day choices');
    await equal('weeklyPlanDirty()',false,'Saving clears weekly diet draft state');
    await evaluate('window.__expectedWeek=FitnessWeeklyPlan.summarize(state.weekly.dietPlan,weeklyPlanCatalog())');
    await shot('week-editor');
  });
  await scenario('first week learns each action once and completes without daily confirmation',async()=>{
    await click('[data-action="weekly-start"]');
    await runUntil(7);
    await equal('state.day',8,'One weekly execution advances exactly seven days');
    assert.equal(sessions.length,3,'Only three distinct initial actions require one lesson each');
    assert.equal(new Set(sessions.map(s=>s.id)).size,3,'No initial action repeats its manual lesson');
    b.checks.push('First week has exactly one manual lesson for each of three actions');
    await equal('state.growth.days.map(row=>row.kcal)',await evaluate('__expectedWeek.days.map(row=>row.kcal)'),'Every day settles its own planned nutrition');
    await equal('state.growth.days.map(row=>row.protein)',await evaluate('__expectedWeek.days.map(row=>row.protein)'),'Planned supplements feed into the real protein ledger');
    await equal('state.inventory[0]',0,'Seven scheduled servings consume exactly seven inventory items');
    await check(evaluate('state.growth.days[0].recoveryQuality===1.1&&state.growth.days.slice(1).every(row=>row.recoveryQuality<=1.1)'),'Daily sleep plan reaches recovery settlement');
    await check(evaluate('!!document.querySelector(".stage-report")||!!document.querySelector(".weekly-report")'),'Week finishes with a visible body-change report');
    await equal('state.weekly.lastReport.after',await evaluate('(()=>{const b=FitnessGrowth.body(state.growth);return{weight:b.weight,fat:b.fat,muscle:b.muscle}})()'),'Weekly report uses actual settled body composition');
    await check(evaluate('(()=>{const r=state.weekly.lastReport,text=document.querySelector(".weekly-report").textContent;return text.includes(r.after.weight.toFixed(1))&&text.includes(r.after.fat.toFixed(1))&&text.includes(r.after.muscle.toFixed(2))&&text.includes("百分点")})()'),'Weekly report visibly shows real weight, body fat, muscle and change units');
    await check(evaluate('!weeklyIsRunning()'),'Weekly report stops execution before another week starts');
    await pause(750);await equal('state.day',8,'Report never auto-starts the next week');
    await shot('first-week-report');
  });
  await scenario('second week is fully automatic and missing supplements are not invented',async()=>{
    const before=sessions.length;
    await startWeek();await runUntil(14);
    assert.equal(sessions.length,before,'Second week needs no manual action');b.checks.push('Already learned exercises run automatically for the whole next week');
    await equal('state.day',15,'Second execution settles another seven days');
    await equal('state.inventory[0]',0,'Missing supplements never create negative inventory');
    await check(evaluate('state.growth.days.slice(7).every((row,index)=>row.protein===MEALS[state.weekly.dietPlan[index].meal].protein+PORTIONS[state.weekly.dietPlan[index].portion].protein)'),'Unavailable supplements are omitted from actual nutrition');
    await check(evaluate('document.querySelector("#overlay").textContent.includes("库存")'),'Skipped supplements are explained in the weekly report');
    await equal('state.campaign.ended',null,'Routine automatic events never choose a terminal story');
  });
  await scenario('new exercise creates only one new lesson',async()=>{
    const before=sessions.length;
    await evaluate(`startNewCampaign(0);state.eventState=FitnessEvents.createState('new-move-safe',1);state.skills=EXERCISES.map(ex=>ex.id==='dumbbell_bicep_curl'?0:20);state.exercisePlan=Array.from({length:7},()=>['bodyweight_squat','dumbbell_bicep_curl']);initializeWeeklyState();resetPlanDraft();save();render()`);
    await startWeek();await runUntil(7);
    const added=sessions.slice(before);assert.equal(added.length,1);assert.equal(added[0].id,'dumbbell_bicep_curl');
    b.checks.push('Adding one unfamiliar action requires one lesson, existing actions stay automatic');
    await check(evaluate('weeklyLearned("dumbbell_bicep_curl")'),'Completed first lesson permanently marks the action learned');
  });
  await scenario('editing the remaining week preserves earlier logs across reload',async()=>{
    await evaluate(`startNewCampaign(0);state.skills=EXERCISES.map(()=>20);initializeWeeklyState();resetPlanDraft();state.eventState=FitnessEvents.createState('editing-safe',1);save();render();weeklyStart();void 0`);
    await waitFor('state.growth.completedDays>=3','three actual days settled before editing');
    await evaluate(`weeklyPause();weeklyLog('QA saved before editing');weeklyEditRemaining()`);
    const before=await evaluate('state.growth.completedDays');
    await click('[data-day="4"]');await setSelect('#weekly-meal',2);await click('[data-action="save-plan"]');
    await check(evaluate('state.weekly.pendingLogs.some(row=>row.text==="QA saved before editing")'),'Editing transfers earlier execution logs into the remaining weekly plan');
    await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&!!state.weekly','edited week restored');
    await equal('state.growth.completedDays',before,'Refreshing an edited week preserves completed days');
    await startWeek();await runUntil(7);
    await equal('state.growth.completedDays',7,'The edited remaining plan stops at the original seven-day boundary');
    await equal('new Set(state.growth.days.map(row=>row.day)).size',7,'Editing and reloading cannot settle a day twice');
    await equal('state.weekly.lastReport.logs.filter(row=>row.text==="QA saved before editing").length',1,'The final report keeps earlier logs exactly once after editing and reload');
    await equal('state.weekly.dietPlan[4].meal',2,'Saved changes to a future meal survive the resumed week');
  });
  await scenario('pause, hidden page and refresh cannot run stale steps',async()=>{
    await evaluate(`startNewCampaign(0);state.skills=EXERCISES.map(()=>20);initializeWeeklyState();resetPlanDraft();state.eventState=FitnessEvents.createState('pause-safe',1);save();render();weeklyStart();weeklyPause('验收暂停')`);
    const paused=await evaluate('JSON.stringify([state.day,state.growth.completedDays,state.money,state.inventory,state.consumed,state.trainingRecords])');
    await pause(600);await equal('JSON.stringify([state.day,state.growth.completedDays,state.money,state.inventory,state.consumed,state.trainingRecords])',paused,'Explicit pause stops pending execution callbacks');
    await cdp('Page.reload');await waitFor('!!state.weekly&&typeof weeklyStart==="function"','paused week restored');
    await check(evaluate('!weeklyExecuting()&&state.weekly.run.status==="paused"'),'Reload never silently starts a saved weekly run');
    const reloaded=await evaluate('JSON.stringify([state.day,state.growth.completedDays,state.money,state.inventory,state.consumed,state.trainingRecords])');
    await pause(450);await equal('JSON.stringify([state.day,state.growth.completedDays,state.money,state.inventory,state.consumed,state.trainingRecords])',reloaded,'Reloaded pause is stable until explicit resume');
    await evaluate(`weeklyStart();Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));`);
    const hidden=await evaluate('JSON.stringify([state.day,state.growth.completedDays,state.money,state.trainingRecords])');
    await pause(450);await equal('JSON.stringify([state.day,state.growth.completedDays,state.money,state.trainingRecords])',hidden,'Hidden page stops weekly simulation');
    await evaluate(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`);
    await pause(250);await check(evaluate('!weeklyExecuting()'),'Returning to the foreground waits for resume');
    await startWeek();await runUntil(7);
    await equal('state.growth.days.length',7,'Resumed week records each day exactly once');
    await equal('new Set(state.growth.days.map(row=>row.day)).size',7,'No duplicate day is created across pause and reload');
  });
  await scenario('immediate pause then resume is not lost in a sleeping worker',async()=>{
    await evaluate(`startNewCampaign(0);state.skills=EXERCISES.map(()=>20);initializeWeeklyState();resetPlanDraft();state.eventState=FitnessEvents.createState('fast-resume',1);save();render();weeklyStart();weeklyPause('立即暂停');weeklyStart();`);
    await runUntil(7);
    await equal('state.day',8,'Rapid pause/resume continues to the same weekly boundary');
    await equal('state.growth.days.length',7,'Rapid restart cannot run duplicate day workers');
    await equal('state.growth.weeks.length',1,'Rapid restart produces one weekly assessment');
  });
  await scenario('cancelling or refreshing a first lesson does not falsely teach it',async()=>{
    await evaluate(`startNewCampaign(0);state.eventState=FitnessEvents.createState('cancel-lesson',1);save();render()`);
    await startWeek();await waitFor('!!training&&!training.pr','first training lesson');
    const id=await evaluate('EXERCISES[training.i].id');
    const p=await point();await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y,id:1,force:1}]});await pause(70);await cdp('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await equal(`weeklyLearned(${JSON.stringify(id)})`,false,'Cancelled hold does not unlock automatic training');
    await equal('state.trainingRecords.length',0,'Cancelled lesson grants no workout record');
    await evaluate('save()');await cdp('Page.reload');await waitFor('!!state.weekly&&typeof weeklyLearned==="function"','unfinished lesson restored');
    await equal(`weeklyLearned(${JSON.stringify(id)})`,false,'Reload cannot convert unfinished practice into learned skill');
    await equal('training',null,'Reload leaves unfinished lesson safely paused');
    await startWeek();await waitFor('!!training&&!training.pr','unfinished lesson resumed');
    await equal('EXERCISES[training.i].id',id,'Resume returns to the same first lesson');
    await evaluate('weeklyPause("结束取消验收");closeOverlay()');
  });
  await scenario('legacy training counts as prior learning without fabricated body history',async()=>{
    await evaluate(`const old=freshState();old.body=1;old.day=8;old.money=777;old.skills=EXERCISES.map((_,i)=>i===0?20:0);old.trainingProgress.machine_chest_press.sessions=1;old.meal=1;delete old.weekly;delete old.campaign;delete old.growth;localStorage.setItem(STORAGE,JSON.stringify(old));`);
    await cdp('Page.reload');await waitFor('!!state.weekly&&typeof weeklyLearned==="function"','legacy weekly migration');
    await equal('state.day',8,'Legacy day remains intact');await equal('state.money',777,'Legacy money remains intact');
    await check(evaluate('weeklyLearned("bodyweight_squat")&&weeklyLearned("machine_chest_press")'),'Prior skills and recorded training sessions migrate as learned actions');
    await equal('weeklyLearned("wide_grip_lat_pulldown")',false,'Never-practiced legacy action still needs its first lesson');
    await equal('state.growth.completedDays',0,'Migration never fabricates body assessments');
    await equal('state.weekly.dietPlan.every(row=>row.meal===1)',true,'Legacy meal preference seeds the whole weekly diet');
  });
  await scenario('selected PR weight and muscle mass drive visible timing difficulty',async()=>{
    await evaluate('startNewCampaign(0);prSheet()');
    await setSelect('#pr-load',25);
    const easy=await evaluate('prDifficulty(25)');
    await setSelect('#pr-load',55);
    const hard=await evaluate('prDifficulty(55)');
    assert.ok(hard.durationMs<easy.durationMs&&hard.end-hard.start<easy.end-easy.start,'Overload speeds up and narrows the target');
    b.checks.push('Selected heavier PR weight reduces both time and accuracy tolerance');
    await check(evaluate('parseFloat(document.querySelector(".pr-window-preview .timing-zone").style.width)<=3.01'),'Overload preview visibly narrows to three percent');
    const beforeMuscle=await evaluate('prDifficulty(35)');
    await evaluate('state.growth.composition.muscleMass+=5;updatePRPreview()');
    const afterMuscle=await evaluate('prDifficulty(35)');
    assert.ok(afterMuscle.capacity>beforeMuscle.capacity&&afterMuscle.durationMs>beforeMuscle.durationMs&&afterMuscle.windowMs>beforeMuscle.windowMs);
    b.checks.push('More skeletal muscle makes the same PR weight slower and easier to hit');
    await setSelect('#pr-load',1000);await check(evaluate('document.querySelector("[data-action=start-pr]").disabled'),'Invalid selected weight cannot start a PR');
    await setSelect('#pr-load',32);await check(evaluate('document.querySelector("[data-action=start-pr]").disabled'),'Off-step weight is rejected');
    await setSelect('#pr-load',25);await shot('pr-selection');
    await tap('[data-action="start-pr"]');
    await check(evaluate('training.pr&&training.prLoad===25&&training.timing.durationMs===prDifficulty(25).durationMs'),'Starting PR captures the chosen weight and timing');
    const timing=await evaluate('training.timing');
    await touchHold(timing.durationMs*timing.center/100);
    await waitFor('state.prAttemptDay===state.day&&!training','real-touch PR settlement');
    await equal('state.prBest',25,'Real touch in the dynamic window succeeds');
    await evaluate('prSheet()');await check(evaluate('document.querySelector("[data-action=start-pr]").disabled'),'A completed PR consumes the daily attempt');
  });
  await scenario('overload judgement uses exact release time and has no hidden guaranteed failure',async()=>{
    await evaluate('startNewCampaign(0);prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await check(evaluate('training.timing.durationMs<=650&&training.timing.windowMs<25'),'Far-overloaded PR has a very fast, tiny timing window');
    await equal('parseFloat(document.querySelector(".training .timing-zone").style.width)',3,'Active timing bar matches the narrow preview');
    await evaluate(`beginHold(null,'Space');training.value=68;training.start=performance.now()-training.timing.durationMs*.1;releaseHold(false)`);
    await waitFor('state.prAttemptDay===state.day&&!training','missed PR settlement');
    await equal('state.prBest',null,'Stale painted success value cannot override an early actual release');
    await check(evaluate('state.fatigue>0'),'A failed challenge has a real fatigue cost');
    await evaluate('startNewCampaign(0);prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await evaluate(`beginHold(null,'Space');prLoadChoice=25;training.value=0;training.start=performance.now()-training.timing.durationMs*training.timing.center/100;releaseHold(false)`);
    await waitFor('state.prAttemptDay===state.day&&!training','precise overloaded PR settlement');
    await equal('state.prBest',55,'Accurate overload hit succeeds at the captured weight without hidden capacity rejection');
    const once=await evaluate('JSON.stringify([state.prBest,state.fatigue,state.trainingRecords,state.eventState.daily.spending])');
    await evaluate('finishPR(true,{load:55,day:state.day,timing:prDifficulty(55)})');
    await equal('JSON.stringify([state.prBest,state.fatigue,state.trainingRecords,state.eventState.daily.spending])',once,'Repeated PR callbacks cannot grant or charge twice');
    await evaluate('startNewCampaign(0);state.prBest=50;prSheet()');await setSelect('#pr-load',25);await click('[data-action="start-pr"]');
    await evaluate(`beginHold(null,'Space');training.start=performance.now()-training.timing.durationMs*training.timing.center/100;releaseHold(false)`);
    await waitFor('state.prAttemptDay===state.day&&!training','lighter practice settles');
    await equal('state.prBest',50,'Successful lighter practice never overwrites a higher personal record');
  });
  await scenario('PR result cannot be undone during its visual feedback delay',async()=>{
    await evaluate('startNewCampaign(0);prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await evaluate(`beginHold(null,'Space');releaseHold(true);closeOverlay()`);
    await equal('state.prAttemptDay',0,'Cancelling before a judged release preserves the daily chance');
    await evaluate('prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await evaluate(`beginHold(null,'Space');training.start=performance.now()-training.timing.durationMs*.1;releaseHold(false);closeOverlay();`);
    await equal('state.prAttemptDay',1,'Closing a judged miss immediately cannot recover its daily chance');
    await check(evaluate('state.fatigue>0'),'Closing a judged miss keeps its fatigue cost');
    await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&!!window.FitnessPR','missed PR saved');
    await equal('state.prAttemptDay',1,'Reload during feedback cannot erase the missed PR attempt');
    await evaluate('startNewCampaign(0);prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await evaluate(`beginHold(null,'Space');training.start=performance.now()-training.timing.durationMs*training.timing.center/100;releaseHold(false);closeOverlay();`);
    await equal('state.prBest',55,'Successful PR is persisted before its celebration can be dismissed');
  });
  await scenario('delayed PR input preserves the original release timestamp',async()=>{
    await evaluate('startNewCampaign(0);prSheet()');await setSelect('#pr-load',55);await click('[data-action="start-pr"]');
    await waitFor('performance.now()>1000','positive original pointer timestamp after page reload');
    await evaluate(`(()=>{const inputStart=performance.now()-900;beginHold(1,null,inputStart);training.value=99;releaseHold(false,inputStart+training.timing.durationMs*training.timing.center/100);closeOverlay()})()`);
    await equal('state.prBest',55,'Queued input is judged at its release timestamp instead of delayed event processing time');
  });
  await scenario('ordinary pending life event does not force a daily modal before PR',async()=>{
    await evaluate(`startNewCampaign(0);state.day=8;state.eventState=FitnessEvents.createState('pr-pending-life',8);state.campaign.life=null;state.campaign.lifeOffer={day:8,id:'overtime'};state.campaign.noLifeDay=0;resetPlanDraft();save();render();prSheet()`);
    await setSelect('#pr-load',25);await click('[data-action="start-pr"]');
    await check(evaluate('!!training&&training.pr&&!document.querySelector("[data-life-choice]")'),'PR starts without bringing back the repetitive daily event choice');
    await evaluate('closeOverlay()');
  });
  await scenario('weekly plan and report fit mobile screens',async()=>{
    for(const width of [320,390,430]){
      await viewport(width);await evaluate('closeOverlay();tab="plan";render()');
      await check(evaluate('document.documentElement.scrollWidth<=innerWidth'),'Weekly editor fits '+width+'px width');
      await check(evaluate('!!document.querySelector("#weekly-meal")&&!!document.querySelector("[data-action=weekly-start]")'),'Meal editor and weekly action remain available at '+width+'px');
    }
    await shot('weekly-editor-430');await viewport(390);
  });
}catch(error){b.failures.push({scenario:'weekly initialization',error:error.stack||String(error)});}
await b.finish({manualLessons:sessions});
