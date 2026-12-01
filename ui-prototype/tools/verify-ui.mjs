import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = process.cwd();
const smoke = process.argv.includes('--smoke');
const targetUrl = process.argv.find(arg=>arg.startsWith('file:')) || 'http://127.0.0.1:5173/';
const preview = path.join(root, 'preview');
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
  await evaluate('state.eventState=FitnessEvents.createState("ui-regression",state.day);save();render();');
  await shot('01-home-mobile');
  assert(await evaluate('[...document.images].every(i=>i.complete&&i.naturalWidth>0)'), 'Images load');
  if(!smoke) {
  for(const [name,file] of [['plan','02-plan-mobile'],['food','03-food-mobile'],['growth','04-growth-mobile']]) {await click(`[data-tab="${name}"]`);await shot(file);}
  await click('[data-tab="home"]');await click('[data-action="start-training"]');await click('#overlay [data-manual-move]');await shot('05-training-mobile');
  async function holdOnce() {const p=await evaluate('(()=>{const r=document.querySelector("#hold-button").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});await sleep(1210);await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',clickCount:1});await sleep(70);for(let wait=0;wait<20&&await evaluate('!!training?.resolving');wait++)await sleep(25);}
  await holdOnce();await holdOnce();
  assert((await state()).skills[0]===40,'Manual timing completes and records skill');
  await click('[data-action="continue-training"]');await click('[data-auto-move="1"]');
  assert((await state()).skills[1]===60,'Familiar movement completes automatically');
  await click('[data-action="continue-training"]');await click('#overlay [data-manual-move]');await holdOnce();await holdOnce();await click('[data-action="complete-training"]');
  assert((await state()).done && (await state()).habit===42,'Daily training grants one habit award');
  await click('[data-action="go-food"]');await click('[data-food-tab="shop"]');await click('[data-product="0"]');await shot('06-supplement-label');await click('[data-buy="0"]');
  let s=await state();assert(s.money===680&&s.inventory[0]===20&&s.consumed[0]===0,'Buying deducts money and stores powder without consuming');
  await click('[data-use="0"]');s=await state();assert(s.inventory[0]===19&&s.consumed[0]===1,'Consumption updates servings and nutrition');
  await click('[data-tab="plan"]');await click('[data-day="1"]');await click('[data-plan-type="train"]');await click('[data-action="save-plan"]');assert((await state()).week[1]==='train','Plan saves selected training day');
  await click('[data-action="import"]');await evaluate('document.querySelector("#import-code").value="JN1-TRRTRTR"');await click('[data-action="apply-import"]');await click('[data-action="save-plan"]');
  assert((await state()).week.join(',')==='train,rest,rest,train,rest,train,rest','Share code imports after review and save');
  await cdp('Page.reload');await sleep(350);assert((await state()).money===680&&await evaluate('document.querySelector("#money").textContent==="680"'),'Progress persists through reload');
  await click('[data-action="settings"]');await click('[data-stage="auto"]');await click('[data-action="auto-week"]');await click('[data-action="run-auto"]');assert(await evaluate('document.querySelector(".sheet").textContent.includes("托管暂停")'),'Automation stops for a decision');await shot('07-event-pause');await click('[data-action="close"]');
  await click('[data-tab="growth"]');await click('[data-action="report"]');await shot('08-report-mobile');await click('[data-action="close"]');
  for(const width of [320,360,390,430]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    for(const name of ['home','plan','food','growth']){
      await click(`[data-tab="${name}"]`);
      const info=await evaluate('({screen:innerWidth,doc:document.documentElement.scrollWidth,view:document.querySelector("#view").scrollWidth,box:document.querySelector("#view").clientWidth})');
      assert(info.doc<=info.screen&&info.view<=info.box,`No horizontal overflow: ${name} ${width}px`);
    }
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});await click('[data-tab="home"]');await sleep(3300);await shot('09-home-320');
  await click('[data-action="settings"]');await click('[data-stage="week2"]');
  await click('[data-tab="food"]');await click('[data-food-tab="shop"]');
  for(let n=0;n<3;n++){await click('[data-product="0"]');await click('[data-buy="0"]');await click('[data-food-tab="shop"]');}
  await click('[data-product="0"]');assert(await evaluate('document.querySelector("[data-buy]").disabled'),'Supplement purchase preserves minimum food budget');await click('[data-action="close"]');
  await click('[data-tab="plan"]');await click('[data-day="0"]');await click('[data-plan-type="rest"]');await click('[data-action="save-plan"]');await click('[data-tab="home"]');await click('[data-action="rest"]');await click('[data-action="close"]');
  await click('[data-tab="plan"]');await click('[data-day="0"]');await click('[data-plan-type="train"]');await click('[data-action="save-plan"]');assert((await state()).week[0]==='rest','Completed day cannot be rewritten as an unperformed workout');
  await evaluate(`document.querySelector('[data-day="1"]').focus();document.querySelector('[data-day="1"]').click()`);
  assert(await evaluate('document.activeElement.dataset.day==="1"'),'Plan updates retain keyboard focus');
  await click('[data-action="settings"]');await click('[data-stage="week2"]');await click('[data-action="start-training"]');await click('#overlay [data-manual-move]');
  const hp=await evaluate('(()=>{const r=document.querySelector("#hold-button").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...hp,button:'left',clickCount:1});
  await evaluate('document.querySelector("#hold-button").dispatchEvent(new PointerEvent("pointerup",{pointerId:999,bubbles:true}))');
  assert(await evaluate('document.querySelector("#hold-button").classList.contains("pressed")'),'Unrelated pointer release does not interrupt training');
  await evaluate('window.dispatchEvent(new Event("blur"))');assert(await evaluate('!document.querySelector("#hold-button").classList.contains("pressed")'),'Losing focus pauses the held action');
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...hp,button:'left',clickCount:1});await click('[data-action="leave-training"]');
  assert((await state()).finishedMoves.length===0,'Interrupted action does not earn a completion');
  assert(errors.length===0,'No JavaScript runtime errors');
  } else {
    assert(await evaluate('[...document.images].every(i=>i.src.startsWith("data:image/"))'),'Export embeds images');
    for(const name of ['plan','food','growth','home']) {await click(`[data-tab="${name}"]`);assert(await evaluate('document.querySelector("#view").scrollWidth <= document.querySelector("#view").clientWidth'),`Export ${name} layout works`);}
    assert(errors.length===0,'Export has no runtime errors');
  }
  await writeFile(path.join(preview,smoke?'export-verification.json':'verification.json'),JSON.stringify({checks,errors,browser:'Desktop Chrome mobile viewport emulation; not physical-device validation'},null,2));
  console.log(JSON.stringify({passed:checks.length,checks,errors,preview},null,2));
  await cdp('Browser.close').catch(()=>{});
} finally { if(ws)ws.close();if(chrome.exitCode===null)chrome.kill(); }
