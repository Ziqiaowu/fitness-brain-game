import assert from 'node:assert/strict';
import {browserFixture,pause} from './browser-fixture.mjs';

const preload=`try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}`;
const b=await browserFixture('cycle',preload),summaries=[];
const {evaluate,check,equal,click,tap,waitFor,scenario,shot,viewport,cdp}=b;
// Bulk journeys use the actual game completion / settlement functions. The
// QTE itself is independently exercised through real touch by verify-qte.mjs.
const playDay=`(()=>{
  const previous=state.day;
  closeOverlay();
  if(campaignLifeOffer()){
    campaignLifeSheet();const choice=document.querySelector('[data-life-choice="balanced"]');
    if(!choice)throw Error('Missing balanced life-event choice');choice.click();closeOverlay();
  }
  if(todayTrain()&&campaignTrainingGate()){
    const offer=currentEventOffer();if(offer&&!currentEventSelection())chooseEventOption('balanced');
    for(const i of todayIndices()){
      if(!canCompleteMove(i)||eventMoveRestricted(EXERCISES[i].id))continue;
      prepareMove(i);
      if(pendingTraining?.i!==i)throw Error('Cannot prepare '+EXERCISES[i].id+' on day '+state.day);
      const p=pendingTraining.prescription,r=TRAINING.simulate(EXERCISES[i].id,p,workoutContext(EXERCISES[i].id));
      if(!r.setResults.length)campaignSuggestSession();
      finishMove(i,state.skills[i]>=40?'auto':'manual');
    }
    completeTraining();
  }
  if(!state.done)finishDay(false);
  if(state.money<0||eventRemainingMinutes()<0)throw Error('Negative resource before checkout day '+state.day);
  advanceDay();
  if(state.day!==previous+1)throw Error('Checkout stuck on day '+previous+': '+document.querySelector('#overlay').textContent);
  const body=FitnessGrowth.body(state.growth);
  return {day:state.day,completed:state.growth.completedDays,body,money:state.money,fatigue:state.fatigue,habit:state.habit,weeks:state.growth.weeks.length,records:state.growth.days.at(-1),reportVisible:!!document.querySelector('.stage-report')};
})()`;
try{
  await waitFor('!!window.FitnessGrowth&&typeof startNewCampaign==="function"','four-week game');
  await scenario('new player and body selection',async()=>{
    await equal('state.day',1,'Fresh browser starts at day one');
    await equal('state.growth.completedDays',0,'Fresh journey has no fabricated past growth');
    await check(evaluate('!!document.querySelector(".chapter-card")'),'Home explains chapter progression');
    await click('[data-action="new-campaign"]');await tap('[data-new-body="1"]');
    await equal('state.body',0,'Selecting a new body first shows a confirmation');
    await tap('[data-start-body="1"]');await equal('state.body',1,'Confirmed new journey uses selected body');
    await equal('FitnessGrowth.body(state.growth).weight',55,'Skinny journey starts with its own real-unit template');
  });
  for(const bodyIndex of [0,1,2])await scenario('complete four weeks for body '+bodyIndex,async()=>{
    await evaluate(`startNewCampaign(${bodyIndex});state.eventState=FitnessEvents.createState('cycle-qa-${bodyIndex}',1);save();render()`);
    const initial=await evaluate('FitnessGrowth.body(state.growth)');
    for(let day=1;day<=28;day++){
      const result=await evaluate(playDay);
      assert.equal(result.day,day+1,'Game advances exactly one day');
      assert.equal(result.completed,day,'Growth settles exactly once per day');
      assert.ok(result.money>=0&&result.fatigue>=0&&result.fatigue<=100,'Resources remain bounded');
      assert.ok(Math.abs(result.body.weight-result.body.muscle-result.body.fatMass-result.body.otherLean)<.005,'Composition adds up');
      if(day<7)assert.equal(result.body.muscle,initial.muscle,'Body does not instantly change before weekly assessment');
      if(day%7===0){assert.equal(result.weeks,day/7,'One real report per completed week');assert.ok(result.reportVisible,'Weekly report interrupts daily flow');b.checks.push('Body '+bodyIndex+' reaches real week '+day/7+' assessment');}
    }
    const result=await evaluate('FitnessGrowth.report(state.growth)');
    assert.equal(result.completedDays,28);assert.equal(result.weeks.length,4);assert.ok(result.totals.actualSets>30,'Journey has actual completed training');
    assert.notEqual(result.current.muscle,initial.muscle,'Training, food and recovery affect muscle');
    assert.ok(result.checkpointDue,'Four-week milestone is due');
    await check(evaluate('document.querySelector(".stage-report").textContent.includes("28 天")&&!document.querySelector(".stage-report").textContent.includes("排版示例")'),'Body '+bodyIndex+' sees own twenty-eight-day report');
    await check(evaluate('document.querySelectorAll(".week-history article").length===4'),'Body '+bodyIndex+' report shows four actual weeks');
    await equal('state.day',29,'Four-week checkpoint preserves character for the next chapter');
    const before=await evaluate('JSON.stringify(state.growth)');
    await evaluate('advanceDay()');await equal('JSON.stringify(state.growth)',before,'Repeated checkout cannot apply a second body update');
    summaries.push({bodyIndex,initial,final:result.current,change:result.change,sets:result.totals.actualSets,trainingDays:result.totals.trainingDays,advice:result.advice});
    await shot('body-'+bodyIndex+'-four-weeks');
  });
  await scenario('save reload and transferable backup',async()=>{
    await evaluate('closeOverlay();save()');const snapshot=await evaluate('JSON.stringify({day:state.day,body:state.body,growth:state.growth,money:state.money,skills:state.skills})');
    await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&!!window.FitnessGrowth','persisted journey');
    await equal('JSON.stringify({day:state.day,body:state.body,growth:state.growth,money:state.money,skills:state.skills})',snapshot,'Reload preserves body, reports, resources and skills');
    await evaluate('campaignBackupSheet();window.__backupCode=document.querySelector("#save-code").value');
    const before=await evaluate('JSON.stringify(state)');
    await evaluate(`document.querySelector('#save-code').value='{not json';campaignCheckRestore()`);await equal('JSON.stringify(state)',before,'Malformed backup does not modify active journey');
    await evaluate(`const damaged=JSON.parse(__backupCode);damaged.state.body=99;document.querySelector('#save-code').value=JSON.stringify(damaged);campaignCheckRestore()`);await equal('JSON.stringify(state)',before,'Out-of-range body is rejected before replacing active save');
    await evaluate(`document.querySelector('#save-code').value=__backupCode;campaignCheckRestore()`);
    await check(evaluate('!!document.querySelector("[data-action=confirm-restore]")'),'Valid backup asks final replacement confirmation');
    await tap('[data-action="confirm-restore"]');
    await equal('JSON.stringify({day:state.day,body:state.body,growth:state.growth,money:state.money,skills:state.skills})',snapshot,'Confirmed backup restores full journey');
  });
  await scenario('nutrition and sleep have actual costs',async()=>{
    await evaluate('startNewCampaign(0);state.eventState=FitnessEvents.createState("cost-fixture",1);initializeEventState();render()');
    await tap('[data-tab="food"]');await tap('[data-cycle-portion="2"]');
    await equal('campaignDayPrice()',43,'Extra meal portion costs eight more game currency');
    await equal('campaignNutrition().kcal',2400,'Extra portion changes actual daily energy input');
    await tap('[data-cycle-sleep="long"]');await equal('state.eventState.daily.spending["sleep-prep"]',10,'Early rest pays preparation time');
    await tap('[data-cycle-sleep="long"]');await equal('state.eventState.daily.spending["sleep-prep"]',10,'Repeated sleep selection cannot charge preparation twice');
    await evaluate('finishDay(false);advanceDay()');
    await equal('state.growth.days[0].kcal',2400,'Settled nutrition includes selected portion');
    await equal('state.growth.days[0].recoveryQuality',1.1,'Settled recovery includes selected sleep');
    await equal('state.money',757,'Checkout charges actual meal plus extra portion once');
    await equal('state.eventState.daily.spending["sleep-prep"]',10,'Following day reserves continuing early-rest preparation');
  });
  await scenario('habit automation pauses for decisions',async()=>{
    await evaluate('startNewCampaign(0);state.campaign.legacy=true;state.skills=EXERCISES.map(()=>60);state.habit=70;state.planHits=4;state.eventState=FitnessEvents.createState("auto-cycle",1);save();render()');
    await evaluate('campaignAutoRun()');await equal('state.day',1,'Autopilot waits for pending training event');
    await check(evaluate('!!document.querySelector("[data-event-choice=balanced]")'),'Autopilot exposes player event choice');
    await click('[data-event-choice="balanced"]');await evaluate('campaignAutoRun()');
    await check(evaluate('state.growth.completedDays>0&&state.growth.completedDays<7'),'After a decision autopilot settles real days until next decision');
    await check(evaluate('state.growth.days.some(d=>d.sets>0)'),'Autopilot records actual training dose');
    await equal('campaignAutoBusy',false,'Autopilot releases its busy state after pause');
  });
  await scenario('collection and mobile report layout',async()=>{
    await evaluate(`collectEnding('habit');startNewCampaign(1)`);await check(evaluate('state.endings.includes("habit")'),'New journey retains collected stories');
    await equal('state.growth.completedDays',0,'New journey starts fresh body history');
    for(const width of [320,390,430]){
      await viewport(width);await evaluate('campaignReportSheet()');
      await check(evaluate('document.documentElement.scrollWidth<=innerWidth&&document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth'),'Report fits '+width+'px mobile width');
      await evaluate('closeOverlay();tab="food";render()');
      await check(evaluate('document.documentElement.scrollWidth<=innerWidth'),'Food/recovery controls fit '+width+'px width');
    }
    await shot('food-430');await viewport(390);
  });
  await scenario('pending life events cannot be skipped or rerolled',async()=>{
    await evaluate(`startNewCampaign(0);state.day=2;state.eventState=FitnessEvents.createState('pending-life',2);state.campaign.lifeOffer={day:2,id:'overtime'};state.campaign.noLifeDay=0;resetPlanDraft();save();render()`);
    await evaluate('finishDay(false)');await equal('state.done',false,'Pending life choice blocks completing the day');
    await check(evaluate('!!document.querySelector("[data-life-choice=balanced]")'),'Blocked day completion shows the required choice');
    await evaluate('closeOverlay();action("end-recovery")');
    await check(evaluate('!!document.querySelector("[data-life-choice=balanced]")'),'Recovery action keeps the pending life choice visible');
    await evaluate('state.done=true;advanceDay()');await equal('state.day',2,'Pending life choice also blocks direct day advancement');
    await evaluate('state.done=false;state.fatigue=95;save()');
    await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&state.day===2','saved pending life event');
    await equal('campaignLifeOffer().id','overtime','Saved offer stays fixed after fatigue changes and reload');
    await evaluate('campaignLifeSheet()');await tap('[data-life-choice="balanced"]');
    const after=await evaluate('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])');
    await evaluate('campaignChooseLife("aggressive")');await equal('JSON.stringify([state.money,state.fatigue,state.campaign.lifeHistory,state.eventState.daily.spending])',after,'Repeated life choice cannot collect a different reward');
    await evaluate('finishDay(false);advanceDay()');await equal('state.day',3,'Settled choice allows normal progression');
  });
  await scenario('rain matches visible scene and one commute charge',async()=>{
    await evaluate(`startNewCampaign(0);let seed;for(let n=0;n<100;n++){if(FitnessWorld.conditions('rain-'+n,1).weather==='rainy'){seed='rain-'+n;break}}state.eventState=FitnessEvents.createState(seed,1);render()`);
    await equal('document.querySelector(".scene").dataset.weather','rain','Rainy rules use the visible rainy background');
    await equal('eventCommuteCost()',45,'Rain adds five minutes to community-gym commute');
    await evaluate(`if(currentEventOffer()&&!currentEventSelection())chooseEventOption('balanced');prepareMove(0);finishMove(0,'manual')`);
    await equal('state.eventState.daily.spending.commute',45,'First actual workout charges rainy commute');
    await equal('eventCommuteCost()',0,'Further actions do not charge a second rainy commute');
  });
  await scenario('damaged optional save history normalizes safely',async()=>{
    await evaluate(`campaignBackupSheet();const raw=JSON.parse(document.querySelector('#save-code').value);raw.state.campaign.lifeHistory=[null,{id:'unknown'},42,{day:state.day,id:'overtime',choice:'balanced',recoveryMultiplier:99}];raw.state.campaign.life=null;document.querySelector('#save-code').value=JSON.stringify(raw);campaignCheckRestore()`);
    await tap('[data-action="confirm-restore"]');
    await equal('state.campaign.lifeHistory.length',1,'Malformed optional history rows are dropped');
    await equal('state.campaign.lifeHistory[0].recoveryMultiplier',1,'Saved event effect is recomputed from authored choice');
    await check(evaluate('!!document.querySelector(".chapter-card")'),'Recovered save remains playable');
  });
  await scenario('explicit story ending stops the run and keeps collection',async()=>{
    await evaluate('startNewCampaign(0);campaignDangerSheet("accident")');
    await equal('state.campaign.ended',null,'Opening a dangerous story does not end the character');
    await tap('[data-action="abort-danger"]');await equal('state.campaign.ended',null,'Aborting the story preserves the character');
    await evaluate('startNewCampaign(0);campaignDangerSheet("accident")');
    await tap('[data-danger-confirm="accident"]');await equal('state.campaign.ended','accident','Explicit story confirmation ends this journey');
    const before=await evaluate('JSON.stringify([state.day,state.growth,state.trainingRecords,state.money])');
    await evaluate('closeOverlay();startTraining();finishDay(false);advanceDay()');
    await equal('JSON.stringify([state.day,state.growth,state.trainingRecords,state.money])',before,'Terminal journey cannot continue ordinary training or checkout');
    await evaluate('startNewCampaign(0)');await equal('state.campaign.ended',null,'New journey is playable after terminal story');
    await check(evaluate('state.endings.includes("accident")'),'Terminal story remains in cross-journey collection');
  });
  await scenario('legacy progress migrates without invented body history',async()=>{
    await evaluate(`closeOverlay();const old=freshState();Object.assign(old,{day:8,body:1,money:777,fatigue:23,habit:34});delete old.campaign;delete old.growth;localStorage.setItem(STORAGE,JSON.stringify(old))`);
    await cdp('Page.reload');await waitFor('typeof state!=="undefined"&&state.day===8&&!!state.campaign','legacy save migration');
    await equal('[state.day,state.body,state.money,state.fatigue,state.habit,state.skills[1]]',[8,1,777,23,34,40],'Legacy date, body, funds, fatigue, habit and skill survive upgrade');
    await equal('state.campaign.legacy',true,'Legacy save is explicitly marked as migrated');
    await equal('state.campaign.startDay',8,'Migrated campaign starts recording on the existing day');
    await equal('[state.growth.startDay,state.growth.completedDays,state.growth.days.length,state.growth.weeks.length]',[8,0,0,0],'Upgrade does not invent earlier body records or reports');
    await equal('[FitnessGrowth.body(state.growth).weight,FitnessGrowth.body(state.growth).muscle]',[55,25],'Migrated body baseline uses the original skinny template');
    await evaluate(`state.eventState=FitnessEvents.createState('legacy-cycle-qa',8);save();render()`);
    for(let n=0;n<7;n++)await evaluate(playDay);
    await equal('[state.day,state.growth.completedDays,state.growth.weeks.length]',[15,7,1],'Migrated journey gains one truthful week after seven new checkouts');
    await equal('[state.growth.weeks[0].startDay,state.growth.weeks[0].endDay]',[8,14],'First migrated report covers only the newly played dates');
    await check(evaluate('document.querySelector(".stage-report").textContent.includes("已记录 7 天")'),'Migrated report displays actual newly recorded duration');
  });
}catch(error){b.failures.push({scenario:'harness',error:error.stack||String(error)});}
await b.finish({journeys:summaries,browser:'Desktop Chrome mobile emulation. Bulk journeys use actual app preparation/completion/checkout functions; physical QTE is covered separately by verify-qte.mjs.'});
