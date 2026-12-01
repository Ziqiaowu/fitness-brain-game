import { spawn } from 'node:child_process';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = process.cwd();
const smoke = process.argv.includes('--smoke');
const targetUrl = process.argv.find(arg=>arg.startsWith('file:')) || process.env.FITNESS_UI_URL || 'http://127.0.0.1:5173/';
const preview = path.join(root, 'ui-prototype', 'preview', 'scenes');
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
  const click=selector=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Missing element '+${JSON.stringify(selector)});el.click();return true})()`);
  const state=()=>evaluate('JSON.parse(localStorage.getItem("fitness-brain-ui-v1"))');
  const shot=async name=>{await sleep(100);const s=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(path.join(preview,name+'.png'),Buffer.from(s.data,'base64'));};
  await cdp('Page.enable');await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:targetUrl});
  for(let n=0;n<50;n++){if(await evaluate('!!document.querySelector(".scene")'))break;await sleep(100);}
  await evaluate('Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))');


  const digest=selector=>evaluate(`(()=>{const actor=document.querySelector(${JSON.stringify(selector)});const img=actor.querySelector('.sprite-strip'),meta=ACTOR.meta(actor.dataset.spriteId);if(!img.complete||img.naturalWidth!==meta.frames*meta.frameWidth||img.naturalHeight!==meta.frameHeight)throw new Error('Sprite not decoded at expected size');const c=document.createElement('canvas');c.width=meta.frameWidth;c.height=meta.frameHeight;const ctx=c.getContext('2d');ctx.drawImage(img,Number(actor.dataset.frame)*c.width,0,c.width,c.height,0,0,c.width,c.height);const d=ctx.getImageData(0,0,c.width,c.height).data;let h=2166136261;for(let n=0;n<d.length;n++)h=Math.imul(h^d[n],16777619);return h>>>0})()`);
  const loaded=()=>evaluate('Promise.all([...document.images].map(image=>image.decode().catch(()=>{})))');
  const fresh=()=>evaluate('closeOverlay();state=freshState();resetPlanDraft();tab="home";setSceneMotion("auto");render();');
  async function holdOnce(){const p=await evaluate('(()=>{const r=document.querySelector("#hold-button").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});await sleep(1210);await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',clickCount:1});await sleep(70);for(let wait=0;wait<20&&await evaluate('!!training?.resolving');wait++)await sleep(25);}
  await loaded();await sleep(180);
  assert(await evaluate('!!document.querySelector(".living-scene .sprite-actor") && document.querySelector(".living-scene").dataset.sceneKind==="gym"'), 'Gym has a separate animated actor and background');
  assert(await evaluate('[...document.images].every(image=>image.complete&&image.naturalWidth>0)'), 'All visible scene assets decode');
  const idleFrames=new Set();
  for(let n=0;n<7;n++){idleFrames.add(await evaluate('document.querySelector(".living-scene .sprite-actor").dataset.frame'));await sleep(140);}
  assert(idleFrames.size>1,'Ambient animation actually advances image frames');
  const before=await evaluate('JSON.stringify(state)');await click('[data-action="settings"]');await click('[data-action="scene-gallery"]');
  for(const [kind,place] of [['gym','gym'],['recovery','garden'],['meal','kitchen']]){
    await click(`[data-scene-choice="${kind}"]`);await loaded();await sleep(120);
    assert(await evaluate(`document.querySelector('.scene-gallery-preview .mini-scene').dataset.sceneKind===${JSON.stringify(place)}`), 'Gallery renders '+kind);
    assert(await evaluate('FitnessActor.stats().visibleSprites===1'), 'Only foreground gallery actor animates: '+kind);
    await shot('gallery-'+kind);
  }
  assert(await evaluate(`JSON.stringify(state)===${JSON.stringify(before)}`), 'Scene gallery does not change game progress or date');
  await click('[data-action="close"]');await click('[data-tab="food"]');await loaded();
  assert(await evaluate('document.querySelector(".food-living-scene [data-actor-mode=meal]") && document.querySelectorAll(".ambient-steam").length===3'), 'Food screen has meal animation and three steam accents');
  await shot('meal-mobile');
  await fresh();await evaluate('state.day=9;render();');await loaded();
  assert(await evaluate('document.querySelector(".living-scene").dataset.sceneKind==="garden" && !!document.querySelector("[data-actor-mode=walk]")'), 'Recovery day uses walking courtyard');await shot('recovery-mobile');
  await click('[data-action="rest"]');
  assert(await evaluate('!!document.querySelector("#overlay .scene-mini-recovery [data-actor-mode=rest]")'), 'Recovery checkout has its own scene');
  await fresh();
  const variants=new Set();
  for(let d=1;d<=3;d++){
    await evaluate(`state.day=${d};state.week[(state.day-1)%7]='train';render();`);
    variants.add(await evaluate('document.querySelector(".living-scene").dataset.weather'));
  }
  assert(variants.size===3,'Visual weather cycles through three distinct atmospheres');
  await fresh();await loaded();await shot('gym-mobile');
  assert(await evaluate('document.querySelectorAll("canvas, .sprite-actor svg").length===0'), 'Actors render from images without Canvas or SVG');
  const exerciseCount=await evaluate('EXERCISES.length');
  for(let i=0;i<exerciseCount;i++){
    await evaluate(`exerciseSheet(${i});`);await loaded();await sleep(70);
    const sprite='#overlay .movement-preview .sprite-actor';
    assert(await evaluate('document.querySelector("#overlay .sprite-viewport").getBoundingClientRect().bottom<=document.querySelector(".movement-preview-label").getBoundingClientRect().top+1'), 'Caption stays outside the complete sprite '+i);
    await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),0)');await sleep(140);
    const initial=await digest(sprite);
    await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),0.5)');await sleep(140);
    const contracted=await digest(sprite);
    assert(await evaluate('(()=>{const actor=document.querySelector("#overlay .sprite-actor");return Number(actor.dataset.frame)===ACTOR.meta(actor.dataset.spriteId).frames-1})()'), 'Halfway training progress reaches contraction frame '+i);
    await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),1)');
    assert(initial===await digest(sprite),'Full movement returns to starting image '+i);
    await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),0.5)');await sleep(140);
    assert(initial!==contracted,'Distinct raster keyframes for exercise '+i);
    if([0,1,2,3,4,7,10,11].includes(i))await shot('exercise-'+i);
  }
  await click('[data-action="close"]');await click('[data-action="settings"]');await click('[data-motion-setting="off"]');await click('[data-action="close"]');
  assert(await evaluate('!FitnessActor.stats().rafActive && document.documentElement.dataset.motion==="off"'), 'Motion preference stops actor animation loop');
  const previousOrigin=await evaluate('performance.timeOrigin');
  await cdp('Page.reload');
  let reloaded=false;
  for(let n=0;n<80;n++){try{reloaded=await evaluate(`performance.timeOrigin!==${previousOrigin}&&document.readyState==="complete"&&!!window.FitnessActor&&!!document.querySelector(".living-scene .sprite-actor")`);}catch{}if(reloaded)break;await sleep(100);}
  assert(reloaded,'Reload finishes with the new sprite renderer');await loaded();
  assert(await evaluate('motionPreference==="off"&&!FitnessActor.stats().enabled'), 'Motion choice persists through reload');
  await evaluate('exerciseSheet(0)');await loaded();await sleep(100);
  const still=await digest('#overlay .sprite-actor');await evaluate('ACTOR.setProgress(document.querySelector("#overlay .sprite-actor"),0.5)');await sleep(100);
  assert(still===await digest('#overlay .sprite-actor'),'Reduced motion keeps actor pose static during progress updates');
  await click('[data-action="close"]');await fresh();await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await sleep(120);
  assert(await evaluate('!sceneMotionEnabled()&&!FitnessActor.stats().rafActive'), 'System reduced-motion setting is respected');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});await sleep(100);
  await click('[data-action="start-training"]');await click('[data-manual-move]');await loaded();
  assert(await evaluate('document.querySelector("#overlay .sprite-actor").dataset.exerciseId==="bodyweight_squat"'), 'Training uses the selected exercise actor');
  await shot('training-mobile');await holdOnce();await holdOnce();
  assert(await evaluate('state.finishedMoves.length===1&&state.trainingRecords.length===1&&!!document.querySelector(".scene-mini-success")'), 'Animation completes through existing settlement exactly once');
  await shot('completion-mobile');await click('[data-action="close"]');
  await evaluate('state.done=true;render();');
  assert(await evaluate('document.querySelector(".living-scene").dataset.sceneTime==="evening"'), 'Completed day changes to evening atmosphere');
  await evaluate('tab="plan";render();');await sleep(130);
  assert(await evaluate('FitnessActor.stats().activeSprites===0&&!FitnessActor.stats().rafActive'), 'Navigation releases removed sprites and the animation loop');
  await fresh();await evaluate('document.querySelector(".living-scene").style.display="none";refreshSceneAnimations();');await sleep(150);
  assert(await evaluate('!FitnessActor.stats().rafActive'), 'Offscreen or hidden scene does not keep drawing');
  await fresh();
  for(const width of [320,390,430]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    for(const name of ['home','food','growth']){await click(`[data-tab="${name}"]`);assert(await evaluate('document.documentElement.scrollWidth<=innerWidth&&document.querySelector("#view").scrollWidth<=document.querySelector("#view").clientWidth'),`Scene layout fits ${name} ${width}px`);}
    await click('[data-tab="home"]');await click('[data-action="start-training"]');await click('[data-manual-move]');
    assert(await evaluate('document.querySelector(".training").scrollWidth<=innerWidth'),`Training animation fits ${width}px`);
    await loaded();
    assert(await evaluate('(()=>{const v=document.querySelector("#overlay .sprite-viewport");const r=v.getBoundingClientRect();const img=v.querySelector("img"),meta=ACTOR.meta(v.closest(".sprite-actor").dataset.spriteId);return Math.abs(r.width/r.height-meta.frameWidth/meta.frameHeight)<0.02&&Math.abs(img.getBoundingClientRect().width/r.width-meta.frames)<0.02&&getComputedStyle(v).overflow==="hidden"})()'),`Exactly one undistorted image frame fits ${width}px`);
    await click('[data-action="leave-training"]');
  }
  assert(errors.length===0,'No scene runtime errors');
  await writeFile(path.join(preview,'verification.json'),JSON.stringify({checks,errors,browser:'Desktop Chrome mobile viewport emulation; not physical-device validation'},null,2));
  console.log(JSON.stringify({passed:checks.length,checks,errors,preview},null,2));
  await cdp('Browser.close').catch(()=>{});
} finally {if(ws)ws.close();if(chrome.exitCode===null)chrome.kill();}
