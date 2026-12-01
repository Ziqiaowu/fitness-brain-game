import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Isolated mobile plan regression. Uses a temporary Chrome profile, actual
// touch input for interaction checks, and only repository-owned static files.
const project = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(project, 'dist');
const preview = path.join(project, 'preview');
const baseUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const exportPath = process.argv.find(value => value.startsWith('--export='))?.slice(9) || path.join(project, '..', '移动端UI原型.html');
const checks = [], failures = [], errors = [], skipped = [];
const pending = new Map();
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let server, chrome, ws, nextId = 0;

async function ensureServer() {
  try {
    const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
    if (response.ok) return;
  } catch { /* Reuse an existing preview, otherwise serve only localhost. */ }
  const url = new URL(baseUrl);
  if (url.hostname !== '127.0.0.1') throw new Error('Preview unavailable: ' + baseUrl);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.txt': 'text/plain' };
  server = createServer(async (request, response) => {
    try {
      const requested = decodeURIComponent(new URL(request.url, baseUrl).pathname);
      const file = path.resolve(dist, '.' + (requested === '/' ? '/index.html' : requested));
      if (!file.startsWith(dist + path.sep)) { response.writeHead(403).end(); return; }
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      response.end(content);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(url.port || 80), '127.0.0.1', resolve);
  });
}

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
    await pause(50);
  }
  throw new Error('Timed out: ' + description);
}

async function check(condition, name) {
  assert.ok(await condition, name);
  checks.push(name);
}

async function scenario(name, run) {
  try { await run(); }
  catch (error) {
    failures.push({ scenario: name, error: error.stack || String(error) });
    console.error('FAIL: ' + name + '\n' + error.message);
    await screenshot('plans-failure-' + failures.length).catch(() => {});
    await evaluate('closeOverlay()').catch(() => {});
  }
}

async function click(selector) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element: '+${JSON.stringify(selector)});el.click()})()`);
}

async function fill(selector, value) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing field');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}

async function buttonPoint(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center',behavior:'instant'})`);
  await pause(230);
  return evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element');const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
}

async function tap(selector) {
  const point = await buttonPoint(selector);
  assert.ok(point.visible && point.hit, 'Touch target unreachable: ' + selector + ' ' + JSON.stringify(point));
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(45);
}

async function holdOnce() {
  const point = await buttonPoint('#hold-button');
  assert.ok(point.visible && point.hit, 'Manual timing button is reachable');
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 2, force: 1 }] });
  await pause(1210);
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(80);
  await waitFor("!training?.resolving", "manual feedback resolved");
}

async function viewport(width, height = 844) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
}

async function screenshot(name) {
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(preview, name + '.png'), Buffer.from(shot.data, 'base64'));
}

const current = () => evaluate('JSON.parse(JSON.stringify(state))');
const summary = () => evaluate('FitnessMuscles.summarize(state.trainingRecords)');
const close = () => click('#overlay [data-action="close"]');

async function reset(overrides = {}) {
  await evaluate(`(() => {closeOverlay();pendingTraining=null;state=Object.assign(freshState(),${JSON.stringify(overrides)});state.skills=PLANS.normalizeSkills(state.skills);
    // Plan regressions exercise the real event UI with a known non-injury seed.
    // Risk branches have their own event suite; do not let random recovery
    // restrictions silently turn a completed-plan fixture into a partial day.
    let safeSeed=null;
    for(let n=0;n<100000;n++){
      const candidate='plans-safe-'+n;
      if(Object.keys(FitnessEvents.EVENTS).every(eventId=>EXERCISES.every(exercise=>FitnessEvents.roll(candidate,state.day,eventId,exercise.id)>=FitnessEvents.riskFor('balanced')))){safeSeed=candidate;break;}
    }
    if(!safeSeed)throw new Error('No deterministic plan fixture seed');
    state.eventState=FitnessEvents.createState(safeSeed,state.day);
    resetPlanDraft();selectedDay=dayIndex();tab='home';save();render();})()`);
}

// An event can appear before any selected exercise, not only the old default
// pulldown. Resolve it through the actual choice button before expecting the
// load/RIR preparation sheet; never bypass the production event gate.
async function awaitPreparation(index) {
  await waitFor('!!document.querySelector("[data-event-choice]") || !!document.querySelector("[data-manual-move]")', 'event or exercise preparation');
  if (await evaluate('!!document.querySelector("[data-event-choice]")')) {
    await check(await evaluate(`document.querySelectorAll('[data-event-choice]').length===3 && currentEventOffer()?.exerciseId===EXERCISES[${index}].id && !pendingTraining`), `Exercise ${index} presents its three-way event before preparation`);
    await tap('[data-event-choice="balanced"]');
    await check(await evaluate(`currentEventSelection()?.choice==='balanced' && currentEventSelection()?.exerciseId===EXERCISES[${index}].id`), `Exercise ${index} retains the balanced event selection`);
  }
  await waitFor(`pendingTraining?.i===${index} && document.querySelector('[data-manual-move]')?.dataset.manualMove==='${index}'`, 'correct exercise preparation');
}

async function completeNextAutomatically(index) {
  await click('[data-tab="home"]');
  await tap('[data-action="start-training"]');
  await awaitPreparation(index);
  await tap(`[data-auto-move="${index}"]`);
  await check(await evaluate(`state.finishedMoves.includes(${index}) && state.trainingRecords.some(record=>record.type==='workout' && record.exerciseId===EXERCISES[${index}].id)`), `Fixture really records exercise ${index} through preparation and automatic completion`);
  await evaluate('closeOverlay()');
}

async function selectExercises(day, ids) {
  await click('[data-tab="plan"]');
  await click(`[data-day="${day}"]`);
  if (await evaluate(`draftPlan[${day}]!=='train'`)) await click('[data-plan-type="train"]');
  await click('[data-action="choose-exercises"]');
  const existing = await evaluate('[...pickerState.ids]');
  for (const id of existing) await click(`[data-pick-exercise="${id}"]`);
  for (const id of ids) await click(`[data-pick-exercise="${id}"]`);
  await tap('[data-action="apply-exercises"]');
}

async function importCode(code) {
  await click('[data-action="import"]');
  await fill('#import-code', code);
  await click('[data-action="apply-import"]');
}

async function runScenarios() {
  await waitFor('!!window.FitnessPlans && typeof resetPlanDraft==="function" && typeof planIsDirty==="function"', 'plan integration available');
  const defaults = ['bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown'];
  const exerciseCount = await evaluate('EXERCISES.length');

  await scenario('default workout and new-exercise skills', async () => {
    await reset();
    const saved = await current();
    await check(saved.version === 4 && saved.exercisePlan.length === 7 && saved.exercisePlan.every(ids => JSON.stringify(ids) === JSON.stringify(defaults)), 'Default weekday selections preserve the original three exercises');
    await check(saved.prescriptionPlan.length === 7 && saved.prescriptionPlan.every(day => Object.keys(day).length === exerciseCount && Object.values(day).every(p => p.sets === 3 && p.reps === 8 && p.rir === 2)), 'Default prescriptions cover the whole exercise catalog independently for seven days');
    await check(saved.skills.length === exerciseCount && saved.skills.slice(0, 3).join(',') === '20,40,20' && saved.skills.slice(3).every(skill => skill === 0), 'New catalog skills start at zero and preserve original skill values');
    await check(await evaluate('document.querySelectorAll(".exercise-chip").length===3 && todayIndices().join(",")==="0,1,2"'), 'Home and executable default plan show three exercises, not the whole catalog');
  });

  await scenario('single new exercise through manual completion and next day', async () => {
    await reset();
    await selectExercises(0, ['crunches']);
    await tap('[data-action="save-plan"]');
    await check((await current()).exercisePlan[0].join(',') === 'crunches', 'Saving a one-exercise plan changes today to crunches');
    await screenshot('plans-single-crunches');
    await click('[data-tab="home"]');
    await check(await evaluate('document.querySelectorAll(".exercise-chip").length===1 && document.querySelector(".exercise-chip").textContent.includes("卷腹") && todayIndices().join(",")==="11"'), 'Home uses the chosen one-exercise plan');
    await tap('[data-action="start-training"]');
    await awaitPreparation(11);
    await check(await evaluate('document.querySelector("[data-manual-move]")?.dataset.manualMove==="11" && !document.querySelector("[data-auto-move]") && !document.querySelector("#hold-button") && document.querySelector(".selfweight-label").textContent.includes("自重")'), 'New exercise first opens the bodyweight training preparation sheet without auto mode');
    await tap('[data-manual-move="11"]');
    await check(await evaluate('!!document.querySelector("#hold-button") && !document.querySelector("[data-auto-move]") && document.querySelector(".training-top").textContent.includes("1 / 1") && document.querySelector(".training-targets").textContent.includes("腹肌")'), 'Unfamiliar crunches open manual training with the correct one-exercise denominator');
    await screenshot('plans-crunches-manual');
    await holdOnce(); await holdOnce();
    await tap('[data-action="complete-training"]');
    let totals = await summary();
    let saved = await current();
    await check(totals.totalSets === 3 && totals.exerciseCount === 1 && totals.primary.length === 1 && totals.primary[0].id === 'abdominals' && totals.secondary.length === 0, 'Crunches-only completion records exactly three abdominal sets');
    await check(saved.done && saved.habit === 42 && saved.skills[11] === 20 && saved.skills.slice(0, 3).join(',') === '20,40,20', 'Single-exercise day awards habit once and changes only the practiced skill');
    await check(await evaluate('document.querySelector(".muscle-score small").textContent.trim()==="/ 1"'), 'Daily summary uses the saved one-exercise denominator');
    await screenshot('plans-crunches-completed');
    await evaluate('completeTraining();completeTraining();');
    await check((await current()).habit === 42 && (await summary()).totalSets === 3, 'Repeated completion cannot duplicate the one-exercise reward');
    await close(); await tap('[data-action="next-day"]'); await tap('[data-action="advance-day"]');
    saved = await current();
    await check(saved.day === 9 && saved.money === 825 && saved.trainingRecords.length === 0 && !saved.done, 'Single-exercise day advances and clears current-day completion');
    await check(saved.trainingHistory.length === 1 && saved.trainingHistory[0].plannedExercises.join(',') === 'crunches', 'History freezes the completed one-exercise plan');
    await click('[data-tab="growth"]'); await click('[data-action="previous-muscles"]');
    await check(await evaluate('document.querySelector(".muscle-score small").textContent.trim()==="/ 1" && document.querySelector(".daily-muscles").dataset.totalSets==="3"'), 'History keeps its original planned count after the day changes');
    await close();
  });

  await scenario('picker filtering, limits and cancellation', async () => {
    await reset(); await click('[data-tab="plan"]'); await click('[data-action="choose-exercises"]');
    await click('[data-exercise-filter="核心"]');
    await check(await evaluate('document.querySelectorAll(".picker-exercise").length===1 && !!document.querySelector("[data-pick-exercise=crunches]")'), 'Core category shows only core exercises');
    await click('[data-exercise-filter="全部"]'); await fill('#exercise-search', '前臂');
    await check(await evaluate('document.querySelectorAll(".picker-exercise").length===1 && !!document.querySelector("[data-pick-exercise=dumbbell_bicep_curl]")'), 'Search finds exercises by auxiliary muscle label');
    await fill('#exercise-search', '不存在的动作');
    await check(await evaluate('!!document.querySelector(".picker-empty") && pickerState.ids.length===3'), 'Empty search does not clear selected exercises');
    await fill('#exercise-search', '');
    await click('[data-pick-exercise="pushups"]'); await click('[data-pick-exercise="dumbbell_bench_press"]');
    await click('[data-pick-exercise="crunches"]');
    await check(await evaluate('pickerState.ids.length===5 && !pickerState.ids.includes("crunches") && document.querySelector(".picker-count").textContent.includes("5 / 5")'), 'Picker refuses a sixth exercise');
    for (const id of await evaluate('[...pickerState.ids]')) await click(`[data-pick-exercise="${id}"]`);
    await check(await evaluate('pickerState.ids.length===0 && document.querySelector("[data-action=apply-exercises]").disabled'), 'Empty exercise selection cannot be applied');
    await click('[data-pick-exercise="crunches"]'); await close();
    await check(await evaluate('!planIsDirty() && draftExercisePlan[0].join(",")===state.exercisePlan[0].join(",")'), 'Cancelling the picker discards its selections');
    await selectExercises(0, ['crunches']); await click('[data-remove-exercise="crunches"]');
    await check(await evaluate('draftExercisePlan[0].join(",")==="crunches"'), 'Plan list cannot remove the final required exercise');
  });

  await scenario('weekday isolation and execution order', async () => {
    await reset({ skills: [60, 60, 60, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
    await selectExercises(2, ['crunches']);
    await click('[data-day="0"]');
    await check(await evaluate(`draftExercisePlan[0].join(',')===${JSON.stringify(defaults.join(','))} && draftExercisePlan[2].join(',')==='crunches'`), 'Changing Wednesday leaves Monday independent');
    await click('[data-move-down="0"]'); await tap('[data-action="save-plan"]');
    await check((await current()).exercisePlan[0].join(',') === 'machine_chest_press,bodyweight_squat,wide_grip_lat_pulldown', 'Save preserves reordered exercise IDs');
    await click('[data-tab="home"]'); await tap('[data-action="start-training"]');
    await awaitPreparation(1);
    await check(await evaluate('document.querySelector("[data-auto-move]")?.dataset.autoMove==="1"'), 'First executable action follows the reordered chest press');
    await tap('[data-auto-move="1"]'); await tap('[data-action="continue-training"]');
    await awaitPreparation(0);
    await check(await evaluate('document.querySelector("[data-auto-move]")?.dataset.autoMove==="0"'), 'Second executable action follows reordered squat');
    await tap('[data-auto-move="0"]'); await tap('[data-action="continue-training"]'); await awaitPreparation(2); await tap('[data-auto-move="2"]'); await tap('[data-action="complete-training"]');
    await check((await current()).trainingRecords.map(record => record.exerciseId).join(',') === 'machine_chest_press,bodyweight_squat,wide_grip_lat_pulldown' && (await summary()).totalSets === 9, 'Completion order matches the saved plan without changing three-set accounting');
    await close();
  });

  await scenario('prescription editing, inline explanation and configured execution', async () => {
    await reset(); await click('[data-tab="plan"]');
    await tap('[data-edit-prescription="bodyweight_squat"]');
    await check(await evaluate('!document.querySelector("#prescription-load") && document.querySelector(".prescription-bodyweight").textContent.includes("自重") && state.prescriptionPlan[0].bodyweight_squat.load===0'), 'Bodyweight prescription editor uses selfweight without a kilogram input');
    await close();
    await selectExercises(0, ['machine_chest_press']);
    await tap('[data-edit-prescription="machine_chest_press"]');
    await fill('#prescription-sets', '2'); await fill('#prescription-reps', '10'); await fill('#prescription-load', '12.5'); await fill('#prescription-rir', '3');
    await tap('.prescription-help summary');
    await check(await evaluate('document.querySelector(".prescription-help").open && document.querySelector("#prescription-load").value==="12.5" && document.querySelector("#prescription-sets").value==="2" && document.querySelector("#prescription-reps").value==="10" && document.querySelector("#prescription-rir").value==="3"'), 'Inline RIR/RM explanation preserves every unsubmitted field');
    await close();
    await check(await evaluate('draftPrescriptionPlan[0].machine_chest_press.sets===3 && draftPrescriptionPlan[0].machine_chest_press.load===20'), 'Cancelling the editor leaves the saved prescription draft unchanged');
    await tap('[data-edit-prescription="machine_chest_press"]');
    await fill('#prescription-sets', '2'); await fill('#prescription-reps', '10'); await fill('#prescription-load', '12.5'); await fill('#prescription-rir', '3');
    await tap('[data-action="apply-prescription"]');
    await check(await evaluate('draftPrescriptionPlan[0].machine_chest_press.sets===2 && state.prescriptionPlan[0].machine_chest_press.sets===3 && draftPrescriptionPlan[2].machine_chest_press.sets===3 && document.querySelector(".plan-actions-heading").textContent.includes("1 个动作 · 2 组") && document.querySelector(".prescription-meta").textContent.includes("12.5 kg")'), 'Applied prescription changes only the selected weekday draft and updates its set total');
    await tap('[data-action="save-plan"]');
    await cdp('Page.reload');
    await waitFor('typeof state!=="undefined" && state.prescriptionPlan?.[0]?.machine_chest_press?.sets===2', 'saved prescription survives reload');
    await check(await evaluate('state.prescriptionPlan[0].machine_chest_press.reps===10 && state.prescriptionPlan[0].machine_chest_press.load===12.5 && state.prescriptionPlan[0].machine_chest_press.rir===3 && !planIsDirty()'), 'Saved sets, reps, load and RIR all survive reload');
    await tap('[data-action="start-training"]');
    await awaitPreparation(1);
    await check(await evaluate('pendingTraining.prescription.sets===2 && document.querySelector("#session-load").value==="12.5" && document.querySelector("#session-reps").value==="10" && document.querySelector("#session-rir").value==="3"'), 'Training preparation reads every saved prescription field');
    await tap('[data-auto-move="1"]'); await tap('[data-action="complete-training"]');
    await check((await summary()).totalSets === 2 && (await current()).habit === 42 && await evaluate('state.trainingRecords[0].training.prescription.sets===2 && state.trainingRecords[0].training.prescription.load===12.5'), 'Configured two-set workout records two actual sets and one habit reward');
    await close(); await click('[data-tab="plan"]');
    await check(await evaluate('document.querySelector("[data-edit-prescription]").disabled'), 'Completed day locks the prescription editor');
  });

  await scenario('unsaved draft remains explicit across tabs', async () => {
    await reset(); await selectExercises(0, ['crunches']);
    await check(await evaluate('planIsDirty() && document.querySelector(".plan-save-hint").textContent.includes("草稿")'), 'Unsaved plan clearly displays draft status');
    await click('[data-tab="food"]'); await click('[data-tab="home"]');
    await check(await evaluate('document.querySelectorAll(".exercise-chip").length===3'), 'Unsaved plan does not change active home workout');
    await click('[data-tab="plan"]');
    await check(await evaluate('planIsDirty() && draftExercisePlan[0].join(",")==="crunches" && document.querySelector(".planned-exercise").dataset.plannedId==="crunches"'), 'Draft choices survive navigation between tabs');
    await click('[data-action="share"]');
    await check(await evaluate('document.querySelector("#overlay").hidden && document.querySelector("#toast").textContent.includes("先保存")'), 'Share asks to save the draft before generating a code');
    await tap('[data-action="save-plan"]');
    await check(await evaluate('!planIsDirty() && state.exercisePlan[0].join(",")==="crunches"'), 'Saving makes the retained draft active');
  });

  await scenario('started-day locking and future editing', async () => {
    await reset({ skills: [60, 60, 60] }); await completeNextAutomatically(0);
    await click('[data-tab="plan"]'); await click('[data-day="0"]');
    await check(await evaluate('document.querySelector("[data-action=choose-exercises]").disabled && [...document.querySelectorAll("[data-plan-type],[data-move-up],[data-move-down],[data-remove-exercise],[data-edit-prescription]")].every(button=>button.disabled)'), 'Partially completed day locks its type, selection, order and prescriptions');
    await evaluate('draftExercisePlan[0]=["crunches"];'); await click('[data-action="save-plan"]');
    await check((await current()).exercisePlan[0].join(',') === defaults.join(','), 'Save guard rejects a direct change to an already-started day');
    await evaluate('resetPlanDraft();render();');
    await selectExercises(2, ['crunches']); await tap('[data-action="save-plan"]');
    await check((await current()).exercisePlan[2].join(',') === 'crunches', 'Future day remains editable after today has started');
    await completeNextAutomatically(1); await completeNextAutomatically(2);
    await check(await evaluate('state.trainingRecords.length===3 && todayIndices().every(index=>state.finishedMoves.includes(index)) && !state.done'), 'All three planned exercises are actually recorded before completing the locked-day fixture');
    await tap('[data-action="start-training"]'); await close();
    await click('[data-tab="plan"]'); await click('[data-day="0"]');
    await check(await evaluate('state.done && document.querySelector("[data-action=choose-exercises]").disabled'), 'Completed day remains locked');
    await selectExercises(4, ['pushups']); await tap('[data-action="save-plan"]');
    await check((await current()).exercisePlan[4].join(',') === 'pushups', 'Future day remains editable after today is complete');
  });

  await scenario('JN3 roundtrip, JN1/JN2 compatibility and rejected payloads', async () => {
    await reset(); await selectExercises(0, ['crunches']); await selectExercises(2, ['pushups', 'bodyweight_squat']);
    await click('[data-edit-prescription="pushups"]');
    await fill('#prescription-sets', '2'); await fill('#prescription-reps', '12'); await fill('#prescription-rir', '3');
    await tap('[data-action="apply-prescription"]');
    await tap('[data-action="save-plan"]');
    const expected = await evaluate('JSON.parse(JSON.stringify({week:state.week,exercisePlan:state.exercisePlan,prescriptionPlan:state.prescriptionPlan}))');
    await click('[data-action="share"]');
    const code = await evaluate('document.querySelector("#share-code").value');
    await check(code.startsWith('JN3-'), 'New share codes use the JN3 format');
    await close(); await reset(); await click('[data-tab="plan"]'); await importCode(code);
    await check(await evaluate(`planIsDirty() && JSON.stringify(draftExercisePlan)===${JSON.stringify(JSON.stringify(expected.exercisePlan))} && JSON.stringify(draftPrescriptionPlan)===${JSON.stringify(JSON.stringify(expected.prescriptionPlan))} && state.exercisePlan[0].length===3 && state.prescriptionPlan[2].pushups.sets===3`), 'JN3 import fills reviewable action and prescription drafts without immediately changing active plans');
    await tap('[data-action="save-plan"]');
    const roundtrip = await current();
    await check(JSON.stringify(roundtrip.exercisePlan) === JSON.stringify(expected.exercisePlan) && JSON.stringify(roundtrip.week) === JSON.stringify(expected.week) && JSON.stringify(roundtrip.prescriptionPlan) === JSON.stringify(expected.prescriptionPlan), 'JN3 roundtrip preserves all weekdays, selections, order and prescription values');
    const legacy2 = 'JN2-' + Buffer.from(JSON.stringify({ w: 'TRTRTRR', p: expected.exercisePlan })).toString('base64url');
    await importCode(legacy2); await tap('[data-action="save-plan"]');
    await check(await evaluate(`JSON.stringify(state.exercisePlan)===${JSON.stringify(JSON.stringify(expected.exercisePlan))} && JSON.stringify(state.prescriptionPlan)===JSON.stringify(TRAINING.normalizePrescriptionPlan())`), 'JN2 preserves selected exercises while supplying default prescriptions');
    await importCode('jn1-trrtrtr'); await tap('[data-action="save-plan"]');
    await check((await current()).week.join(',') === 'train,rest,rest,train,rest,train,rest' && (await current()).exercisePlan.every(ids => ids.join(',') === defaults.join(',')) && await evaluate('JSON.stringify(state.prescriptionPlan)===JSON.stringify(TRAINING.normalizePrescriptionPlan())'), 'Legacy JN1 shares still import default exercises and prescriptions');
    const invalidPlan = Array.from({ length: 7 }, () => [...defaults]);
    invalidPlan[0] = ['unknown_exercise'];
    const unknown = 'JN2-' + Buffer.from(JSON.stringify({ w: 'TRTRTRR', p: invalidPlan })).toString('base64url');
    const invalidPrescriptions = structuredClone(expected.prescriptionPlan); invalidPrescriptions[0].crunches.sets = 99;
    const invalid3 = 'JN3-' + Buffer.from(JSON.stringify({ w: 'TRTRTRR', p: expected.exercisePlan, q: invalidPrescriptions })).toString('base64url');
    for (const invalid of ['JN2-?', unknown, invalid3]) {
      const before = await evaluate('JSON.stringify([state.week,state.exercisePlan,state.prescriptionPlan,draftPlan,draftExercisePlan,draftPrescriptionPlan])');
      await importCode(invalid);
      await check(await evaluate(`!document.querySelector('#overlay').hidden && JSON.stringify([state.week,state.exercisePlan,state.prescriptionPlan,draftPlan,draftExercisePlan,draftPrescriptionPlan])===${JSON.stringify(before)}`), 'Invalid share changes neither active plan nor draft: ' + (invalid === unknown ? 'unknown exercise' : invalid === invalid3 ? 'illegal JN3 prescription' : 'malformed payload'));
      await close();
    }
  });

  await scenario('v2 save migration expands skills and preserves legacy execution', async () => {
    await reset();
    await evaluate(`(() => {const saved={...freshState(),version:2,money:543,skills:[40,80,20],finishedMoves:[1],trainingRecords:[{type:'workout',exerciseId:'machine_chest_press',mode:'manual',sets:3}]};delete saved.exercisePlan;delete saved.prescriptionPlan;delete saved.trainingProgress;localStorage.setItem(STORAGE,JSON.stringify(saved));})()`);
    await cdp('Page.reload');
    await waitFor('typeof state!=="undefined" && state.version===4 && state.money===543', 'migrated v2 save');
    const saved = await current();
    await check(saved.skills.length === exerciseCount && saved.skills.slice(0, 3).join(',') === '40,80,20' && saved.skills.slice(3).every(skill => skill === 0), 'Old three-skill save expands to the current catalog without changing old values');
    await check(saved.exercisePlan.every(ids => ids.join(',') === defaults.join(',')) && saved.finishedMoves.join(',') === '1' && (await summary()).totalSets === 3, 'Migrated save keeps the original plan and actual completed exercise');
    await check(await evaluate('JSON.stringify(state.prescriptionPlan)===JSON.stringify(TRAINING.normalizePrescriptionPlan()) && Object.keys(state.trainingProgress).length===EXERCISES.length'), 'Legacy save receives default prescriptions and all exercise progress entries');
  });

  await scenario('import preserves a started day while applying the other weekdays', async () => {
    const imported = Array.from({ length: 7 }, () => ['crunches']);
    const code = 'JN2-' + Buffer.from(JSON.stringify({ w: 'RTRTRTR', p: imported })).toString('base64url');
    for (const completed of [false, true]) {
      await reset({ skills: [60, 60, 60] });
      await completeNextAutomatically(0);
      if (completed) {
        await completeNextAutomatically(1); await completeNextAutomatically(2);
        await tap('[data-action="start-training"]'); await close();
      }
      await check(await evaluate(`state.done===${completed} && state.trainingRecords.length===${completed ? 3 : 1}`), `Import fixture is truly ${completed ? 'completed' : 'partially completed'} before applying another plan`);
      const before = await current();
      await click('[data-tab="plan"]'); await importCode(code);
      await check(await evaluate(`draftPlan[0]==='train' && draftExercisePlan[0].join(',')===${JSON.stringify(defaults.join(','))} && draftExercisePlan.slice(1).every(ids=>ids.join(',')==='crunches') && draftPlan.slice(1).join(',')==='train,rest,train,rest,train,rest'`), `Import preserves ${completed ? 'completed' : 'partially completed'} today and loads the other six days`);
      await tap('[data-action="save-plan"]');
      const saved = await current();
      await check(saved.exercisePlan[0].join(',') === defaults.join(',') && saved.exercisePlan.slice(1).every(ids => ids.join(',') === 'crunches') && JSON.stringify(saved.trainingRecords) === JSON.stringify(before.trainingRecords) && !await evaluate('planIsDirty()'), `Imported future days can save without rewriting ${completed ? 'completed' : 'partial'} training`);
    }
  });

  await scenario('starting with an unsaved today draft asks which arrangement to execute', async () => {
    await reset(); await selectExercises(0, ['crunches']); await selectExercises(2, ['pushups']);
    await click('[data-tab="home"]'); await tap('[data-action="start-training"]');
    await check(await evaluate('document.querySelector(".sheet-head").textContent.includes("今天的安排还没保存") && !document.querySelector(".training") && state.trainingRecords.length===0'), 'Starting training with a changed today draft stops for an explicit choice');
    await tap('[data-action="review-today-plan"]');
    await check(await evaluate('tab==="plan" && selectedDay===0 && planIsDirty() && draftExercisePlan[0].join(",")==="crunches" && draftExercisePlan[2].join(",")==="pushups"'), 'Review action returns to today without discarding either draft');
    await click('[data-tab="home"]'); await tap('[data-action="start-training"]'); await tap('[data-execute-saved="start-training"]');
    await awaitPreparation(0);
    await check(await evaluate('document.querySelector("[data-manual-move]")?.dataset.manualMove==="0" && !document.querySelector("#hold-button")'), 'Choosing the saved plan opens its training preparation before manual timing');
    await tap('[data-manual-move="0"]');
    await check(await evaluate(`!!document.querySelector('#hold-button') && training.i===0 && draftExercisePlan[0].join(',')===${JSON.stringify(defaults.join(','))} && draftExercisePlan[2].join(',')==='pushups' && planIsDirty()`), 'Executing saved training restores only today and preserves future drafts');
    await click('[data-action="leave-training"]');
    await reset({ day: 9 }); await selectExercises(1, ['crunches']); await selectExercises(2, ['pushups']);
    await click('[data-tab="home"]'); await tap('[data-action="rest"]');
    await check(await evaluate('document.querySelector(".sheet-head").textContent.includes("今天的安排还没保存") && !state.done'), 'Recovery also asks before ignoring an unsaved today draft');
    await tap('[data-execute-saved="rest"]');
    await check(await evaluate('state.done && state.habit===36 && draftPlan[1]==="rest" && draftExercisePlan[2].join(",")==="pushups" && planIsDirty()') && (await summary()).totalSets === 0, 'Executing saved recovery keeps future drafts and awards no strength sets');
    await close();
  });

  await scenario('narrow plan and picker layouts', async () => {
    const longPlan = ['wide_grip_lat_pulldown', 'seated_cable_row', 'dumbbell_shoulder_press', 'dumbbell_lunges', 'lying_leg_curl'];
    for (const width of [320, 390]) {
      await viewport(width, 740); await reset();
      await evaluate(`state.exercisePlan[0]=${JSON.stringify(longPlan)};resetPlanDraft();save();`);
      await click('[data-tab="plan"]');
      await check(await evaluate('document.documentElement.scrollWidth<=innerWidth && document.querySelector("#view").scrollWidth<=document.querySelector("#view").clientWidth'), `Plan has no horizontal overflow: ${width}px`);
      let point = await buttonPoint('[data-action="save-plan"]');
      await check(point.visible && point.hit, `Plan save button is reachable: ${width}px`);
      await evaluate('document.querySelector("#view").scrollTop=0');
      await screenshot(`plans-page-${width}`);
      await click('[data-action="choose-exercises"]');
      await check(await evaluate('document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth && document.documentElement.scrollWidth<=innerWidth'), `Picker has no horizontal overflow: ${width}px`);
      point = await buttonPoint('[data-action="apply-exercises"]');
      await check(point.visible && point.hit, `Picker apply button is reachable: ${width}px`);
      point = await buttonPoint('.sheet-actions [data-action="close"]');
      await check(point.visible && point.hit, `Picker cancel button is reachable: ${width}px`);
      await evaluate('document.querySelector(".sheet").scrollTop=0');
      await screenshot(`plans-picker-${width}`);
      await tap('.sheet-actions [data-action="close"]');
      await tap('[data-edit-prescription="dumbbell_shoulder_press"]');
      await fill('#prescription-load', '7'); await tap('.prescription-help summary');
      await check(await evaluate('document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth && document.documentElement.scrollWidth<=innerWidth && document.querySelector("#prescription-load").value==="7"'), `Prescription editor and expanded explanation fit without losing input: ${width}px`);
      point = await buttonPoint('[data-action="apply-prescription"]');
      await check(point.visible && point.hit, `Prescription apply button is reachable: ${width}px`);
      point = await buttonPoint('.sheet-actions [data-action="close"]');
      await check(point.visible && point.hit, `Prescription cancel button is reachable: ${width}px`);
      await evaluate('document.querySelector(".sheet").scrollTop=0');
      await screenshot(`plans-prescription-${width}`);
      await tap('.sheet-actions [data-action="close"]');
    }
  });

  let exportReady = false;
  try { exportReady = (await stat(exportPath)).isFile(); } catch { /* Export is optional until built. */ }
  if (exportReady) {
    await scenario('standalone plan selection and execution with HTTP blocked', async () => {
      await viewport(390);
      await cdp('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
      await cdp('Page.navigate', { url: pathToFileURL(path.resolve(exportPath)).href });
      await waitFor('!!window.FitnessPlans && typeof resetPlanDraft==="function" && !!document.querySelector(".scene")', 'offline plan app loaded');
      await evaluate('Promise.all([...document.images].map(image=>image.decode().catch(()=>{})))');
      await reset(); await selectExercises(0, ['crunches']); await tap('[data-action="save-plan"]');
      await check((await current()).exercisePlan[0].join(',') === 'crunches' && await evaluate('[...document.images].every(image=>image.complete&&image.naturalWidth>0&&image.src.startsWith("data:image/"))'), 'Offline export loads images and saves a custom exercise plan');
      await click('[data-tab="home"]'); await tap('[data-action="start-training"]'); await awaitPreparation(11); await tap('[data-manual-move="11"]'); await holdOnce(); await holdOnce(); await tap('[data-action="complete-training"]');
      await check((await summary()).totalSets === 3 && (await summary()).primary[0].id === 'abdominals' && (await current()).done, 'Offline custom plan completes manual training and abdominal accounting');
      await screenshot('plans-offline-crunches-completed');
    });
  } else skipped.push('Standalone export not present: ' + exportPath);
}

try {
  await mkdir(preview, { recursive: true });
  await ensureServer();
  const profile = await mkdtemp(path.join(tmpdir(), 'fitness-plans-qa-'));
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let attempt = 0; attempt < 80; attempt++) {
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
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await viewport(390); await cdp('Page.navigate', { url: baseUrl });
  await waitFor('!!document.querySelector(".scene") && !!window.FitnessMuscles', 'app loaded');
  await evaluate('Promise.all([...document.images].map(image=>image.decode().catch(()=>{})))');
  await runScenarios();
  await check(errors.length === 0, 'No JavaScript runtime errors');
} catch (error) {
  failures.push({ scenario: 'harness', error: error.stack || String(error) });
} finally {
  const report = { passed: checks.length, checks, failures, errors, skipped, browser: 'Desktop Chrome with mobile viewport and touch emulation; not physical-device validation' };
  await writeFile(path.join(preview, 'plans-verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (ws?.readyState === WebSocket.OPEN) await cdp('Browser.close').catch(() => {});
  if (ws) ws.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  process.exitCode = failures.length || errors.length ? 1 : 0;
}
