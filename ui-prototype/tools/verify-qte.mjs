import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Isolated browser profile: test fixtures never overwrite the player's save.
const project = fileURLToPath(new URL('../', import.meta.url));
const targetUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const offline = new URL(targetUrl).protocol === 'file:';
const preview = path.join(project, 'preview', offline ? 'qte-offline' : 'qte');
const checks = [], failures = [], errors = [], pending = new Map();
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
async function waitFor(expression, description, milliseconds = 7000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return;
    await pause(40);
  }
  throw new Error('Timed out: ' + description);
}
async function check(condition, name) { assert.ok(await condition, name); checks.push(name); }
async function equal(expression, expected, name) { assert.deepEqual(await evaluate(expression), expected, name); checks.push(name); }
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
  await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing element');el.click()})()`);
}
async function viewport(width, height = 844) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
}
async function fresh(extra = '') {
  await evaluate(`closeOverlay();pendingTraining=null;state=freshState();state.skills=EXERCISES.map(()=>0);state.exercisePlan[0]=['machine_chest_press'];state.prescriptionPlan[0].machine_chest_press={sets:2,reps:8,load:20,rir:2};state.eventState=FitnessEvents.createState('ui-regression',state.day);${extra};setSceneMotion('auto');resetPlanDraft();selectedDay=dayIndex();tab='home';save();render();`);
}
async function manual(extra = '') {
  await fresh(extra); await evaluate('weeklyResolveLife();startTraining()');
  await evaluate(`document.querySelector('[data-event-choice="balanced"]')?.click()`);
  await click('[data-manual-move]');
  await waitFor(`(()=>{const actor=document.querySelector('#overlay .sprite-actor'),img=actor?.querySelector('.sprite-strip'),meta=actor&&ACTOR.meta(actor.dataset.spriteId);return !!meta&&img?.complete&&img.naturalWidth===meta.frames*meta.frameWidth})()`, 'training sprite decode');
  await pause(210);
}
async function point() {
  await evaluate(`document.querySelector('#hold-button').scrollIntoView({block:'nearest',behavior:'instant'})`);
  return evaluate(`(()=>{const el=document.querySelector('#hold-button'),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,visible:r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
}
async function touchStart() {
  const p = await point(); assert.ok(p.visible && p.hit, 'Long-press button must be reachable');
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1, force: 1 }] });
}
async function touchEnd() { await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
async function hold(milliseconds = 1210) { await touchStart(); await pause(milliseconds); await touchEnd(); }
async function keyHold(key, code, milliseconds = 1210) {
  await evaluate(`document.querySelector('#hold-button').focus()`);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: code === 'Space' ? 32 : 13 });
  await pause(milliseconds);
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: code === 'Space' ? 32 : 13 });
}
const digest = () => evaluate('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])');

async function runScenarios() {
  await scenario('real touch timing and contour feedback', async () => {
    await manual();
    const before = await digest();
    await touchStart(); await pause(260);
    await check(evaluate(`training.pressed && training.value>0 && training.value<57`), 'Touch begins actual training hold');
    await check(evaluate(`getComputedStyle(document.querySelector('#overlay .sprite-viewport')).filter.includes('drop-shadow')`), 'White contour follows the clipped bitmap viewport');
    const thin = await evaluate(`parseFloat(document.querySelector('.training-stage').style.getPropertyValue('--qte-edge'))`);
    await equal(`document.querySelector('.training-stage').dataset.qtePhase`, 'hold', 'Early charge is labelled hold, not ready to release');
    await shot('01-thin-white'); await touchEnd(); await pause(80);
    await equal('training.rep', 0, 'Early release grants no rhythm repetition');
    await equal('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])', before, 'Early release does not spend or award training resources');
    await pause(360); await touchStart(); await pause(1060);
    await check(evaluate(`parseFloat(document.querySelector('.training-stage').style.getPropertyValue('--qte-edge'))>${thin}`), 'Outline visibly thickens as the timing window approaches');
    await equal(`document.querySelector('.training-stage').dataset.qtePhase`, 'release', 'Golden timing window is labelled release');
    await shot('02-thick-gold'); await touchEnd();
    await equal('training.rep', 1, 'Gold-window release completes exactly one rhythm repetition');
    await check(evaluate(`document.querySelector('#training-tip').textContent.includes('精准') && document.querySelector('#qte-label').textContent==='PERFECT'`), 'Success supplies visible text alongside the gold cue');
    await equal(`document.querySelector('.training-stage').dataset.qte`, 'success', 'Success retains its visual state for the first rhythm');
    await check(evaluate(`getComputedStyle(document.querySelector('#overlay .sprite-viewport')).animationName.includes('qte-success-outline')`), 'Successful release plays the short outline flash');
    await shot('03-perfect');
    await evaluate('releaseHold(false);releaseHold(false)');
    await equal('training.rep', 1, 'Duplicate release events cannot add extra repetitions');
    await pause(400); await hold(1550); await pause(60);
    await equal('training.rep', 1, 'Late release grants no extra repetition');
    await shot('04-late');
    await pause(400); await hold();
    await check(evaluate('training?.resolving && state.trainingRecords.length===0'), 'Last rhythm displays its flash before numerical settlement');
    await evaluate('beginHold();releaseHold(false);releaseHold(false)');
    await waitFor('state.trainingRecords.length===1 && !training', 'final rhythm checkout');
    await equal('state.finishedMoves.length', 1, 'Two successful rhythms settle exactly one exercise');
    const completed = await digest();
    await evaluate('releaseHold(false);beginHold();finishMove(1)');
    await equal('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])', completed, 'Repeated completion attempts cannot duplicate cost or growth');
    await shot('05-checkout');
  });

  await scenario('cancellation and input boundaries', async () => {
    await manual(); const before = await digest();
    await touchStart(); await pause(300);
    await cdp('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await pause(60);
    await check(evaluate(`!training.pressed && training.rep===0 && Number(document.querySelector('.timing-meter').getAttribute('aria-valuenow'))===0`), 'Pointer cancellation resets hold, rhythm count and visible meter');
    await check(evaluate(`!document.querySelector('.training-stage').dataset.qte && !document.querySelector('.training-stage').style.getPropertyValue('--qte-edge')`), 'Cancellation removes stale golden outline state');
    await touchStart(); await pause(280); await evaluate(`window.dispatchEvent(new Event('blur'))`); await touchEnd();
    await check(evaluate('!training.pressed && training.rep===0'), 'Window blur cancels active hold without credit');
    await touchStart(); await pause(280);
    await evaluate(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));`);
    await touchEnd();
    await check(evaluate('!training.pressed && training.rep===0'), 'Background visibility transition cancels active hold without credit');
    await equal('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])', before, 'All cancelled paths leave session economy and growth unchanged');
    await hold(1930); await pause(50);
    await check(evaluate('!training.pressed && training.rep===0'), 'Holding past the full bar ends as a miss, not a success');
    await click('[data-action="leave-training"]');
    await check(evaluate('!training && !document.querySelector(".training-stage")'), 'Leaving training removes its interaction and glow surface');
  });

  await scenario('pending success cancellation and PR', async () => {
    await manual(); await hold(); await pause(400); await hold();
    await check(evaluate('!!training?.resolving'), 'Final success has a short protected feedback interval');
    await click('[data-action="leave-training"]'); await pause(350);
    await equal('state.trainingRecords.length', 0, 'Leaving during protected feedback cancels delayed checkout');
    await manual(); await click('[data-action="leave-training"]');
    await evaluate('closeOverlay();state.done=true;state.fatigue=0;save();tab="growth";render();');
    await click('[data-action="pr"]'); await click('[data-action="start-pr"]'); await pause(230);
    await hold(await evaluate('training.timing.durationMs*training.timing.center/100'));
    await check(evaluate(`training?.resolving && document.querySelector('.training-stage').dataset.qte==='success'`), 'PR uses the same successful QTE feedback before checkout');
    await waitFor('state.prAttemptDay===state.day && !training', 'PR checkout');
    const once = await digest(); await evaluate('releaseHold(false);beginHold();'); await pause(300);
    await equal('JSON.stringify([state.trainingRecords,state.fatigue,state.skills,state.trainingProgress,state.eventState.daily.spending])', once, 'PR delayed feedback cannot settle more than once');
  });

  await scenario('keyboard and reduced motion', async () => {
    await manual(); await keyHold(' ', 'Space'); await pause(400);
    await equal('training.rep', 1, 'Space supports the same timing judgment as touch');
    await keyHold('Enter', 'Enter');
    await waitFor('state.trainingRecords.length===1 && !training', 'keyboard checkout');
    await check(evaluate('state.finishedMoves.length===1'), 'Enter completes the same single workout');
    const keyboardResult = await evaluate('JSON.stringify(state.trainingRecords[0].training)');
    await manual(); await evaluate(`setSceneMotion('off')`);
    await touchStart(); await pause(1100);
    await check(evaluate(`document.documentElement.dataset.motion==='off' && document.querySelector('#overlay .sprite-actor').dataset.frame==='0'`), 'Menu animation preference keeps the sprite pose still during a hold');
    await check(evaluate(`getComputedStyle(document.querySelector('#overlay .sprite-viewport')).filter.includes('drop-shadow')`), 'Static contour remains an actionable timing cue with animation off');
    await touchEnd(); await pause(400); await hold();
    await waitFor('state.trainingRecords.length===1 && !training', 'motion-off checkout');
    await equal('JSON.stringify(state.trainingRecords[0].training)', keyboardResult, 'Animation preference cannot change workout numbers');
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await manual(); await hold();
    await check(evaluate(`!sceneMotionEnabled() && [...document.querySelectorAll('#overlay .training-stage, #overlay .training-stage *')].every(el=>getComputedStyle(el).animationName==='none')`), 'System reduced-motion disables success animation and keeps visual text');
    await pause(400); await hold();
    await waitFor('state.trainingRecords.length===1 && !training', 'reduced-motion checkout');
    await equal('JSON.stringify(state.trainingRecords[0].training)', keyboardResult, 'System reduced-motion preserves the same numerical checkout');
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  });

  await scenario('phone layouts and pixel frame geometry', async () => {
    for (const width of [320,390,430]) {
      await viewport(width); await manual();
      await check(evaluate(`document.documentElement.scrollWidth<=innerWidth && document.querySelector('.training').scrollWidth<=document.querySelector('.training').clientWidth`), 'No training horizontal overflow at ' + width + 'px');
      await check(evaluate(`(()=>{const actor=document.querySelector('#overlay .sprite-viewport'),image=actor.querySelector('img'),r=actor.getBoundingClientRect(),meta=ACTOR.meta(actor.closest('.sprite-actor').dataset.spriteId);return Math.abs(r.width/r.height-meta.frameWidth/meta.frameHeight)<.02 && Math.abs(image.getBoundingClientRect().width/r.width-meta.frames)<.02 && getComputedStyle(actor).overflow==='hidden'})()`), 'Contour retains one undistorted bitmap frame at ' + width + 'px');
      await touchStart(); await pause(1100); await shot('gold-' + width); await touchEnd(); await pause(400);
      await equal('training.rep', 1, 'Touch target and golden judgment work at ' + width + 'px');
    }
    await viewport(320,667); await manual(`state.exercisePlan[0]=['pushups'];state.skills[3]=0`);
    await check(evaluate(`(()=>{const actor=document.querySelector('#overlay .sprite-viewport').getBoundingClientRect(),caption=document.querySelector('.qte-cue').getBoundingClientRect();return actor.bottom<=caption.top+1})()`), 'Short-screen floor exercise stays above the separate feedback caption');
    await touchStart(); await pause(1100); await shot('floor-exercise-320x667'); await touchEnd();
    await equal('training.rep',1,'Short-screen floor exercise remains touch playable');
  });
}

try {
  await mkdir(preview, { recursive: true });
  if (offline) assert.ok((await readFile(fileURLToPath(targetUrl))).length);
  else assert.ok((await fetch(targetUrl, { signal: AbortSignal.timeout(2500) })).ok, 'Preview server must be running');
  const profile = await mkdtemp(path.join(tmpdir(), 'fitness-qte-qa-'));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let n=0;n<80;n++) { try { port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]; break; } catch { await pause(100); } }
  if (!port) throw new Error('Chrome did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
  await new Promise(resolve=>ws.addEventListener('open',resolve,{once:true}));
  ws.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.id&&pending.has(message.id)){const request=pending.get(message.id);clearTimeout(request.timer);pending.delete(message.id);message.error?request.reject(Error(JSON.stringify(message.error))):request.resolve(message.result);}
    if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);
  });
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}`});
  // Test both motion modes explicitly, independent of the host OS preference.
  // The reduced-motion scenario below switches this override to reduce.
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  if(offline){await cdp('Network.enable');await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});}
  await viewport(390); await cdp('Page.navigate',{url:targetUrl});
  await waitFor(`!!window.FitnessQTE && !!document.querySelector('.scene') && typeof state!=='undefined'`, 'QTE-enabled game');
  await runScenarios(); await check(errors.length===0,'No JavaScript exceptions');
} catch(error) { failures.push({scenario:'harness',error:error.stack||String(error)}); }
finally {
  const report={targetUrl,offline,networkDisabled:offline,passed:checks.length,checks,failures,errors,browser:'Desktop Chrome mobile viewport and touch emulation; not physical-device validation'};
  await writeFile(path.join(preview,'verification.json'),JSON.stringify(report,null,2)); console.log(JSON.stringify(report,null,2));
  if(ws?.readyState===WebSocket.OPEN)await cdp('Browser.close').catch(()=>{});if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();
  process.exitCode=failures.length||errors.length?1:0;
}
