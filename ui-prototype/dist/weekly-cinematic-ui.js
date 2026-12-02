'use strict';
// Presentation only. The weekly runtime owns active time, event expiry and saves.
function weeklyCinematicTime(milliseconds,roundUp=false){
  const seconds=Math.max(0,roundUp?Math.ceil(milliseconds/1000):Math.floor(milliseconds/1000));
  return `${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toString().padStart(2,'0')}`;
}
function weeklyCinematicModel(run){
  const cinema=run?.cinema||{},duration=Number.isFinite(cinema.durationMs)&&cinema.durationMs>0?cinema.durationMs:300000;
  const elapsed=Math.max(0,Math.min(duration,Number.isFinite(cinema.elapsedMs)?cinema.elapsedMs:0));
  const phase=['meal','activity','recovery'].includes(cinema.phase)?cinema.phase:'meal';
  const day=Number.isSafeInteger(cinema.stageDay)&&cinema.stageDay>0?cinema.stageDay:state.day;
  const exercise=phase==='activity'&&EXERCISES.find(row=>row.id===run?.currentExercise),event=cinema.pendingEvent;
  const weather=typeof campaignSceneWeather==='function'?campaignSceneWeather():'sunny';
  const options=phase==='meal'?{kind:'kitchen',asset:'kitchen',sprite:'meal',mode:'meal',title:'备餐与用餐',caption:'把这一餐，好好吃完。'}:
    phase==='recovery'?{kind:'garden',asset:'recovery',sprite:'rest',mode:'rest',title:'恢复与休息',caption:'今天的努力，交给休息慢慢消化。'}:
    exercise?{kind:'gym',asset:'gym',sprite:exercise.id,mode:'preview',title:exercise.nameZh,caption:'按计划完成每一组，给进步一点时间。'}:
    event?.kind==='training'?{kind:'gym',asset:'gym',sprite:'idle',mode:'idle',title:'训练前准备',caption:'先热身，等这一组的节奏到来。'}:
    {kind:'garden',asset:'recovery',sprite:'walk',mode:'walk',title:'散步与恢复',caption:'走慢一点，也是在执行计划。'};
  const seconds=Number.isFinite(event?.expiresMs)?Math.max(0,Math.ceil((event.expiresMs-elapsed)/1000)):0;
  const available=event?.status==='available'&&seconds>0,opened=event?.status==='opened'||run?.status==='event';
  const status=opened?'事件选择中 · 计时暂停':run?.status==='learning'?'首次学习中 · 计时暂停':run?.status==='paused'?'已暂停 · 进度已保留':run?.status==='complete'?'本周过场已完成':run?.status==='running'?'正在播放 · 日常按计划进行':'准备好后，开始这一周';
  const playing=run?.status==='running'&&!opened;
  return {...options,phase,day,weather,duration,elapsed,remaining:duration-elapsed,progress:elapsed/duration*100,event,seconds,available,opened,status,playing,
    key:[phase,options.sprite,weather,day].join(':'),titleText:`第 ${day} 天 · ${options.title}`};
}
function weeklyCinematicFrame(view){
  const source=ASSETS[view.asset],actor=ACTOR.markup({exerciseId:view.sprite,mode:view.playing?view.mode:'training',label:view.title+'像素过场'});
  return `${source?`<img class="weekly-cinema-backdrop" src="${escapeHTML(source)}" alt="" draggable="false" decoding="async">`:''}<div class="scene-tone" aria-hidden="true"></div><div class="scene-floor" aria-hidden="true"></div>${SCENES.ambient({kind:view.kind,weather:view.weather})}<div class="weekly-cinema-actor ${view.sprite==='walk'?'weekly-cinema-walking':view.sprite==='idle'?'weekly-cinema-preparing':''}">${actor}</div>`;
}
function weeklyCinematicScene(run){
  const view=weeklyCinematicModel(run);
  return `<section id="weekly-cinematic-scene" class="weekly-cinematic-scene" data-phase="${view.phase}" data-scene-kind="${view.kind}" data-weather="${view.weather}" data-playing="${view.playing}" aria-label="本周生活过场"><div class="weekly-cinema-frame" data-weekly-scene-key="${escapeHTML(view.key)}">${weeklyCinematicFrame(view)}</div><div class="weekly-cinema-heading"><span>一周的小日子</span><strong data-weekly-scene-title>${escapeHTML(view.titleText)}</strong></div><div class="weekly-event-preview" data-weekly-event-preview ${view.available?'':'hidden'}><p data-weekly-event-title>${escapeHTML(view.event?.title||'日常里来了一点小插曲')}</p><small><span data-weekly-event-seconds>${view.seconds}</span> 秒后默认均衡处理</small></div><button class="weekly-event-badge" data-weekly-event-badge data-action="weekly-event-open" ${view.available?'':'hidden'} ${view.playing?'':'disabled'} aria-label="查看随机事件${view.available?'：'+escapeHTML(view.event.title):''}"><b aria-hidden="true">!</b><span>${view.playing?'点我看看':'继续后看'}</span></button><div class="weekly-cinema-caption"><span data-weekly-scene-caption>${escapeHTML(view.caption)}</span><small data-weekly-scene-state>${view.playing?'正在进行':view.status}</small></div></section>`;
}
function weeklyCinematicControl(run,view){
  if(view.opened)return {action:'weekly-event-open',text:'正在处理这次事件',disabled:true};
  if(run?.status==='learning')return {action:'weekly-start',text:'首次动作学习中',disabled:true};
  if(view.playing)return {action:'weekly-pause',text:'暂停过场',disabled:false};
  return {action:'weekly-start',text:run?.status==='paused'?'继续本周过场':run?.status==='complete'?'沿用计划，再过一周':'开始五分钟过场',disabled:false};
}
function weeklyCinematicPanel(run){
  const view=weeklyCinematicModel(run),control=weeklyCinematicControl(run,view);
  return `<section id="weekly-cinematic-panel" class="paper-card weekly-cinematic-panel" aria-label="本周过场进度"><div class="card-heading"><h2>五分钟，过好这一周</h2><span class="tag">按周养成</span></div><p class="weekly-cinema-status" data-weekly-cinema-status>${view.status}</p><div class="weekly-cinema-clock"><div><small>已播放</small><strong data-weekly-elapsed>${weeklyCinematicTime(view.elapsed)}</strong><span> / <span data-weekly-duration>${weeklyCinematicTime(view.duration)}</span></span></div><div class="weekly-cinema-remaining"><small>还剩</small><b data-weekly-remaining>${weeklyCinematicTime(view.remaining,true)}</b></div></div><div class="weekly-cinema-progress" data-weekly-progress role="progressbar" aria-label="本周有效播放进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${view.progress.toFixed(1)}"><i data-weekly-progress-fill style="transform:scaleX(${view.progress/100})"></i></div><div class="weekly-cinema-phases" aria-label="当天过场阶段">${[['meal','吃饭'],['activity','训练 / 散步'],['recovery','恢复']].map(([id,label])=>`<span data-weekly-phase="${id}" ${id===view.phase?'aria-current="step"':''}>${label}</span>`).join('')}</div><button class="secondary full" data-weekly-cinema-control data-action="${control.action}" ${control.disabled?'disabled':''}>${control.text}</button><p class="weekly-cinema-event-note" data-weekly-event-note ${view.available||view.opened?'':'hidden'}>${view.opened?'慢慢选，事件面板打开时不消耗播放时间。':'场景出现 ! 了，点一下可选谨慎、均衡或激进；不点击则超时默认均衡。'}</p><p class="hint">暂停、首次教学和事件选择不计入这五分钟。离开页面会暂停，回来继续；周末集中看身体变化。</p></section>`;
}
function weeklyCinematicUpdate(run){
  const scene=document.getElementById('weekly-cinematic-scene'),panel=document.getElementById('weekly-cinematic-panel');
  if(!scene&&!panel)return;
  const view=weeklyCinematicModel(run);
  const text=(root,selector,value)=>{const el=root?.querySelector(selector);if(el&&el.textContent!==value)el.textContent=value;};
  const attr=(el,name,value)=>{if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value);};
  if(scene){
    const frame=scene.querySelector('.weekly-cinema-frame');
    // Only a scene/actor change may rebuild these image layers. Clock ticks do not.
    if(frame&&frame.dataset.weeklySceneKey!==view.key){frame.innerHTML=weeklyCinematicFrame(view);frame.dataset.weeklySceneKey=view.key;ACTOR.sync(frame);}
    attr(scene,'data-phase',view.phase);attr(scene,'data-scene-kind',view.kind);attr(scene,'data-weather',view.weather);attr(scene,'data-playing',String(view.playing));
    text(scene,'[data-weekly-scene-title]',view.titleText);text(scene,'[data-weekly-scene-caption]',view.caption);text(scene,'[data-weekly-scene-state]',view.playing?'正在进行':view.status);
    const actor=frame?.querySelector('.sprite-actor'),mode=view.playing?view.mode:'training';
    if(actor&&actor.dataset.actorMode!==mode){actor.dataset.actorMode=mode;ACTOR.setProgress(actor,view.playing?null:0);}
    const badge=scene.querySelector('[data-weekly-event-badge]'),preview=scene.querySelector('[data-weekly-event-preview]');
    if(badge){badge.hidden=!view.available;badge.disabled=!view.playing;attr(badge,'aria-label',view.available?`${view.playing?'查看随机事件':'继续播放后查看事件'}：${view.event.title}`:'查看随机事件');text(badge,'span',view.playing?'点我看看':'继续后看');}
    if(preview)preview.hidden=!view.available;
    text(scene,'[data-weekly-event-title]',view.event?.title||'日常里来了一点小插曲');text(scene,'[data-weekly-event-seconds]',String(view.seconds));
  }
  if(panel){
    text(panel,'[data-weekly-cinema-status]',view.status);text(panel,'[data-weekly-elapsed]',weeklyCinematicTime(view.elapsed));text(panel,'[data-weekly-remaining]',weeklyCinematicTime(view.remaining,true));text(panel,'[data-weekly-duration]',weeklyCinematicTime(view.duration));
    const progress=panel.querySelector('[data-weekly-progress]'),fill=panel.querySelector('[data-weekly-progress-fill]');
    attr(progress,'aria-valuenow',view.progress.toFixed(1));if(fill)fill.style.transform=`scaleX(${view.progress/100})`;
    panel.querySelectorAll('[data-weekly-phase]').forEach(el=>{if(el.dataset.weeklyPhase===view.phase)attr(el,'aria-current','step');else if(el.hasAttribute('aria-current'))el.removeAttribute('aria-current');});
    const note=panel.querySelector('[data-weekly-event-note]');if(note)note.hidden=!view.available&&!view.opened;
    text(panel,'[data-weekly-event-note]',view.opened?'慢慢选，事件面板打开时不消耗播放时间。':'场景出现 ! 了，点一下可选谨慎、均衡或激进；不点击则超时默认均衡。');
    const button=panel.querySelector('[data-weekly-cinema-control]'),control=weeklyCinematicControl(run,view);
    if(button){attr(button,'data-action',control.action);if(button.textContent!==control.text)button.textContent=control.text;button.disabled=control.disabled;}
  }
}
