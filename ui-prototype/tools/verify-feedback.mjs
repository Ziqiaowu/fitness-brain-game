import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const targetUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const offline = new URL(targetUrl).protocol === 'file:';
const preview = path.join(project, 'preview', offline ? 'feedback-offline' : 'feedback');
const checks = [], failures = [], errors = [], pending = new Map();
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let chrome, ws, nextId = 0;
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, description, milliseconds = 7000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) { if (await evaluate(expression).catch(() => false)) return; await pause(40); }
  throw Error('Timed out: ' + description);
}
async function check(condition, name) { assert.ok(await condition, name); checks.push(name); }
async function equal(expression, expected, name) { assert.deepEqual(await evaluate(expression), expected, name); checks.push(name); }
async function shot(name) { const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(path.join(preview, name + '.png'), Buffer.from(r.data, 'base64')); }
async function scenario(name, run) {
  try { await run(); } catch (error) {
    failures.push({ scenario: name, error: error.stack || String(error) }); console.error('FAIL: ' + name + '\n' + error.message);
    await shot('failure-' + failures.length).catch(() => {});await cdp('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]}).catch(()=>{});await evaluate('closeOverlay()').catch(() => {});
  }
}
async function click(selector) { await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing '+${JSON.stringify(selector)});el.click()})()`); }
async function viewport(width, height = 844) { await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true }); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 }); }
async function point(selector = '#hold-button') {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
  return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,visible:r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
}
async function touchStart(selector = '#hold-button') { const p = await point(selector); assert.ok(p.visible && p.hit, 'Reachable touch target '+selector); await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x:p.x, y:p.y, id:1, force:1 }] }); }
async function touchEnd() { await cdp('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] }); }
async function tap(selector) { await touchStart(selector); await touchEnd(); await pause(70); }
async function hold(milliseconds = 1210) { await touchStart(); await pause(milliseconds); await touchEnd(); }
async function manual() {
  await evaluate(`closeOverlay();pendingTraining=null;state=freshState();state.skills=EXERCISES.map(()=>0);state.exercisePlan[0]=['machine_chest_press'];state.prescriptionPlan[0].machine_chest_press={sets:2,reps:8,load:20,rir:2};state.eventState=FitnessEvents.createState('ui-regression',state.day);resetPlanDraft();selectedDay=dayIndex();tab='home';save();render();weeklyResolveLife();startTraining();`);
  await evaluate(`document.querySelector('[data-event-choice="balanced"]')?.click()`);await pause(220);await tap('[data-manual-move]');await pause(230);
}
async function prefs(sound = true, haptics = true, volume = .35) { await evaluate(`FitnessFeedback.stop();FitnessFeedback.setPreference('sound',${sound});FitnessFeedback.setPreference('haptics',${haptics});FitnessFeedback.setPreference('volume',${volume});`); }
async function clearLog() { await evaluate(`__feedbackQA.vibrations=[];__feedbackQA.parameterEvents=[];__feedbackQA.createdAt=__feedbackQA.nodes.length;`); }
const positiveVibrations = `__feedbackQA.vibrations.filter(p=>Array.isArray(p)?p.some(n=>n>0):p>0)`;
const soundCount = `__feedbackQA.nodes.length-__feedbackQA.createdAt`;
const digest = () => evaluate('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])');

// Wrap real Web Audio nodes; only vibration hardware is stubbed. This checks
// scheduling and browser activation, not physical speakers or a phone motor.
const instrumentation = `(()=>{
  // This suite isolates the short QTE cues; full-scene music is exercised by
  // verify-music.mjs, using its own independently controlled audio context.
  try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));}catch{}
  const q=window.__feedbackQA={contexts:[],nodes:[],gains:[],vibrations:[],parameterEvents:[],createdAt:0};
  const Native=window.AudioContext||window.webkitAudioContext;
  if(Native){
    const oldOsc=Native.prototype.createOscillator,oldGain=Native.prototype.createGain;
    Native.prototype.createOscillator=function(...args){const node=oldOsc.apply(this,args);const item={node,started:false,stopped:false,ended:false,disconnected:false};q.nodes.push(item);const start=node.start.bind(node),stop=node.stop.bind(node),disconnect=node.disconnect.bind(node);node.start=(...a)=>{item.started=true;return start(...a)};node.stop=(...a)=>{item.stopped=true;return stop(...a)};node.disconnect=(...a)=>{item.disconnected=true;return disconnect(...a)};node.addEventListener('ended',()=>{item.ended=true});return node;};
    Native.prototype.createGain=function(...args){const node=oldGain.apply(this,args);q.gains.push(node);for(const method of ['setValueAtTime','linearRampToValueAtTime','exponentialRampToValueAtTime']){const old=node.gain[method].bind(node.gain);node.gain[method]=(...a)=>{q.parameterEvents.push({method,value:a[0]});return old(...a)}}return node;};
    const Wrapped=new Proxy(Native,{construct(target,args){const ctx=Reflect.construct(target,args);q.contexts.push(ctx);return ctx;}});window.AudioContext=Wrapped;if(window.webkitAudioContext)window.webkitAudioContext=Wrapped;
  }
  Object.defineProperty(navigator,'vibrate',{configurable:true,value:pattern=>{q.vibrations.push(Array.isArray(pattern)?[...pattern]:pattern);return true;}});
})()`;

async function runScenarios() {
  await scenario('activation and real hold cues', async () => {
    await equal('__feedbackQA.contexts.length',0,'Page load never creates or starts an audio context');
    await prefs();await manual();await clearLog();await touchStart();await pause(300);
    await check(evaluate(`__feedbackQA.contexts.length===1 && __feedbackQA.contexts[0].state==='running'`),'A real touch unlocks one running Web Audio context');
    await check(evaluate(`${soundCount}>0 && __feedbackQA.nodes.some(n=>n.started&&n.node.frequency.value>0)`),'Press cue starts real oscillator nodes with audible-frequency parameters');
    await check(evaluate(`__feedbackQA.parameterEvents.some(e=>e.value>0&&e.value<1)`),'Sound envelope schedules nonzero bounded gain');
    await equal(`${positiveVibrations}.length`,1,'Press requests one short haptic cue');
    await pause(800);await equal(`${positiveVibrations}.length`,2,'Entering the gold window requests one additional haptic cue');
    const count=await evaluate(soundCount);await evaluate('FitnessFeedback.update(65);FitnessFeedback.update(69);FitnessFeedback.update(72)');
    await equal(soundCount,count,'Repeated updates inside the gold window do not replay its sound');
    await equal(`${positiveVibrations}.length`,2,'Repeated gold frames do not repeat vibration');
    await touchEnd();await pause(60);await equal('training.rep',1,'First real gold release grants one rhythm repetition');
    await equal(`${positiveVibrations}.length`,3,'Success requests one distinct haptic result');
    const after=await evaluate(soundCount);await evaluate('releaseHold(false);FitnessFeedback.finish("success")');await equal(soundCount,after,'Repeated completion cannot replay a result sound');
    await shot('01-first-success');await pause(300);await hold();await waitFor('!training&&state.trainingRecords.length===1','workout checkout');
    await equal('__feedbackQA.contexts.length',1,'Later holds reuse the same audio context');
  });
  await scenario('miss and cancellation', async () => {
    await prefs();await manual();const before=await digest();await clearLog();await hold(250);await pause(60);
    await equal(`${positiveVibrations}.length`,2,'An early miss has one press and one result vibration');
    await equal('training.rep',0,'Feedback does not turn an early miss into a completed rhythm');
    await equal('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])',before,'Miss feedback does not change workout resources');
    await clearLog();await hold(1550);await pause(70);await equal(`${positiveVibrations}.length`,3,'Late miss has press, one gold cue and one result cue');
    await clearLog();await touchStart();await pause(80);const started=await evaluate(soundCount);await cdp('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await pause(70);
    await equal(soundCount,started,'Cancelling a hold never emits a failure or success sound');
    await check(evaluate(`__feedbackQA.vibrations.at(-1)===0`),'Pointer cancellation sends vibration stop');
    await check(evaluate(`__feedbackQA.nodes.every(n=>n.disconnected||n.ended)`),'Cancelled feedback has no connected active sound nodes');
    await touchStart();await pause(50);await evaluate(`window.dispatchEvent(new Event('blur'))`);await touchEnd();await pause(70);
    await check(evaluate(`!training.pressed&&__feedbackQA.vibrations.at(-1)===0`),'Window blur cancels training and stops vibration');
    await touchStart();await pause(50);await evaluate(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));`);await touchEnd();await pause(70);
    await check(evaluate(`!training.pressed&&__feedbackQA.vibrations.at(-1)===0`),'Background transition cancels hold and feedback');
  });
  await scenario('independent preferences and same training result', async () => {
    await prefs(false,true);await manual();await clearLog();await hold();await pause(60);
    await equal(soundCount,0,'Sound off suppresses all press, gold and result sound nodes');
    await equal(`${positiveVibrations}.length`,3,'Haptics stay enabled when sound is off');
    await prefs(true,false);await manual();await clearLog();await hold();await pause(60);
    await check(evaluate(`${soundCount}>0`),'Sound stays enabled when haptics are off');
    await equal(`${positiveVibrations}.length`,0,'Haptics off sends no positive vibration pattern');
    await prefs(true,true,0);await manual();await clearLog();await hold();await pause(60);
    await equal(soundCount,0,'Zero volume schedules no audible oscillator cue');
    await check(evaluate(`${positiveVibrations}.length>0`),'Zero sound volume does not disable haptics');
    await prefs();await manual();await hold();await pause(300);await hold();await waitFor('!training&&state.trainingRecords.length===1','sound-on checkout');
    const withFeedback=await evaluate('JSON.stringify(state.trainingRecords[0].training)');
    await prefs(false,false);await manual();await hold();await pause(300);await hold();await waitFor('!training&&state.trainingRecords.length===1','silent checkout');
    await equal('JSON.stringify(state.trainingRecords[0].training)',withFeedback,'Feedback preferences do not alter training numbers');
    await prefs(false,true,.2);await cdp('Page.reload');await waitFor(`!!window.FitnessFeedback && typeof state!=='undefined'`,'reloaded preferences');
    await equal('FitnessFeedback.preferences()', {sound:false,haptics:true,volume:.2}, 'Sound, haptics and volume persist after reload');
    await equal('__feedbackQA.contexts.length',0,'Reload still does not autoplay or create audio');
  });
  await scenario('settings controls and mobile layout',async()=>{
    await click('[data-action="settings"]');
    await equal(`document.querySelector('[data-feedback-toggle="sound"]').getAttribute('aria-checked')`,'false','Settings expose the saved sound switch state');
    await tap('[data-feedback-toggle="sound"]');await equal('FitnessFeedback.preferences().sound',true,'Touching the sound switch enables sound');
    await tap('[data-feedback-toggle="haptics"]');await equal('FitnessFeedback.preferences().haptics',false,'Haptic switch changes independently');
    await evaluate(`const volume=document.querySelector('#feedback-volume');volume.value='65';volume.dispatchEvent(new Event('input',{bubbles:true}));`);
    await equal('FitnessFeedback.preferences().volume',.65,'Volume slider updates its normalized preference');
    await check(evaluate(`document.querySelector('#feedback-volume-value').textContent.includes('65')`),'Volume label follows slider input');
    await clearLog();await tap('[data-feedback-preview]');await pause(80);
    await check(evaluate(`${soundCount}>0&&__feedbackQA.contexts[0].state==='running'`),'Try-feedback button plays real Web Audio from trusted touch');
    await equal(`${positiveVibrations}.length`,0,'Preview respects the disabled haptic preference');
    await shot('02-settings');
    for(const width of [320,390,430]){
      await viewport(width);await check(evaluate(`document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.sheet').scrollWidth<=document.querySelector('.sheet').clientWidth`),'Feedback settings have no horizontal overflow at '+width+'px');
      for(const selector of ['[data-feedback-toggle="sound"]','[data-feedback-toggle="haptics"]','[data-feedback-preview]']){const p=await point(selector);assert.ok(p.visible&&p.hit,'Reachable settings control '+selector+' at '+width);}
      if(width===320)await shot('settings-320');
    }
    await viewport(390);await click('[data-action="close"]');await prefs();await manual();await touchStart();await pause(40);await evaluate(`FitnessFeedback.setPreference('sound',false)`);await pause(50);
    await check(evaluate(`__feedbackQA.nodes.every(n=>n.disconnected||n.ended)`),'Switching sound off disconnects nodes already in flight');
    await touchEnd();await click('[data-action="leave-training"]');
  });
  await scenario('unsupported APIs degrade without stopping training',async()=>{
    const script=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`window.AudioContext=undefined;window.webkitAudioContext=undefined;Object.defineProperty(navigator,'vibrate',{configurable:true,value:undefined});`});
    await cdp('Page.reload');await waitFor(`!!window.FitnessFeedback&&typeof state!=='undefined'&&!FitnessFeedback.capabilities().audio`,'unsupported API fixture');
    await check(evaluate(`!FitnessFeedback.capabilities().audio&&!FitnessFeedback.capabilities().vibration`),'Capability check reports unavailable audio and vibration APIs');
    await click('[data-action="settings"]');await check(evaluate(`document.querySelector('#feedback-capability-note').textContent.length>0`),'Settings explain unsupported feedback capabilities');await shot('03-unsupported');
    await prefs();await manual();await hold();await pause(300);await hold();await waitFor('!training&&state.trainingRecords.length===1','unsupported API checkout');
    await equal('state.finishedMoves.length',1,'Training still settles once without sound or vibration APIs');
    await equal('__feedbackQA.contexts.length',0,'Unsupported browser never attempts to construct an audio context');
    await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});
  });
}

try {
  await mkdir(preview,{recursive:true});
  if(offline)assert.ok((await readFile(fileURLToPath(targetUrl))).length);else assert.ok((await fetch(targetUrl,{signal:AbortSignal.timeout(2500)})).ok);
  const profile=await mkdtemp(path.join(tmpdir(),'fitness-feedback-qa-'));
  chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let port;for(let n=0;n<80;n++){try{port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await pause(100)}}
  assert.ok(port,'Chrome started');const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Page.addScriptToEvaluateOnNewDocument',{source:instrumentation});
  if(offline){await cdp('Network.enable');await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});}
  await viewport(390);await cdp('Page.navigate',{url:targetUrl});await waitFor(`!!window.FitnessFeedback && !!document.querySelector('.scene') && typeof state!=='undefined'`,'feedback-enabled game');
  await runScenarios();await check(errors.length===0,'No JavaScript exceptions');
}catch(error){failures.push({scenario:'harness',error:error.stack||String(error)});}
finally{
  const report={targetUrl,offline,networkDisabled:offline,passed:checks.length,checks,failures,errors,browser:'Desktop Chrome mobile viewport and trusted touch emulation; real Web Audio nodes, instrumented vibration requests. Physical speakers and phone vibration motor are not verified.'};
  await writeFile(path.join(preview,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  if(ws?.readyState===WebSocket.OPEN)await cdp('Browser.close').catch(()=>{});if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();process.exitCode=failures.length||errors.length?1:0;
}
