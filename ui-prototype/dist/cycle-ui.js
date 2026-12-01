'use strict';
const COLLECTION_STORAGE='fitness-brain-collection-v1';
let campaignAutoBusy=false, campaignAutoCancel=false;
const SLEEP_OPTIONS={short:{label:'熬夜摸鱼',quality:.65,recovery:7,minutes:0},balanced:{label:'按时睡觉',quality:1,recovery:14,minutes:0},long:{label:'提前休息',quality:1.1,recovery:20,minutes:10}};
const PORTIONS=[{label:'少一份主食',kcal:-250,protein:-10,price:0},{label:'标准份量',kcal:0,protein:0,price:0},{label:'多一份加餐',kcal:300,protein:10,price:8}];
function campaignSuggest(id,p,context) {
  const spec=TRAINING.profile(id),candidates=[];
  const base=TRAINING.normalizePrescription(id,{...p,rir:2});
  const loads=spec.kind==='weighted'?Array.from({length:Math.floor((spec.max-spec.min)/spec.step)+1},(_,i)=>spec.min+i*spec.step):[0];
  for(const load of loads){for(const reps of spec.kind==='bodyweight'?[6,7,8,9,10,11,12]:[base.reps]){
    const value={...base,load,reps},result=TRAINING.simulate(id,value,context);
    const score=(result.success?0:1000)+Math.abs(result.avgRir-2.8)*10+Math.abs(reps-base.reps)*.2;
    candidates.push({value,result,score});
  }}
  candidates.sort((a,b)=>a.score-b.score);return candidates[0]?.value||base;
}
function newCampaignState(bodyIndex=0) {
  const body=[0,1,2].includes(bodyIndex)?bodyIndex:0,s=freshState();
  Object.assign(s,{day:1,body,money:800,fatigue:0,habit:0,skills:EXERCISES.map(()=>0),planHits:0,demoStage:'campaign',eventSeen:false,endings:readCollection(),growth:window.FitnessGrowth.create(body,1),campaign:{version:1,startDay:1,legacy:false,sleep:'balanced',portion:1,paidThrough:28,nextGym:0,life:null,lifeHistory:[],illUntil:0,chapterAwards:[],ended:null,seenIntro:false}});
  for(let day=0;day<7;day++){
    let fatigue=0;
    for(const id of s.exercisePlan[day]){
      const initial={...s.prescriptionPlan[day][id],sets:body===2&&id==='bodyweight_squat'?2:3};
      const p=campaignSuggest(id,initial,{body,fatigue,strength:1});
      s.prescriptionPlan[day][id]=p;fatigue+=TRAINING.simulate(id,p,{body,fatigue,strength:1}).fatigueCost;
    }
  }
  return s;
}
function initializeCampaign() {
  if(!state.campaign||state.campaign.version!==1){state.campaign={version:1,startDay:state.day,legacy:true,sleep:'balanced',portion:1,paidThrough:state.day+27,nextGym:state.gym,life:null,lifeHistory:[],illUntil:0,chapterAwards:[],ended:null,seenIntro:true};}
  const c=state.campaign;
  c.sleep=Object.hasOwn(SLEEP_OPTIONS,c.sleep)?c.sleep:'balanced';
  c.portion=[0,1,2].includes(c.portion)?c.portion:1;
  c.startDay=Number.isSafeInteger(c.startDay)&&c.startDay>0?c.startDay:state.day;
  c.paidThrough=Number.isSafeInteger(c.paidThrough)&&c.paidThrough>=0?c.paidThrough:state.day+27;
  c.nextGym=c.nextGym===1?1:0;c.illUntil=Number.isSafeInteger(c.illUntil)?Math.min(state.day+3,c.illUntil):0;
  const normalizeLife=row=>{
    const catalog=window.FitnessWorld?.LIFE_EVENTS||{},event=typeof row?.id==='string'&&Object.hasOwn(catalog,row.id)?catalog[row.id]:null,choice=event?.choices?.find(item=>item.id===row?.choice);
    return event&&choice&&Number.isSafeInteger(row.day)&&row.day>0&&row.day<=state.day?{day:row.day,id:event.id,title:event.title,choice:choice.id,recoveryMultiplier:choice.recoveryMultiplier}:null;
  };
  c.lifeHistory=Array.isArray(c.lifeHistory)?c.lifeHistory.map(normalizeLife).filter(Boolean).slice(-56):[];
  c.life=normalizeLife(c.life);
  c.planOutcomes=Array.isArray(c.planOutcomes)?c.planOutcomes.filter(v=>typeof v==='boolean').slice(-4):[];
  if(c.lifeOffer?.day!==state.day||!Object.hasOwn(window.FitnessWorld?.LIFE_EVENTS||{},c.lifeOffer?.id))c.lifeOffer=null;
  c.danger=['accident','sudden'].includes(c.danger)?c.danger:null;
  c.chapterAwards=Array.isArray(c.chapterAwards)?c.chapterAwards.filter(Number.isSafeInteger):[];
  c.ended=['accident','sudden','charity'].includes(c.ended)?c.ended:null;
  state.prBest=typeof state.prBest==='number'&&Number.isFinite(state.prBest)&&state.prBest>0?Math.min(200,state.prBest):null;
  state.prAttemptDay=Number.isSafeInteger(state.prAttemptDay)&&state.prAttemptDay>=0?state.prAttemptDay:0;
  state.done=state.done===true;state.pr=state.pr===true;
  state.restCredits=Number.isFinite(state.restCredits)?Math.max(0,Math.min(7,Math.floor(state.restCredits))):0;
  state.planHits=Number.isFinite(state.planHits)?Math.max(0,Math.min(4,Math.floor(state.planHits))):0;
  if(c.life?.day!==state.day)c.life=null;
  state.growth=window.FitnessGrowth.normalize(state.growth,state.body,state.day);
  state.endings=[...new Set([...(Array.isArray(state.endings)?state.endings:[]),...readCollection()])].filter(id=>['thin','habit','pr','charity','powder','traps','accident','sudden'].includes(id));
}
function readCollection(){try{const value=JSON.parse(localStorage.getItem(COLLECTION_STORAGE)||'[]');return Array.isArray(value)?value.filter(x=>typeof x==='string'):[];}catch{return [];}}
function collectEnding(id){if(!state.endings.includes(id))state.endings.push(id);try{localStorage.setItem(COLLECTION_STORAGE,JSON.stringify([...new Set([...readCollection(),...state.endings])]));}catch{/* collection remains in current save */}}
function persistCollection(){state.endings.forEach(collectEnding);}
function campaignNutrition(){const m=MEALS[state.meal],portion=PORTIONS[state.campaign?.portion??1];return {kcal:m.kcal+portion.kcal+state.consumed.reduce((sum,n,i)=>sum+n*PRODUCTS[i].kcal,0),protein:m.protein+portion.protein+state.consumed.reduce((sum,n,i)=>sum+n*PRODUCTS[i].protein,0)};}
function campaignDayPrice(){return MEALS[state.meal].price+PORTIONS[state.campaign?.portion??1].price;}
function campaignConditions(){return !state.campaign?.legacy&&window.FitnessWorld?window.FitnessWorld.conditions(state.eventState.seed,state.day):{weather:SCENES.weatherForDay(state.day),label:'日常天气',commuteExtra:0,description:'按自己的节奏安排今天。'};}
function campaignCommuteExtra(){return campaignConditions().commuteExtra||0;}
function campaignSceneWeather(){const weather=campaignConditions().weather;return {rainy:'rain',cloudy:'breeze'}[weather]||weather;}
function campaignLifeOffer(){
  const c=state.campaign;if(!c||c.legacy||c.ended||c.life?.choice||!window.FitnessWorld||state.day===c.startDay)return null;
  if(c.lifeOffer?.day===state.day)return window.FitnessWorld.LIFE_EVENTS[c.lifeOffer.id];
  if(c.noLifeDay===state.day)return null;
  const offer=window.FitnessWorld.lifeOffer(state.eventState.seed,state.day,{fatigue:state.fatigue,illDays:Math.max(0,c.illUntil-state.day+1),trainingDay:todayTrain(),recentIds:c.lifeHistory.slice(-3).map(row=>row.id),recentEvents:c.lifeHistory});
  if(offer)c.lifeOffer={day:state.day,id:offer.id};else c.noLifeDay=state.day;
  save();return offer;
}
function campaignLifeSheet(){
  const offer=campaignLifeOffer(),c=state.campaign,weather=campaignConditions();
  if(!offer){openSheet('今天的生活小事',`<p>${escapeHTML(weather.label)} · ${escapeHTML(weather.description)}</p>${c.life?.choice?`<p>第 ${state.day} 天已处理「${escapeHTML(c.life.title)}」，选择已保存，不会重复结算。</p>`:'<p>今天没有待决定的生活事件，按计划继续就好。</p>'}${c.lifeHistory.length?'<h3>最近的小插曲</h3>'+c.lifeHistory.slice(-5).reverse().map(row=>`<div class="list-row"><span>第 ${row.day} 天 · ${escapeHTML(row.title)}</span><span class="tag">${{cautious:'谨慎',balanced:'均衡',aggressive:'激进'}[row.choice]||'已处理'}</span></div>`).join(''):''}<button class="primary" data-action="close">回到今天</button>`,'event');return;}
  openSheet(offer.title,`<section class="life-event"><p>${escapeHTML(offer.description)}</p>${offer.choices.map(choice=>`<button class="option-card" data-life-choice="${choice.id}" ${choice.timeCost>eventRemainingMinutes()?'disabled':''}><span><strong>${{cautious:'谨慎',balanced:'均衡',aggressive:'激进'}[choice.id]} · ${escapeHTML(choice.title)}</strong><small>${escapeHTML(choice.description)}<br>${choice.timeCost?'占用 '+choice.timeCost+' 分钟':'不额外占用时间'}${choice.fatigueDelta?' · 疲劳 '+(choice.fatigueDelta>0?'+':'')+choice.fatigueDelta:''}${choice.cashDelta?' · 资金 '+(choice.cashDelta>0?'+':'')+'¥'+choice.cashDelta:''}</small></span></button>`).join('')}<p class="hint">只影响游戏内当天安排与恢复。选择会保存，不能刷新重抽。普通生活事件不会随机触发死亡结局。</p></section><button class="text-button full" data-action="close">稍后再决定</button>`,'event');
}
function campaignChooseLife(id){
  const offer=campaignLifeOffer(),choice=offer?.choices.find(row=>row.id===id);if(!choice)return;
  if(choice.cashDelta<0&&state.money+choice.cashDelta<foodReserve()){toast('这项安排会挤占基础餐费');return;}
  if(!eventSpendEntries([['life:'+offer.id,choice.timeCost]])){toast('今天没有足够时间，换一种安排吧');return;}
  const c=state.campaign;
  state.fatigue=Math.max(0,Math.min(100,state.fatigue+choice.fatigueDelta));state.money+=choice.cashDelta;
  if(choice.illDays)c.illUntil=Math.max(c.illUntil,state.day+choice.illDays-1);
  c.life={day:state.day,id:offer.id,title:offer.title,choice:id,recoveryMultiplier:choice.recoveryMultiplier};
  c.lifeHistory=[...c.lifeHistory,c.life].slice(-56);c.lifeOffer=null;save();render(true);
  if(offer.id==='maintenance'&&id==='aggressive'){campaignDangerSheet('accident');return;}
  if(state.fatigue>=80&&c.sleep==='short'){campaignDangerSheet('sudden');return;}
  campaignLifeSheet();
}
function campaignDangerSheet(kind){
  const story=window.FitnessWorld?.dangerStory(kind);if(!story)return;
  state.campaign.danger=kind;save();
  openSheet(story.title,`<div class="ending-story"><p>${escapeHTML(story.description)}</p><p class="cycle-alert">${escapeHTML(story.warning)}</p><button class="primary" data-action="abort-danger">${escapeHTML(story.abortLabel)}</button><button class="text-button full" data-danger-confirm="${kind}">${escapeHTML(story.continueLabel)}</button><p class="model-caption">这是明确分支的虚构剧情，不是训练行为的现实概率预测。</p></div>`,'event');
}
function campaignEndDanger(kind){
  if(state.campaign.danger!==kind||!['accident','sudden'].includes(kind))return;
  collectEnding(kind);state.campaign.ended=kind;state.campaign.danger=null;pendingTraining=null;campaignAutoCancel=true;save();render();campaignEndingSheet(kind);
}
function campaignAbortDanger(){state.campaign.danger=null;if(!state.done)finishDay(false);save();closeOverlay();render();toast('已停止挑战，把今天留给恢复。');}
function campaignEndingSheet(id){
  const entry=window.FitnessWorld?.ENDINGS[id];if(!entry)return;
  const unlocked=state.endings.includes(id);
  openSheet(entry.title||entry.name,`<div class="ending-story"><span class="tag gold-tag">${unlocked?'已收录':'尚未收录'}</span><p>${escapeHTML(unlocked?entry.description:entry.unlockHint)}</p>${state.campaign.ended?'<button class="primary" data-action="new-campaign">开始新的养成</button>':'<button class="primary" data-action="close">继续今天的安排</button>'}</div>`,'ending');
}
function campaignEndingsSheet(){
  const entries=window.FitnessWorld?.ENDINGS||{};
  openSheet('你的健身故事',`<p>达成目标、过程成就与终局经历分别收录。开始新角色会保留图鉴。</p>${Object.entries(entries).filter(([id])=>id!=='hidden').map(([id,e])=>`<button class="option-card" data-ending="${id}"><span><strong>${escapeHTML(e.title||e.name||id)}</strong><small>${escapeHTML({achievement:'成长经历',ending:'阶段结局','bad-ending':'终局故事'}[e.kind])} · ${escapeHTML(e.unlockHint)}</small></span><span class="tag">${state.endings.includes(id)?'已收录':'未解锁'}</span></button>`).join('')}<p class="hint">已收录 ${state.endings.length} / 8。严重结局只在明确警告的剧情选择后结束本局，普通训练不会随机判定死亡。</p><button class="secondary full" data-action="hidden-ending">看看脑袋尖尖</button>`,'ending');
}
function campaignHiddenSheet(){const all=['thin','habit','pr','charity','powder','traps','accident','sudden'].every(id=>state.endings.includes(id));openSheet('脑袋尖尖',`<div class="ending-story"><div class="success-emblem">${all?'尖':'?'}</div><h3>${all?'终于，你把脑袋练出来了':'还差一点点，就能想明白'}</h3><p>${all?'你见过加班的斜方肌、看懂了营养标签，也知道什么时候收手。最后解锁的天赋是：下一次，先想明白再加重量。':`集齐 8 个故事后解锁。当前 ${state.endings.length} / 8，图鉴跨角色保留。`}</p><button class="primary" data-action="close">${all?'脑袋已上线，继续好好练':'先把今天过明白'}</button></div>`,'ending');}
function campaignHomePanel(){
  const g=window.FitnessGrowth.report(state.growth),c=state.campaign,day=g.completedDays%28+1,weather=campaignConditions();
  if(c.ended)return `<section class="chapter-card"><h3>这一段故事，已经收录</h3><p>角色的本次旅程已结束，图鉴会保留。换个起点，看看下一种人生。</p><button class="primary" data-action="new-campaign">开始新的养成</button><button class="text-button full" data-action="endings">查看故事图鉴</button></section>`;
  return `<section class="chapter-card" aria-label="养成进度"><div class="card-heading"><h3>第 ${Math.floor(g.completedDays/28)+1} 章 · 第 ${day} / 28 天</h3><button class="text-button" data-action="report">看进展</button></div><p class="cycle-note">${c.legacy?'从当前存档开始记录；不会补造过去的身体变化。':g.completedDays<7?'先把动作练熟，每 7 天评估身体变化。':autoReady()?'习惯已能接班：按周托管，重要选择时停下来。':'继续执行计划，熟练动作可以自动做组。'}</p><div class="cycle-progress"><i style="width:${day/28*100}%"></i></div><span class="cycle-pill">${escapeHTML(weather.label)}</span><span class="cycle-pill">${SLEEP_OPTIONS[c.sleep].label}</span>${c.illUntil>=state.day?'<span class="cycle-pill">身体不适 · 今天恢复</span>':''}<p class="cycle-note">${escapeHTML(weather.description)}</p><button class="text-button" data-action="life-event">${campaignLifeOffer()?'今天还有一件事，等你决定':'查看今日状态'}</button>${autoReady()?'<button class="secondary full" data-action="auto-week">按计划推进到本周评估</button>':''}${g.completedDays===0?'<button class="text-button full" data-action="new-campaign">选择体型，开始自己的故事</button>':''}</section>`;
}
function campaignFoodPanel(){
  const c=state.campaign,b=window.FitnessGrowth.body(state.growth),n=campaignNutrition();
  return `<section class="paper-card"><h3>吃多少，睡多久，也由你安排</h3><p class="cycle-note">当前角色 ${b.weight.toFixed(1)} kg · 今日蛋白质 ${(n.protein/b.weight).toFixed(2)} g/kg。身体每周评估，不因一顿饭立即变化。</p><div class="cycle-options" role="group" aria-label="餐食份量">${PORTIONS.map((p,i)=>`<button data-cycle-portion="${i}" class="${c.portion===i?'selected':''}" aria-pressed="${c.portion===i}">${p.label}<small>${p.kcal>0?'+':''}${p.kcal} kcal${p.price?' · +¥'+p.price:''}</small></button>`).join('')}</div><h3>今晚的恢复安排</h3><div class="cycle-options" role="group" aria-label="睡眠安排">${Object.entries(SLEEP_OPTIONS).map(([id,p])=>`<button data-cycle-sleep="${id}" class="${c.sleep===id?'selected':''}" aria-pressed="${c.sleep===id}">${p.label}<small>${p.minutes?'准备占用 10 分钟':id==='short'?'恢复较少':'正常恢复'}</small></button>`).join('')}</div><p class="hint">份量与作息会沿用到次日。提前休息每天另花 10 游戏分钟；每次选择只扣一次。所有恢复系数为游戏参数。</p><button class="text-button full" data-action="growth-knowledge">看看身体变化的依据</button></section>`;
}
function campaignChooseSleep(value){
  if(!SLEEP_OPTIONS[value]||state.campaign.ended)return;
  if(value==='long'&&!Object.hasOwn(state.eventState.daily.spending,'sleep-prep')&&!eventSpendEntries([['sleep-prep',10]])){toast('提前收工需要留出 10 分钟，今天的时间不够了');return;}
  state.campaign.sleep=value;save();render(true);toast('今晚的恢复安排已更新');
}
function campaignChoosePortion(index){
  if(!PORTIONS[index]||state.campaign.ended)return;
  if(state.money-MEALS[state.meal].price-PORTIONS[index].price<(6-dayIndex())*35){toast('先留够本周基础餐费');return;}
  state.campaign.portion=index;save();render(true);
}
function campaignSettleDay(){
  const c=state.campaign,sleep=SLEEP_OPTIONS[c.sleep],life=c.life?.choice?c.life:null;
  state.growth=window.FitnessGrowth.settleDay(state.growth,{day:state.day,...campaignNutrition(),fatigue:state.fatigue,recoveryQuality:sleep.quality*(life?.recoveryMultiplier??1),trainingRecords:state.trainingRecords,plannedTrain:todayTrain(),planCompleted:state.done&&!state.recoveryAdjusted,habit:state.habit,recoveryReason:state.campaign.illUntil>=state.day?'illness':state.eventState.injuries.some(row=>row.remainingTrainingDays>0||row.lastRecoveryDay===state.day)?'injury':state.recoveryAdjusted?'choice':null});
  const report=window.FitnessGrowth.report(state.growth);
  if(report.goal.reached)collectEnding('thin');
  if(state.eventState.history.some(row=>row.eventId==='compensation'&&row.outcome?.completed))collectEnding('traps');
  if(report.completedDays>0&&report.completedDays%28===0&&!c.chapterAwards.includes(report.completedDays)){
    c.chapterAwards.push(report.completedDays);
    if(state.growth.days.slice(-28).filter(day=>day.sets>0).length<4)collectEnding('charity');
  }
  persistCollection();
  return {weekly:report.completedDays>0&&report.completedDays%7===0,recovery:Math.round(sleep.recovery*(life?.recoveryMultiplier??1))};
}
function campaignAfterAdvance(){
  const c=state.campaign;c.life=null;c.lifeOffer=null;
  if(c.sleep==='long')eventSpendEntries([['sleep-prep',10]]);
  if(state.day>c.paidThrough){
    const price=c.nextGym?400:200;
    if(state.money-price>=foodReserve()){state.money-=price;state.gym=c.nextGym;c.paidThrough=state.day+27;}
  }
}
function campaignTrainingGate(){
  if(state.campaign.ended){campaignEndingsSheet();return false;}
  if(state.campaign.danger){campaignDangerSheet(state.campaign.danger);return false;}
  if(campaignLifeOffer()){campaignLifeSheet();return false;}
  if(state.campaign.illUntil>=state.day){openSheet('今天，给身体放个假',`<p>身体不适状态还需 ${state.campaign.illUntil-state.day+1} 个游戏日。今天暂停力量训练与 PR，照常饮食，把安排改为恢复。</p><button class="primary" data-action="end-recovery">按恢复结束今天</button><button class="text-button full" data-action="go-food">安排饮食与休息</button>`,'recovery');return false;}
  if(state.day>state.campaign.paidThrough){campaignGymSheet();return false;}
  return true;
}
function campaignReportSheet(){
  const r=window.FitnessGrowth.report(state.growth),b=r.current,change=r.change;
  const signed=(v,d=1)=>(v>0?'+':'')+Number(v).toFixed(d);
  openSheet('阶段报告 · 这次是你的记录',`<div class="stage-report"><span class="tag gold-tag">已记录 ${r.completedDays} 天 · ${r.weeks.length} 次周评估</span><p class="report-quote">“进步有迹可循，<br>调整也有方向。”</p><div class="stat-grid"><div class="stat-item"><b>${b.weight.toFixed(1)}<small>kg</small></b><span>体重</span><small class="cycle-stat-note">${signed(change.weight)} kg</small></div><div class="stat-item"><b>${b.fat.toFixed(1)}<small>%</small></b><span>体脂率</span><small class="cycle-stat-note">${signed(change.fat)} 百分点</small></div><div class="stat-item"><b>${b.muscle.toFixed(2)}<small>kg</small></b><span>骨骼肌量</span><small class="cycle-stat-note">${signed(change.muscle,2)} kg</small></div></div><p class="cycle-stat-note">身体每记录满 7 天结算一次。当前未满一周的记录会留到下次评估，不补算缺失日期。</p><div class="list-row"><span>有训练记录 / 计划训练</span><strong>${r.totals.trainingDays} / ${r.totals.plannedDays} 天</strong></div><div class="list-row"><span>实际常规训练</span><strong>${r.totals.actualSets} 组</strong></div><div class="list-row"><span>习惯稳定度</span><strong>${state.habit} / 100</strong></div>${campaignMilestones(r)}<h3>${r.checkpointDue?'下一阶段的调整方向':'下周，可以这样调整'}</h3><ul class="cycle-advice">${r.advice.map(text=>`<li>${escapeHTML(text)}</li>`).join('')}</ul><p class="cycle-alert">${r.goal.reached?'已达成「薄肌初成」游戏目标，故事已收录。':`长期目标：${escapeHTML(typeof r.goal.criteria==='string'?r.goal.criteria:'体脂率 12–16%，骨骼肌量至少 32 kg')}。四周只是评估节点，可以继续培养。`}</p><h3>每周都有一笔记录</h3><div class="week-history">${r.weeks.slice(-8).reverse().map(w=>`<article><h4>第 ${w.number} 次评估 · 第 ${w.startDay}–${w.endDay} 天</h4><p>训练 ${w.trainingDays} 天 · ${w.actualSets} 组 · 平均蛋白质 ${Math.round(w.avgProtein)} g/天</p><p>体重 ${signed(w.change.weight)} kg · 体脂 ${signed(w.change.fat)} 个百分点<br>骨骼肌 ${signed(w.change.muscle,2)} kg · 平均疲劳 ${Math.round(w.avgFatigue)}</p></article>`).join('')||'<p class="hint">还没有完整一周。先过好今天，记录会在这里慢慢积累。</p>'}</div><p class="model-caption">${escapeHTML(r.note||'身体变化为简化游戏模型，不预测现实个体的训练结果。')}</p><button class="primary" data-action="report-plan">根据报告调整周计划</button><button class="secondary full" data-action="close">继续培养角色</button><button class="text-button full" data-action="growth-knowledge">查看知识与研究来源</button></div>`,'growth');
}
function campaignMilestones(report){const e=report.chapterEvaluation;if(!e)return '';return `<section class="chapter-card"><h3>${escapeHTML(e.title)}</h3><p class="cycle-note">第 ${e.number} 章 · 已记录 ${e.completeDays} / 28 天 · ${e.achieved} / ${e.milestones.length} 项阶段成果</p>${e.milestones.map(m=>`<div class="list-row"><div><strong>${m.met?'✓':'○'} ${escapeHTML(m.label)}</strong><p>${escapeHTML(m.detail)}</p></div></div>`).join('')}<p class="cycle-note">${escapeHTML(e.note)}</p></section>`;}
function campaignKnowledgeSheet(){openSheet('练明白，也吃明白',`<p>研究用于支持变化方向，具体成长速度、目标、天气和疲劳系数由游戏设计决定。</p>${window.FitnessGrowth.sources.map(source=>`<article class="paper-card"><h3>${escapeHTML(source.title)}</h3><p>${escapeHTML(source.lesson)}</p><a class="text-button" href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">阅读原始研究</a></article>`).join('')}<p class="hint-block">力量可以因为动作学习而先提升；肌肉公斤数另按长期训练、饮食和恢复结算。游戏中的「薄肌」目标只服务于统一身高模板，不是现实健康标准。</p>`,'growth');}
function campaignSettings(){return `<h3>你的养成进度</h3><p class="hint">每 7 天评估，每 28 天复盘。旧存档从升级当天开始记录身体变化。</p><button class="secondary full" data-action="new-campaign">选择体型，开始新一轮</button><button class="text-button full" data-action="save-backup">导出 / 恢复存档</button>`;}
function campaignNewSheet(){openSheet('从哪一种起点出发？',`<p>新一轮从第 1 天开始。当前角色会被替换，故事图鉴、声音和动画偏好保留；需要保留进度可先导出存档。</p>${BODIES.map((b,i)=>`<button class="option-card" data-new-body="${i}"><span><strong>${b.name} · ${b.tier}</strong><small>${b.weight} kg · 体脂 ${b.fat}% · 骨骼肌 ${b.muscle} kg<br>${i===0?'较容易建立稳定节奏':i===1?'重点积累肌肉，避免长期吃不够':'逐步管理体脂，给恢复留空间'}</small></span></button>`).join('')}<button class="text-button full" data-action="save-backup">先备份当前角色</button>`,'plan');}
function campaignConfirmNew(body){openSheet('准备开启新的故事',`<p>选择「${BODIES[body].name}」开局。当前角色将被替换，已收录故事保留。</p><button class="primary" data-start-body="${body}">确认，从第 1 天开始</button><button class="text-button full" data-action="close">继续当前角色</button>`,'plan');}
function startNewCampaign(body){campaignAutoCancel=true;pendingTraining=null;closeOverlay();persistCollection();state=newCampaignState(body);initializeEventState();initializeCampaign();selectedDay=0;resetPlanDraft();tab='home';save();render();toast('新故事开始：先选今天的餐食，再亲手练熟动作。');}
function campaignBackupSheet(){openSheet('把进度带走',`<p>导出的存档包含角色、计划和已收录故事，不包含声音偏好。复制到自己的文件中可跨设备恢复。</p><label class="form-label" for="save-code">角色存档</label><textarea id="save-code" class="save-field" spellcheck="false" maxlength="1500000">${escapeHTML(JSON.stringify({format:'fitness-brain-save',version:1,state}))}</textarea><button class="primary" data-action="copy-save">复制当前内容</button><button class="secondary full" data-action="restore-save">检查并恢复上方存档</button><p class="hint">恢复会替换当前角色，请先保留当前备份。</p>`,'plan');}
let pendingCampaignRestore=null;
function campaignCheckRestore(){
  try{
    const code=$('#save-code').value;if(code.length>1500000)throw Error('存档过大，请检查内容');
    const raw=JSON.parse(code);if(raw?.format!=='fitness-brain-save'||raw.version!==1||![1,2,3,4].includes(raw.state?.version))throw Error('不是兼容的角色存档');
    const s=raw.state;if(!Array.isArray(s.week)||s.week.length!==7||!s.week.every(x=>['train','rest'].includes(x))||!Array.isArray(s.skills)||!Number.isSafeInteger(s.day)||s.day<1||s.day>100000||![0,1,2].includes(s.body))throw Error('日期、体型或计划数据不完整');
    if(['money','fatigue','habit'].some(k=>typeof s[k]!=='number'||!Number.isFinite(s[k])||s[k]<0)||s.fatigue>100||s.habit>100||!MEALS[s.meal]||![0,1].includes(s.gym)||!['inventory','consumed'].every(k=>Array.isArray(s[k])&&s[k].length===2&&s[k].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)))throw Error('资源数据无效');
    pendingCampaignRestore=MUSCLE_UI.restoreState(s,freshState());
    openSheet('确认恢复这位角色',`<p>${BODIES[s.body].name}开局 · 第 ${s.day} 天 · 习惯 ${s.habit}。确认后替换当前角色。</p><button class="primary" data-action="confirm-restore">确认恢复</button><button class="text-button full" data-action="close">取消</button>`,'plan');
  }catch(error){toast('存档未导入：'+error.message);}
}
function campaignRestore(){if(!pendingCampaignRestore)return;campaignAutoCancel=true;pendingTraining=null;persistCollection();closeOverlay();state=pendingCampaignRestore;pendingCampaignRestore=null;initializeCampaign();initializeEventState();resetPlanDraft();selectedDay=dayIndex();tab='home';save();render();toast('存档已恢复，继续你的节奏');}
function campaignGymSheet(){
  const c=state.campaign,expired=state.day>c.paidThrough;
  openSheet('选一个愿意常来的地方',`<p>${expired?'会籍到期，先续费再训练。也可以先安排恢复，等下周收入到账。':`当前会籍覆盖至第 ${c.paidThrough} 天。到期后按下方选择续费；当前会籍期间不重复收费。`}</p>${[{name:'社区健身房',desc:'往返 40 分钟 · 每 28 天 ¥200',price:200},{name:'楼下健身房',desc:'往返 10 分钟 · 每 28 天 ¥400',price:400}].map((g,i)=>`<button class="option-card ${c.nextGym===i?'selected':''}" data-next-gym="${i}"><span><strong>${g.name}</strong><small>${g.desc}</small></span><span>${c.nextGym===i?'✓':'›'}</span></button>`).join('')}<p class="hint">两家都能使用当前动作目录；主要取舍是通勤时间和会费。续费始终预留本周基础餐费。</p>${expired?`<button class="primary" data-action="renew-gym" ${state.money-(c.nextGym?400:200)<foodReserve()?'disabled':''}>续费 28 天 · ¥${c.nextGym?400:200}</button><button class="text-button full" data-action="end-recovery">今天先按恢复安排</button>`:'<button class="primary" data-action="close">保存下周期选择</button>'}`,'plan');
}
function campaignRenewGym(){const c=state.campaign,price=c.nextGym?400:200;if(state.day<=c.paidThrough||state.money-price<foodReserve())return;state.money-=price;state.gym=c.nextGym;c.paidThrough=state.day+27;save();closeOverlay();render();toast('会籍已续费，新的通勤方案生效');}
function campaignSuggestSession(){if(!pendingTraining)return;const id=EXERCISES[pendingTraining.i].id,p=campaignSuggest(id,pendingTraining.prescription,workoutContext(id));pendingTraining.prescription=p;pendingTraining.extraReps=0;showPreparedMove();toast('已按当前角色能力建议参数；确认后再开始。');}
function campaignPlanAdvice(){
  const days=draftPlan.filter(x=>x==='train').length,sets=draftExercisePlan[selectedDay].reduce((n,id)=>n+draftPrescriptionPlan[selectedDay][id].sets,0),minutes=sets*5+(state.gym?10:40)+window.FitnessEvents.BUDGET.mealReservation[state.meal]+(state.campaign.sleep==='long'?10:0);
  return `<section class="paper-card"><h3>先检查，这份计划能执行吗？</h3><p class="cycle-note">${draftPlan[selectedDay]==='train'?`周${DAYS[selectedDay]}预计 ${minutes} / 150 分钟（训练、通勤、三餐与作息准备）。${minutes>135?'留给随机事件的余量较少，可减少组数或调整餐食。':'还可以给临时事件留一点时间。'}`:'这个恢复日不增加力量训练组。'}${days>4?'本周训练日较多，注意观察疲劳和连续训练的表现。':''}</p><button class="text-button full" data-action="suggest-plan" ${planDayLocked(selectedDay)||draftPlan[selectedDay]!=='train'?'disabled':''}>为这一天建议起步参数</button><p class="hint">只修改草稿，确认后保存。建议按游戏角色状态计算，不是现实训练处方。</p></section>`;
}
function campaignSuggestPlan(){if(planDayLocked(selectedDay)||draftPlan[selectedDay]!=='train')return;let fatigue=0;for(const id of draftExercisePlan[selectedDay]){const context={body:state.body,fatigue,strength:progressFor(id).factor},p=campaignSuggest(id,draftPrescriptionPlan[selectedDay][id],context);draftPrescriptionPlan[selectedDay][id]=p;fatigue+=TRAINING.simulate(id,p,context).fatigueCost;}render(true);toast('建议已放入草稿，请检查后保存');}
function campaignAutoSheet(){openSheet('让习惯接班',`<p>按已保存计划自动完成熟悉的动作、餐费与恢复，最多推进到下一次周评估。</p><p class="hint-block">新动作、待选事件、身体不适、时间不足和会籍到期都会暂停，交回你决定。沿用当前餐食份量与作息，不会替你买补剂。</p><button class="primary" data-action="run-auto">开始托管到本周评估</button><button class="text-button full" data-action="close">先自己安排</button>`,'plan');}
async function campaignAutoRun(){
  if(campaignAutoBusy||!autoReady()||state.campaign.ended)return;
  campaignAutoBusy=true;campaignAutoCancel=false;
  const target=state.growth.completedDays+(7-state.growth.completedDays%7);
  try{
    for(let step=0;step<40&&state.growth.completedDays<target;step++){
      if(campaignAutoCancel||document.hidden)return;
      if(campaignLifeOffer()){campaignLifeSheet();toast('托管暂停：今天有一件事需要你决定。');return;}
      if(!campaignTrainingGate())return;
      if(!state.done&&todayTrain()){
        const offer=currentEventOffer();if(offer&&!currentEventSelection()){eventSheet();toast('托管暂停：训练事件由你决定。');return;}
        const i=eventTrainingIndices().find(index=>!state.finishedMoves.includes(index));
        if(i!==undefined){
          if(state.skills[i]<40){prepareMove(i);toast('新动作需要先亲手练熟。');return;}
          const id=EXERCISES[i].id,p=prescriptionFor(id);
          if(!eventTrainingGate(i,p))return;
          const result=TRAINING.simulate(id,p,{...workoutContext(id),extraReps:currentEventForMove(id)?.choice==='aggressive'?2:0});
          if(!result.setResults.length){prepareMove(i);toast('托管暂停：需要调整这个动作的负重。');return;}
          pendingTraining={day:state.day,i,prescription:p,result};finishMove(i,'auto');
        }else if(todayIndices().every(index=>state.finishedMoves.includes(index)))finishDay(true);else finishDay(false);
      }else if(!state.done)finishDay(false);
      else {const previous=state.day;advanceDay();if(state.day===previous)return;}
      await new Promise(resolve=>setTimeout(resolve,160));
    }
    if(state.growth.completedDays>=target)campaignReportSheet();
  }finally{campaignAutoBusy=false;}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)campaignAutoCancel=true;});
document.addEventListener('pointerdown',event=>{if(event.isTrusted&&campaignAutoBusy)campaignAutoCancel=true;},{capture:true,passive:true});
document.addEventListener('keydown',event=>{if(event.isTrusted&&campaignAutoBusy)campaignAutoCancel=true;},{capture:true});
document.addEventListener('click',event=>{
  const el=event.target.closest('button');if(!el||el.disabled)return;
  if(el.dataset.cycleSleep)campaignChooseSleep(el.dataset.cycleSleep);
  if(el.dataset.cyclePortion!==undefined)campaignChoosePortion(Number(el.dataset.cyclePortion));
  if(el.dataset.newBody!==undefined)campaignConfirmNew(Number(el.dataset.newBody));
  if(el.dataset.startBody!==undefined)startNewCampaign(Number(el.dataset.startBody));
  if(el.dataset.nextGym!==undefined){state.campaign.nextGym=Number(el.dataset.nextGym);save();campaignGymSheet();}
  if(el.dataset.lifeChoice)campaignChooseLife(el.dataset.lifeChoice);
  if(el.dataset.dangerConfirm)campaignEndDanger(el.dataset.dangerConfirm);
  if(el.dataset.ending)campaignEndingSheet(el.dataset.ending);
});
