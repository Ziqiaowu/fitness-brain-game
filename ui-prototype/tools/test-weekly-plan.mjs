import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const code=await readFile(new URL('../dist/weekly-plan.js',import.meta.url),'utf8');
const uiCode=await readFile(new URL('../dist/weekly-plan-ui.js',import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const meals=[{short:'备餐',price:35,kcal:2100,protein:120},{short:'餐盒',price:50,kcal:2200,protein:125},{short:'外卖',price:70,kcal:2650,protein:100}];
const portions=[{label:'少一份主食',price:0,kcal:-250,protein:-10},{label:'标准份量',price:0,kcal:0,protein:0},{label:'多一份加餐',price:8,kcal:300,protein:10}];
const products=[{type:'蛋白粉',kcal:120,protein:24,price:180},{type:'增肌粉',kcal:380,protein:18,price:99}];
const catalog={meals,portions,products,mealMinutes:[30,10,10]};
function fixture(){const context=vm.createContext({});vm.runInContext(code,context);return {context,api:context.FitnessWeeklyPlan};}

test('legacy daily preferences become seven independent days without inventing supplement use',()=>{
  const {api}=fixture();const plan=api.normalize(undefined,{meal:2,portion:0,sleep:'long'});
  assert.equal(plan.version,1);assert.equal(plan.dietPlan.length,7);assert.equal(plan.eventPolicy,'balanced');
  for(const day of plan.dietPlan)assert.deepEqual(plain(day),{meal:2,portion:0,sleep:'long',supplements:[0,0]});
  plan.dietPlan[0].supplements[0]=2;plan.dietPlan[0].meal=1;
  assert.equal(plan.dietPlan[1].meal,2);assert.equal(plan.dietPlan[1].supplements[0],0);
});

test('normalization repairs malformed fields while preserving valid daily variation',()=>{
  const {api}=fixture(),input={dietPlan:[{meal:1,portion:2,sleep:'short',supplements:[2,1]},{meal:'2',portion:-1,sleep:'constructor',supplements:[Infinity,-2]}],eventPolicy:'aggressive',run:{status:'running'}};
  const before=JSON.stringify(input),output=api.normalize(input,{meal:2,portion:0,sleep:'long'});
  assert.deepEqual(plain(output.dietPlan[0]),{meal:1,portion:2,sleep:'short',supplements:[2,1]});
  assert.deepEqual(plain(output.dietPlan[1]),{meal:2,portion:0,sleep:'long',supplements:[0,0]});
  assert.equal(output.eventPolicy,'aggressive');assert.equal(output.run,undefined);assert.equal(JSON.stringify(input),before);
  for(const bad of [null,3,'x',[],undefined])assert.deepEqual(plain(api.normalize(bad)),plain(api.normalize()));
});

test('strict snapshots reject incomplete, sparse and invalid weekly inputs',()=>{
  const {api}=fixture();
  for(const broken of [null,{},[],{dietPlan:[],eventPolicy:'balanced'},{dietPlan:new Array(7),eventPolicy:'balanced'}])assert.throws(()=>api.snapshot(broken));
  const badValues={meal:[-1,3,'0',null],portion:[-1,3,'1',NaN],sleep:['constructor','other',1],supplements:[[0],new Array(2),[0,3],[-1,0],[0,'2']]};
  for(const [key,values] of Object.entries(badValues))for(const value of values){const input=api.normalize();input.dietPlan[3][key]=value;assert.throws(()=>api.snapshot(input),/第 4 天/);}
  const input=api.normalize();input.eventPolicy='constructor';assert.throws(()=>api.snapshot(input),/七天/);
});

test('snapshots are deep frozen detached settings and do not consume stock or include execution state',()=>{
  const {api}=fixture(),input=api.normalize();input.dietPlan[0].supplements=[1,2];input.run={status:'running'};
  const output=api.snapshot(input);assert.ok(Object.isFrozen(output));assert.ok(Object.isFrozen(output.dietPlan));
  assert.ok(output.dietPlan.every(row=>Object.isFrozen(row)&&Object.isFrozen(row.supplements)));
  input.dietPlan[0].meal=2;input.dietPlan[0].supplements[0]=0;
  assert.equal(output.dietPlan[0].meal,0);assert.equal(output.dietPlan[0].supplements[0],1);assert.equal(output.run,undefined);
});

test('daily totals combine meal portion and scheduled supplements without charging a bag again',()=>{
  const {api}=fixture(),row={meal:1,portion:2,sleep:'long',supplements:[1,2]};
  assert.deepEqual(plain(api.dayTotals(row,catalog)),{kcal:3380,protein:195,foodCost:58,mealMinutes:10,sleepMinutes:10,supplements:[1,2]});
  assert.equal(api.dayTotals({meal:0,portion:0,sleep:'short'},catalog).kcal,1850);
  assert.throws(()=>api.dayTotals(row,{...catalog,meals:[]}),/目录/);
});

test('weekly summary includes all days and exact inventory needs',()=>{
  const {api}=fixture(),plan=api.normalize();plan.dietPlan[0]={meal:1,portion:2,sleep:'long',supplements:[1,2]};
  const result=api.summarize(plan.dietPlan,catalog);
  assert.equal(result.foodCost,268);assert.equal(result.kcal,15980);assert.equal(result.protein,915);
  assert.deepEqual(plain(result.supplements),[1,2]);assert.equal(result.days.length,7);
  assert.ok(Object.isFrozen(result.days));assert.equal(plan.dietPlan[0].supplements[0],1);
});

function uiFixture(){
  const {api,context}=fixture(),listeners={},messages=[];
  context.window=context;context.document={addEventListener:(name,handler)=>{listeners[name]=handler;}};
  context.state={day:1,weekly:{...api.normalize(),run:{id:'keep-me',status:'paused'}},meal:0,campaign:{portion:1,sleep:'balanced'},trainingRecords:[],eventState:{daily:{}},done:false,inventory:[3,5]};
  Object.assign(context,{MEALS:meals,PORTIONS:portions,PRODUCTS:products,SLEEP_OPTIONS:{short:{label:'熬夜'},balanced:{label:'正常'},long:{label:'提前休息'}},FitnessEvents:{BUDGET:{mealReservation:[30,10,10]}},selectedDay:0,DAYS:['一','二','三','四','五','六','日'],dayIndex:()=>0,weeklyIsRunning:()=>false,toast:message=>messages.push(message),render:()=>{},escapeHTML:value=>String(value)});
  vm.runInContext(uiCode,context);context.resetWeeklyDraft();
  return {api,context,listeners,messages,getDraft:()=>plain(vm.runInContext('draftDietPlan',context))};
}

test('diet edits remain a draft until saved and preserve week execution metadata',()=>{
  const {context,getDraft}=uiFixture();context.weeklyPlanChangeField('meal','1');context.weeklyPlanChangeSupplement(0,'2');
  assert.equal(context.state.weekly.dietPlan[0].meal,0);assert.equal(getDraft()[0].meal,1);assert.equal(context.weeklyPlanDirty(),true);
  assert.equal(context.applyWeeklyPlanDraft(),true);assert.equal(context.state.weekly.dietPlan[0].meal,1);
  assert.deepEqual(plain(context.state.weekly.dietPlan[0].supplements),[2,0]);assert.equal(context.state.weekly.run.id,'keep-me');assert.equal(context.weeklyPlanDirty(),false);
});

test('copying a diet preserves already begun days and copies detached arrays',()=>{
  const {context,getDraft}=uiFixture();context.state.done=true;context.selectedDay=2;
  context.weeklyPlanChangeField('meal','2');context.weeklyPlanChangeSupplement(1,'1');context.weeklyPlanCopyDiet();
  const draft=getDraft();assert.equal(draft[0].meal,0);for(let i=1;i<7;i++){assert.equal(draft[i].meal,2);assert.equal(draft[i].supplements[1],1);}
  context.weeklyPlanChangeSupplement(1,'2');assert.equal(getDraft()[1].supplements[1],1);
});

test('running weeks lock every field, policy, copy and save without partial mutation',()=>{
  const {context,getDraft,listeners}=uiFixture();context.weeklyIsRunning=()=>true;const before=JSON.stringify(getDraft());
  context.weeklyPlanChangeField('meal','2');context.weeklyPlanChangeSupplement(1,'2');context.weeklyPlanCopyDiet();
  listeners.change({target:{dataset:{},value:'aggressive',hasAttribute:()=>true}});
  assert.equal(JSON.stringify(getDraft()),before);assert.equal(context.applyWeeklyPlanDraft(),false);assert.equal(context.state.weekly.eventPolicy,'balanced');
  for(let day=0;day<7;day++)assert.equal(context.weeklyPlanDayLocked(day),true);
});

test('a paused week cannot rewrite food already applied before the first workout',()=>{
  const {context,getDraft}=uiFixture();context.state.weekly.run=null;context.state.weekly.dayApplied=context.state.day;
  assert.equal(context.weeklyPlanDayLocked(0),true);assert.equal(context.weeklyPlanDayLocked(1),false);
  context.weeklyPlanChangeField('meal','2');context.weeklyPlanChangeSupplement(0,'2');
  assert.equal(getDraft()[0].meal,0);assert.equal(getDraft()[0].supplements[0],0);
  context.selectedDay=1;context.weeklyPlanChangeField('meal','2');context.weeklyPlanCopyDiet();
  assert.equal(getDraft()[0].meal,0);assert.equal(getDraft()[1].meal,2);assert.equal(context.applyWeeklyPlanDraft(),true);
});

test('restoring today only keeps future diet changes and rejects a locked current day rewrite',()=>{
  const {context,getDraft}=uiFixture();context.weeklyPlanChangeField('meal','2');context.selectedDay=2;context.weeklyPlanChangeField('portion','2');
  context.state.done=true;assert.equal(context.weeklyDietTodayDiffers(),true);assert.equal(context.applyWeeklyPlanDraft(),false);
  context.keepTodayWeeklyDraft();assert.equal(context.weeklyDietTodayDiffers(),false);assert.equal(getDraft()[2].portion,2);assert.equal(context.applyWeeklyPlanDraft(),true);
});

test('UI shows weekly cost and supplement shortfall while changing no saved plan',()=>{
  const {context}=uiFixture();context.weeklyPlanChangeSupplement(0,'2');context.weeklyPlanCopyDiet();const before=JSON.stringify(context.state);
  assert.match(context.weeklyPlanOverview(),/库存还差 11 份/);assert.match(context.weeklyPlanOverview(),/¥245/);
  assert.match(context.weeklyPlanFields(),/id="weekly-meal"/);assert.match(context.weeklyPlanFields(),/复制到其他可编辑日期/);
  assert.equal(JSON.stringify(context.state),before);
});
