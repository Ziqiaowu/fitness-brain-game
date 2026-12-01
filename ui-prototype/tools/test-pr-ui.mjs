import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const files=await Promise.all(['pr.js','pr-ui.js'].map(file=>readFile(new URL('../dist/'+file,import.meta.url),'utf8')));
function fixture(){
  const fields={},button={disabled:false,textContent:''},events=new Map(),sheets=[];
  const state={body:0,fatigue:0,prBest:null,prAttemptDay:0,day:1,growth:{muscle:31}};
  const context=vm.createContext({state,EXERCISES:[{id:'squat'},{id:'press'}],BODIES:[{muscle:31},{muscle:25},{muscle:34}],
    TRAINING:{profile:()=>({min:2.5,max:100,step:2.5,baseStrength:33}),estimateMax:(_,s)=>33*[1,.85,1.05][s.body]},
    progressFor:()=>({factor:1}),escapeHTML:String,openSheet:(...args)=>sheets.push(args),
    document:{getElementById:id=>fields[id]||null,querySelector:selector=>selector==='[data-action="start-pr"]'?button:null,addEventListener:(event,handler)=>events.set(event,handler)}});
  context.window=context;context.FitnessGrowth={body:g=>({muscle:g.muscle})};
  files.forEach(code=>vm.runInContext(code,context));
  function input(value){const node={value:String(value),reported:0,get valueAsNumber(){return this.value.trim()===''?NaN:Number(this.value);},checkValidity(){const n=this.valueAsNumber;return Number.isFinite(n)&&n>=2.5&&n<=100&&n%2.5===0;},reportValidity(){this.reported++;return this.checkValidity();}};fields['pr-load']=node;return node;}
  return {context,state,fields,button,events,sheets,input};
}

test('suggested and selected targets follow records, equipment steps and a resettable draft',()=>{
  const f=fixture(),api=f.context;assert.equal(api.prSuggestedTarget(),30);assert.equal(api.prSelectedLoad(),30);
  f.state.prBest=40;assert.equal(api.prSuggestedTarget(),42.5);assert.equal(api.prSelectedLoad(),42.5);
  f.input(55);assert.equal(api.readSelectedPRLoad(),55);assert.equal(api.prSelectedLoad(),55);
  f.state.prBest=60;assert.equal(api.prSelectedLoad(),55,'The user selected a practice weight independently');
  api.resetPRChoice();assert.equal(api.prSelectedLoad(),62.5);f.state.prBest=100;assert.equal(api.prSuggestedTarget(),100);
});

test('empty, non-finite, out-of-range and off-step weight entries do not replace the selected draft',()=>{
  const f=fixture(),api=f.context;const input=f.input(35);assert.equal(api.readSelectedPRLoad(),35);
  for(const value of ['', 'foo','Infinity',0,2,36,102.5]){input.value=String(value);assert.equal(api.readSelectedPRLoad(false),null);assert.equal(api.prSelectedLoad(),35);}
  assert.equal(input.reported,0);api.readSelectedPRLoad(true);assert.equal(input.reported,1);
});

test('live preview updates in place, validates the start control and exposes the actual gold window',()=>{
  const f=fixture(),api=f.context,input=f.input(50),preview={innerHTML:''};f.fields['pr-preview']=preview;
  api.updatePRPreview();const expected=api.prDifficulty(50);
  assert.equal(f.button.disabled,false);assert.match(f.button.textContent,/50 kg/);
  assert.ok(preview.innerHTML.includes('left:'+expected.start+'%;width:'+(expected.end-expected.start)+'%'));
  assert.ok(preview.innerHTML.includes(Math.round(expected.windowMs)+' ms'));
  input.value='51';api.updatePRPreview();assert.equal(f.button.disabled,true);assert.match(preview.innerHTML,/2.5–100 kg/);
  input.value='50';f.state.prAttemptDay=1;api.updatePRPreview();assert.equal(f.button.disabled,true);assert.match(f.button.textContent,/今天已经尝试过/);
  assert.equal(f.fields['pr-load'],input,'Preview refresh never replaces or unfocuses the input node');
});

test('PR difficulty reads current skeletal muscle and fatigue rather than only initial body category',()=>{
  const f=fixture(),api=f.context,base=api.prDifficulty(35);
  f.state.growth.muscle=34;const grown=api.prDifficulty(35);assert.ok(grown.capacity>base.capacity);assert.ok(grown.windowMs>base.windowMs);
  f.state.fatigue=60;const tired=api.prDifficulty(35);assert.ok(tired.capacity<grown.capacity);assert.ok(tired.windowMs<grown.windowMs);
});

test('challenge sheet describes practice records honestly without changing progress',()=>{
  const f=fixture();f.state.prBest=40;const input=f.input(30);f.context.readSelectedPRLoad();
  const before=JSON.stringify(f.state);f.context.prChallengeSheet();assert.equal(JSON.stringify(f.state),before);
  const [title,content,music]=f.sheets.at(-1);assert.equal(title,'这次，向自己挑战');assert.equal(music,'pr');
  assert.match(content,/当前个人纪录/);assert.match(content,/已有纪录会保留/);assert.match(content,/id="pr-load"/);assert.match(content,/命中后不会再追加隐藏必败判定/);
  assert.equal(input.value,'30');
});
