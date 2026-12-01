import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const code=await readFile(new URL('../dist/qte.js',import.meta.url),'utf8');
function fixture(){
  const window={};vm.runInContext(code,vm.createContext({window}));
  const values=new Map();const stage={dataset:{},style:{setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)}};
  return {api:window.FitnessQTE,stage,values};
}
test('the visual window retains exact existing input boundaries',()=>{
  const {api}=fixture();
  assert.equal(api.WINDOW.durationMs,1800);assert.equal(api.sample(56.99).phase,'hold');
  assert.equal(api.sample(57).phase,'release');assert.equal(api.sample(68).phase,'release');
  assert.equal(api.sample(79).phase,'release');assert.equal(api.sample(79.01).phase,'late');
  assert.equal(api.WINDOW.center,68);assert.ok(Object.isFrozen(api.WINDOW));
});
test('white outline thickens to gold then visibly fades after the window',()=>{
  const {api}=fixture(),start=api.sample(0),mid=api.sample(35),gold=api.sample(68),late=api.sample(100);
  assert.match(start.color,/245,248,242/);assert.match(gold.color,/255,205,83/);
  assert.ok(start.edgePx<mid.edgePx&&mid.edgePx<gold.edgePx);
  assert.ok(gold.glowPx>mid.glowPx&&mid.glowPx>start.glowPx);
  assert.ok(late.edgePx<gold.edgePx/3&&late.glowPx<gold.glowPx/3);
  assert.match(late.color,/,0\.15\)$/);assert.ok(Object.isFrozen(gold));
});
test('malformed inputs are finite and do not invent a successful phase',()=>{
  const {api}=fixture();for(const bad of [undefined,null,'68',NaN,Infinity,-Infinity,{},[]]){
    const sample=api.sample(bad);assert.equal(sample.value,0);assert.equal(sample.phase,'hold');
  }
  assert.equal(api.sample(-1).value,0);assert.equal(api.sample(102).value,100);
});
test('begin and repeated update replace visual state without any timer or saved game dependency',()=>{
  const {api,stage,values}=fixture();api.begin(stage);assert.equal(stage.dataset.qte,'holding');
  api.update(stage,68);assert.equal(stage.dataset.qtePhase,'release');assert.equal(values.get('--qte-edge'),'3.8px');
  api.finish(stage,'success');assert.equal(stage.dataset.qte,'success');assert.equal(stage.dataset.qtePhase,undefined);
  api.begin(stage);assert.equal(stage.dataset.qte,'holding');assert.equal(stage.dataset.qtePhase,'hold');assert.equal(values.get('--qte-edge'),'0.6px');
  api.update(stage,95);assert.equal(stage.dataset.qtePhase,'late');
});
test('cancel, reset and invalid outcomes fully remove stale outlines and phase',()=>{
  const {api,stage,values}=fixture();for(const kind of ['cancel','unknown',undefined]){
    api.update(stage,68);api.finish(stage,kind);assert.deepEqual(stage.dataset,{});assert.equal(values.size,0);
  }
  api.finish(stage,'early');assert.equal(stage.dataset.qte,'early');api.reset(stage);
  api.finish(stage,'late');assert.equal(stage.dataset.qte,'late');api.reset(stage);assert.equal(values.size,0);
  for(const node of [null,undefined,{}, {dataset:{}}]){api.begin(node);api.update(node,68);api.finish(node,'success');api.reset(node);}
});
test('standalone module needs no document, performance or animation scheduler',()=>{
  const context=vm.createContext({});vm.runInContext(code,context);assert.equal(context.FitnessQTE.sample(68).phase,'release');
});
