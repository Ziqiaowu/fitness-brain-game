(function(root){
  'use strict';
  // An authored environmental performance. No workout IDs, outcomes or clock
  // live here: a saved effective playback time always reconstructs the pose.
  const LOOP_MS=32000;
  const anchors=Object.freeze([
    [[58.75,91.56],[50.78,91.56],[46.41,91.56],[42.97,91.56]],
    [[58.91,88.12],[54.06,87.50],[47.97,88.12],[45.00,86.25]],
    [[59.84,84.38],[57.66,85.00],[56.41,85.00],[54.53,85.00]],
    [[50.62,86.25],[48.91,86.25],[45.31,86.25],[43.91,86.25]]
  ].map(row=>Object.freeze(row.map(pair=>Object.freeze(pair)))));
  const registered=new WeakSet();
  const number=(value,fallback=0)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const round=value=>Math.round(value*1000)/1000;
  const source=(value,fallback)=>typeof value==='string'&&(/^(?:assets\/[a-z0-9_./-]+\.(?:png|webp))$/i.test(value)||/^data:image\/(?:png|webp);base64,[a-z0-9+/=\s]+$/i.test(value))?value:fallback;
  function path(points,progress){
    const lengths=points.slice(1).map((point,i)=>Math.hypot((point[0]-points[i][0])*16,(point[1]-points[i][1])*9));
    let distance=lengths.reduce((sum,value)=>sum+value,0)*Math.max(0,Math.min(1,progress));
    for(let i=0;i<lengths.length;i++){
      if(distance<=lengths[i]||i===lengths.length-1){const p=lengths[i]?distance/lengths[i]:0;return [points[i][0]+(points[i+1][0]-points[i][0])*p,points[i][1]+(points[i+1][1]-points[i][1])*p];}
      distance-=lengths[i];
    }
    return points[0];
  }
  function sample(elapsedMs,options={}){
    const elapsed=Math.max(0,number(elapsedMs)),t=elapsed%LOOP_MS,exercise=options.restDay!==true&&(options.phase===undefined||options.phase==='activity');
    let stage,row,col,point,direction=1,label;
    const walkFrame=Math.floor(t/160)%4;
    if(options.motion===false){stage='quiet';row=0;col=1;point=[55,83];label='在馆内稍作停留';}
    else if(t<6000){stage='walk-back';row=1;col=walkFrame;point=path([[55,83],[56,64],[71.7,49.4]],t/6000);label='走向后排器械';}
    else if(t<12000){stage=exercise?'machine':'back-break';row=exercise?2:1;col=exercise?Math.floor((t-6000)/340)%4:1;point=[71.7,49.4];label=exercise?'后排器械 · 慢慢拉动':'在后排稍作停留';}
    else if(t<18000){stage='walk-rack';row=0;col=walkFrame;point=path([[71.7,49.4],[58,61],[37.5,66]],(t-12000)/6000);direction=-1;label='走向哑铃区';}
    else if(t<24500){stage=exercise?'dumbbells':'rack-break';row=exercise?3:0;col=exercise?Math.floor((t-18000)/300)%4:1;point=[37.5,66];direction=-1;label=exercise?'哑铃区 · 轻轻举起':'在哑铃区整理、歇一会';}
    else if(t<31000){stage='walk-home';row=0;col=walkFrame;point=path([[37.5,66],[50,74],[55,83]],(t-24500)/6500);label='慢慢走回通道';}
    else{stage='breathe';row=0;col=1;point=[55,83];label='稍歇一口气，再继续走';}
    const size=12+(point[1]-49.4)/(83-49.4)*4,anchor=anchors[row][col];
    return Object.freeze({elapsedMs:elapsed,loopMs:LOOP_MS,loopPosition:t,stage,row,col,x:round(point[0]),y:round(point[1]),size:round(size),direction,anchorX:anchor[0],anchorY:anchor[1],label});
  }
  function style(pose){return `left:${pose.x}%;top:${pose.y}%;--gym-size:${pose.size}%;--gym-anchor-x:${pose.anchorX}%;--gym-anchor-y:${pose.anchorY}%;--gym-direction:${pose.direction};--gym-frame-x:${pose.col/3*100}%;--gym-frame-y:${pose.row/3*100}%`;}
  function markup(options={}){
    const pose=sample(options.elapsedMs,options),atlas=source(root.UI_ASSETS?.gymVignette,'assets/gym-vignette-atlas.webp');
    const background=source(options.background||root.UI_ASSETS?.gym,'assets/gym-interior-v2.webp');
    return `<div class="gym-vignette" data-gym-vignette data-atlas-state="loading" data-vignette-playing="${options.playing===true}" data-vignette-elapsed="${pose.elapsedMs}" aria-label="完整健身房里的预制日常演出"><img class="gym-vignette-background" src="${escape(background)}" alt="健身房整景：后排器械、哑铃架与宽敞通道" draggable="false" decoding="async"><img class="gym-vignette-source" src="${escape(atlas)}" alt="" aria-hidden="true" hidden><div class="gym-vignette-person" data-stage="${pose.stage}" data-row="${pose.row}" data-col="${pose.col}" data-x="${pose.x}" data-y="${pose.y}" style="${style(pose)}" role="img" aria-label="${escape(pose.label)}"><span class="gym-vignette-shadow" aria-hidden="true"></span><span class="gym-vignette-sprite" style="background-image:url('${escape(atlas)}')" aria-hidden="true"></span></div><span class="gym-vignette-loading" data-vignette-loading>小人正在准备入场…</span></div>`;
  }
  function bind(stage){
    const image=stage.querySelector('.gym-vignette-source');if(!image||registered.has(image))return;
    registered.add(image);
    const loaded=()=>{const valid=image.naturalWidth>0&&image.naturalWidth===image.naturalHeight&&image.naturalWidth%4===0;stage.dataset.atlasState=valid?'ready':'missing';const note=stage.querySelector('[data-vignette-loading]');if(note&&!valid)note.textContent='小人素材暂不可用，计划仍会继续。';};
    image.addEventListener('load',loaded,{once:true});image.addEventListener('error',()=>{stage.dataset.atlasState='missing';const note=stage.querySelector('[data-vignette-loading]');if(note)note.textContent='小人素材暂不可用，计划仍会继续。';},{once:true});
    if(image.complete)loaded();
  }
  function update(surface,options={}){
    const stage=surface?.matches?.('[data-gym-vignette]')?surface:surface?.querySelector?.('[data-gym-vignette]');
    if(!stage)return null;
    bind(stage);const pose=sample(options.elapsedMs,options),person=stage.querySelector('.gym-vignette-person');
    stage.dataset.vignettePlaying=String(options.playing===true);stage.dataset.vignetteElapsed=String(pose.elapsedMs);
    if(person){
      const values={stage:pose.stage,row:pose.row,col:pose.col,x:pose.x,y:pose.y};for(const [key,value] of Object.entries(values))if(person.dataset[key]!==String(value))person.dataset[key]=String(value);
      const props={left:pose.x+'%',top:pose.y+'%','--gym-size':pose.size+'%','--gym-anchor-x':pose.anchorX+'%','--gym-anchor-y':pose.anchorY+'%','--gym-direction':String(pose.direction),'--gym-frame-x':pose.col/3*100+'%','--gym-frame-y':pose.row/3*100+'%'};
      for(const [key,value] of Object.entries(props))if(person.style.getPropertyValue(key)!==value)person.style.setProperty(key,value);
      if(person.getAttribute('aria-label')!==pose.label)person.setAttribute('aria-label',pose.label);
    }
    return pose;
  }
  root.GymVignette=Object.freeze({LOOP_MS,anchors,sample,markup,update});
})(typeof window!=='undefined'?window:globalThis);
