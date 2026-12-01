import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A separate temporary Chrome profile keeps these destructive QA resets away
// from the player's real save. No browser install or external service is used.
const project = fileURLToPath(new URL('../', import.meta.url));
const targetUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const offline = new URL(targetUrl).protocol === 'file:';
const preview = path.join(project, 'preview', offline ? 'events-offline' : 'events');
const checks = [], failures = [], errors = [];
const pending = new Map();
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let chrome, ws, nextId = 0;

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression, description, milliseconds = 8000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return;
    await pause(70);
  }
  throw new Error('Timed out: ' + description);
}
async function check(condition, name) {
  assert.ok(await condition, name);
  checks.push(name);
}
async function equal(expression, expected, name) {
  assert.deepEqual(await evaluate(expression), expected, name);
  checks.push(name);
}
async function shot(name) {
  const result = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(preview, name + '.png'), Buffer.from(result.data, 'base64'));
}
async function scenario(name, run) {
  try { await run(); }
  catch (error) {
    failures.push({ scenario: name, error: error.stack || String(error) });
    console.error('FAIL: ' + name + '\n' + error.message);
    await shot('failure-' + failures.length).catch(() => {});
    await evaluate('closeOverlay()').catch(() => {});
  }
}
async function click(selector) {
  await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element: '+${JSON.stringify(selector)});el.click()})()`);
}
async function fill(selector, value) {
  await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing field');el.value=${JSON.stringify(String(value))};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
async function point(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center',behavior:'instant'})`);
  await pause(100);
  return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing touch target');const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
}
async function tap(selector) {
  const p = await point(selector);
  assert.ok(p.visible && p.hit, 'Unreachable touch target: ' + selector + ' ' + JSON.stringify(p));
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(60);
}
async function holdOnce() {
  const p = await point('#hold-button');
  assert.ok(p.visible && p.hit, 'Manual training control is reachable');
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 2, force: 1 }] });
  await pause(1210);
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(80);
  await waitFor('!training?.resolving', 'QTE success feedback finishes');
}
async function viewport(width) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
}
async function reload() {
  const origin = await evaluate('performance.timeOrigin');
  await cdp('Page.reload');
  await waitFor(`performance.timeOrigin!==${origin} && document.readyState==='complete' && typeof state!=='undefined' && !!window.FitnessEvents`, 'new document and saved event state');
}
const current = () => evaluate('JSON.parse(JSON.stringify(state))');
const close = () => click('#overlay [data-action="close"]');

async function fresh(setup = '') {
  await evaluate(`closeOverlay();pendingTraining=null;state=freshState();state.skills=EXERCISES.map(()=>60);state.exercisePlan=Array.from({length:7},()=>['machine_chest_press']);state.prescriptionPlan[0].machine_chest_press={sets:1,reps:8,load:20,rir:2};state.eventState=FitnessEvents.createState('events-qa-default',state.day);${setup};resetPlanDraft();selectedDay=dayIndex();tab='home';save();render();`);
}

// Deliberately chosen known seeds exercise both branches without claiming that
// every ordinary workout or every event necessarily causes an injury.
async function selectFixture(choice, hurt = false, exerciseId = 'machine_chest_press', eventId = 'good_day') {
  return evaluate(`(()=>{const choice=${JSON.stringify(choice)},exerciseId=${JSON.stringify(exerciseId)},eventId=${JSON.stringify(eventId)};let seed;for(let n=0;n<100000;n++){const trial='event-browser-'+n,r=FitnessEvents.roll(trial,state.day,eventId,exerciseId);if(${hurt ? 'r<FitnessEvents.riskFor(choice)' : 'r>=0.06'}){seed=trial;break;}}if(!seed)throw new Error('No deterministic test seed');state.eventState=FitnessEvents.createState(seed,state.day);const selected=FitnessEvents.chooseEvent(state.eventState,{day:state.day,eventId,exerciseId,choice,availableMinutes:FitnessEvents.remainingMinutes(state.eventState,state.meal)});if(!selected.ok)throw new Error(selected.reason);state.eventState=selected.state;save();render();return JSON.parse(JSON.stringify(selected.selection));})()`);
}

async function advanceFinishedDay() {
  await evaluate('closeOverlay();tab="home";render();');
  await click('[data-action="next-day"]');
  await click('[data-action="advance-day"]');
}

async function executeAuto(index = 1) {
  await evaluate('closeOverlay();tab="home";render();');
  await click('[data-action="start-training"]');
  await click(`[data-auto-move="${index}"]`);
}

async function runScenarios() {
  await waitFor('typeof eventTrainingGate==="function" && !!state.eventState && state.version===4 && state.eventState.version===1', 'event integration hooks');

  await scenario('three clear choices, mandatory target gate, cautious prepayment and manual completion', async () => {
    await fresh();
    await evaluate(`(()=>{for(let n=0;n<100000;n++){state.eventState=FitnessEvents.createState('offer-safe-'+n,state.day);const offer=currentEventOffer();if(offer&&FitnessEvents.roll(state.eventState.seed,state.day,offer.eventId,offer.exerciseId)>=.06)break;}save();render();})()`);
    const offer = await evaluate('currentEventOffer()');
    await check(offer?.exerciseId === 'machine_chest_press', 'Daily event targets an exercise that is actually in today’s plan');
    await click('[data-action="start-training"]');
    await equal('[...document.querySelectorAll("[data-event-choice]")].map(el=>el.dataset.eventChoice)', ['cautious','balanced','aggressive'], 'The unresolved target opens exactly three cautious, balanced and aggressive choices');
    await check(await evaluate(`['cautious','balanced','aggressive'].every((choice,index)=>document.querySelector('[data-event-choice="'+choice+'"]').textContent.includes([1,2,6][index]+'%'))`), 'Choice cards show the explicit 1%, 2% and 6% game probabilities');
    await check(await evaluate(`document.querySelector('[data-event-choice="balanced"]').textContent.includes('推荐') && document.querySelector('[data-event-choice="aggressive"]').textContent.includes('不推荐')`), 'Balanced is recommended and aggressive is explicitly not recommended');
    await check(await evaluate('/游戏/.test(document.querySelector("#overlay").textContent) && /现实/.test(document.querySelector("#overlay").textContent)'), 'The choice sheet distinguishes game probabilities from real injury rates');
    const untouched = await evaluate('[state.trainingRecords,state.trainingProgress,state.fatigue,state.money]');
    await close();
    await evaluate('finishMove(1,"auto");');
    await equal('[state.trainingRecords,state.trainingProgress,state.fatigue,state.money]', untouched, 'Closing the event cannot bypass its unresolved choice through finishMove');
    await check(await evaluate('document.querySelectorAll("[data-event-choice]").length===3 && state.eventState.daily.selected===null'), 'A bypass attempt returns to the unresolved choice instead of silently choosing balanced');
    await close(); await evaluate('prepareMove(1);');
    await check(await evaluate('document.querySelectorAll("[data-event-choice]").length===3 && !document.querySelector("[data-auto-move]")'), 'Preparation also requires the unresolved target event choice');
    const money = await evaluate('state.money');
    await tap('[data-event-choice="cautious"]');
    await check(await evaluate(`state.money===${money} && FitnessEvents.spentMinutes(state.eventState)===15 && currentEventSelection().choice==='cautious' && currentEventSelection().status==='selected'`), 'Cautious preparation immediately spends 15 game minutes, not money, without resolving injury');
    const chosen = await evaluate('currentEventSelection()');
    await evaluate('chooseEventOption("cautious");chooseEventOption("aggressive");');
    await check(await evaluate(`FitnessEvents.spentMinutes(state.eventState)===15 && currentEventSelection().choice==='cautious' && currentEventSelection().roll===${chosen.roll}`), 'Repeated or changed selection cannot double-charge preparation or replace the locked roll');
    await check(await evaluate(`!FitnessEvents.chooseEvent(state.eventState,{day:state.day,eventId:'friend_challenge',exerciseId:'pushups',choice:'balanced',availableMinutes:100}).ok`), 'The one-choice-per-day lock also prevents changing the event target');
    await reload();
    await check(await evaluate(`state.money===${money} && FitnessEvents.spentMinutes(state.eventState)===15 && currentEventSelection().roll===${chosen.roll} && currentEventSelection().choice==='cautious'`), 'Cautious preparation and its locked roll persist after a refresh');
    await click('[data-action="start-training"]'); await tap('[data-manual-move="1"]');
    await holdOnce(); await click('[data-action="leave-training"]');
    await check(await evaluate('state.trainingRecords.length===0 && FitnessEvents.spentMinutes(state.eventState)===15 && state.fatigue===18 && currentEventSelection().status==="selected"'), 'Cancelling cautious practice retains only its already-spent preparation time');
    await click('[data-action="start-training"]'); await tap('[data-manual-move="1"]');
    await holdOnce(); await holdOnce();
    await check(await evaluate('state.trainingRecords.length===1 && state.trainingRecords[0].mode==="manual" && state.trainingRecords[0].training.totalReps===8 && currentEventSelection().status==="resolved" && !currentEventSelection().outcome.hurt'), 'Two real touch-operated manual segments complete one cautious workout and resolve its saved roll');
    await check(await evaluate(`FitnessEvents.spentMinutes(state.eventState)===60 && state.money===${money} && state.trainingProgress.machine_chest_press.growthCredit===1`), 'Manual cautious work pays 15 preparation, 5 training and 40 commute minutes once');
    await shot('cautious-manual-success');
    const completed = await evaluate('[state.eventState,state.trainingProgress,state.trainingRecords,state.fatigue]');
    await evaluate('finishMove(1);chooseEventOption("cautious");');
    await equal('[state.eventState,state.trainingProgress,state.trainingRecords,state.fatigue]', completed, 'Repeated cautious completion or selection does not settle costs or rewards again');
  });

  await scenario('balanced baseline and successful aggressive growth increment', async () => {
    await fresh(); await selectFixture('balanced');
    await executeAuto();
    await check(await evaluate('state.eventState.daily.selected.outcome.risk===.02 && !state.eventState.daily.selected.outcome.hurt && state.eventState.daily.selected.outcome.bonusRate===0'), 'Balanced uses its 2% event risk without a bonus');
    await check(await evaluate('state.trainingRecords[0].training.totalReps===8 && state.trainingProgress.machine_chest_press.growthCredit===1 && state.trainingProgress.machine_chest_press.factor===1'), 'Balanced successful training earns one growth credit without directly multiplying strength');
    await check(await evaluate('state.fatigue===18+state.trainingRecords[0].training.fatigueCost && FitnessEvents.spentMinutes(state.eventState)===45'), 'Balanced settles one five-minute set and one forty-minute commute with baseline fatigue');

    await fresh(); await selectFixture('aggressive');
    await click('[data-action="start-training"]');
    await check(await evaluate('pendingTraining.extraReps===2'), 'Aggressive choice automatically attempts two additional repetitions');
    await tap('[data-auto-move="1"]');
    await check(await evaluate('state.trainingRecords[0].training.totalReps===10 && state.eventState.daily.selected.outcome.bonusEligible && state.eventState.daily.selected.outcome.bonusRate===.05 && !state.eventState.daily.selected.outcome.hurt'), 'Successful extra repetitions without injury qualify for the 5% growth-increment bonus');
    await check(await evaluate('state.trainingProgress.machine_chest_press.growthCredit===1.05 && state.trainingProgress.machine_chest_press.factor===1'), 'Aggressive growth is 1.05 credits, not a direct 5% strength increase');
    await check(await evaluate('state.fatigue===18+state.trainingRecords[0].training.fatigueCost+3 && FitnessEvents.spentMinutes(state.eventState)===50'), 'Completed aggressive training charges five extra minutes and three extra fatigue exactly once');
    await shot('aggressive-success');
    await click('[data-action="complete-training"]');
    const before = await evaluate('[state.money,state.habit,state.fatigue,state.trainingRecords,state.trainingProgress,state.eventState]');
    await evaluate('finishMove(1,"auto");completeTraining();completeTraining();');
    await equal('[state.money,state.habit,state.fatigue,state.trainingRecords,state.trainingProgress,state.eventState]', before, 'Repeated completion cannot duplicate time, fatigue, money, habit or growth rewards');
    await reload();
    await equal('[state.money,state.habit,state.fatigue,state.trainingRecords,state.trainingProgress,state.eventState]', before, 'Resolved event and earned growth survive reload without rerolling or charging again');
  });

  await scenario('an unrelated ordinary exercise is not forced through the selected-event injury roll', async () => {
    await fresh('state.exercisePlan[0]=["machine_chest_press","bodyweight_squat"];state.prescriptionPlan[0].bodyweight_squat={sets:1,reps:8,load:0,rir:2}');
    const offer = await evaluate('currentEventOffer()');
    const otherIndex = await evaluate(`todayIndices().find(i=>EXERCISES[i].id!==${JSON.stringify(offer.exerciseId)})`);
    await evaluate(`prepareMove(${otherIndex});`);
    await check(await evaluate(`document.querySelector('[data-auto-move]')?.dataset.autoMove==='${otherIndex}' && document.querySelectorAll('[data-event-choice]').length===0`), 'An exercise outside the pending event can still open normal preparation');
    await tap(`[data-auto-move="${otherIndex}"]`);
    await check(await evaluate('state.trainingRecords.length===1 && state.eventState.daily.selected===null && state.eventState.injuries.length===0'), 'Ordinary unrelated work neither creates an event outcome nor performs an injury roll');
  });

  await scenario('cancelled, impossible and unsuccessful aggressive attempts', async () => {
    await fresh(); const selection = await selectFixture('aggressive');
    await click('[data-action="start-training"]'); await tap('[data-manual-move="1"]');
    await holdOnce(); await click('[data-action="leave-training"]');
    await check(await evaluate('state.trainingRecords.length===0 && state.fatigue===18 && state.trainingProgress.machine_chest_press.sessions===0 && FitnessEvents.spentMinutes(state.eventState)===0 && state.eventState.daily.selected.status==="selected"'), 'Cancelling after one manual segment grants no completed training, growth, challenge fatigue or time settlement');
    await reload();
    await check(await evaluate(`state.eventState.daily.selected.roll===${selection.roll} && state.eventState.daily.selected.choice==='aggressive' && state.eventState.injuries.length===0`), 'Cancelled event retains its locked selection and known roll through reload');

    await fresh('state.prescriptionPlan[0].machine_chest_press.load=100'); await selectFixture('aggressive');
    await executeAuto();
    await check(await evaluate('state.trainingRecords.length===0 && state.fatigue===18 && state.trainingProgress.machine_chest_press.sessions===0 && FitnessEvents.spentMinutes(state.eventState)===0 && state.eventState.daily.selected.status==="selected" && state.eventState.injuries.length===0'), 'An impossible zero-set attempt neither resolves the event nor charges training or grants rewards');

    await fresh('state.prescriptionPlan[0].machine_chest_press={sets:3,reps:15,load:22.5,rir:2}'); await selectFixture('aggressive');
    await executeAuto();
    await check(await evaluate('state.trainingRecords[0].training.setResults.length>0 && !state.trainingRecords[0].training.success && state.eventState.daily.selected.status==="resolved" && !state.eventState.daily.selected.outcome.bonusEligible'), 'Failed target with actual completed sets resolves once but does not earn extra growth');
    await check(await evaluate('state.trainingProgress.machine_chest_press.growthCredit===0 && state.fatigue===18+state.trainingRecords[0].training.fatigueCost+3 && FitnessEvents.spentMinutes(state.eventState)===60'), 'Failed completed effort still pays its actual sets, commute and challenge costs');

    await fresh('state.prescriptionPlan[0].machine_chest_press={sets:1,reps:15,load:17.5,rir:0}'); await selectFixture('aggressive');
    await executeAuto();
    await check(await evaluate('state.trainingRecords[0].training.success && state.trainingRecords[0].training.totalReps===15 && state.trainingProgress.machine_chest_press.growthCredit===1 && !state.eventState.daily.selected.outcome.bonusEligible'), 'Successful training with no actual extra repetition keeps baseline growth only');
  });

  await scenario('known injury restricts related muscles while other training remains available', async () => {
    await fresh('state.exercisePlan[0]=["machine_chest_press","pushups","bodyweight_squat"]');
    const selected = await selectFixture('aggressive', true);
    await executeAuto();
    await check(selected.roll < .06 && await evaluate('state.eventState.daily.selected.outcome.hurt && !state.eventState.daily.selected.outcome.bonusEligible && state.eventState.injuries.length===1 && state.eventState.injuries[0].remainingTrainingDays===2'), 'Known sub-6% seed creates one injury and no aggressive bonus');
    await check(await evaluate('state.trainingProgress.machine_chest_press.growthCredit===1 && state.fatigue===18+state.trainingRecords[0].training.fatigueCost+3 && FitnessEvents.spentMinutes(state.eventState)===50'), 'An injured completed challenge keeps ordinary training credit and pays its actual effort costs without a bonus');
    await check(await evaluate('state.eventState.injuries[0].muscles.join(",")==="chest" && FitnessEvents.isRestricted(state.eventState,["chest"],state.day) && !FitnessEvents.isRestricted(state.eventState,["shoulders"],state.day) && !FitnessEvents.isRestricted(state.eventState,["quadriceps"],state.day)'), 'Only the injured exercise primary muscles are restricted, not all auxiliary or unrelated muscles');
    const before = await evaluate('[state.trainingRecords,state.trainingProgress,state.eventState,state.fatigue]');
    await evaluate('closeOverlay();prepareMove(3);finishMove(3,"auto");');
    await equal('[state.trainingRecords,state.trainingProgress,state.eventState,state.fatigue]', before, 'Related push-ups cannot bypass the injury restriction through preparation or completion entry points');
    await check(await evaluate('!document.querySelector("#hold-button") && ![...document.querySelectorAll("[data-auto-move]")].some(el=>el.dataset.autoMove==="3")'), 'Blocked related exercise has no executable training control');
    await evaluate('closeOverlay();prepareMove(0);');
    await check(await evaluate('document.querySelector("[data-auto-move]")?.dataset.autoMove==="0"'), 'Unrelated quadriceps training is still available during chest recovery');
    await tap('[data-auto-move="0"]');
    await check(await evaluate('state.trainingRecords.map(record=>record.exerciseId).join(",")==="machine_chest_press,bodyweight_squat" && state.eventState.injuries[0].remainingTrainingDays===2'), 'Unrelated completed training is recorded without immediately consuming recovery days');
    await shot('injury-unrelated-training');
    await evaluate('closeOverlay();prSheet();');
    const prBefore = await evaluate('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]');
    await tap('[data-action="start-pr"]');
    await check(await evaluate('!document.querySelector("#hold-button") && /恢复|休息/.test(document.querySelector("#overlay").textContent)'), 'Tapping PR while injured explains the recovery restriction without opening training');
    await evaluate('startTraining(true);finishPR();');
    await equal('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]', prBefore, 'PR entry points cannot bypass an injury or spend an attempt');
    await check(await evaluate('!document.querySelector("#hold-button")'), 'No PR timing game is opened while its muscle is restricted');
  });

  await scenario('injury recovery counts two later planned training days, not rest or repeated settlement', async () => {
    await fresh(); await selectFixture('aggressive', true); await executeAuto();
    await click('[data-action="complete-training"]');
    await check(await evaluate('state.done && state.eventState.injuries[0].day===8 && state.eventState.injuries[0].remainingTrainingDays===2'), 'Completing the injury day does not count as one of its two future recovery days');
    await advanceFinishedDay();
    await check(await evaluate('state.day===9 && state.eventState.injuries[0].remainingTrainingDays===2'), 'Advancing to the next calendar day does not consume recovery');
    await click('[data-action="rest"]');
    await check(await evaluate('state.done && state.eventState.injuries[0].remainingTrainingDays===2 && state.trainingRecords.length===0'), 'A scheduled rest day preserves both remaining training-day recoveries');
    await advanceFinishedDay();
    await check(await evaluate('state.day===10 && state.eventState.injuries[0].remainingTrainingDays===2'), 'The next planned training day begins with the existing restriction intact');
    await click('[data-action="start-training"]');
    await check(await evaluate('!!document.querySelector("[data-action=end-recovery]") && !document.querySelector("[data-auto-move]")'), 'An entirely restricted training day offers a recovery ending instead of a dead end');
    await shot('all-restricted-recovery');
    await tap('[data-action="end-recovery"]');
    await check(await evaluate('state.done && state.trainingRecords.length===0 && state.eventState.injuries[0].remainingTrainingDays===1 && state.eventState.injuries[0].lastRecoveryDay===10'), 'First later training day ends as recovery with no fabricated workout records');
    const habit = await evaluate('state.habit');
    await evaluate('action("end-recovery");action("end-recovery");');
    await check(await evaluate(`state.eventState.injuries[0].remainingTrainingDays===1 && state.habit===${habit}`), 'Repeated recovery ending neither heals twice nor farms habit rewards');
    await reload();
    await check(await evaluate('state.eventState.injuries[0].remainingTrainingDays===1 && state.eventState.injuries[0].lastRecoveryDay===10'), 'Recovery counter and last-settled day persist across reload');
    await advanceFinishedDay(); await click('[data-action="rest"]');
    await check(await evaluate('state.day===11 && state.eventState.injuries[0].remainingTrainingDays===1'), 'An intervening rest day does not consume the second recovery');
    await advanceFinishedDay(); await click('[data-action="start-training"]'); await tap('[data-action="end-recovery"]');
    await check(await evaluate('state.day===12 && state.done && state.eventState.injuries[0].remainingTrainingDays===0 && state.eventState.injuries[0].lastRecoveryDay===12 && FitnessEvents.isRestricted(state.eventState,["chest"],state.day)'), 'The second later training day settles the final recovery counter but keeps the muscle resting until tomorrow');
    await evaluate('closeOverlay();prSheet();');
    const finalRecovery = await evaluate('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]');
    await tap('[data-action="start-pr"]');
    await check(await evaluate('!document.querySelector("#hold-button") && /恢复|休息/.test(document.querySelector("#overlay").textContent)'), 'Finishing the final recovery day cannot immediately unlock a same-day PR');
    await evaluate('finishPR();');
    await equal('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]', finalRecovery, 'Direct PR completion on the final recovery day does not consume time or an attempt');
    await reload();
    await check(await evaluate('state.eventState.injuries[0].remainingTrainingDays===0 && FitnessEvents.isRestricted(state.eventState,["chest"],state.day)'), 'The final recovery-day restriction survives reload even with a zero remaining counter');
    await advanceFinishedDay();
    await check(await evaluate('state.day===13 && state.eventState.injuries[0].remainingTrainingDays===0 && state.eventState.daily.selected===null && !FitnessEvents.isRestricted(state.eventState,["chest"],state.day)'), 'The following day releases the recovered muscle without restoring the old event or repeating settlement');
    await evaluate('prSheet();'); await tap('[data-action="start-pr"]');
    await check(await evaluate('!!document.querySelector("#hold-button") && state.prAttemptDay!==state.day'), 'PR timing becomes available on the next day without prematurely spending an attempt');
    await click('[data-action="leave-training"]');
  });

  await scenario('an unrelated existing injury does not erase qualified growth for other muscles', async () => {
    await fresh(); await selectFixture('aggressive');
    await evaluate('state.eventState.injuries.push({key:"qa-prior-leg",day:7,exerciseId:"bodyweight_squat",muscles:["quadriceps"],remainingTrainingDays:2,lastRecoveryDay:0});save();render();');
    await executeAuto();
    await check(await evaluate('state.eventState.injuries[0].remainingTrainingDays===2 && state.eventState.daily.selected.outcome.bonusEligible && state.trainingProgress.machine_chest_press.growthCredit===1.05'), 'Recovering quadriceps permit an independent successful chest event to earn its 0.05 bonus credit');
  });

  await scenario('daily time reserves meals, counts commute once and gates training and PR', async () => {
    await fresh(); await selectFixture('balanced');
    await check(await evaluate('FitnessEvents.BUDGET.dailyMinutes===150 && eventRemainingMinutes()===120'), 'The 150-minute daily budget reserves 30 minutes for the default meal');
    await evaluate('state.eventState=FitnessEvents.spend(state.eventState,"qa-existing",80,eventRemainingMinutes()).state;save();render();');
    await click('[data-action="start-training"]');
    await check(await evaluate('eventRemainingMinutes()===40 && !document.querySelector("#hold-button") && ![...document.querySelectorAll("[data-auto-move]")].some(el=>!el.disabled)'), 'Forty remaining minutes cannot cover five training minutes plus the first forty-minute commute');
    const before = await evaluate('[state.trainingRecords,state.trainingProgress,state.fatigue,state.eventState]');
    await evaluate('finishMove(1,"auto");');
    await equal('[state.trainingRecords,state.trainingProgress,state.fatigue,state.eventState]', before, 'Direct workout completion cannot bypass the time budget');
    await evaluate('closeOverlay();tab="food";foodTab="meals";render();');
    await tap('[data-meal="1"]');
    await check(await evaluate('state.meal===1 && eventRemainingMinutes()===60'), 'Choosing the ten-minute meal restores twenty available minutes');
    await executeAuto();
    await check(await evaluate('state.trainingRecords.length===1 && FitnessEvents.spentMinutes(state.eventState)===125 && eventRemainingMinutes()===15'), 'The previously blocked workout succeeds after a real meal choice and preserves the meal reservation');

    await fresh('state.exercisePlan[0]=["machine_chest_press","bodyweight_squat"];state.prescriptionPlan[0].bodyweight_squat={sets:1,reps:8,load:0,rir:2}');
    await selectFixture('balanced'); await executeAuto();
    await evaluate('closeOverlay();prepareMove(0);'); await tap('[data-auto-move="0"]');
    await check(await evaluate('FitnessEvents.spentMinutes(state.eventState)===50 && state.trainingRecords.length===2'), 'A second exercise adds five training minutes without charging the same commute again');

    await fresh(); await selectFixture('balanced');
    await evaluate('state.eventState=FitnessEvents.spend(state.eventState,"qa-existing",100,eventRemainingMinutes()).state;save();render();prSheet();');
    const prBefore = await evaluate('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]');
    await tap('[data-action="start-pr"]');
    await check(await evaluate('eventRemainingMinutes()===20 && !document.querySelector("#hold-button") && /时间不足/.test(document.querySelector("#overlay").textContent)'), 'Tapping over-budget PR explains that its ten minutes plus first commute exceed the remaining time');
    await evaluate('startTraining(true);finishPR();');
    await equal('[state.prBest,state.prAttemptDay,state.fatigue,state.trainingRecords,state.eventState]', prBefore, 'Direct PR start or finish cannot bypass the time limit or use an attempt');
    await check(await evaluate('!document.querySelector("#hold-button")'), 'Over-budget PR does not open the timing game');

    await fresh();
    await evaluate('state.eventState=FitnessEvents.spend(state.eventState,"qa-existing",110,eventRemainingMinutes()).state;save();render();eventSheet();');
    await check(await evaluate('eventRemainingMinutes()===10 && document.querySelector("[data-event-choice=cautious]").disabled'), 'Cautious preparation is disabled when fewer than fifteen minutes remain');
    await evaluate('chooseEventOption("cautious");');
    await check(await evaluate('currentEventSelection()===null && FitnessEvents.spentMinutes(state.eventState)===110'), 'Direct cautious selection cannot overspend the daily time budget');
  });

  await scenario('meal affordability cannot fabricate spare time or strand the next day', async () => {
    await fresh('state.money=280;state.meal=2'); await selectFixture('balanced');
    await executeAuto(); await click('[data-action="complete-training"]');
    await check(await evaluate('state.money===280 && state.meal===2 && eventMealAffordable()'), 'A seventy-yuan meal can be selected when this day and the remaining basic meals are covered');
    await advanceFinishedDay();
    await check(await evaluate('state.day===9 && state.money===210 && state.meal===0 && eventMealAffordable() && eventRemainingMinutes()===120'), 'Next day automatically returns an unaffordable inherited meal to basic cooking and reserves thirty minutes');
    await reload();
    await check(await evaluate('state.meal===0 && state.money===210 && eventRemainingMinutes()===120'), 'The affordable meal fallback and its longer time reservation persist after reload');
    await evaluate('tab="food";foodTab="meals";render();'); await tap('[data-meal="1"]');
    await check(await evaluate('state.meal===0 && eventRemainingMinutes()===120 && /餐费|预算/.test(document.querySelector("#toast").textContent)'), 'An unaffordable faster meal cannot manufacture twenty spare minutes');

    await fresh('state.money=245;state.meal=2');
    const untouched = await evaluate('[state.money,state.fatigue,state.trainingRecords,state.trainingProgress,state.prBest,state.prAttemptDay]');
    await click('[data-action="event"]'); await tap('[data-event-choice="cautious"]');
    await check(await evaluate('currentEventSelection()===null && FitnessEvents.spentMinutes(state.eventState)===0 && /餐食|餐费/.test(document.querySelector("#overlay").textContent)'), 'An inherited unaffordable meal blocks cautious preparation before its fifteen-minute charge');
    await evaluate('prepareMove(1);finishMove(1,"auto");startTraining(true);finishPR();');
    await equal('[state.money,state.fatigue,state.trainingRecords,state.trainingProgress,state.prBest,state.prAttemptDay]', untouched, 'Workout and PR entry points cannot bypass an unaffordable current meal');
    await check(await evaluate('!document.querySelector("#hold-button") && currentEventSelection()===null && FitnessEvents.spentMinutes(state.eventState)===0'), 'No challenge, timing game or spending is created while the current meal is unaffordable');
    await tap('[data-action="go-food"]'); await tap('[data-meal="0"]');
    await check(await evaluate('state.meal===0 && eventMealAffordable() && eventRemainingMinutes()===120'), 'Selecting the affordable basic meal restores the legitimate training budget');
    await evaluate('tab="home";render();'); await click('[data-action="start-training"]');
    await check(await evaluate('document.querySelectorAll("[data-event-choice]").length===3'), 'After correcting the meal, normal event selection resumes');
  });

  await scenario('version-four migration retains existing progress without fabricating events or injuries', async () => {
    await fresh('state.money=1234;state.body=2;state.skills=EXERCISES.map((_,i)=>i+41);state.inventory=[3,4];state.consumed=[1,0]');
    await selectFixture('balanced'); await executeAuto();
    await evaluate('state.trainingProgress.machine_chest_press={factor:1.12,qualityStreak:1,sessions:7};state.version=4;delete state.eventState;save();');
    const preserved = await evaluate('[state.money,state.body,state.skills,state.inventory,state.consumed,state.fatigue,state.finishedMoves,state.trainingRecords,state.prescriptionPlan,state.exercisePlan,state.week]');
    await reload();
    await equal('[state.money,state.body,state.skills,state.inventory,state.consumed,state.fatigue,state.finishedMoves,state.trainingRecords,state.prescriptionPlan,state.exercisePlan,state.week]', preserved, 'Existing v4 money, body, skill, food, training records and plans survive migration');
    await check(await evaluate('state.version===4 && state.eventState.version===1 && state.eventState.day===state.day && state.eventState.injuries.length===0 && state.eventState.daily.selected===null && FitnessEvents.spentMinutes(state.eventState)===45 && !Object.keys(state.eventState.daily.spending).some(key=>key.startsWith("event-"))'), 'Compatible v4 saves receive event-state version 1 without retroactive injuries or event cost, preserving verifiable workout and commute time');
    await check(await evaluate('state.trainingProgress.machine_chest_press.factor===1.12 && state.trainingProgress.machine_chest_press.sessions===7 && state.trainingProgress.machine_chest_press.qualityStreak===1 && state.trainingProgress.machine_chest_press.growthCredit===undefined'), 'Old strength, sessions and quality streak remain intact without inventing a historical fractional bonus');
    const migrated = await evaluate('[state.eventState,state.trainingProgress]');
    await reload();
    await equal('[state.eventState,state.trainingProgress]', migrated, 'Migration and its generated deterministic seed remain stable on a second load');
  });

  await scenario('three-choice cards fit mobile widths and remain reachable by touch', async () => {
    for (const width of [320,390,430]) {
      await viewport(width); await fresh(); await click('[data-action="event"]');
      await check(await evaluate('document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth+1'), `${width}px page and event sheet have no horizontal overflow`);
      for (const choice of ['cautious','balanced','aggressive']) {
        const p = await point(`[data-event-choice="${choice}"]`);
        await check(p.visible && p.hit, `${width}px ${choice} choice is fully visible after scrolling and has an unobstructed touch target`);
      }
      await evaluate('document.querySelector(".sheet-body").scrollTop=0;document.querySelector(".sheet").scrollTop=0;');
      await shot('event-choices-' + width);
      await tap('[data-event-choice="balanced"]');
      await check(await evaluate('currentEventSelection()?.choice==="balanced" && !!document.querySelector("[data-manual-move]")'), `${width}px actual touch selection reaches the training preparation screen`);
    }
    await viewport(390);
  });
}

try {
  await mkdir(preview, { recursive: true });
  if (offline) {
    assert.ok((await readFile(fileURLToPath(targetUrl))).length > 0, 'Offline HTML must exist and contain the exported app');
  } else {
    const response = await fetch(targetUrl, { signal: AbortSignal.timeout(2500) });
    assert.ok(response.ok, 'Local preview must be running at ' + targetUrl);
  }
  const profile = await mkdtemp(path.join(tmpdir(), 'fitness-events-qa-'));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let n = 0; n < 80; n++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await pause(100); }
  }
  if (!port) throw new Error('Chrome did not start; set CHROME_PATH if needed');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      clearTimeout(request.timer); pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  await cdp('Page.enable'); await cdp('Runtime.enable');
  if (offline) {
    await cdp('Network.enable');
    await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  }
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await viewport(390); await cdp('Page.navigate', { url: targetUrl });
  await waitFor('!!document.querySelector(".scene") && !!window.FitnessEvents && typeof state!=="undefined"', 'event-enabled app');
  await runScenarios();
  await check(errors.length === 0, 'No JavaScript runtime exceptions');
} catch (error) {
  failures.push({ scenario: 'harness', error: error.stack || String(error) });
} finally {
  const report = { targetUrl, offline, networkDisabled: offline, passed: checks.length, checks, failures, errors,
    browser: 'Desktop Chrome mobile viewport and touch emulation; not physical-device validation',
    probabilityScope: 'Known seeds exercise both outcomes. Only a selected event is rolled once; ordinary workouts are not forced to injure.' };
  await writeFile(path.join(preview, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (ws?.readyState === WebSocket.OPEN) await cdp('Browser.close').catch(() => {});
  if (ws) ws.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  process.exitCode = failures.length || errors.length ? 1 : 0;
}
