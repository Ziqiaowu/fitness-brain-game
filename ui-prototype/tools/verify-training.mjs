import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = process.cwd();
const smoke = process.argv.includes('--smoke');
const targetUrl = process.argv.find(arg=>arg.startsWith('file:')) || process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const preview = path.join(root, 'ui-prototype', 'preview', 'training');
await mkdir(preview, { recursive: true });
const profile = await mkdtemp(path.join(tmpdir(), 'fitness-ui-qa-'));
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0, pending = new Map();
const errors = [], checks = [];
function assert(value, name) { if (!value) throw new Error(name); checks.push(name); }
try {
  let port;
  for (let n=0;n<80;n++) { try {port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await sleep(100);} }
  if(!port) throw new Error('Chrome did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id){const q=pending.get(m.id);if(q){clearTimeout(q.timer);pending.delete(m.id);m.error?q.reject(new Error(JSON.stringify(m.error))):q.resolve(m.result);}}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(new Error('CDP timeout '+method));},12000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result.value;};
  const click=async selector=>{const result=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element '+${JSON.stringify(selector)});el.click();return true})()`);if(['[data-action="start-training"]','[data-action="continue-training"]'].includes(selector))await evaluate(`document.querySelector('[data-event-choice="balanced"]')?.click()`);return result;};
  const state=()=>evaluate('JSON.parse(localStorage.getItem("fitness-brain-ui-v1"))');
  const shot=async name=>{await sleep(100);const s=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(path.join(preview,name+'.png'),Buffer.from(s.data,'base64'));};
  await cdp('Page.enable');await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:targetUrl});
  for(let n=0;n<50;n++){if(await evaluate('!!document.querySelector(".scene")'))break;await sleep(100);}
  await evaluate('Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))');

  const setField=async(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(String(value))};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const fresh=async()=>{await evaluate('state=freshState(); state.eventState=FitnessEvents.createState("ui-regression",state.day); state.exercisePlan[dayIndex()]=[EXERCISES[1].id]; resetPlanDraft();save();tab="home";render();');};
  async function holdOnce(){const p=await evaluate('(()=>{const r=document.querySelector("#hold-button").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});await sleep(1210);await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',clickCount:1});await sleep(70);for(let wait=0;wait<20&&await evaluate('!!training?.resolving');wait++)await sleep(25);}
  assert(await evaluate('state.version===4 && state.prescriptionPlan.length===7'), 'New save schema contains prescriptions');
  await fresh();await click('[data-tab="plan"]');await click('[data-edit-prescription="machine_chest_press"]');
  await setField('#prescription-sets',2);await setField('#prescription-reps',10);await setField('#prescription-load',17.5);await setField('#prescription-rir',3);
  await click('[data-action="apply-prescription"]');
  assert(await evaluate('state.prescriptionPlan[0].machine_chest_press.sets===3 && planIsDirty()'), 'Prescription stays a draft until Save');
  await click('[data-action="save-plan"]');await click('[data-action="share"]');
  assert(await evaluate('document.querySelector("#share-code").value.startsWith("JN3-") && FitnessPlans.parseShare(document.querySelector("#share-code").value).prescriptionPlan[0].machine_chest_press.load===17.5'), 'JN3 includes chosen weight and prescription');
  await click('[data-action="close"]');await cdp('Page.reload');await sleep(250);
  assert(await evaluate('state.prescriptionPlan[0].machine_chest_press.sets===2 && state.prescriptionPlan[0].machine_chest_press.rir===3'), 'Prescription survives reload');
  await click('[data-action="start-training"]');await shot('01-workout-preparation');
  await click('[data-action="rir-help"]');
  assert(await evaluate('document.querySelector(".sheet").textContent.includes("8RM")'), 'RIR lesson distinguishes RM');
  await click('[data-action="back-to-workout"]');
  assert(await evaluate('document.querySelector("#session-load").value==="17.5"'), 'Lesson returns to prepared workout without losing load');
  await setField('#session-load',1000);
  assert(await evaluate('document.querySelector("[data-auto-move]").disabled'), 'Out-of-range load cannot be executed');
  await setField('#session-load',100);await click('[data-auto-move="1"]');
  assert(await evaluate('state.trainingRecords.length===0 && state.skills[1]===40 && state.fatigue===18'), 'Impossible load grants no completed sets, skill or fatigue award');
  await click('[data-action="continue-training"]');await setField('#session-load',20);await setField('#session-reps',8);await setField('#session-rir',2);
  await click('[data-session-extra="2"]');
  assert(await evaluate('pendingTraining.extraReps===2 && document.querySelector(".extra-warning")'), 'Extra effort decision explains recovery cost');
  await click('[data-session-extra="0"]');
  await click('[data-manual-move="1"]');await shot('02-manual-training');
  await click('[data-action="leave-training"]');
  assert(await evaluate('state.trainingRecords.length===0 && state.fatigue===18'), 'Interrupted practice does not settle a workout');
  await click('[data-action="start-training"]');await setField('#session-load',20);await setField('#session-reps',8);await setField('#session-rir',2);
  await click('[data-manual-move="1"]');await holdOnce();await holdOnce();
  const manual=await evaluate('JSON.stringify(state.trainingRecords[0].training)');
  assert(await evaluate('state.trainingRecords[0].sets===2 && state.trainingRecords[0].training.setResults.length===2 && state.fatigue===18+state.trainingRecords[0].training.fatigueCost'), 'Manual completion records actual configured sets and immediate fatigue');
  await shot('03-training-result');
  const paid=await evaluate('state.fatigue');
  await click('[data-action="complete-training"]');
  assert(await evaluate(`state.fatigue===${paid}`), 'Daily completion does not charge training fatigue again');
  await click('[data-action="close"]');await click('[data-tab="plan"]');
  assert(await evaluate('document.querySelector("[data-edit-prescription]").disabled'), 'Executed day prescription is locked');
  await click('[data-tab="home"]');await click('[data-action="next-day"]');await click('[data-action="advance-day"]');
  assert(await evaluate('state.trainingHistory[0].records[0].training.prescription.load===20 && state.trainingHistory[0].records[0].sets===2'), 'History preserves actual session override instead of saved plan');
  await click('[data-tab="growth"]');await shot('04-growth-log');
  assert(await evaluate('document.querySelector(".training-log").textContent.includes("20 kg")'), 'Growth page displays actual load history');
  await fresh();await evaluate('state.prescriptionPlan[0].machine_chest_press.sets=2;resetPlanDraft();');
  await click('[data-action="start-training"]');await click('[data-auto-move="1"]');
  assert(await evaluate(`JSON.stringify(state.trainingRecords[0].training)===${JSON.stringify(manual)}`), 'Auto and manual use identical numerical settlement');
  const once=await evaluate('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress])');
  await evaluate('finishMove(1,"auto")');
  assert(await evaluate(`JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress])===${JSON.stringify(once)}`), 'Duplicate completion cannot farm progress or fatigue');
  await click('[data-action="close"]');
  await evaluate('state.done=true;state.fatigue=100;save();');await click('[data-tab="growth"]');await click('[data-action="pr"]');await click('[data-action="start-pr"]');await holdOnce();
  assert(await evaluate('state.prAttemptDay===state.day && !state.pr && !state.trainingRecords.some(r=>r.type==="pr")'), 'Fatigued PR can fail without creating a completion');
  await click('[data-action="close"]');await click('[data-action="pr"]');
  assert(await evaluate('document.querySelector("[data-action=start-pr]").disabled'), 'PR attempts are limited to once per game day');
  await click('[data-action="close"]');
  for(const width of [320,390,430]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await fresh();
    for(const name of ['home','plan','growth']){await click(`[data-tab="${name}"]`);assert(await evaluate('document.documentElement.scrollWidth<=innerWidth && document.querySelector("#view").scrollWidth<=document.querySelector("#view").clientWidth'),`No ${name} overflow at ${width}px`);}
    await click('[data-tab="home"]');await click('[data-action="start-training"]');
    assert(await evaluate('document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth'),`Workout setup fits ${width}px`);
    if(width===320)await shot('05-preparation-320');
    await click('[data-action="close"]');
  }
  assert(errors.length===0,'No runtime exceptions');
  await writeFile(path.join(preview,'verification.json'),JSON.stringify({checks,errors,browser:'Desktop Chrome mobile viewport emulation; not physical-device validation'},null,2));
  console.log(JSON.stringify({passed:checks.length,checks,errors,preview},null,2));
  await cdp('Browser.close').catch(()=>{});
} finally {if(ws)ws.close();if(chrome.exitCode===null)chrome.kill();}
