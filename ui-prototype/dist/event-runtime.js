'use strict';
const EVENT_COPY = {
  compensation:{title:'斜方肌：这活儿我熟',description:'下拉时，肩膀又想偷偷加班。先找回稳定动作，再决定今天练到哪一步。',cautious:'先给动作开个小灶',balanced:'背阔肌上班，各司其职',aggressive:'就加亿点点，问题不大'},
  good_day:{title:'今天的哑铃，有点轻',description:'这次准备活动感觉不错。状态好，可以先确认余力，再决定要不要增加尝试。',cautious:'先验货，别被手感骗了',balanced:'按计划收工，稳稳拿下',aggressive:'今天这状态，不贪可惜了'},
  last_set:{title:'最后一组，还是最后亿组？',description:'计划里最后一组已经排好了。多做一点可能有代价，今天的时间和恢复都要一起算。',cautious:'给最后一组配个保险',balanced:'计划说几组，就练几组',aggressive:'最后亿点点，真的是最后'},
  equipment_busy:{title:'器械有人，心态无人看管',description:'熟悉的器械正忙。可以用等待时间做准备，也可以按原安排轮换顺序；别让排队变成额外加练的理由。',cautious:'排队不白排，先把准备做足',balanced:'换个顺序，计划照走',aggressive:'来都来了，再加点班'},
  friend_challenge:{title:'朋友：你这不随便拿捏？',description:'朋友发来训练挑战。这里只影响这次常规动作，不会替你开启 PR。动作标准和恢复安排仍然算数。',cautious:'先交作业，再接战书',balanced:'比完成质量，不比嘴硬',aggressive:'气氛到这了，就加亿点点'}
};
function eventApi(){return window.FitnessEvents;}
function eventMuscles(exercise){return [...exercise.primaryMuscles,...exercise.secondaryMuscles];}
function eventMoveRestricted(id){const exercise=EXERCISES.find(item=>item.id===id);return !!exercise&&eventApi().isRestricted(state.eventState,eventMuscles(exercise),state.day);}
function initializeEventState(){
  const api=eventApi();
  if(!state.eventState||state.eventState.version!==1){
    const bits=new Uint32Array(2);window.crypto.getRandomValues(bits);
    state.eventState=api.createState([...bits].join('-'),state.day);
    state.eventState.daily.suppressed=!!state.eventSeen;
    // Charge only verifiable legacy completions; never fabricate an event roll.
    const records=state.trainingRecords||[];
    if(records.length)state.eventState.daily.spending.commute=api.BUDGET.commute[state.gym?1:0];
    records.filter(row=>row.type==='workout').forEach(row=>{state.eventState.daily.spending['workout:'+row.exerciseId]=row.sets*api.BUDGET.minutesPerSet;});
    if(state.prAttemptDay===state.day)state.eventState.daily.spending.pr=api.BUDGET.pr;
    state.eventState=api.normalizeState(state.eventState,state.day);save();
  }else if(state.eventState.day!==state.day){advanceEventDay();}
  else state.eventState=api.normalizeState(state.eventState,state.day);
}
function advanceEventDay(){
  state.eventState=eventApi().advanceDay(state.eventState,state.day);
  state.eventState.daily.offer=null;state.eventState.daily.suppressed=false;state.eventSeen=false;
}
function currentEventSelection(){initializeEventState();return state.eventState.daily.selected;}
function currentEventForMove(id){const selection=currentEventSelection();return selection?.exerciseId===id&&selection.status==='selected'?selection:null;}
function currentEventOffer(){
  initializeEventState();
  const selected=state.eventState.daily.selected;
  if(selected)return {...EVENT_COPY[selected.eventId],eventId:selected.eventId,exerciseId:selected.exerciseId};
  if(state.done||!todayTrain()||state.eventState.daily.suppressed)return null;
  if(state.campaign&&!state.campaign.legacy&&state.day>state.campaign.startDay&&eventApi().roll(state.eventState.seed,state.day,'offer','frequency')>.55)return null;
  const candidates=todayIndices().filter(i=>!state.finishedMoves.includes(i)&&!eventMoveRestricted(EXERCISES[i].id));
  if(!candidates.length)return null;
  const cached=state.eventState.daily.offer;
  if(cached&&EVENT_COPY[cached.eventId]&&candidates.some(i=>EXERCISES[i].id===cached.exerciseId))return {...EVENT_COPY[cached.eventId],...cached};
  const hasPull=candidates.includes(2), rotation=['good_day','last_set','equipment_busy','friend_challenge'];
  let eventId=hasPull&&(state.day===8||state.day%3===2)?'compensation':rotation[Math.floor(state.day/2)%rotation.length];
  if(eventId==='good_day'&&state.fatigue>=45)eventId='equipment_busy';
  const target=eventId==='compensation'?2:candidates[Math.floor(eventApi().roll(state.eventState.seed,state.day,eventId,'target')*candidates.length)];
  const offer={eventId,exerciseId:EXERCISES[target].id};
  state.eventState.daily.offer=offer;save();
  return {...EVENT_COPY[eventId],...offer};
}
function eventMealAffordable(){return state.money-campaignDayPrice()>=(6-dayIndex())*35;}
function eventMealGate(){if(eventMealAffordable())return true;eventTimeSheet('当前餐食会挤占后续基础餐费。先选一份买得起的餐食，再安排训练时间。');return false;}
function eventRemainingMinutes(){initializeEventState();return eventApi().remainingMinutes(state.eventState,state.meal);}
function eventCommuteCost(){return Object.hasOwn(state.eventState.daily.spending,'commute')?0:(eventApi().BUDGET.commute[state.gym?1:0]+campaignCommuteExtra());}
function eventTrainingIndices(){initializeEventState();return todayIndices().filter(i=>!eventMoveRestricted(EXERCISES[i].id));}
function eventPlanLocked(){return !!currentEventSelection();}
function eventCostForMove(i,p){
  const selected=currentEventForMove(EXERCISES[i].id), extra=selected?eventApi().CHOICES[selected.choice].extraTrainingMinutes:0;
  return eventCommuteCost()+p.sets*eventApi().BUDGET.minutesPerSet+extra;
}
function eventStatusPanel(){
  initializeEventState();const api=eventApi(),used=api.spentMinutes(state.eventState),reserve=api.BUDGET.mealReservation[state.meal];
  const injuries=state.eventState.injuries.filter(row=>row.remainingTrainingDays>0||row.lastRecoveryDay===state.day);
  return `<section class="event-time-panel" aria-label="今日游戏时间"><div class="card-heading"><h3>今天的时间账</h3><button class="text-button" data-action="event-time">明细</button></div><p><strong>${eventRemainingMinutes()}</strong> / ${api.BUDGET.dailyMinutes} 分钟可用</p><small>行动已用 ${used} 分钟 · 三餐预留 ${reserve} 分钟 · 游戏内时间</small>${injuries.map(row=>`<div class="event-recovery-note"><b>${row.muscles.map(id=>MUSCLES.labels[id]||id).join('、')} · 恢复中</b><span>${row.remainingTrainingDays>0?`还需 ${row.remainingTrainingDays} 个后续训练日；涉及这些肌群的动作和 PR 暂停。`:'今天已完成恢复，明天解锁相关动作与 PR。'}</span></div>`).join('')}${state.recoveryAdjusted?'<p class="hint">今天已调整为恢复，已练组数保留。</p>':''}</section>`;
}
function eventBanner(){
  const offer=currentEventOffer(),selected=currentEventSelection();
  if(offer)return `<button class="event-banner" data-action="event"><span class="event-symbol">!</span><span><strong>${escapeHTML(offer.title)}</strong><small>${selected?selected.status==='resolved'?'结果已记录 · 查看这次取舍':'选择已锁定 · 等待完成关联动作':'谨慎 / 均衡 / 激进 · 训练此动作前先做选择'}</small></span></button>`;
  return `<button class="event-banner" data-action="${autoReady()?'auto-week':'habit'}"><span class="event-symbol">◇</span><span><strong>${autoReady()?'习惯稳定，可以托管本周':'把日常安排好，也是一种进步'}</strong><small>重要事件会暂停，等你做决定</small></span></button>`;
}
function eventTimeSheet(message=''){
  const api=eventApi(),labels={commute:'今日往返健身房',pr:'PR 挑战'};
  const rows=Object.entries(state.eventState.daily.spending).map(([key,minutes])=>{
    const exercise=EXERCISES.find(row=>key.endsWith(row.id));
    const label=labels[key]||(key.startsWith('event-prep:')?'事件准备':key.startsWith('event-effort:')?'额外挑战':exercise?.nameZh||'已完成行动');
    return `<div class="list-row"><span>${escapeHTML(label)}</span><b>${minutes} 分钟</b></div>`;
  }).join('');
  openSheet('把时间留给今天',`${message?`<p class="hint-block">${escapeHTML(message)}</p>`:''}${eventStatusPanel()}${rows}<p class="hint">每组训练预留 5 分钟，社区 / 楼下健身房往返 40 / 10 分钟。备餐预留 30 分钟，餐盒和外卖各 10 分钟；PR 另需 10 分钟。均为游戏时间。</p><button class="primary" data-action="go-food">调整三餐，腾出时间</button>${!state.done?'<button class="secondary full" data-action="end-recovery">剩余安排改为恢复，结束今天</button>':''}<button class="text-button full" data-action="close">返回安排</button>`);
}
function eventRecoverySheet(){openSheet('这块肌群，今天先休息',`${eventStatusPanel()}<p>可以继续不涉及恢复肌群的动作。恢复不清空力量和熟练度，也不补记训练组数。</p><button class="primary" data-action="continue-training">看看其他可练动作</button><button class="secondary full" data-action="end-recovery">剩余安排改为恢复</button><button class="text-button full" data-action="close">返回安排</button>`);}
function eventTrainingGate(i,p){
  initializeEventState();if(!EXERCISES[i]||!p)return false;
  if(!campaignTrainingGate())return false;
  if(!eventMealGate())return false;
  const id=EXERCISES[i].id;
  if(eventMoveRestricted(id)){eventRecoverySheet();return false;}
  const offer=currentEventOffer();
  if(offer?.exerciseId===id&&!currentEventSelection()){eventSheet();return false;}
  const cost=eventCostForMove(i,p);
  if(cost>eventRemainingMinutes()){eventTimeSheet(`这次安排需要 ${cost} 分钟，目前还剩 ${eventRemainingMinutes()} 分钟。可以调整餐食，或把剩余安排改为恢复。`);return false;}
  return true;
}
function chooseEventOption(choice){
  const api=eventApi(),offer=currentEventOffer();
  if(!offer||state.done||!api.CHOICES[choice])return;
  if(!eventMealGate())return;
  const index=EXERCISES.findIndex(row=>row.id===offer.exerciseId);
  if(state.finishedMoves.includes(index)||eventMoveRestricted(offer.exerciseId))return;
  const chosen=api.chooseEvent(state.eventState,{day:state.day,eventId:offer.eventId,exerciseId:offer.exerciseId,choice,availableMinutes:eventRemainingMinutes()});
  if(!chosen.ok){if(chosen.reason==='insufficient_time')eventTimeSheet('谨慎准备还需 15 分钟。');else toast('今天的选择已经锁定。');return;}
  state.eventState=chosen.state;state.eventSeen=true;
  if(offer.eventId==='compensation')state.muscleEvents=[{kind:'compensation',muscle:'traps',exerciseId:offer.exerciseId}];
  save();render(true);prepareMove(index);
}
function eventMoveNote(id){
  const selected=currentEventForMove(id);
  if(!selected)return '';
  const profile=eventApi().CHOICES[selected.choice];
  return `<aside class="event-training-note"><b>${selected.choice==='balanced'?'均衡 · 推荐':selected.choice==='aggressive'?'激进 · 不推荐':'谨慎 · 已准备'}</b><p>本次事件受伤概率 ${(profile.risk*100).toFixed(0)}%。${selected.choice==='aggressive'?'本次每组额外尝试 2 次，额外占用 5 分钟、疲劳 +3；实际多做、完成适配训练且未受伤，才额外积累 5% 成长。可以随时取消。':selected.choice==='cautious'?'已花 15 分钟准备；训练仍按本次处方结算。':'训练收益与消耗保持基准。'}仅作用于这个动作，概率为游戏参数。</p></aside>`;
}
function eventSpendEntries(entries){
  let next=state.eventState;
  const cost=entries.reduce((sum,[key,minutes])=>sum+(Object.hasOwn(next.daily.spending,key)?0:minutes),0);
  if(cost>eventRemainingMinutes())return false;
  for(const [key,minutes] of entries){const paid=eventApi().spend(next,key,minutes,eventApi().remainingMinutes(next,state.meal));if(!paid.ok)return false;next=paid.state;}
  state.eventState=next;return true;
}
function settleEventMove(i,result){
  const api=eventApi(),exercise=EXERCISES[i],selected=currentEventForMove(exercise.id);
  const empty={ok:true,bonusRate:0,extraFatigue:0,html:'',injured:false};
  if(!result.setResults?.length)return empty;
  const extra=selected?api.CHOICES[selected.choice].extraTrainingMinutes:0;
  const entries=[['commute',eventCommuteCost()],['workout:'+exercise.id,result.setResults.length*api.BUDGET.minutesPerSet]];
  if(extra)entries.push(['event-effort:'+exercise.id,extra]);
  if(!eventSpendEntries(entries)){eventTimeSheet('这次训练的剩余时间不足，请调整安排。');return {...empty,ok:false};}
  if(!selected)return empty;
  const baseline=TRAINING.simulate(exercise.id,result.prescription,workoutContext(exercise.id));
  const qualified=result.success&&result.feedbackCode==='on_target'&&(selected.choice!=='aggressive'||result.totalReps>baseline.totalReps);
  const settled=api.resolveEvent(state.eventState,{day:state.day,exerciseId:exercise.id,completed:true,successful:qualified,primaryMuscles:exercise.primaryMuscles});
  state.eventState=settled.state;
  if(!settled.applied)return empty;
  const out=settled.outcome;
  const headline=out.hurt?'恢复计划：已为你续费':selected.choice==='aggressive'?'这次完成了，下次也别只听嘴硬':'把这次选择，记进长期计划';
  const details=out.hurt?`${exercise.primaryMuscles.map(id=>MUSCLES.labels[id]).join('、')}进入恢复。之后两个计划训练日暂停相关动作及 PR，其他肌群仍可安排。`:out.bonusRate?'本次动作成长积累 1.05，其中事件额外 +0.05；不是力量直接增加 5%。':'没有额外成长奖励，正常已完成训练仍按记录结算。';
  return {ok:true,bonusRate:out.bonusRate,extraFatigue:out.extraFatigue,injured:out.hurt,
    html:`<section class="event-result ${out.hurt?'event-result-hurt':''}"><h3>${headline}</h3><p>${details}</p><small>事件判定已保存 · 本次概率 ${Math.round(out.risk*100)}%${out.extraFatigue?' · 事件额外疲劳 +3':''}${extra?' · 额外挑战 5 分钟':''}</small></section>`};
}
function eventPrGate(){
  initializeEventState();if(!campaignTrainingGate()||!eventMealGate())return false;if(state.prAttemptDay===state.day){prSheet();return false;}
  if(eventMoveRestricted(EXERCISES[1].id)){eventRecoverySheet();return false;}
  const cost=eventCommuteCost()+eventApi().BUDGET.pr;
  if(cost>eventRemainingMinutes()){eventTimeSheet(`PR 和通勤共需 ${cost} 分钟，当前时间不足。`);return false;}
  return true;
}
function settleEventPr(){return eventSpendEntries([['commute',eventCommuteCost()],['pr',eventApi().BUDGET.pr]]);}
function finishEventDay(){state.eventState=eventApi().finishRecoveryDay(state.eventState,{day:state.day,train:todayTrain()});}
function eventChangeMeal(i){
  initializeEventState();if(!Number.isInteger(i)||!MEALS[i])return false;
  if(state.money-MEALS[i].price-PORTIONS[state.campaign?.portion??1].price<(6-dayIndex())*35){toast('这份餐食会挤占后续基础餐费，请保留预算。');return false;}
  if(eventApi().spentMinutes(state.eventState)+eventApi().BUDGET.mealReservation[i]>eventApi().BUDGET.dailyMinutes&&i!==state.meal){toast('今天剩余时间不够这份餐食；请保留省时方案。');return false;}
  return true;
}
function eventChangeGym(i){return Number.isInteger(i)&&(i===0||i===1);}
function eventGrowthPanel(){
  initializeEventState();const history=state.eventState.history.slice().reverse();
  if(!history.length)return '';
  return `<section class="paper-card event-history"><h3>事件与恢复记录</h3>${history.slice(0,8).map(row=>{
    const exercise=EXERCISES.find(item=>item.id===row.exerciseId),out=row.outcome;
    const result=out?out.hurt?'进入恢复':out.bonusRate?'完成 · 额外成长积累 +0.05':'完成 · 正常训练结算':row.day<state.day||state.done?'当日未执行 · 未判定受伤':'已选档 · 等待完成';
    return `<div class="event-history-row"><b>第 ${row.day} 天 · ${escapeHTML(exercise?.shortName||row.exerciseId)}</b><span>${{cautious:'谨慎',balanced:'均衡',aggressive:'激进'}[row.choice]} · ${result}</span></div>`;
  }).join('')}<p class="hint">最多保存最近 28 次事件。普通恢复不清空力量与熟练度。</p></section>`;
}
