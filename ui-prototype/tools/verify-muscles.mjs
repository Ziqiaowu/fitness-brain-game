import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// Standalone CDP regression. No npm packages, existing browser profile or
// production changes are needed. Screens are desktop Chrome emulation only.
const project = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(project, 'dist');
const preview = path.join(project, 'preview');
const baseUrl = process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const explicitExport = process.argv.find(value => value.startsWith('--export='))?.slice(9);
const exportPath = explicitExport || path.join(project, '..', '移动端UI原型.html');
const profile = await mkdtemp(path.join(tmpdir(), 'fitness-muscles-qa-'));
await mkdir(preview, { recursive: true });
const checks = [], failures = [], errors = [], skipped = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, chrome, ws, nextId = 0;
const pending = new Map();

async function ensureServer() {
  try {
    const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
    if (response.ok) return;
  } catch { /* Start a server only when no existing local preview is available. */ }
  const target = new URL(baseUrl);
  if (target.hostname !== '127.0.0.1') throw new Error('Preview unavailable: ' + baseUrl);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.txt': 'text/plain' };
  server = createServer(async (request, response) => {
    try {
      const requested = decodeURIComponent(new URL(request.url, baseUrl).pathname);
      const file = path.resolve(dist, '.' + (requested === '/' ? '/index.html' : requested));
      if (file !== dist && !file.startsWith(dist + path.sep)) {
        response.writeHead(403).end(); return;
      }
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      response.end(await readFile(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(target.port || 80), '127.0.0.1', resolve);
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

async function check(condition, name) {
  assert.ok(await condition, name);
  checks.push(name);
}

async function scenario(name, run) {
  try { await run(); }
  catch (error) {
    failures.push({ scenario: name, error: error.stack || String(error) });
    console.error('FAIL: ' + name + '\n' + error.message);
    await screenshot('muscles-failure-' + failures.length).catch(() => {});
    await evaluate('closeOverlay()').catch(() => {});
  }
}

async function waitFor(expression, description, milliseconds = 6000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return;
    await sleep(50);
  }
  throw new Error('Timed out: ' + description);
}

async function click(selector) {
  await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element: '+${JSON.stringify(selector)});el.click()})()`);
}

async function buttonPoint(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'center',behavior:'instant'})`);
  await sleep(240);
  return evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element');const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,hit:el.contains(document.elementFromPoint(x,y))}})()`);
}

async function tap(selector) {
  const point = await buttonPoint(selector);
  assert.ok(point.visible && point.hit, 'Touch target is reachable: ' + selector + ' ' + JSON.stringify(point));
  const touch = { x: point.x, y: point.y, id: 1, radiusX: 3, radiusY: 3, force: 1 };
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(40);
}

async function holdOnce() {
  const point = await buttonPoint('#hold-button');
  assert.ok(point.visible && point.hit, 'Manual timing button is reachable');
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 2, force: 1 }] });
  await sleep(1210);
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(80);
}

async function reset(overrides = {}) {
  await evaluate(`closeOverlay(); state=Object.assign(freshState(),${JSON.stringify(overrides)});state.skills=FitnessPlans.normalizeSkills(state.skills);resetPlanDraft();tab='home';save();render();`);
}

const current = () => evaluate('JSON.parse(JSON.stringify(state))');
const summary = () => evaluate('FitnessMuscles.summarize(state.trainingRecords)');
const close = () => click('#overlay [data-action="close"]');

async function viewport(width, height = 844) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
}

async function navigate(url) {
  await cdp('Page.navigate', { url });
  await waitFor('!!document.querySelector(".scene") && !!window.FitnessMuscleUI', 'muscle-enabled app');
  await evaluate('Promise.all([...document.images].map(image=>image.decode().catch(()=>{})))');
}

async function screenshot(name) {
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(preview, name + '.png'), Buffer.from(shot.data, 'base64'));
}

try {
  await ensureServer();
  chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await sleep(100); }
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
  await viewport(390); await navigate(baseUrl);

  await scenario('exercise details and map classifications', async () => {
    await reset();
    for (const [index, name, primaryGroup, secondaryNames] of [
      [0, '徒手深蹲', 'QUADS', ['臀肌', '腘绳肌']],
      [1, '坐姿器械推胸', 'CHEST', ['肩部', '肱三头肌']],
      [2, '宽握颈前高位下拉', 'LATS', ['肱二头肌', '中背部', '肩部']]
    ]) {
      await click(`[data-exercise="${index}"]`);
      const panel = await evaluate(`(() => {const panel=document.querySelector('.muscle-panel');return {text:panel.textContent,maps:panel.querySelectorAll('.muscle-map svg').length,main:panel.querySelectorAll('[data-muscle-group="${primaryGroup}"].primary-muscle').length,support:panel.querySelectorAll('.secondary-muscle').length}})()`);
      await check(panel.text.includes(name) && secondaryNames.every(label => panel.text.includes(label)) && panel.maps === 2 && panel.main > 0 && panel.support > 0, 'Detail labels and front/back mapping: ' + name);
      await check((await summary()).totalSets === 0, 'Viewing details does not record training: ' + name);
      await screenshot('muscles-detail-' + index + '-390');
      await close();
    }
  });

  await scenario('actual manual, partial cancellation and user auto completion', async () => {
    await reset();
    await tap('[data-action="start-training"]');
    await holdOnce(); await holdOnce();
    await check((await current()).skills[0] === 40 && (await summary()).totalSets === 3, 'Actual touch timing completes only the first three-set exercise');
    await tap('#overlay [data-action="today-muscles"]');
    await check(await evaluate('document.querySelector(".daily-muscles").dataset.totalSets==="3" && document.querySelectorAll(".main-totals li").length===1'), 'Partial daily summary contains only the completed exercise');
    await screenshot('muscles-partial-390');
    await close();
    await tap('[data-action="start-training"]');
    await tap('[data-manual-move="1"]');
    await holdOnce();
    await tap('[data-action="leave-training"]');
    await check((await summary()).totalSets === 3 && (await current()).finishedMoves.join(',') === '0', 'Cancelling half of the next exercise adds no sets');
    await tap('[data-action="start-training"]');
    await tap('[data-auto-move="1"]');
    let saved = await current();
    await check(saved.trainingRecords.length === 2 && saved.trainingRecords[1].mode === 'auto' && (await summary()).totalSets === 6, 'User auto completion shares the same daily record and three-set accounting');
    await evaluate('state.skills[2]=40;save();');
    await tap('[data-action="continue-training"]');
    await tap('[data-auto-move="2"]');
    await tap('[data-action="complete-training"]');
    const totals = await summary();
    await check(totals.exerciseCount === 3 && totals.totalSets === 9 && totals.secondary.find(muscle => muscle.id === 'shoulders').sets === 6 && !totals.primary.some(muscle => muscle.id === 'shoulders'), 'Full day has nine sets and six shoulder auxiliary sets, never primary credit');
    saved = await current();
    await evaluate('finishMove(0,"auto");completeTraining();completeTraining();');
    await check((await summary()).totalSets === 9 && (await current()).habit === saved.habit && JSON.stringify((await current()).skills) === JSON.stringify(saved.skills), 'Duplicate finish and complete calls are idempotent for sets, skills and habit');
    await screenshot('muscles-completed-390');
  });

  await scenario('next day archive and recovery', async () => {
    await reset({ skills: [60, 60, 60] });
    await evaluate('for(let i=0;i<3;i++)finishMove(i,"auto");completeTraining();');
    await close(); await click('[data-action="next-day"]');
    await tap('[data-action="advance-day"]');
    let saved = await current();
    await check(saved.day === 9 && !saved.done && saved.trainingRecords.length === 0 && saved.finishedMoves.length === 0 && saved.muscleEvents.length === 0 && saved.trainingHistory.length === 1 && saved.money === 825, 'Next day clears current records and charges only one meal');
    await click('[data-tab="growth"]'); await click('[data-action="previous-muscles"]');
    await check(await evaluate('document.querySelector(".daily-muscles").dataset.totalSets==="9" && document.querySelector(".sheet-head").textContent.includes("第 8 天")'), 'Yesterday retains its nine-set history');
    await close(); await click('[data-tab="home"]');
    const previousHabit = saved.habit;
    await tap('[data-action="rest"]');
    await check((await summary()).totalSets === 0 && (await current()).habit === previousHabit + 2 && await evaluate('document.querySelector(".empty-muscles").textContent.includes("恢复不计为力量训练组")'), 'Planned recovery awards habit and zero strength-training sets');
    await cdp('Page.reload');
    await waitFor('!!window.FitnessMuscleUI && document.querySelector(".scene")', 'reload after recovery');
    saved = await current();
    await check(saved.day === 9 && saved.trainingHistory[0].records.length === 3 && saved.trainingRecords.length === 0, 'Current day and historical records survive reload separately');
  });

  await scenario('PR stays separate and daily idempotent', async () => {
    await reset(); await click('[data-tab="growth"]'); await click('[data-action="pr"]');
    await tap('[data-action="start-pr"]'); await holdOnce();
    await tap('#overlay [data-action="today-muscles"]');
    let totals = await summary();
    await check(totals.totalSets === 0 && totals.prCount === 1 && await evaluate('document.querySelector(".daily-muscles").dataset.prCount==="1" && document.querySelector(".pr-muscle-note").textContent.includes("坐姿器械推胸") && document.querySelectorAll(".daily-muscles .primary-muscle").length===0'), 'PR-only day has one separate completion and no regular muscle-map credit');
    const fatigue = (await current()).fatigue;
    await evaluate('finishPR();finishPR();');
    totals = await summary();
    await check(totals.prCount === 1 && totals.totalSets === 0 && (await current()).fatigue === fatigue, 'Repeated same-day PR does not duplicate counts or rewards');
    await evaluate('state.day++;state.trainingRecords=[];finishPR();');
    await check((await summary()).prCount === 1 && (await summary()).totalSets === 0, 'A new day can record the same PR separately');
  });

  await scenario('compensation warning is not training volume', async () => {
    await reset(); await click('[data-action="event"]'); await tap('[data-event="learn"]');
    await click('[data-action="today-muscles"]');
    await check((await summary()).totalSets === 0 && (await summary()).primary.length === 0 && await evaluate('document.querySelectorAll("[data-muscle-group=TRAPEZIUS].compensation").length>0 && document.querySelector(".compensation-note").textContent.includes("不增加训练组数")'), 'Compensation highlights trapezius as a warning with zero extra sets');
    await screenshot('muscles-compensation-390'); await close();
  });

  await scenario('v1 migration uses finishedMoves, not learned skills', async () => {
    await reset();
    await evaluate(`(() => {const old={...freshState(),version:1,money:543,skills:[80,100,60],finishedMoves:[1,1,-1,99,0.5,"0",null],pr:true};delete old.trainingRecords;localStorage.setItem(STORAGE,JSON.stringify(old));})()`);
    await cdp('Page.reload');
    await waitFor('!!window.FitnessMuscleUI && document.querySelector(".scene")', 'migrated app');
    const migrated = await current();
    await check(migrated.version === 3 && migrated.money === 543 && migrated.skills.slice(0,3).join(',') === '80,100,60' && migrated.skills.slice(3).every(value=>value===0), 'Migration preserves old money and skills and starts new moves at zero');
    await check(migrated.finishedMoves.join(',') === '1' && migrated.trainingRecords.length === 1 && migrated.trainingRecords[0].mode === 'migrated' && (await summary()).totalSets === 3 && (await summary()).prCount === 0, 'Migration deduplicates valid completions without inventing training or historical PR');
    await click('[data-action="today-muscles"]');
    await check(await evaluate('document.querySelector(".completed-moves").textContent.includes("原存档记录")'), 'Migrated completion identifies its original-save provenance');
    await close();
  });

  await scenario('320px and 390px layouts and sticky actions', async () => {
    for (const width of [320, 390]) {
      await viewport(width, 740);
      await reset({ skills: [60, 60, 60] });
      for (const name of ['home', 'plan', 'food', 'growth']) {
        await click(`[data-tab="${name}"]`);
        await check(await evaluate('document.documentElement.scrollWidth<=innerWidth && document.querySelector("#view").scrollWidth<=document.querySelector("#view").clientWidth'), `No horizontal overflow: ${name} ${width}px`);
      }
      await evaluate('tab="home";render();for(let i=0;i<3;i++)finishMove(i,"auto");completeTraining();state.muscleEvents=[{kind:"compensation",muscle:"traps"}];finishPR();dailyMuscleSheet();');
      await check(await evaluate('document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth'), `No horizontal overflow: full daily sheet ${width}px`);
      const stickyPoint = await buttonPoint('.sheet-actions [data-action="go-food"]');
      await check(stickyPoint.visible && stickyPoint.hit, `Daily sticky action reachable: ${width}px`);
      await screenshot(`muscles-full-${width}`);
      await close(); await click('[data-action="next-day"]');
      const checkoutPoint = await buttonPoint('[data-action="advance-day"]');
      await check(checkoutPoint.visible && checkoutPoint.hit, `Checkout sticky action reachable: ${width}px`);
      await close();
      await reset(); await click('[data-action="start-training"]');
      const holdPoint = await buttonPoint('#hold-button');
      await check(holdPoint.visible && holdPoint.hit && await evaluate('document.querySelector(".training").scrollWidth<=document.querySelector(".training").clientWidth'), `Training control reachable without horizontal overflow: ${width}px`);
      await click('[data-action="leave-training"]');
    }
  });

  let exportReady = false;
  try { exportReady = (await stat(exportPath)).isFile(); } catch { /* Export is optional until built. */ }
  if (exportReady) {
    await scenario('standalone export with HTTP blocked', async () => {
      await viewport(390);
      await cdp('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
      await navigate(pathToFileURL(path.resolve(exportPath)).href);
      await reset({ skills: [60, 60, 60] });
      await check(await evaluate('[...document.images].every(image=>image.complete&&image.naturalWidth>0&&image.src.startsWith("data:image/"))'), 'Offline export embeds and loads all images');
      await click('[data-exercise="2"]');
      await check(await evaluate('document.querySelectorAll(".muscle-map svg").length===2 && document.querySelectorAll("[data-muscle-group=LATS].primary-muscle").length>0'), 'Offline export includes muscle data and anatomy paths');
      await close(); await tap('[data-action="start-training"]'); await tap('[data-auto-move="0"]');
      await tap('#overlay [data-action="today-muscles"]');
      await check((await summary()).totalSets === 3 && await evaluate('document.querySelector(".daily-muscles").dataset.totalSets==="3"'), 'Offline auto completion uses the same daily accounting');
      await screenshot('muscles-offline-export');
    });
  } else skipped.push('Standalone export not present: ' + exportPath);

  await check(errors.length === 0, 'No JavaScript runtime errors');
} catch (error) {
  failures.push({ scenario: 'harness', error: error.stack || String(error) });
} finally {
  const report = { passed: checks.length, checks, failures, errors, skipped, browser: 'Desktop Chrome with mobile viewport and touch emulation; not physical-device validation' };
  await writeFile(path.join(preview, 'muscles-verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (ws?.readyState === WebSocket.OPEN) await cdp('Browser.close').catch(() => {});
  if (ws) ws.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  process.exitCode = failures.length || errors.length ? 1 : 0;
}
