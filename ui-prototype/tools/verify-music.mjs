import assert from 'node:assert/strict';
import {browserFixture,pause} from './browser-fixture.mjs';

const preload=`(()=>{
  try{localStorage.setItem('fitness-brain-feedback-v1',JSON.stringify({sound:false,haptics:false,volume:.35}));}catch{}
  const q=window.__musicQA={contexts:[],nodes:[],gains:[],ramps:[]};
  const Native=window.AudioContext||window.webkitAudioContext;
  if(!Native)return;
  const osc=Native.prototype.createOscillator,gain=Native.prototype.createGain;
  Native.prototype.createOscillator=function(...args){const node=osc.apply(this,args),item={node,ended:false,disconnected:false};q.nodes.push(item);node.addEventListener('ended',()=>item.ended=true);const disconnect=node.disconnect.bind(node);node.disconnect=(...a)=>{item.disconnected=true;return disconnect(...a)};return node;};
  Native.prototype.createGain=function(...args){const node=gain.apply(this,args);q.gains.push(node);const ramp=node.gain.linearRampToValueAtTime.bind(node.gain);node.gain.linearRampToValueAtTime=(...a)=>{q.ramps.push(a);return ramp(...a)};return node;};
  const Wrapped=new Proxy(Native,{construct(target,args){const c=Reflect.construct(target,args);q.contexts.push(c);return c}});window.AudioContext=Wrapped;if(window.webkitAudioContext)window.webkitAudioContext=Wrapped;
})()`;
const b=await browserFixture('music',preload);
const {evaluate,check,equal,click,tap,waitFor,scenario,shot,viewport,cdp}=b;
try {
  await waitFor('!!window.FitnessMusic','music module');
  await scenario('gesture activation and original scene arrangements',async()=>{
    await equal('__musicQA.contexts.length',0,'Initial page load does not construct an audio context');
    await equal('FitnessMusic.status().playing',false,'Initial page load does not autoplay music');
    await equal('Object.keys(FitnessMusic.scenes).sort()', ['ending','event','food','growth','gym','plan','pr','recovery','success','training'],'Ten complete scene arrangements are registered');
    await check(evaluate('Object.values(FitnessMusic.scenes).every(s=>s.bars>=16&&s.bpm>0&&s.title&&s.description)'),'Every scene has a titled musical phrase at least sixteen bars long');
    await tap('[data-tab="plan"]');
    await waitFor('FitnessMusic.status().playing','trusted touch starts music');
    await equal('__musicQA.contexts.length',1,'First trusted touch creates one music audio context');
    await check(evaluate('__musicQA.nodes.length>0&&__musicQA.nodes.some(v=>v.node.frequency.value>20)'),'Music schedules real audible-frequency Web Audio notes');
    for(const scene of ['gym','training','recovery','food','plan','growth','event','pr','success','ending']){
      await evaluate(`FitnessMusic.setScene('${scene}')`);await pause(85);
      await equal('FitnessMusic.status().scene',scene,scene+' selects its own arrangement');
      await equal('FitnessMusic.status().playing',true,scene+' continues playing');
    }
    await evaluate(`for(let i=0;i<80;i++)FitnessMusic.setScene(['gym','food','pr','event'][i%4])`);await pause(750);
    await check(evaluate('FitnessMusic.status().activeVoices<40'),'Rapid scene changes leave a bounded number of active voices');
    await equal('__musicQA.contexts.length',1,'All scene switches reuse one music context');
  });
  await scenario('navigation routes scene music',async()=>{
    await evaluate('closeOverlay()');
    for(const scene of ['plan','food','growth']){await tap(`[data-tab="${scene}"]`);await equal('FitnessMusic.status().scene',scene,scene+' navigation updates soundtrack');}
    await tap('[data-tab="home"]');await equal('FitnessMusic.status().scene','gym','Training-day home selects gym music');
    await evaluate('eventSheet()');await equal('FitnessMusic.status().scene','event','Event choice selects event music');
    await evaluate('closeOverlay();prSheet()');await equal('FitnessMusic.status().scene','pr','PR preparation selects PR music');
    await evaluate('closeOverlay()');await equal('FitnessMusic.status().scene','gym','Closing a contextual sheet restores page music');
  });
  await scenario('ducking and lifecycle pause',async()=>{
    await evaluate(`closeOverlay();pendingTraining=null;state=freshState();state.skills=EXERCISES.map(()=>0);state.exercisePlan[0]=['machine_chest_press'];state.eventState=FitnessEvents.createState('music-qte',state.day);resetPlanDraft();tab='home';render();weeklyResolveLife();startTraining();document.querySelector('[data-event-choice="balanced"]')?.click()`);
    await tap('[data-manual-move]');await equal('FitnessMusic.status().scene','training','Manual exercise screen selects training music');
    const p=await evaluate(`(()=>{const e=document.querySelector('#hold-button');e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p,id:1,force:1}]});await pause(100);
    await equal('FitnessMusic.status().ducked',true,'Actual QTE press lowers background music');
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await equal('FitnessMusic.status().ducked',false,'Actual QTE release restores background level');
    await evaluate('closeOverlay();finishMove(1,"manual")');await equal('FitnessMusic.status().scene','success','Exercise checkout uses completion music');
    await evaluate('closeOverlay();state.day=9;render()');await equal('FitnessMusic.status().scene','recovery','Recovery-day home uses recovery music');
    await evaluate('campaignEndingSheet("habit")');await equal('FitnessMusic.status().scene','ending','Story collection uses ending music');
    await evaluate('closeOverlay()');
    await evaluate(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))`);
    await equal('FitnessMusic.status().playing',false,'Moving to background stops music');
    await equal('FitnessMusic.status().activeVoices',0,'Background transition clears active notes');
    await equal('FitnessMusic.status().timerActive',false,'Background transition clears lookahead scheduler');
    await evaluate(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`);await pause(120);
    await equal('FitnessMusic.status().playing',false,'Visibility alone never replays queued music');
    await tap('[data-tab="plan"]');await waitFor('FitnessMusic.status().playing','music resumes after next touch');
    await evaluate('window.dispatchEvent(new Event("blur"))');await equal('FitnessMusic.status().activeVoices',0,'Window blur releases all music voices');
    await tap('[data-tab="food"]');await waitFor('FitnessMusic.status().playing','music recovers after blur');
  });
  await scenario('automatic weekly exercises route training music',async()=>{
    await evaluate(`startNewCampaign(0);state.skills=EXERCISES.map(()=>20);initializeWeeklyState();resetPlanDraft();render();weeklyStart();void 0`);
    await waitFor('FitnessMusic.status().scene==="training"','automatic exercise soundtrack');
    await check(evaluate('weeklyExecuting()&&!training'),'Weekly automation selects training music without opening manual training');
    await evaluate('weeklyPause()');
    await equal('FitnessMusic.status().scene','gym','Pausing weekly execution restores the gym soundtrack');
  });
  await scenario('independent controls and mobile layout',async()=>{
    await tap('[data-action="settings"]');
    await check(evaluate(`!!document.querySelector('[data-music-toggle]')&&!!document.querySelector('#music-volume')`),'Settings expose separate music switch and slider');
    await tap('[data-music-toggle]');await equal('FitnessMusic.preferences().enabled',false,'Music switch disables music');
    await equal('FitnessMusic.status().activeVoices',0,'Music off releases queued and playing voices');
    await equal('FitnessFeedback.preferences().sound',false,'Music switch leaves sound-effect setting unchanged');
    await tap('[data-music-toggle]');await waitFor('FitnessMusic.status().playing','music switch re-enables playback');
    await evaluate(`const input=document.querySelector('#music-volume');input.value='45';input.dispatchEvent(new Event('input',{bubbles:true}))`);
    await equal('FitnessMusic.preferences().volume',.45,'Music volume slider controls normalized gain');
    for(const width of [320,390,430]){await viewport(width);await check(evaluate('document.documentElement.scrollWidth<=innerWidth&&document.querySelector(".sheet").scrollWidth<=document.querySelector(".sheet").clientWidth'),'Music settings fit '+width+'px mobile width');}
    await shot('settings-430');await viewport(390);
    await evaluate(`FitnessMusic.setPreference('volume',0)`);await equal('FitnessMusic.status().activeVoices',0,'Zero music volume silences all voices');
    await evaluate(`FitnessMusic.setPreference('volume',.45);FitnessMusic.setPreference('enabled',false)`);
    await cdp('Page.reload');await waitFor('!!window.FitnessMusic','reload with saved preferences');
    await equal('FitnessMusic.preferences()',{enabled:false,volume:.45},'Music preferences survive reload');
    await equal('__musicQA.contexts.length',0,'Reload with disabled music does not create audio');
  });
  await scenario('unsupported audio is optional',async()=>{
    const script=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'window.AudioContext=undefined;window.webkitAudioContext=undefined'});
    await cdp('Page.reload');await waitFor('!!window.FitnessMusic','no-audio fixture');
    await equal('FitnessMusic.capabilities().audio',false,'Unavailable Web Audio is detected');
    await tap('[data-tab="food"]');await check(evaluate('document.querySelector("#view").textContent.includes("七天饮食与作息")'),'Game remains navigable without audio APIs');
    await equal('FitnessMusic.status().playing',false,'Unsupported browser never pretends to play music');
    await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});
  });
}catch(error){b.failures.push({scenario:'harness',error:error.stack||String(error)});}
await b.finish({browser:'Desktop Chrome with mobile viewport and trusted touch emulation. Real Web Audio scheduling checked; physical phone speakers are not verified.'});
