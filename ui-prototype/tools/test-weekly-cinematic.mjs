import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const code=await readFile(new URL('../dist/weekly-cinematic.js',import.meta.url),'utf8');
function fixture(){const context=vm.createContext({});vm.runInContext(code,context);return context.FitnessWeeklyCinema;}
const plain=value=>JSON.parse(JSON.stringify(value));

test('a complete or partial week always partitions exactly five effective minutes',()=>{
  const cinema=fixture();assert.equal(cinema.DURATION_MS,300000);
  for(let days=1;days<=7;days++){
    const startDay=8-days,targetDay=8;let elapsed=0;
    for(let day=startDay;day<targetDay;day++){
      const b=cinema.dayBounds({startDay,targetDay},day);
      assert.equal(b.start,elapsed);assert.equal(b.day,day);assert.equal(b.totalDays,days);
      assert.equal(b.end-b.start,b.durationMs);assert.equal(b.index,day-startDay);
      assert.ok(Math.abs(b.durationMs-300000/days)<1);
      assert.equal(b.meal.start,b.start);assert.equal(b.meal.end,b.activity.start);
      assert.equal(b.activity.end,b.recovery.start);assert.equal(b.recovery.end,b.end);
      assert.ok(Math.abs((b.meal.end-b.start)-b.durationMs*.24)<=.5);
      assert.ok(Math.abs((b.activity.end-b.activity.start)-b.durationMs*.56)<=1);
      assert.ok(Math.abs((b.end-b.recovery.start)-b.durationMs*.2)<=.5);
      elapsed=b.end;
    }
    assert.equal(elapsed,300000);
  }
});

test('active deltas count exactly; omitted paused or hidden time cannot advance the clock',()=>{
  const cinema=fixture();let elapsed=0;
  for(let i=0;i<10000;i++)elapsed=cinema.advance(elapsed,25);
  assert.equal(elapsed,250000);
  const saved=JSON.stringify(cinema.normalize({elapsedMs:elapsed},{startDay:1,targetDay:8,currentDay:6}));
  // Loading later contributes no wall-clock delta of its own.
  const resumed=cinema.normalize(JSON.parse(saved),{startDay:1,targetDay:8,currentDay:6});
  assert.equal(resumed.elapsedMs,elapsed);assert.equal(cinema.advance(elapsed,0),elapsed);
  assert.equal(cinema.advance(elapsed,49999),299999);assert.equal(cinema.advance(elapsed,50000),300000);
  assert.equal(cinema.advance(elapsed,50001),300000);
  assert.equal(cinema.advance(1.25,.5),1.75,'sub-millisecond playback survives save/resume');
});

test('phase ceilings prevent playback from running past pending manual steps',()=>{
  const cinema=fixture(),b=cinema.bounds(1,8,1);
  assert.equal(cinema.advance(b.activity.start,100000,b.activity.end),b.activity.end);
  assert.equal(cinema.advance(b.activity.start,-200),b.activity.start);
  assert.equal(cinema.advance(b.activity.start,NaN),b.activity.start);
  assert.equal(cinema.advance(b.activity.start,Infinity),b.activity.start);
  assert.equal(cinema.advance(-1,10),10);assert.equal(cinema.advance(NaN,10),10);
  assert.equal(cinema.advance(299000,5000,Infinity),300000);
  assert.equal(cinema.advance(10,20,-1),0);
});

test('normalization preserves saved progress, migrates old days, and never trusts stored duration',()=>{
  const cinema=fixture(),settings={startDay:3,targetDay:8,currentDay:5};
  assert.deepEqual(plain(cinema.normalize(null,settings)),{version:1,durationMs:300000,elapsedMs:120000});
  assert.equal(cinema.normalize(null,{...settings,currentDay:3}).elapsedMs,0);
  assert.equal(cinema.normalize(null,{...settings,currentDay:8}).elapsedMs,300000);
  const raw=Object.freeze({version:99,durationMs:1,elapsedMs:42000.5,wallClock:123});
  assert.deepEqual(plain(cinema.normalize(raw,settings)),{version:1,durationMs:300000,elapsedMs:42000.5});
  assert.equal(raw.durationMs,1);assert.equal(cinema.normalize({elapsedMs:-1},settings).elapsedMs,0);
  assert.equal(cinema.normalize({elapsedMs:999999},settings).elapsedMs,300000);
  assert.equal(cinema.normalize({elapsedMs:'250000'},settings).elapsedMs,120000);
  assert.equal(cinema.normalize([],settings).elapsedMs,120000);
});

test('random event windows remain entirely in each daily phase and persist across fresh contexts',()=>{
  const cinema=fixture(),reloaded=fixture();let timings=new Set(),windows=new Set();
  for(let run=0;run<40;run++)for(let day=1;day<=7;day++){
    const b=cinema.bounds(1,8,day);
    for(const kind of ['meal','activity','recovery']){
      const phase=b[kind],timing=cinema.eventTiming('run-'+run,day,kind,phase.start,phase.end);
      assert.ok(timing.at>=phase.start);assert.ok(timing.expires<=phase.end);
      assert.ok(timing.windowMs>=8000&&timing.windowMs<=10000);
      assert.equal(timing.expires-timing.at,timing.windowMs);
      assert.deepEqual(plain(reloaded.eventTiming('run-'+run,day,kind,phase.start,phase.end)),plain(timing));
      timings.add(timing.at-phase.start);windows.add(timing.windowMs);
    }
  }
  assert.ok(timings.size>100,'different runs, days and kinds receive varied positions');
  assert.ok(windows.size>100,'response windows vary deterministically');
});

test('event identity separates kinds and days even with equal phase bounds',()=>{
  const cinema=fixture();const base=cinema.eventTiming('week-1',1,'meal',0,60000);
  assert.notDeepEqual(plain(base),plain(cinema.eventTiming('week-2',1,'meal',0,60000)));
  assert.notDeepEqual(plain(base),plain(cinema.eventTiming('week-1',2,'meal',0,60000)));
  assert.notDeepEqual(plain(base),plain(cinema.eventTiming('week-1',1,'activity',0,60000)));
});

test('invalid or unusually short event phases cannot produce out-of-phase or non-finite timestamps',()=>{
  const cinema=fixture();
  for(const [start,end] of [[0,0],[10,15],[1.25,1.75],[10,0],[-100,200],[299999,999999],[NaN,Infinity]]){
    const timing=cinema.eventTiming(null,NaN,null,start,end);
    assert.ok(Object.values(timing).every(Number.isFinite));
    assert.ok(timing.at>=0&&timing.at<=timing.expires&&timing.expires<=300000);
    assert.equal(timing.expires-timing.at,timing.windowMs);
  }
  assert.deepEqual(plain(cinema.eventTiming('x',1,'tiny',10,15)),{at:10,expires:15,windowMs:5});
});

test('remaining-time labels do not show zero before the five-minute clock finishes',()=>{
  const cinema=fixture();
  for(const [ms,label] of [[300000,'05:00'],[299999,'05:00'],[299000,'04:59'],[60000,'01:00'],[59999,'01:00'],[1000,'00:01'],[1,'00:01'],[0,'00:00'],[-1,'00:00'],[NaN,'00:00'],[Infinity,'00:00'],[999999,'05:00']])assert.equal(cinema.format(ms),label);
});

test('invalid day inputs use bounded complete-week defaults',()=>{
  const cinema=fixture();
  assert.deepEqual(plain(cinema.dayBounds(null)),plain(cinema.bounds(1,8,1)));
  assert.equal(cinema.bounds(3,5,1).day,3);assert.equal(cinema.bounds(3,5,100).day,4);
  assert.equal(cinema.bounds(1,999,1).totalDays,7);
  assert.equal(cinema.bounds(5,5,5).totalDays,7);
});
