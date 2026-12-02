import assert from 'node:assert/strict';
import {browserFixture,pause} from './browser-fixture.mjs';

// Fast tests feed the real state machine small clock ticks. --realtime performs
// one uninterrupted five-minute run using only its actual browser timer.
const realtime=process.argv.includes('--realtime');
const preload=`try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}`;
const b=await browserFixture(realtime?'cinematic-realtime':'cinematic',preload);
const {evaluate,check,equal,click,tap,waitFor,scenario,shot,viewport,cdp}=b;
const samples=[];
const snapshot=`(()=>{const run=state.weekly?.run,c=run?.cinema;return{status:run?.status,elapsed:c?.elapsedMs,duration:c?.durationMs,phase:c?.phase,day:state.day,completed:state.growth.completedDays,weeks:state.growth.weeks.length,event:c?.pendingEvent?{...c.pendingEvent}:null,training:!!training,report:!!document.querySelector('.weekly-report')}})()`;

async function fresh({learned=true,life='overtime'}={}){
  await evaluate(`startNewCampaign(0);state.eventState=FitnessEvents.createState('cinematic-qa',1);state.skills=EXERCISES.map(()=>${learned?20:0});state.inventory=[7,0];initializeWeeklyState();${life?`state.campaign.startDay=2;state.campaign.life=null;state.campaign.lifeOffer={day:1,id:${JSON.stringify(life)}};state.campaign.noLifeDay=0;`:''}resetPlanDraft();save();tab='home';render()`);
}
async function freezeDriver(){
  if(realtime)throw Error('A real-time run must never stop or replace its timer');
  await evaluate('weeklyStopDriver()');
}
async function startControlled(options={}){
  await fresh(options);await click('[data-action="weekly-start"]');await freezeDriver();
}
async function advance(milliseconds,stop='false'){
  if(realtime)throw Error('A real-time run must never advance a synthetic clock');
  return evaluate(`(async()=>{let fed=0;for(let n=0;n<4000&&fed<${milliseconds};n++){const run=state.weekly.run;if(${stop})break;const step=Math.min(100,${milliseconds}-fed);await weeklyTick(run,step);fed+=step;if(run.status==='complete'||run.status==='learning'||run.status==='event')break;}return ${snapshot}})()`);
}
async function reachEvent(kind='life'){
  await advance(150000,`run.cinema.pendingEvent?.status==='available'&&run.cinema.pendingEvent.kind===${JSON.stringify(kind)}`);
  const current=await evaluate(snapshot);
  assert.equal(current.event?.kind,kind,'Expected an available '+kind+' event');
  assert.equal(current.event.status,'available','Event badge is offered before any effect is applied');
  return current.event;
}
async function choose(choice){
  await tap('[data-weekly-event-badge]');
  await click(`[data-weekly-event-choice="${choice}"]`);
  await freezeDriver();
}
async function touchLessonHold(milliseconds=1210){
  await evaluate('document.querySelector("#hold-button").scrollIntoView({block:"center",behavior:"instant"})');
  const point=await evaluate('(()=>{const button=document.querySelector("#hold-button"),r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:button.contains(document.elementFromPoint(x,y))}})()');
  assert.ok(point.hit,'First lesson hold button is reachable by touch');
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:1,force:1}]});
  await pause(milliseconds);await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
async function settleControlledWeek(){
  for(let n=0;n<5;n++){
    const result=await advance(300000);
    if(result.status==='complete')return result;
    assert.equal(result.training,false,'Automatic fixture must not unexpectedly need another lesson');
    assert.equal(result.status,'running','Automatic fixture must remain runnable');
  }
  throw Error('Controlled week never reached its end: '+JSON.stringify(await evaluate(snapshot)));
}

async function runFastScenarios(){
  await scenario('scene phases advance without rebuilding the sprite on every clock tick',async()=>{
    await startControlled({life:null});
    await evaluate('window.__cinemaFrame=document.querySelector(".weekly-cinema-frame");window.__cinemaSprite=document.querySelector(".weekly-cinema-frame .gym-vignette-sprite")');
    await advance(1000);
    await check(evaluate('!!__cinemaSprite&&__cinemaFrame===document.querySelector(".weekly-cinema-frame")&&__cinemaSprite===document.querySelector(".weekly-cinema-frame .gym-vignette-sprite")'),'Clock ticks retain the existing frame and fixed-scene sprite instead of restarting animation');
    await equal('document.querySelector("#weekly-cinematic-scene").dataset.phase','meal','The week begins with the eating scene');
    await equal('FitnessMusic.status().scene','food','Eating playback selects the food soundtrack');
    await shot('meal-scene');
    const bounds=await evaluate('FitnessWeeklyCinema.dayBounds(state.weekly.run,state.day)');
    await advance(bounds.meal.end-(await evaluate('state.weekly.run.cinema.elapsedMs'))+100);
    await equal('document.querySelector("#weekly-cinematic-scene").dataset.phase','activity','The eating scene advances into training or walking');
    await advance(20000,'!!run.currentExercise');
    await check(evaluate('!!state.weekly.run.currentExercise&&FitnessMusic.status().scene==="training"'),'Actual automatic exercise selects the training soundtrack');
    await advance(bounds.activity.end-(await evaluate('state.weekly.run.cinema.elapsedMs'))+100);
    await equal('document.querySelector("#weekly-cinematic-scene").dataset.phase','recovery','The training phase advances into the recovery scene');
    await equal('FitnessMusic.status().scene','recovery','Recovery playback selects the recovery soundtrack');
    await equal('document.querySelector("[data-weekly-remaining]").textContent',await evaluate('FitnessWeeklyCinema.format(300000-state.weekly.run.cinema.elapsedMs)'),'Visible remaining time is derived from the actual active clock');
    await shot('recovery-scene');
  });
  await scenario('five-minute threshold and real body settlement',async()=>{
    await startControlled();
    await equal('state.weekly.run.cinema.durationMs',300000,'Every week reserves five minutes of active playback');
    await check(evaluate('!!document.querySelector("[data-weekly-remaining]")&&!!document.querySelector("[data-weekly-progress]")'),'Playback exposes a remaining timer and accessible progress');
    await advance(299000);
    await check(evaluate('state.weekly.run.cinema.elapsedMs<300000&&state.weekly.run.status!=="complete"'),'The weekly run cannot finish before five active minutes');
    await equal('state.growth.weeks.length',0,'Body assessment is not settled while the final scene is still playing');
    await check(evaluate('!document.querySelector(".weekly-report")'),'The weekly report is not shown early');
    await settleControlledWeek();
    await equal('state.weekly.run.cinema.elapsedMs',300000,'Playback ends exactly at the five-minute threshold');
    await equal('state.day',8,'Exactly seven game days advance during the cinematic week');
    await equal('state.growth.completedDays',7,'Exactly seven actual days feed the body assessment');
    await equal('state.growth.weeks.length',1,'One cinematic week creates one body assessment');
    await check(evaluate('!!document.querySelector(".weekly-report")'),'Completing playback shows the real weekly body report');
    const settled=await evaluate('JSON.stringify([state.day,state.money,state.growth,state.trainingHistory])');
    await advance(300000);
    await equal('JSON.stringify([state.day,state.money,state.growth,state.trainingHistory])',settled,'Completed playback never silently starts another week or settles twice');
    await shot('weekly-complete');
  });
  await scenario('ignored event defaults to balanced regardless of the old weekly policy',async()=>{
    await fresh();await evaluate('state.weekly.eventPolicy="aggressive";resetPlanDraft();save();render()');
    await click('[data-action="weekly-start"]');await freezeDriver();
    const event=await reachEvent('life'),before=await evaluate('({money:state.money,fatigue:state.fatigue})');
    await check(evaluate('!state.campaign.life'),'Displaying an exclamation mark does not pre-apply a choice');
    await advance(Math.max(100,event.expiresMs-(await evaluate('state.weekly.run.cinema.elapsedMs'))+100));
    await equal('state.campaign.life?.choice','balanced','An ignored event uses balanced, even if an older save selected aggressive');
    await equal('({money:state.money,fatigue:state.fatigue})',before,'Ignored overtime grants no aggressive income or fatigue');
    await check(evaluate('state.weekly.run.logs.some(row=>row.text.includes("均衡"))'),'The default choice is explained in the weekly story log');
  });
  await scenario('life event choices apply their distinct real effects once',async()=>{
    for(const choice of ['cautious','balanced','aggressive']){
      await startControlled();const event=await reachEvent('life');
      await evaluate('state.fatigue=20');
      const before=await evaluate('({money:state.money,fatigue:state.fatigue,minutes:eventRemainingMinutes()})');
      await choose(choice);
      const after=await evaluate('({money:state.money,fatigue:state.fatigue,minutes:eventRemainingMinutes()})');
      const expected={cautious:{money:before.money,fatigue:16,minutes:before.minutes-15},balanced:before,aggressive:{money:before.money+35,fatigue:28,minutes:before.minutes}}[choice];
      assert.deepEqual(after,expected,choice+' applies the established overtime effects');b.checks.push(choice+' life choice applies the existing resource and recovery rules');
      await equal('state.campaign.life?.choice',choice,'Chosen '+choice+' result is recorded');
      const once=await evaluate('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])');
      await evaluate(`weeklyChooseEvent(${JSON.stringify(choice)},${JSON.stringify(event.token)})`);
      await equal('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])',once,'Stale '+choice+' clicks cannot apply twice');
    }
  });
  await scenario('event inspection pauses playback and closing uses balanced',async()=>{
    await startControlled();await reachEvent('life');await tap('[data-weekly-event-badge]');
    const before=await evaluate('state.weekly.run.cinema.elapsedMs');
    await equal('state.weekly.run.status','event','Opening the exclamation mark enters a paused choice state');
    await equal('FitnessMusic.status().scene','event','Opening the exclamation mark selects the event soundtrack');
    await advance(30000);
    await equal('state.weekly.run.cinema.elapsedMs',before,'Reading the choice panel adds no active playback time');
    await evaluate('closeOverlay()');await freezeDriver();
    await equal('state.campaign.life?.choice','balanced','Closing the choice panel uses balanced instead of leaving a hidden blockage');
    await equal('state.weekly.run.status','running','Closing the choice panel resumes the same week');
  });
  await scenario('training choices preserve preparation, risk and extra-effort rules',async()=>{
    for(const choice of ['cautious','balanced','aggressive']){
      await startControlled();await reachEvent('training');
      await choose(choice);
      await equal('state.eventState.daily.selected?.choice',choice,'Training event records '+choice+' instead of a preset policy');
      await equal('Object.entries(state.eventState.daily.spending).filter(([key])=>key.startsWith("event-prep:")).reduce((sum,[,value])=>sum+value,0)',choice==='cautious'?15:0,'Only cautious training spends preparation time');
      await advance(45000,'state.eventState.daily.selected?.status==="resolved"');
      await equal('state.eventState.daily.selected?.outcome?.risk',{cautious:.01,balanced:.02,aggressive:.06}[choice],choice+' keeps the established injury-risk tier');
      await equal('state.eventState.daily.selected?.outcome?.extraFatigue',choice==='aggressive'?3:0,'Only aggressive training adds its extra fatigue cost');
      await equal('state.eventState.daily.selected?.outcome?.extraTrainingMinutes',choice==='aggressive'?5:0,'Only aggressive training spends extra training time');
      await check(evaluate('state.eventState.daily.selected?.status==="resolved"'),'Selected training event resolves through the actual performed exercise');
    }
  });
  await scenario('explicit pause and hidden page freeze elapsed time and expiry',async()=>{
    await startControlled();const event=await reachEvent('life');
    await evaluate('weeklyPause("验收暂停")');
    await equal('FitnessMusic.status().scene','gym','Pausing an unfinished training day restores the gym soundtrack');
    const before=await evaluate('state.weekly.run.cinema.elapsedMs');await advance(30000);
    await equal('state.weekly.run.cinema.elapsedMs',before,'Explicit pause does not count toward the five minutes');
    await equal('state.weekly.run.cinema.pendingEvent.token',event.token,'Pause retains the same pending event');
    await evaluate(`state.weekly.run.status='running';Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))`);
    await advance(30000);
    await equal('state.weekly.run.cinema.elapsedMs',before,'Background time neither advances the movie nor expires its event');
    await evaluate(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`);
    await equal('state.weekly.run.status','paused','Returning to the foreground waits for an explicit resume');
  });
  await scenario('leaving the visible scene or opening a normal panel pauses playback',async()=>{
    await startControlled();const event=await reachEvent('life');
    await tap('[data-tab="plan"]');
    await equal('state.weekly.run.status','paused','Leaving the cinematic tab pauses active playback');
    const before=await evaluate('state.weekly.run.cinema.elapsedMs');await advance(30000);
    await equal('state.weekly.run.cinema.elapsedMs',before,'Time spent editing another tab does not expire unseen events');
    await tap('[data-tab="home"]');
    await equal('state.weekly.run.status','paused','Returning to the cinematic tab waits for an explicit continue');
    await equal('state.weekly.run.cinema.pendingEvent.token',event.token,'Navigation preserves the same pending event');
    for(const panel of ['budget','settings']){
      await tap('[data-weekly-cinema-control]');await freezeDriver();await tap(`[data-action="${panel}"]`);
      await equal('state.weekly.run.status','paused','Opening '+panel+' pauses the cinematic clock');
      const clock=await evaluate('state.weekly.run.cinema.elapsedMs');await advance(30000);
      await equal('state.weekly.run.cinema.elapsedMs',clock,'Reading '+panel+' does not advance an invisible cinematic');
      await click('[data-action="close"]');
      await equal('state.weekly.run.status','paused','Closing '+panel+' does not silently resume playback');
    }
  });
  await scenario('refresh preserves event identity and cannot grant effects twice',async()=>{
    await startControlled();const event=await reachEvent('life'),before=await evaluate('state.weekly.run.cinema.elapsedMs');
    await tap('[data-weekly-event-badge]');
    await evaluate('save()');await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&!!state.weekly?.run?.cinema','cinematic save restored');
    await equal('state.weekly.run.status','paused','Refreshing never silently restarts playback');
    await equal('state.weekly.run.cinema.elapsedMs',before,'Refreshing preserves accumulated active playback time');
    await equal('state.weekly.run.cinema.pendingEvent.token',event.token,'Refreshing cannot reroll the pending random event');
    await equal('state.weekly.run.cinema.pendingEvent.status','available','Refreshing an open choice restores its clickable badge without choosing silently');
    await click('[data-action="weekly-start"]');await freezeDriver();await choose('aggressive');
    const once=await evaluate('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])');
    await evaluate('save()');await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&!!state.weekly?.run?.cinema','chosen event save restored');
    await evaluate(`weeklyChooseEvent('aggressive',${JSON.stringify(event.token)})`);
    await equal('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])',once,'A stale event cannot reapply its reward after refresh');
  });
  await scenario('first exercise lesson pauses the cinematic clock',async()=>{
    await startControlled({learned:false});await advance(100000,'!!training');
    await check(evaluate('!!training&&!training.pr&&state.weekly.run.status==="learning"'),'Unfamiliar exercise still opens its first manual lesson');
    const before=await evaluate('state.weekly.run.cinema.elapsedMs');await advance(30000);
    await equal('state.weekly.run.cinema.elapsedMs',before,'First-lesson reading and manual practice do not consume cinematic time');
    const id=await evaluate('EXERCISES[training.i].id');
    await click('[data-action="leave-training"]');
    await check(evaluate('state.weekly.run.status==="paused"&&!training'),'Cancelling the first lesson returns to a paused cinematic week');
    await check(evaluate('(()=>{const button=document.querySelector("[data-weekly-cinema-control]");return button&&!button.disabled&&button.dataset.action==="weekly-start"})()'),'Cancelling a first lesson leaves an enabled continue button');
    await tap('[data-weekly-cinema-control]');await waitFor('!!training','cancelled first lesson can resume');
    await equal('EXERCISES[training.i].id',id,'Continuing returns to the same unfinished first lesson');
    await equal(`weeklyLearned(${JSON.stringify(id)})`,false,'Cancelling a lesson does not mark it learned');
    await click('[data-action="leave-training"]');
  });
  await scenario('completing first-lesson touch controls resumes the original activity once',async()=>{
    await startControlled({learned:false});await advance(100000,'!!training');
    const lesson=await evaluate('({id:EXERCISES[training.i].id,index:training.i,elapsed:state.weekly.run.cinema.elapsedMs})');
    await evaluate(`state.skills=EXERCISES.map(ex=>ex.id===${JSON.stringify(lesson.id)}?0:20);initializeWeeklyState()`);
    await touchLessonHold();await pause(110);
    await equal('training.rep',1,'The first real touch completes one teaching rhythm');
    await equal('state.weekly.run.cinema.elapsedMs',lesson.elapsed,'Real manual practice leaves the cinematic clock frozen');
    await touchLessonHold();await waitFor('!training&&state.weekly.run.status==="running"','successful first lesson resumes cinematic playback');
    await freezeDriver();
    await check(evaluate(`state.weekly.run.cinema.elapsedMs>=${lesson.elapsed}&&state.weekly.run.cinema.elapsedMs-${lesson.elapsed}<400`),'Finishing the lesson resumes from its original active-time position');
    await equal(`state.trainingRecords.filter(row=>row.type==='workout'&&row.exerciseId===${JSON.stringify(lesson.id)}).length`,1,'The completed first lesson creates exactly one workout record');
    await equal(`state.finishedMoves.filter(index=>index===${lesson.index}).length`,1,'The activity cursor cannot duplicate the just-completed lesson');
    await check(evaluate(`weeklyLearned(${JSON.stringify(lesson.id)})`),'Successful manual teaching unlocks this exercise for future automation');
    await settleControlledWeek();
    await equal('state.growth.completedDays',7,'The remaining learned activities finish the same cinematic week');
    await equal('state.growth.weeks.length',1,'Resuming after teaching still creates exactly one weekly assessment');
  });
  await scenario('cinematic HUD and exclamation mark remain touchable on phones',async()=>{
    for(const width of [320,390,430]){
      await viewport(width);await startControlled();await reachEvent('life');
      await check(evaluate('document.documentElement.scrollWidth<=innerWidth'),'Cinematic scene fits '+width+'px without horizontal scrolling');
      await check(evaluate('(()=>{const r=document.querySelector("[data-weekly-event-badge]").getBoundingClientRect();return r.width>=44&&r.height>=44})()'),'Exclamation mark has a usable touch target at '+width+'px');
      await tap('[data-weekly-event-badge]');
      await check(evaluate('document.querySelectorAll(".event-choices [data-weekly-event-choice]").length===3'),'Touch opens all three choices at '+width+'px');
      await pause(220);await shot('choices-'+width);await click('[data-weekly-event-choice="balanced"]');await freezeDriver();
    }
    await viewport(390);
  });
}

async function runRealTimeScenario(){
  await scenario('one uninterrupted real five-minute cinematic week',async()=>{
    await fresh({life:null});const startedAt=Date.now();await tap('[data-action="weekly-start"]');
    const seenEvents=new Set();let nextProgress=30000,finished=null;
    while(Date.now()-startedAt<360000){
      const current=await evaluate(snapshot),wallMs=Date.now()-startedAt;
      samples.push({wallMs,...current});if(current.event?.status==='available')seenEvents.add(current.event.token);
      assert.equal(current.training,false,'A learned-action week never asks for manual training');
      if(wallMs<299000){assert.notEqual(current.status,'complete','Five-minute playback must not complete early');assert.equal(current.weeks,0,'Body settlement must not happen early');}
      if(current.status==='complete'){finished=current;break;}
      if(wallMs>=nextProgress){console.log(JSON.stringify({realtimeProgress:{seconds:Math.round(wallMs/1000),activeMs:current.elapsed,day:current.day,phase:current.phase,eventsSeen:seenEvents.size}}));nextProgress+=30000;}
      await pause(2500);
    }
    assert.ok(finished,'Real browser timer completes within six wall-clock minutes');
    const wallMs=Date.now()-startedAt;
    assert.ok(wallMs>=299000,'Real playback lasts approximately five actual minutes');b.checks.push('A real uninterrupted run takes at least five minutes of wall-clock playback');
    await equal('state.weekly.run.cinema.elapsedMs',300000,'Real timer accumulates exactly 300000 active milliseconds');
    await equal('state.day',8,'Real unattended run advances exactly seven days');
    await equal('state.growth.completedDays',7,'Real unattended run settles each day exactly once');
    await equal('state.growth.weeks.length',1,'Real unattended run produces one body assessment');
    await check(seenEvents.size>0,'At least one clickable random event appears during real playback');
    await check(evaluate('state.campaign.lifeHistory.every(row=>row.choice==="balanced")&&state.eventState.history.every(row=>row.choice==="balanced")'),'Ignoring every real-time event consistently applies balanced choices');
    await check(evaluate('!!document.querySelector(".weekly-report")'),'Real-time playback ends at the weekly report');
    await shot('real-five-minute-report');
  });
}

try{
  await waitFor('!!window.FitnessWeeklyCinema&&typeof weeklyTick==="function"','cinematic runtime ready');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  if(realtime)await runRealTimeScenario();else await runFastScenarios();
}catch(error){b.failures.push({scenario:'cinematic initialization',error:error.stack||String(error)});}
await b.finish({mode:realtime?'real browser timer':'controlled state-machine ticks',samples});
