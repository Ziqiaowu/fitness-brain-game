import assert from 'node:assert/strict';
import {browserFixture,pause} from './browser-fixture.mjs';

const preload=`try{localStorage.setItem('fitness-brain-music-v1',JSON.stringify({enabled:false,volume:.28}));localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}`;
const b=await browserFixture('vignette',preload);
const {evaluate,check,equal,click,waitFor,scenario,shot,viewport}=b;

async function fresh(learned=true){
  await evaluate(`startNewCampaign(0);state.skills=EXERCISES.map(()=>${learned?20:0});state.eventState=FitnessEvents.createState('vignette-qa',1);initializeWeeklyState();resetPlanDraft();save();tab='home';render();document.querySelector('#toast').classList.remove('visible')`);
}
async function activity(){
  await fresh();await click('[data-action="weekly-start"]');await evaluate('weeklyStopDriver()');
  await evaluate(`(()=>{const run=state.weekly.run,bounds=FitnessWeeklyCinema.dayBounds(run,state.day);weeklyTick(run,bounds.meal.end-run.cinema.elapsedMs+100)})()`);
  await waitFor('!!document.querySelector(".gym-vignette")','wide gym activity scene');
  await waitFor('[...document.querySelectorAll(".gym-vignette img")].every(image=>image.complete&&image.naturalWidth>0)','vignette image decode');
}
async function sampleAt(elapsedMs,playing=true){
  await evaluate(`GymVignette.update(document.querySelector('.gym-vignette'),{elapsedMs:${elapsedMs},playing:${playing},restDay:false,motion:true,background:ASSETS.gym})`);
}
const pose=`(()=>{const actor=document.querySelector('.gym-vignette-person'),sprite=actor.querySelector('.gym-vignette-sprite');return{stage:actor.dataset.stage,row:actor.dataset.row,col:actor.dataset.col,style:actor.getAttribute('style'),spriteStyle:sprite?.getAttribute('style'),transform:getComputedStyle(actor).transform,backgroundPosition:getComputedStyle(sprite||actor).backgroundPosition}})()`;
const sources=`(()=>{const root=document.querySelector('.gym-vignette'),images=[...root.querySelectorAll('img')].map(image=>image.currentSrc||image.src);for(const el of root.querySelectorAll('.gym-vignette-person,.gym-vignette-sprite')){const background=getComputedStyle(el).backgroundImage;if(background.startsWith('url("'))images.push(background.slice(5,-2));else if(background.startsWith('url('))images.push(background.slice(4,-1));}return [...new Set(images)]})()`;

try{
  await waitFor('!!window.GymVignette&&typeof weeklyTick==="function"','fixed gym vignette module');
  await scenario('fixed route visits the back equipment and dumbbell areas',async()=>{
    await activity();
    const samples=await evaluate('[0,3000,9000,15000,21000,28000,31500].map(t=>GymVignette.sample(t,{restDay:false,motion:true}))');
    assert.ok(new Set(samples.map(row=>row.stage)).size>=4,'The prefab has walking and exercise stages');b.checks.push('Fixed choreography contains distinct travel and workout stages');
    assert.notDeepEqual(samples[2],samples[4],'Back-machine and dumbbell poses are distinct');b.checks.push('The two equipment areas have distinct positions or poses');
    await sampleAt(9000);await shot('back-equipment');
    const equipment=await evaluate(pose);await sampleAt(21000);const dumbbells=await evaluate(pose);
    assert.notEqual(equipment.stage,dumbbells.stage,'The character switches from rear equipment to dumbbells');b.checks.push('Rendered character reaches both equipment stages');
    await shot('dumbbells');
    await equal('document.querySelectorAll(".gym-vignette-person").length',1,'The panorama has one small actor, not layered foreground duplicates');
    await check(evaluate('!document.querySelector(".weekly-cinema-frame .weekly-cinema-actor .sprite-actor")'),'The fixed activity scene removes the old oversized foreground exercise sprite');
  });
  await scenario('actual exercise changes do not reset the prefab or alter its route',async()=>{
    await activity();
    await evaluate('window.__vignette=document.querySelector(".gym-vignette");window.__vignettePerson=document.querySelector(".gym-vignette-person");window.__vignetteFrame=document.querySelector(".weekly-cinema-frame")');
    const expected=await evaluate(pose),before=await evaluate('JSON.stringify([state.growth,state.trainingRecords,state.prescriptionPlan,state.exercisePlan])');
    for(const id of ['bodyweight_squat','machine_chest_press','pullups','dumbbell_bicep_curl']){
      await evaluate(`state.weekly.run.currentExercise=${JSON.stringify(id)};weeklyCinematicUpdate(state.weekly.run)`);
      await equal(pose,expected,'Changing recorded exercise to '+id+' leaves the fixed route unchanged');
      await check(evaluate('__vignette===document.querySelector(".gym-vignette")&&__vignettePerson===document.querySelector(".gym-vignette-person")&&__vignetteFrame===document.querySelector(".weekly-cinema-frame")'),'Actual exercise changes retain the same scene and actor DOM');
    }
    await equal('JSON.stringify([state.growth,state.trainingRecords,state.prescriptionPlan,state.exercisePlan])',before,'Visual choreography does not modify training choices or body-growth records');
  });
  await scenario('all automatic phases keep the same wide scene and continuous route',async()=>{
    await activity();
    await evaluate('window.__panorama=document.querySelector(".gym-vignette");window.__background=document.querySelector(".gym-vignette-background");state.weekly.run.cinema.elapsedMs=21000');
    const anchors=[];
    for(const phase of ['meal','activity','recovery']){
      await evaluate(`state.weekly.run.cinema.phase=${JSON.stringify(phase)};weeklyCinematicUpdate(state.weekly.run)`);
      await check(evaluate('__panorama===document.querySelector(".gym-vignette")&&__background===document.querySelector(".gym-vignette-background")'),'The '+phase+' phase retains the same panoramic background and scene DOM');
      anchors.push(await evaluate('(()=>{const a=document.querySelector(".gym-vignette-person");return[a.style.left,a.style.top]})()'));
      if(phase!=='activity')await check(evaluate('![2,3].includes(Number(document.querySelector(".gym-vignette-person").dataset.row))'),'The '+phase+' phase does not pretend to perform weight training');
    }
    assert.deepEqual(anchors[0],anchors[1]);assert.deepEqual(anchors[1],anchors[2]);b.checks.push('Phase changes do not reset the continuous route to the entrance');
  });
  await scenario('pausing freezes the actor and continuing preserves its route position',async()=>{
    await activity();await evaluate('weeklyTick(state.weekly.run,1600);weeklyPause("演出暂停验收")');
    const before=await evaluate(pose),clock=await evaluate('state.weekly.run.cinema.elapsedMs');
    await pause(350);await equal(pose,before,'Paused sprite position and frame stay fixed during real wall time');
    await equal('state.weekly.run.cinema.elapsedMs',clock,'Paused vignette does not create a second running clock');
    await click('[data-action="weekly-start"]');await evaluate('weeklyStopDriver()');
    const resumed=await evaluate(pose);
    await equal('document.querySelector(".gym-vignette-person").dataset.stage',before.stage,'Continue resumes the same route stage instead of returning to the entrance');
    assert.equal(resumed.row,before.row,'Continue keeps the same animation row');b.checks.push('Continue preserves the character pose family');
    await check(evaluate(`state.weekly.run.cinema.elapsedMs>=${clock}&&state.weekly.run.cinema.elapsedMs-${clock}<250`),'Continue retains the previous active playback position');
    await evaluate('weeklyTick(state.weekly.run,500)');
    assert.notDeepEqual(await evaluate(pose),resumed,'Playing advances the frame or route again');b.checks.push('The actor advances again after continuing playback');
  });
  await scenario('full panorama and background-scale actor fit all phone widths',async()=>{
    for(const width of [320,390,430]){
      await viewport(width);await activity();await sampleAt(9000);
      const geometry=await evaluate(`(()=>{const scene=document.querySelector('.gym-vignette'),background=document.querySelector('.gym-vignette-background'),actor=document.querySelector('.gym-vignette-sprite'),s=scene.getBoundingClientRect(),a=actor.getBoundingClientRect(),image=background.tagName==='IMG'?background:background.querySelector('img'),i=image?.getBoundingClientRect(),css=getComputedStyle(image||background);return{scene:{left:s.left,right:s.right,top:s.top,bottom:s.bottom,width:s.width,height:s.height},actor:{left:a.left,right:a.right,top:a.top,bottom:a.bottom,width:a.width,height:a.height},fit:css.objectFit,imageRatio:image?image.naturalWidth/image.naturalHeight:null,boxRatio:i?i.width/i.height:null}})()`);
      assert.ok(Math.abs(geometry.scene.width/geometry.scene.height-16/9)<.03,'The full scene retains its panoramic aspect ratio');b.checks.push('Gym panorama keeps its full 16:9 composition at '+width+'px');
      assert.ok(geometry.fit==='contain'||Math.abs(geometry.imageRatio-geometry.boxRatio)<.02,'The background is contained or matches its complete image aspect ratio');b.checks.push('Background is not cropped to a foreground close-up at '+width+'px');
      assert.ok(geometry.actor.height/geometry.scene.height<.42&&geometry.actor.width/geometry.scene.width<.24,'The actor remains scaled to the background');b.checks.push('The actor remains small relative to the gym at '+width+'px');
      assert.ok(geometry.actor.left>=geometry.scene.left&&geometry.actor.right<=geometry.scene.right&&geometry.actor.top>=geometry.scene.top&&geometry.actor.bottom<=geometry.scene.bottom,'The actor remains inside the gym');b.checks.push('Equipment pose stays within the panorama at '+width+'px');
      await check(evaluate('document.documentElement.scrollWidth<=innerWidth'),'Panorama and controls have no horizontal overflow at '+width+'px');
      await shot('wide-gym-'+width);
    }
    await viewport(390);
  });
  await scenario('first lesson and PR retain their actual exercise animations',async()=>{
    await fresh(false);await click('[data-action="weekly-start"]');await evaluate('weeklyStopDriver();weeklyTick(state.weekly.run,100000)');
    await waitFor('!!training&&!training.pr','original first exercise lesson');
    await check(evaluate('document.querySelector("#overlay .sprite-actor")?.dataset.spriteId===EXERCISES[training.i].id'),'First manual lesson still displays its actual exercise sprite');
    await check(evaluate('!document.querySelector("#overlay .gym-vignette")'),'The panorama does not replace the manual teaching animation');
    await click('[data-action="leave-training"]');await fresh(false);await evaluate('prSheet()');
    await evaluate('document.querySelector("#pr-load").value=25;updatePRPreview()');await click('[data-action="start-pr"]');
    await check(evaluate('training.pr&&document.querySelector("#overlay .sprite-actor")?.dataset.spriteId==="machine_chest_press"'),'PR still displays the real machine chest-press animation');
    await check(evaluate('!!document.querySelector("#hold-button")&&!document.querySelector("#overlay .gym-vignette")'),'PR retains its hold controls and never uses the automatic prefab');
    await click('[data-action="leave-training"]');
  });
  await scenario('vignette resources decode and are embedded in the offline artifact',async()=>{
    await activity();const assets=await evaluate(sources);
    assert.ok(assets.length>=2,'The panorama and dedicated actor artwork are present');b.checks.push('Fixed scene includes both a background and dedicated actor artwork');
    await check(evaluate(`Promise.all(${JSON.stringify(assets)}.map(src=>new Promise(resolve=>{const image=new Image();image.onload=()=>resolve(image.naturalWidth>0&&image.naturalHeight>0);image.onerror=()=>resolve(false);image.src=src}))).then(results=>results.every(Boolean))`),'All panorama and atlas resources decode successfully');
    if(b.offline){assert.ok(assets.every(src=>src.startsWith('data:image/')),'Offline artwork must be fully embedded');b.checks.push('Offline panorama and actor atlas require no external files or network');}
  });
}catch(error){b.failures.push({scenario:'vignette initialization',error:error.stack||String(error)});}
await b.finish({scope:'Fixed automatic gym presentation; original weekly timing and workout accounting remain covered by verify-cinematic.mjs.'});
