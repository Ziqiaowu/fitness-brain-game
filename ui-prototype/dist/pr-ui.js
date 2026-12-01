'use strict';
// Selection is a UI draft. Starting a challenge snapshots it in the controller;
// changing the next draft must never move an already active QTE target.
let prLoadChoice=null;
function resetPRChoice(){prLoadChoice=null;}
function prSuggestedTarget(){
  const id=EXERCISES[1].id,spec=TRAINING.profile(id);
  const initial=Math.max(spec.min,Math.floor(TRAINING.estimateMax(id,{fatigue:0,body:state.body,strength:1})/spec.step)*spec.step-spec.step*2);
  const best=Number.isFinite(state.prBest)&&state.prBest>0?state.prBest:initial;
  return Math.min(spec.max,best+spec.step);
}
function prSelectedLoad(){
  const spec=TRAINING.profile(EXERCISES[1].id),value=Number.isFinite(prLoadChoice)?prLoadChoice:prSuggestedTarget();
  return Math.max(spec.min,Math.min(spec.max,Math.round(value/spec.step)*spec.step));
}
function prDifficulty(load=prSelectedLoad()){
  const id=EXERCISES[1].id,spec=TRAINING.profile(id),body=window.FitnessGrowth.body(state.growth);
  return window.FitnessPR.profile({muscle:body.muscle,baselineMuscle:BODIES[state.body].muscle,
    baseStrength:spec.baseStrength*[1,.85,1.05][state.body],strength:progressFor(id).factor,fatigue:state.fatigue,load});
}
function readSelectedPRLoad(report=true){
  const input=document.getElementById('pr-load');
  if(!input)return prSelectedLoad();
  const spec=TRAINING.profile(EXERCISES[1].id),value=input.valueAsNumber;
  const stepped=Number.isFinite(value)&&Math.abs(value/spec.step-Math.round(value/spec.step))<1e-8;
  if(!input.checkValidity()||!stepped||value<spec.min||value>spec.max){if(report)input.reportValidity();return null;}
  prLoadChoice=value;return value;
}
function prPreviewMarkup(load){
  const profile=prDifficulty(load),body=window.FitnessGrowth.body(state.growth),best=Number.isFinite(state.prBest)?state.prBest:0;
  const record=load>best?'成功后刷新个人纪录':'这次练手感，已有纪录会保留';
  return `<div class="card-heading"><strong class="gold">${escapeHTML(profile.label)}</strong><span class="tag">${Math.round(profile.ratio*100)}% 参考能力</span></div><div class="list-row"><span>当前骨骼肌量</span><strong>${body.muscle.toFixed(2)} kg</strong></div><div class="list-row"><span>当日参考能力 · 游戏值</span><strong>${profile.capacity.toFixed(1)} kg</strong></div><div class="preview-numbers"><span>完整节奏<b>${(profile.durationMs/1000).toFixed(2)} 秒</b></span><span>成功窗口<b>${Math.round(profile.windowMs)} ms</b></span></div><div class="timing-meter pr-window-preview" role="img" aria-label="成功区从 ${profile.start.toFixed(1)}% 到 ${profile.end.toFixed(1)}%，越窄越难"><span class="timing-zone" style="left:${profile.start}%;width:${profile.end-profile.start}%"></span></div><div class="meter-labels"><span>按住发力</span><span class="gold">金色区松手</span><span>过晚</span></div><p>${record}。当前疲劳 ${state.fatigue} / 100。</p>${profile.overload?'<p class="extra-warning">这次重量超过参考能力：节奏更快，金色判定区更窄。可以降低重量，或接受这次游戏挑战。</p>':'<p>肌肉量增加、动作力量进步后，同一重量会更容易把握；疲劳会让挑战变难。</p>'}`;
}
function updatePRPreview(){
  const preview=document.getElementById('pr-preview');if(!preview)return;
  const load=readSelectedPRLoad(false),attempted=state.prAttemptDay===state.day;
  const button=document.querySelector('[data-action="start-pr"]');
  if(button)button.disabled=attempted||load===null;
  if(load===null){const spec=TRAINING.profile(EXERCISES[1].id);preview.innerHTML=`<p>请选择 ${spec.min}–${spec.max} kg，每次按 ${spec.step} kg 调整。</p>`;return;}
  preview.innerHTML=prPreviewMarkup(load);
  if(button)button.textContent=attempted?'今天已经尝试过':`挑战 ${load} kg · 亲手冲一次`;
}
function prChallengeSheet(){
  const id=EXERCISES[1].id,spec=TRAINING.profile(id),load=prSelectedLoad(),attempted=state.prAttemptDay===state.day;
  openSheet('这次，向自己挑战',`<span class="tag gold-tag">手操挑战 · 器械推胸</span><p style="margin-top:16px">${state.prBest?`当前个人纪录 <strong>${state.prBest} kg × 1 次</strong>。`:'还没有个人纪录，先选一个想挑战的重量。'}</p><div class="load-picker"><label class="form-label" for="pr-load">本次挑战重量 <span>kg</span></label><div class="load-stepper"><button type="button" data-pr-step="-1" aria-label="降低 PR 重量">−</button><input id="pr-load" type="number" inputmode="decimal" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${load}" required aria-describedby="pr-timing-help"><button type="button" data-pr-step="1" aria-label="增加 PR 重量">+</button></div></div><button class="text-button full" type="button" data-pr-suggest>填入建议挑战重量</button><div id="pr-preview" class="workout-preview" aria-live="polite">${prPreviewMarkup(load)}</div><p class="hint-block" id="pr-timing-help">按住发力，在金色区松手即完成这次游戏挑战。越超出参考能力，节奏越快、判定区越小；命中后不会再追加隐藏必败判定。</p><p class="model-caption">PR 每天最多结算一次，额外占用 10 游戏分钟并增加疲劳；不算常规训练组，也不额外增加肌肉量。较轻重量可练手感，不会覆盖更高纪录。这些规则不预测现实 1RM。</p><button class="primary" data-action="start-pr" ${attempted?'disabled':''}>${attempted?'今天已经尝试过':`挑战 ${load} kg · 亲手冲一次`}</button><button class="text-button full" data-action="close">今天先不冲</button>`,'pr');
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button||button.disabled)return;
  const input=document.getElementById('pr-load');if(!input)return;
  if(button.dataset.prStep){
    const spec=TRAINING.profile(EXERCISES[1].id),current=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:prSelectedLoad();
    input.value=Math.max(spec.min,Math.min(spec.max,Math.round(current/spec.step+Number(button.dataset.prStep))*spec.step));updatePRPreview();
  }
  if(button.hasAttribute('data-pr-suggest')){input.value=prSuggestedTarget();updatePRPreview();}
});
document.addEventListener('input',event=>{if(event.target.id==='pr-load')updatePRPreview();});
document.addEventListener('change',event=>{if(event.target.id==='pr-load')updatePRPreview();});
