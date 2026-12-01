import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Integration coverage for expanded exercises and smooth raster animations. All game state lives in
// a temporary Chrome profile. Set FITNESS_UI_URL=file:///... to run the same
// suite against the standalone HTML with the browser network disabled.
const project = fileURLToPath(new URL('../', import.meta.url));
const targetUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const offline = new URL(targetUrl).protocol === 'file:';
const preview = path.join(project, 'preview', offline ? 'expanded-exercises-offline' : 'expanded-exercises');
const original = ['bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown', 'pushups', 'dumbbell_bench_press', 'seated_cable_row', 'dumbbell_shoulder_press', 'dumbbell_bicep_curl', 'triceps_pushdown', 'dumbbell_lunges', 'lying_leg_curl', 'crunches'];
const added = ['dumbbell_lateral_raise', 'face_pull', 'barbell_romanian_deadlift', 'barbell_hip_thrust', 'leg_extensions', 'standing_calf_raise'];
const currentIds = [...original, ...added, 'pullups'];
const newIds = [...added, 'pullups'];
const checks = [], failures = [], errors = [], pending = new Map();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let chrome, ws, requestId = 0;

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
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
  const until = Date.now() + milliseconds;
  while (Date.now() < until) {
    if (await evaluate(expression).catch(() => false)) return;
    await pause(45);
  }
  throw new Error('Timed out: ' + description);
}
async function check(condition, name) { assert.ok(await condition, name); checks.push(name); }
async function equal(expression, expected, name) { assert.deepEqual(await evaluate(expression), expected, name); checks.push(name); }
async function screenshot(name) {
  await pause(240); // Let sheet/viewport transitions finish before visual review.
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(preview, name + '.png'), Buffer.from(shot.data, 'base64'));
}
async function scenario(name, run) {
  try { await run(); }
  catch (error) {
    failures.push({ scenario: name, error: error.stack || String(error) });
    console.error('FAIL: ' + name + '\n' + error.message);
    await screenshot('failure-' + failures.length).catch(() => {});
  } finally { await evaluate('closeOverlay()').catch(() => {}); }
}
async function click(selector) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing '+${JSON.stringify(selector)});el.click();})()`);
}
async function fill(selector, value) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing field');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
async function point(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center',behavior:'instant'})`);
  await pause(180);
  const p = await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing touch target');const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
  assert.ok(p.visible && p.hit, 'Unreachable touch target: ' + selector + ' ' + JSON.stringify(p));
  return { x: p.x, y: p.y, id: 1, radiusX: 3, radiusY: 3, force: 1 };
}
async function tap(selector) {
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await point(selector)] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(55);
}
async function hold(checkCue = false) {
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await point('#hold-button')] });
  const started = Date.now();
  let early;
  if (checkCue) {
    await pause(150);
    early = await evaluate('({edge:parseFloat(document.querySelector(".training-stage").style.getPropertyValue("--qte-edge")),color:document.querySelector(".training-stage").style.getPropertyValue("--qte-color")})');
    await pause(Math.max(0, 1100 - (Date.now() - started)));
    const golden = await evaluate('({edge:parseFloat(document.querySelector(".training-stage").style.getPropertyValue("--qte-edge")),color:document.querySelector(".training-stage").style.getPropertyValue("--qte-color"),phase:document.querySelector(".training-stage").dataset.qtePhase})');
    await check(golden.phase === 'release' && golden.edge > early.edge && golden.color !== early.color, 'Real touch hold thickens the pale edge into the golden release cue');
  }
  await pause(Math.max(0, 1210 - (Date.now() - started)));
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(85);
  await waitFor('!training?.resolving', 'manual completion delay');
}
async function viewport(width, height = 844) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
}
async function reset(id = null, skill = 0) {
  await evaluate(`closeOverlay();pendingTraining=null;state=freshState();state.eventState=FitnessEvents.createState('expanded-qa',state.day);state.eventState.daily.suppressed=true;${id ? `state.exercisePlan[0]=[${JSON.stringify(id)}];state.skills[EXERCISES.findIndex(e=>e.id===${JSON.stringify(id)})]=${skill};` : ''}resetPlanDraft();selectedDay=0;tab='home';setSceneMotion('auto');save();render();`);
}
async function selectExercises(day, ids) {
  await click('[data-tab="plan"]'); await click(`[data-day="${day}"]`);
  if (await evaluate(`draftPlan[${day}]!=='train'`)) await click('[data-plan-type="train"]');
  await click('[data-action="choose-exercises"]');
  for (const id of await evaluate('[...pickerState.ids]')) await click(`[data-pick-exercise="${id}"]`);
  for (const id of ids) await click(`[data-pick-exercise="${id}"]`);
  await tap('[data-action="apply-exercises"]');
}
async function importCode(code) {
  await click('[data-action="import"]');
  assert.ok(await evaluate(`document.querySelector('#import-code').maxLength<0||document.querySelector('#import-code').maxLength>=${code.length}`), 'Import text field must accept the complete share without truncating a real paste');
  await fill('#import-code', code); await click('[data-action="apply-import"]');
}
const current = () => evaluate('JSON.parse(JSON.stringify(state))');
const cloneExpression = expression => evaluate(`JSON.parse(JSON.stringify(${expression}))`);

async function runScenarios() {
  await scenario('appended catalog and picker', async () => {
    await reset();
    await equal('EXERCISES.map(e=>e.id)', currentIds, 'The original eighteen catalog indices remain stable; pullups are appended');
    await equal('state.skills', [20, 40, 20, ...Array(currentIds.length - 3).fill(0)], 'New characters have an independent skill for every current exercise');
    await check(await evaluate('state.prescriptionPlan.every(day=>Object.keys(day).length===EXERCISES.length)'), 'All seven days contain a complete independent prescription catalog');
    await click('[data-tab="plan"]'); await click('[data-action="choose-exercises"]');
    await equal('document.querySelectorAll(".picker-exercise").length', currentIds.length, 'The picker offers all nineteen exercises');
    for (const id of newIds) {
      await check(await evaluate(`(() => {const e=EXERCISES.find(e=>e.id===${JSON.stringify(id)}),row=document.querySelector('[data-pick-exercise="${id}"]');return row&&row.textContent.includes(e.nameZh)&&e.primaryMuscles.every(m=>row.textContent.includes(MUSCLES.labels[m]));})()`), 'Picker shows name and primary muscles: ' + id);
    }
    await screenshot('picker-19'); await click('[data-action="close"]');
    await selectExercises(0, added.slice(0, 5)); await tap('[data-action="save-plan"]');
    await selectExercises(2, [added[5], original[0]]); await tap('[data-action="save-plan"]');
    await equal('state.exercisePlan[0]', added.slice(0, 5), 'Five new exercises can be saved in the chosen order');
    await equal('state.exercisePlan[2]', [added[5], original[0]], 'The sixth new action can share a separate training day with an original action');
  });

  await scenario('units, per-action prescriptions, current and legacy shares', async () => {
    await reset(); await selectExercises(0, added.slice(0, 5)); await tap('[data-action="save-plan"]');
    await selectExercises(2, [added[5]]); await tap('[data-action="save-plan"]');
    for (let index = 0; index < added.length; index++) {
      const id = added[index], day = index < 5 ? 0 : 2;
      await click(`[data-day="${day}"]`); await tap(`[data-edit-prescription="${id}"]`);
      const profile = await cloneExpression(`TRAINING.profile(${JSON.stringify(id)})`);
      await check(profile.kind === 'weighted' && profile.unitLabel === (index === 0 ? 'kg/手' : 'kg'), 'Correct per-hand versus total/machine load unit: ' + id);
      await check(await evaluate(`!!document.querySelector('#prescription-load')&&document.querySelector('#overlay').textContent.includes(${JSON.stringify(profile.unitLabel)})`), 'Prescription editor renders the correct load field and unit: ' + id);
      await fill('#prescription-sets', '2'); await fill('#prescription-reps', '10'); await fill('#prescription-rir', '3');
      await fill('#prescription-load', String(profile.defaultLoad + profile.step));
      await tap('[data-action="apply-prescription"]'); await tap('[data-action="save-plan"]');
      await equal(`state.prescriptionPlan[${day}][${JSON.stringify(id)}]`, { sets: 2, reps: 10, load: profile.defaultLoad + profile.step, rir: 3 }, 'New action prescription is independently persisted: ' + id);
    }
    const expected = await cloneExpression('({week:state.week,exercisePlan:state.exercisePlan,prescriptionPlan:state.prescriptionPlan})');
    await click('[data-action="share"]');
    const code = await evaluate('document.querySelector("#share-code").value');
    await check(code.startsWith('JN3-'), 'An expanded current-catalog plan generates a JN3 share code');
    await check(code.length <= await evaluate('PLANS.maxShareLength'), 'Expanded JN3 shares fit the supported length limit');
    await click('[data-action="close"]'); await reset(); await click('[data-tab="plan"]'); await importCode(code);
    await equal('draftExercisePlan', expected.exercisePlan, 'JN3 import preserves new action order in a reviewable draft');
    await tap('[data-action="save-plan"]');
    await equal('({week:state.week,exercisePlan:state.exercisePlan,prescriptionPlan:state.prescriptionPlan})', expected, 'JN3 roundtrip preserves all seven days and the complete current prescriptions');

    await importCode('JN1-TRTRTRR'); await tap('[data-action="save-plan"]');
    await check(await evaluate('state.exercisePlan.every(day=>day.join(",")===PLANS.defaultIds.join(","))&&JSON.stringify(state.prescriptionPlan)===JSON.stringify(TRAINING.normalizePrescriptionPlan())'), 'Legacy JN1 imports the original default actions and current default prescriptions');
    const oldQ = expected.prescriptionPlan.map(day => Object.fromEntries(original.map(id => [id, day[id]])));
    oldQ[0].machine_chest_press = { sets: 2, reps: 10, load: 12.5, rir: 3 };
    const oldCode = 'JN3-' + Buffer.from(JSON.stringify({ w: 'TRTRTRR', p: Array.from({ length: 7 }, () => original.slice(0, 3)), q: oldQ })).toString('base64url');
    await importCode(oldCode); await tap('[data-action="save-plan"]');
    await equal('state.prescriptionPlan[0].machine_chest_press', oldQ[0].machine_chest_press, 'A complete twelve-action JN3 share retains its edited original prescription');
    await check(await evaluate(`${JSON.stringify(newIds)}.every(id=>state.prescriptionPlan.every(day=>JSON.stringify(day[id])===JSON.stringify(TRAINING.normalizePrescription(id))))`), 'Importing a twelve-action JN3 fills all later prescriptions with defaults');
    const eighteenQ = expected.prescriptionPlan.map(day => Object.fromEntries(currentIds.slice(0, 18).map(id => [id, day[id]])));
    const eighteenCode = 'JN3-' + Buffer.from(JSON.stringify({ w: 'TRTRTRR', p: Array.from({ length: 7 }, () => ['standing_calf_raise']), q: eighteenQ })).toString('base64url');
    await importCode(eighteenCode); await tap('[data-action="save-plan"]');
    await check(await evaluate('state.exercisePlan.every(day=>day.join(",")==="standing_calf_raise")&&state.prescriptionPlan.every(day=>JSON.stringify(day.pullups)===JSON.stringify(TRAINING.normalizePrescription("pullups")))'), 'A complete eighteen-action JN3 keeps its selected action and gains a default pullup prescription');
  });

  for (const id of currentIds) await scenario('decoded eight-frame pixel animation: ' + id, async () => {
    await reset(); await evaluate(`exerciseSheet(EXERCISES.findIndex(e=>e.id===${JSON.stringify(id)}))`);
    await waitFor(`(()=>{const actor=document.querySelector('#overlay .sprite-actor'),img=actor?.querySelector('.sprite-strip'),meta=actor&&ACTOR.meta(actor.dataset.spriteId);return !!meta&&img?.complete&&img.naturalWidth===meta.frames*meta.frameWidth})()`, 'new sprite decode');
    await check(await evaluate(`document.querySelector('#overlay .sprite-actor').dataset.exerciseId===${JSON.stringify(id)}&&document.querySelector('#overlay .sprite-actor').dataset.spriteId===${JSON.stringify(id)}`), 'Exercise detail uses its own sprite ID: ' + id);
    const frames = await evaluate(`(() => {const actor=document.querySelector('#overlay .sprite-actor'),img=actor.querySelector('.sprite-strip'),meta=ACTOR.meta(actor.dataset.spriteId);if(meta.frames!==8||img.naturalHeight!==meta.frameHeight)throw new Error('Expected eight-pose movement');const c=document.createElement('canvas');c.width=meta.frameWidth;c.height=meta.frameHeight;const ctx=c.getContext('2d',{willReadFrequently:true});return Array.from({length:meta.frames},(_,frame)=>{ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(img,frame*c.width,0,c.width,c.height,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data;let hash=2166136261,transparent=0,visible=0;for(let n=0;n<data.length;n++){hash=Math.imul(hash^data[n],16777619);if(n%4===3){if(data[n]===0)transparent++;else visible++;}}return {hash:hash>>>0,transparent,visible};});})()`);
    await check(new Set(frames.map(frame => frame.hash)).size === 8 && frames.every(frame => frame.transparent > 100 && frame.visible > 100), 'All eight raster poses are distinct, nonempty and transparent: ' + id);
    for (const [progress, frame] of [[0, 0], [2 / 14, 2], [4 / 14, 4], [0.5, 7], [1, 0]]) {
      await pause(140); await evaluate(`ACTOR.setProgress(document.querySelector('#overlay .sprite-actor'),${progress})`);
      await equal('Number(document.querySelector("#overlay .sprite-actor").dataset.frame)', frame, 'Progress selects raster frame ' + frame + ': ' + id);
    }
    await check(await evaluate(`(() => {const actor=document.querySelector('#overlay .sprite-actor'),meta=ACTOR.meta(actor.dataset.spriteId),box=actor.querySelector('.sprite-viewport').getBoundingClientRect(),img=actor.querySelector('.sprite-strip').getBoundingClientRect(),caption=document.querySelector('.movement-preview-label').getBoundingClientRect();return Math.abs(box.width/box.height-meta.frameWidth/meta.frameHeight)<.03&&Math.abs(img.width/box.width-meta.frames)<.03&&box.bottom<=caption.top+1&&!document.querySelector('.sprite-actor svg,.sprite-actor canvas');})()`), 'Sprite keeps its aspect ratio, eight-frame strip and separate caption: ' + id);
    await check(await evaluate(`(() => {const e=EXERCISES.find(e=>e.id===${JSON.stringify(id)}),panel=document.querySelector('[data-exercise-panel="${id}"]');return e.primaryMuscles.concat(e.secondaryMuscles).every(m=>panel.textContent.includes(MUSCLES.labels[m]));})()`), 'Exercise details list the source primary and secondary muscle labels: ' + id);
    if (offline) await check(await evaluate('document.querySelector("#overlay .sprite-strip").src.startsWith("data:image/")'), 'Offline new animation is embedded in the HTML: ' + id);
    await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),0.5)'); await screenshot('sprite-' + id);
  });

  await scenario('real-time eight-pose playback and unchanged training rhythm', async () => {
    await reset(); await evaluate('exerciseSheet(EXERCISES.findIndex(e=>e.id==="pullups"))');
    await waitFor('document.querySelector("#overlay .sprite-strip")?.complete&&document.querySelector("#overlay .sprite-strip")?.naturalWidth===2560', 'pullup sprite for playback sampling');
    await pause(240);
    const timeline = await evaluate(`new Promise(resolve=>{const actor=document.querySelector('#overlay .sprite-actor');ACTOR.setProgress(actor,null);const started=performance.now(),samples=[{frame:Number(actor.dataset.frame),time:0}];const observer=new MutationObserver(()=>samples.push({frame:Number(actor.dataset.frame),time:performance.now()-started}));observer.observe(actor,{attributes:true,attributeFilter:['data-frame']});setTimeout(()=>{observer.disconnect();resolve(samples)},2100)})`);
    await check(new Set(timeline.map(sample=>sample.frame)).size === 8, 'Live preview visits all eight authored poses without scripted progress');
    await check(timeline.length >= 13 && timeline.length <= 20, 'A 2.1-second sample contains a full 14-step movement cycle, rather than four held poses');
    await check(await evaluate('ACTOR.meta("pullups").durationMs===1800&&ACTOR.meta("pullups").sequence.length===14'), 'Authored movement cycle is 1.8 seconds with fourteen whole-pose steps');
    await check(await evaluate('document.querySelectorAll("#overlay .sprite-strip").length===1&&!document.querySelector("#overlay canvas,#overlay .sprite-actor svg")'), 'Smooth playback uses one raster strip without crossfade layers or geometry deformation');
  });

  for (const [offset, id] of added.entries()) await scenario('manual, auto and daily muscles: ' + id, async () => {
    const index = original.length + offset;
    await reset(id); await evaluate('FEEDBACK.setPreference("sound",true);FEEDBACK.setPreference("haptics",true)');
    await tap('[data-action="start-training"]');
    await check(await evaluate(`!!document.querySelector('[data-manual-move="${index}"]')&&!document.querySelector('[data-auto-move]')&&!!document.querySelector('#session-load')`), 'Unpractised action offers manual learning with weighted preparation: ' + id);
    await tap(`[data-manual-move="${index}"]`);
    await check(await evaluate(`document.querySelector('#overlay .sprite-actor').dataset.exerciseId===${JSON.stringify(id)}&&document.querySelector('.training-targets').textContent.includes(EXERCISES[${index}].primaryMuscles.map(m=>MUSCLES.labels[m])[0])`), 'Manual training renders the selected animation and target muscle: ' + id);
    await hold(offset === 0); await hold();
    await waitFor(`state.finishedMoves.includes(${index})`, 'new manual action settlement');
    const manual = await current(), record = manual.trainingRecords[0];
    await check(record?.exerciseId === id && record.mode === 'manual' && record.sets === 3 && manual.trainingRecords.length === 1 && manual.skills[index] === 20, 'Two real touch holds settle exactly three sets and twenty skill once: ' + id);
    await check(manual.skills.slice(0, 12).join(',') === [20, 40, 20, ...Array(9).fill(0)].join(','), 'New exercise learning leaves original skills unchanged: ' + id);
    await tap('[data-action="complete-training"]');
    await equal('state.done', true, 'Single-new-action training day can be completed: ' + id);
    const summary = await cloneExpression('MUSCLES.summarize(state.trainingRecords)');
    const muscleIds = await cloneExpression(`({primary:EXERCISES[${index}].primaryMuscles,secondary:EXERCISES[${index}].secondaryMuscles})`);
    assert.deepEqual(summary.primary.map(item => item.id).sort(), [...muscleIds.primary].sort());
    assert.deepEqual(summary.secondary.map(item => item.id).sort(), [...muscleIds.secondary].sort());
    await check(summary.totalSets === 3 && [...summary.primary, ...summary.secondary].every(item => item.sets === 3) && await evaluate('document.querySelector(".daily-muscles").dataset.totalSets==="3"'), 'Daily record keeps exact primary/secondary targets without double-counting sets: ' + id);
    if (offset === added.length - 1) await screenshot('completed-calf-muscles');
    await reset(id, 40); await tap('[data-action="start-training"]'); await tap(`[data-auto-move="${index}"]`);
    const auto = await current();
    await check(auto.trainingRecords.length === 1 && auto.trainingRecords[0].mode === 'auto' && auto.skills[index] === 60 && !await evaluate('!!document.querySelector("#hold-button")'), 'Forty skill unlocks automatic training without a QTE: ' + id);
    assert.deepEqual(auto.trainingRecords[0].training, record.training, 'Manual/auto numeric settlement differs for ' + id);
    checks.push('Manual and auto use identical training numbers: ' + id);
  });

  await scenario('selfweight pullups through learning, automatic training and plan sharing', async () => {
    await reset('pullups'); await tap('[data-action="start-training"]');
    await check(await evaluate(`TRAINING.profile('pullups').kind==='bodyweight'&&!!document.querySelector('[data-manual-move="18"]')&&!document.querySelector('[data-auto-move]')&&!document.querySelector('#session-load')`), 'Unpractised pullups use selfweight preparation without a kilogram load input or auto button');
    await check(await evaluate('document.querySelector("#overlay").textContent.includes("自重")'), 'Pullup preparation clearly labels selfweight');
    await tap('[data-manual-move="18"]');
    await check(await evaluate('document.querySelector("#overlay .sprite-actor").dataset.spriteId==="pullups"&&document.querySelector(".training-targets").textContent.includes("背阔肌")'), 'Manual pullups display their own animation and lat target');
    await hold(true); await hold();
    await waitFor('state.finishedMoves.includes(18)', 'pullup manual completion');
    const manual = await current(), record = manual.trainingRecords[0];
    await check(record?.exerciseId === 'pullups' && record.mode === 'manual' && record.sets === 3 && manual.trainingRecords.length === 1 && manual.skills[18] === 20, 'Pullup touch learning records three actual sets and one skill reward');
    await check(record.training.prescription.load === 0 && record.training.setResults.every(set=>set.load === 0 && set.reps > 0), 'Pullup recorded sets contain actual repetitions and no external kg');
    await tap('[data-action="complete-training"]');
    const summary = await cloneExpression('MUSCLES.summarize(state.trainingRecords)');
    assert.deepEqual(summary.primary.map(item=>item.id), ['lats']);
    assert.deepEqual(summary.secondary.map(item=>item.id).sort(), ['biceps','middle back']);
    await check(await evaluate('state.done&&document.querySelector(".daily-muscles").dataset.totalSets==="3"'), 'Pullup day completes with lat, biceps and mid-back accounting');
    await screenshot('pullups-completed');
    await reset('pullups', 40); await tap('[data-action="start-training"]'); await tap('[data-auto-move="18"]');
    const automatic = await current();
    assert.deepEqual(automatic.trainingRecords[0].training, record.training);
    await check(automatic.trainingRecords[0].mode === 'auto' && automatic.skills[18] === 60, 'Familiar pullups auto-complete with the exact same training outcome');
    await reset(); await selectExercises(0, ['pullups']); await tap('[data-action="save-plan"]');
    await tap('[data-edit-prescription="pullups"]');
    await check(await evaluate('!document.querySelector("#prescription-load")&&document.querySelector(".prescription-bodyweight").textContent.includes("自重")'), 'Pullup weekly prescription is selfweight as well');
    await fill('#prescription-sets','2'); await fill('#prescription-reps','6'); await fill('#prescription-rir','2');
    await tap('[data-action="apply-prescription"]'); await tap('[data-action="save-plan"]');
    await click('[data-action="share"]'); const code = await evaluate('document.querySelector("#share-code").value');
    await click('[data-action="close"]'); await reset(); await click('[data-tab="plan"]'); await importCode(code); await tap('[data-action="save-plan"]');
    await equal('state.exercisePlan[0]', ['pullups'], 'A shared pullup-only training day imports in the right order');
    await equal('state.prescriptionPlan[0].pullups', {sets:2,reps:6,load:0,rir:2}, 'Pullup set/rep/RIR choices survive a full JN3 UI roundtrip');
  });

  for (const legacyIds of [original, currentIds.slice(0, 18)]) await scenario(legacyIds.length + '-action save migration', async () => {
    await reset();
    const skills = Array.from({ length: legacyIds.length }, (_, i) => 10 + i * 5), laterIds = currentIds.slice(legacyIds.length);
    await evaluate(`(() => {const saved={...freshState(),money:543,habit:51,skills:${JSON.stringify(skills)}};saved.prescriptionPlan=saved.prescriptionPlan.map(day=>Object.fromEntries(${JSON.stringify(legacyIds)}.map(id=>[id,day[id]])));saved.prescriptionPlan[0].machine_chest_press={sets:2,reps:10,load:12.5,rir:3};saved.trainingProgress=Object.fromEntries(${JSON.stringify(legacyIds)}.map((id,i)=>[id,{factor:1.1,qualityStreak:1,sessions:i+2,growthCredit:.5}]));saved.exercisePlan[0]=['crunches'];saved.trainingRecords=[{type:'workout',exerciseId:'crunches',mode:'manual',sets:3}];saved.finishedMoves=[11];localStorage.setItem(STORAGE,JSON.stringify(saved));})()`);
    const origin = await evaluate('performance.timeOrigin'); await cdp('Page.reload');
    await waitFor(`performance.timeOrigin!==${origin}&&typeof state!=='undefined'&&state.money===543`, 'old save migration after reload');
    await equal('state.skills', [...skills, ...Array(laterIds.length).fill(0)], 'Old ' + legacyIds.length + ' skills keep their indices and values; later skills start at zero');
    await equal('state.prescriptionPlan[0].machine_chest_press', { sets: 2, reps: 10, load: 12.5, rir: 3 }, 'Migration retains the original edited prescription');
    await check(await evaluate(`${JSON.stringify(laterIds)}.every(id=>state.prescriptionPlan.every(day=>JSON.stringify(day[id])===JSON.stringify(TRAINING.normalizePrescription(id)))&&JSON.stringify(state.trainingProgress[id])===JSON.stringify({factor:1,qualityStreak:0,sessions:0}))`), 'Old save receives default prescriptions and fresh progress for every later action');
    await check(await evaluate(`${JSON.stringify(legacyIds)}.every((id,i)=>state.trainingProgress[id].factor===1.1&&state.trainingProgress[id].sessions===i+2&&state.trainingProgress[id].growthCredit===.5)`), 'Migration preserves every original action strength and session record');
    await check(await evaluate('state.money===543&&state.habit===51&&state.day===8&&state.finishedMoves.join(",")==="11"&&state.trainingRecords[0].exerciseId==="crunches"&&state.exercisePlan[0][0]==="crunches"'), 'Money, habit, day, chosen exercise and completed record survive migration');
  });

  await scenario('narrow mobile layouts and short training viewport', async () => {
    for (const width of [320, 390, 430]) {
      await viewport(width); await reset(); await click('[data-tab="plan"]'); await click('[data-action="choose-exercises"]');
      await check(await evaluate('document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth+1'), 'Nineteen-action picker has no horizontal overflow at ' + width + 'px');
      await point('[data-pick-exercise="pullups"]'); await point('[data-action="apply-exercises"]');
      checks.push('Last new action and picker apply remain touch-reachable at ' + width + 'px');
      await screenshot('picker-' + width); await click('[data-action="close"]');
      await evaluate('exerciseSheet(EXERCISES.findIndex(e=>e.id==="barbell_hip_thrust"))');
      await waitFor('(()=>{const actor=document.querySelector("#overlay .sprite-actor"),meta=actor&&ACTOR.meta(actor.dataset.spriteId);return !!meta&&actor.querySelector(".sprite-strip")?.naturalWidth===meta.frames*meta.frameWidth})()', 'hip thrust mobile image');
      await check(await evaluate('document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector("#overlay .sprite-viewport").getBoundingClientRect().right<=innerWidth+1'), 'New large-equipment animation fits ' + width + 'px');
      await screenshot('hip-thrust-' + width); await click('[data-action="close"]');
    }
    await viewport(320, 568); await reset('barbell_hip_thrust'); await tap('[data-action="start-training"]'); await tap('[data-manual-move="15"]');
    await point('#hold-button'); await check(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), 'Manual hold button remains reachable on a 320×568 viewport');
    await screenshot('manual-short-screen'); await viewport(390);
  });
}

try {
  await mkdir(preview, { recursive: true });
  const profile = await mkdtemp(path.join(tmpdir(), 'fitness-expanded-qa-'));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let n = 0; n < 80; n++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await pause(100); }
  }
  if (!port) throw new Error('Chrome did not start; configure CHROME_PATH if needed');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id); clearTimeout(request.timer); pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  if (offline) {
    await cdp('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
    await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  }
  await viewport(390); await cdp('Page.navigate', { url: targetUrl });
  await waitFor('!!window.FitnessQTE&&!!window.FitnessActor&&typeof state!=="undefined"&&!!document.querySelector(".scene")', 'game loaded');
  await runScenarios();
  await check(errors.length === 0, 'No JavaScript runtime errors during the expanded-action scenarios');
} catch (error) { failures.push({ scenario: 'harness', error: error.stack || String(error) }); }
finally {
  const report = { targetUrl, offline, networkDisabled: offline, passed: checks.length, checks, failures, errors, browser: 'Desktop Chrome with mobile viewport and real CDP touch events; not physical-device or actual speaker/motor validation' };
  await writeFile(path.join(preview, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ targetUrl, passed: checks.length, failures, errors, report: path.join(preview, 'verification.json') }, null, 2));
  if (ws?.readyState === WebSocket.OPEN) await cdp('Browser.close').catch(() => {});
  if (ws) ws.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  process.exitCode = failures.length || errors.length ? 1 : 0;
}
