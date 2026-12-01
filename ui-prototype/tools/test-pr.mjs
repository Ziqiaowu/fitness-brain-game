import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const code=await readFile(new URL('../dist/pr.js',import.meta.url),'utf8');
const qteCode=await readFile(new URL('../dist/qte.js',import.meta.url),'utf8');
function fixture(){const context=vm.createContext({});vm.runInContext(code,context);vm.runInContext(qteCode,context);return {pr:context.FitnessPR,qte:context.FitnessQTE};}
const base={muscle:31,baselineMuscle:31,baseStrength:40,strength:1,fatigue:0};

test('reference capacity uses current skeletal muscle, learned strength and fatigue independently',()=>{
  const {pr}=fixture();assert.equal(pr.profile({...base,load:40}).capacity,40);
  assert.ok(pr.profile({...base,muscle:35,load:40}).capacity>40);
  assert.ok(pr.profile({...base,muscle:28,load:40}).capacity<40);
  assert.ok(pr.profile({...base,strength:1.12,load:40}).capacity>40);
  assert.ok(pr.profile({...base,fatigue:40,load:40}).capacity<40);
  assert.equal(pr.profile({...base,load:80}).capacity,40,'Selecting a higher weight cannot raise the capacity');
});

test('more weight continuously speeds timing and narrows accuracy, without sudden easier thresholds',()=>{
  const {pr}=fixture();let previous=pr.profile({...base,load:10});
  for(let load=10.25;load<=100;load+=.25){const p=pr.profile({...base,load});
    assert.ok(p.durationMs<=previous.durationMs,'duration monotonic at '+load);
    assert.ok(p.end-p.start<=previous.end-previous.start+1e-9,'width monotonic at '+load);
    assert.ok(p.windowMs<=previous.windowMs+1e-9,'wall-clock accuracy monotonic at '+load);previous=p;
  }
});

test('equal load becomes easier as skeletal muscle rises, and harder as fatigue rises',()=>{
  const {pr}=fixture();let previous=pr.profile({...base,muscle:25,load:42});
  for(let muscle=25.25;muscle<=40;muscle+=.25){const p=pr.profile({...base,muscle,load:42});
    assert.ok(p.capacity>=previous.capacity);assert.ok(p.durationMs>=previous.durationMs);assert.ok(p.windowMs>=previous.windowMs);previous=p;
  }
  previous=pr.profile({...base,fatigue:0,load:42});
  for(let fatigue=1;fatigue<=100;fatigue++){const p=pr.profile({...base,fatigue,load:42});
    assert.ok(p.capacity<=previous.capacity);assert.ok(p.durationMs<=previous.durationMs);assert.ok(p.windowMs<=previous.windowMs);previous=p;
  }
});

test('normal, challenging and extreme profiles have distinct finite playable windows',()=>{
  const {pr,qte}=fixture();
  const easy=pr.profile({...base,load:34}),normal=pr.profile({...base,load:40}),over=pr.profile({...base,load:50}),extreme=pr.profile({...base,load:1000});
  assert.equal(easy.durationMs,2000);assert.equal(easy.windowMs,520);assert.equal(easy.overload,false);
  assert.equal(normal.durationMs,1450);assert.equal(normal.windowMs,261);assert.equal(normal.overload,false);
  assert.equal(over.durationMs,800);assert.equal(over.windowMs,40);assert.equal(over.overload,true);
  assert.equal(extreme.durationMs,650);assert.equal(extreme.windowMs,19.5);assert.equal(extreme.end-extreme.start,3);
  for(const p of [easy,normal,over,extreme]){
    assert.ok(p.start<p.center&&p.center<p.end&&p.end<100);
    assert.equal(qte.sample(p.start,p).phase,'release');assert.equal(qte.sample(p.center,p).phase,'release');assert.equal(qte.sample(p.end,p).phase,'release');
    assert.equal(qte.sample(p.start-.001,p).phase,'hold');assert.equal(qte.sample(p.end+.001,p).phase,'late');
  }
});

test('profiles are deterministic detached snapshots; changing input cannot shift an active target',()=>{
  const {pr}=fixture(),input={...base,load:45};const a=pr.profile(input),b=pr.profile(input);
  assert.deepEqual(a,b);assert.ok(Object.isFrozen(a));assert.ok(Object.isFrozen(pr.CURVE));assert.ok(pr.CURVE.every(Object.isFrozen));
  input.load=100;input.muscle=50;assert.equal(a.ratio,1.125);assert.notEqual(pr.profile(input).ratio,a.ratio);
});

test('malformed and extreme inputs produce finite bounded difficulty without mutating callers',()=>{
  const {pr}=fixture();
  for(const input of [undefined,null,{},[],42,'PR',{muscle:NaN,baselineMuscle:0,baseStrength:-1,strength:Infinity,fatigue:'50',load:'80'},
    {muscle:-999,baselineMuscle:99999,baseStrength:1e300,strength:-1,fatigue:1e300,load:Infinity}]){
    const before=JSON.stringify(input),p=pr.profile(input);
    assert.equal(JSON.stringify(input),before);
    for(const key of ['capacity','ratio','durationMs','start','center','end','windowMs'])assert.ok(Number.isFinite(p[key]),key);
    assert.ok(p.capacity>0&&p.ratio>0);assert.ok(p.durationMs>=650&&p.durationMs<=2400);assert.ok(p.windowMs>=19.5&&p.windowMs<=816);
  }
});
