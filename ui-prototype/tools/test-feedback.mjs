import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const code=await readFile(new URL('../dist/feedback.js',import.meta.url),'utf8');
function fixture(options={}){
  const calls={contexts:0,oscillators:[],vibrations:[],stored:[],resume:0};
  const events=new Map(),docEvents=new Map();
  const document={hidden:false,addEventListener:(type,handler)=>docEvents.set(type,handler)};
  const param=()=>({value:0,setValueAtTime(value){this.value=value;},cancelScheduledValues(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}});
  let audio,resumeResolve,resumeReject;
  class Audio {
    constructor(){calls.contexts++;audio=this;this.state=options.suspended?'suspended':'running';this.currentTime=0;this.destination={};}
    addEventListener(type,handler){if(type==='statechange')this.onStateChange=handler;}
    createGain(){return {gain:param(),connect(){},disconnect(){this.disconnected=true;}};}
    createOscillator(){
      if(options.throwTone)throw Error('Audio unavailable');
      const node={frequency:param(),type:'',connect(){},disconnect(){this.disconnected=true;},start(time){this.started=time;},stop(time){this.stopped=time??'now';},onended:null};
      calls.oscillators.push(node);return node;
    }
    resume(){calls.resume++;if(options.throwResume)throw Error('Resume denied');return new Promise((resolve,reject)=>{resumeResolve=()=>{this.state='running';resolve();};resumeReject=reject;});}
  }
  const window={document,navigator:{vibrate(pattern){if(options.throwVibration)throw Error('Vibration blocked');calls.vibrations.push(Array.isArray(pattern)?[...pattern]:pattern);return options.vibrationFalse?false:true;}},addEventListener:(type,handler)=>events.set(type,handler),localStorage:{getItem(){if(options.blockStorage)throw Error('denied');return options.saved||null;},setItem(key,value){if(options.blockStorage)throw Error('denied');calls.stored.push({key,value});}}};
  if(!options.noAudio)window[options.webkit?'webkitAudioContext':'AudioContext']=Audio;
  if(options.noVibration)delete window.navigator.vibrate;
  vm.runInContext(code,vm.createContext({window}));
  return {api:window.FitnessFeedback,calls,document,audio:()=>audio,resolve:()=>resumeResolve?.(),reject:()=>resumeReject?.(Error('blocked')),event:type=>events.get(type)?.(),visibility:hidden=>{document.hidden=hidden;docEvents.get('visibilitychange')?.();}};
}

test('audio stays silent until interaction and one context serves repeated gestures',()=>{
  const f=fixture();assert.equal(f.calls.contexts,0);assert.equal(f.calls.oscillators.length,0);assert.equal(f.calls.vibrations.length,0);
  f.api.begin();assert.equal(f.calls.contexts,1);assert.equal(f.calls.oscillators.length,1);assert.deepEqual(f.calls.vibrations,[12]);
  f.api.begin();assert.equal(f.calls.oscillators.length,1);
  f.api.finish('early');f.api.begin();f.api.finish('success');f.api.preview();assert.equal(f.calls.contexts,1);
});
test('each hold emits one gold cue and one outcome, never a skipped or replayed window',()=>{
  const f=fixture();f.api.begin();
  [10,56.99,57,60,68,79,79].forEach(f.api.update);
  assert.deepEqual(f.calls.vibrations,[12,15]);assert.equal(f.calls.oscillators.length,2);
  f.api.finish('success');f.api.finish('success');f.api.finish('late');f.api.update(68);
  assert.deepEqual(f.calls.vibrations,[12,15,[20,30,30]]);assert.equal(f.calls.oscillators.length,4);
  f.api.begin();f.api.update(56);f.api.update(80);f.api.update(68);
  assert.deepEqual(f.calls.vibrations.at(-1),12);
});
test('cancellation stops all active and scheduled notes and suppresses subsequent callbacks',()=>{
  const f=fixture();f.api.begin();f.api.finish('success');assert.equal(f.calls.oscillators.length,3);
  f.api.stop();assert.ok(f.calls.oscillators.every(node=>node.disconnected));assert.equal(f.calls.vibrations.at(-1),0);
  const count=f.calls.oscillators.length;f.api.update(68);f.api.finish('success');assert.equal(f.calls.oscillators.length,count);
  f.api.begin();f.api.finish('cancel');assert.equal(f.api.finish('success'),false);assert.equal(f.calls.vibrations.at(-1),0);
});
test('sound and haptics switches are independent, and zero volume cannot leak notes',()=>{
  const f=fixture();f.api.begin();const count=f.calls.oscillators.length;
  f.api.setPreference('sound',false);assert.ok(f.calls.oscillators.every(node=>node.disconnected));
  f.api.update(68);f.api.finish('success');assert.equal(f.calls.oscillators.length,count);assert.deepEqual(f.calls.vibrations.at(-1),[20,30,30]);
  f.api.setPreference('sound',true);f.api.setPreference('haptics',false);const vibrationCount=f.calls.vibrations.length;
  f.api.begin();f.api.finish('success');assert.ok(f.calls.oscillators.length>count);assert.equal(f.calls.vibrations.length,vibrationCount);
  f.api.setPreference('volume',0);const silentCount=f.calls.oscillators.length;f.api.begin();f.api.update(68);f.api.finish('success');assert.equal(f.calls.oscillators.length,silentCount);
});
test('preferences survive reload independently and blocked storage remains usable',()=>{
  const f=fixture();f.api.setPreference('sound',false);f.api.setPreference('volume',.6);f.api.setPreference('haptics',false);
  const saved=f.calls.stored.at(-1);assert.equal(saved.key,'fitness-brain-feedback-v1');
  const restored=fixture({saved:saved.value});assert.deepEqual({...restored.api.preferences()},{sound:false,haptics:false,volume:.6});
  const blocked=fixture({blockStorage:true});blocked.api.setPreference('sound',false);assert.equal(blocked.api.preferences().sound,false);blocked.api.begin();assert.equal(blocked.calls.contexts,0);
  const corrupt=fixture({saved:'{"sound":"false","haptics":null,"volume":"99"}'});assert.deepEqual({...corrupt.api.preferences()},{sound:true,haptics:true,volume:.35});
  f.api.setPreference('sound','true');f.api.setPreference('volume',NaN);assert.deepEqual({...f.api.preferences()},{sound:false,haptics:false,volume:.6});
});
test('resuming audio never queues cancelled or obsolete sounds',async()=>{
  const f=fixture({suspended:true});f.api.begin();f.api.update(68);assert.equal(f.calls.oscillators.length,0);assert.equal(f.calls.resume,1);
  f.api.stop();f.resolve();await Promise.resolve();await Promise.resolve();assert.equal(f.calls.oscillators.length,0);
  f.api.begin();assert.equal(f.calls.contexts,1);assert.equal(f.calls.oscillators.length,1);f.api.finish('success');assert.equal(f.calls.oscillators.length,3);
});
test('a later user gesture retries a resume even while the first request is still pending',async()=>{
  const f=fixture({suspended:true});f.api.unlock();assert.equal(f.calls.resume,1);
  // Leave the first promise pending, as an autoplay-blocked context can do.
  f.api.unlock();assert.equal(f.calls.resume,2);assert.equal(f.calls.contexts,1);
  f.resolve();await Promise.resolve();await Promise.resolve();assert.equal(f.calls.oscillators.length,0);
  f.api.begin();assert.equal(f.calls.oscillators.length,1);assert.equal(f.calls.resume,2);assert.equal(f.calls.contexts,1);
});
test('resume rejection and unavailable APIs degrade without interrupting a training gesture',async()=>{
  const rejected=fixture({suspended:true});rejected.api.begin();rejected.reject();await Promise.resolve();await Promise.resolve();rejected.api.update(68);rejected.api.finish('success');assert.equal(rejected.calls.oscillators.length,0);
  const absent=fixture({noAudio:true,noVibration:true});assert.deepEqual({...absent.api.capabilities()},{audio:false,vibration:false});
  absent.api.begin();absent.api.update(68);absent.api.finish('success');absent.api.preview();absent.api.stop();assert.equal(absent.calls.contexts,0);
  for(const options of [{suspended:true,throwResume:true},{throwTone:true},{throwVibration:true},{vibrationFalse:true}]){
    const f=fixture(options);f.api.begin();f.api.update(68);f.api.finish('late');f.api.preview();f.api.stop();
  }
});
test('hidden pages and blur stop effects, and background updates cannot create cues',()=>{
  const f=fixture();f.api.begin();f.visibility(true);const count=f.calls.oscillators.length;
  f.api.begin();f.api.update(68);f.api.preview();f.api.finish('success');assert.equal(f.calls.oscillators.length,count);assert.equal(f.calls.vibrations.at(-1),0);
  f.visibility(false);f.api.begin();f.event('blur');assert.equal(f.calls.vibrations.at(-1),0);assert.equal(f.api.finish('success'),false);
  f.api.begin();f.event('pagehide');assert.equal(f.api.finish('success'),false);
});
test('webkit audio fallback is supported without changing feature claims',()=>{
  const f=fixture({webkit:true});assert.equal(f.api.capabilities().audio,true);f.api.begin();assert.equal(f.calls.contexts,1);
  const unavailable=fixture({noVibration:true});assert.equal(unavailable.api.capabilities().vibration,false);
});
test('OS audio interruptions discard scheduled note tails before a later resume',()=>{
  const f=fixture();f.api.begin();f.api.finish('success');const count=f.calls.oscillators.length;
  f.audio().state='interrupted';f.audio().onStateChange();assert.ok(f.calls.oscillators.every(node=>node.disconnected));
  f.audio().state='running';f.audio().onStateChange();assert.equal(f.calls.oscillators.length,count);
  f.api.begin();assert.equal(f.calls.contexts,1);assert.equal(f.calls.oscillators.length,count+1);
});

test('PR gold cues use the captured narrow window rather than ordinary-action timing',()=>{
  const f=fixture(),timing={start:66.5,center:68,end:69.5,durationMs:650};
  f.api.begin(timing);timing.start=0;
  f.api.update(57);f.api.update(66.49);assert.deepEqual(f.calls.vibrations,[12]);
  f.api.update(66.5);f.api.update(68);f.api.update(69.5);assert.deepEqual(f.calls.vibrations,[12,15]);
  f.api.finish('success');assert.deepEqual(f.calls.vibrations.at(-1),[20,30,30]);
  f.api.begin({start:66.5,end:69.5});f.api.update(66);f.api.update(70);f.api.update(68);
  assert.equal(f.calls.vibrations.at(-1),12,'Skipping over a tiny target cannot play a late false gold cue');
});

test('cancel and the next ordinary hold discard a prior PR sound window',()=>{
  const f=fixture();f.api.begin({start:66.5,end:69.5});f.api.stop();
  f.api.begin();assert.equal(f.api.update(57),true);
  f.api.stop();f.api.begin({start:90,end:10});assert.equal(f.api.update(57),true,'Invalid input falls back to the normal window');
});
