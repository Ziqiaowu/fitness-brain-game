'use strict';
function musicSettings() {
  const api=window.FitnessMusic,p=api.preferences(),available=api.capabilities().audio;
  return `<section class="feedback-settings music-settings" aria-label="背景音乐"><h3>给日常一点配乐</h3><p class="hint">健身房、训练、厨房、庭院和重要时刻，都有自己的旋律。</p><button class="secondary full" role="switch" aria-checked="${p.enabled}" data-music-toggle ${available?'':'disabled'}>背景音乐${p.enabled?'开启':'关闭'}</button><label class="feedback-volume-label" for="music-volume">音乐音量 <output id="music-volume-value">${Math.round(p.volume*100)}%</output></label><input id="music-volume" type="range" min="0" max="100" step="1" value="${Math.round(p.volume*100)}" aria-label="背景音乐音量" ${p.enabled&&available?'':'disabled'}><p class="hint" id="music-now"></p><button class="text-button full" data-action="music-gallery">听听场景配乐</button></section>`;
}
function refreshMusicControls() {
  const api=window.FitnessMusic;if(!api)return;
  const p=api.preferences(),s=api.status(),available=api.capabilities().audio;
  document.querySelectorAll('[data-music-toggle]').forEach(el=>{el.setAttribute('aria-checked',String(p.enabled));el.textContent=available?'背景音乐'+(p.enabled?'开启':'关闭'):'当前浏览器不支持背景音乐';el.disabled=!available;});
  const range=document.getElementById('music-volume'),output=document.getElementById('music-volume-value'),now=document.getElementById('music-now');
  if(range){range.value=Math.round(p.volume*100);range.disabled=!p.enabled||!available;range.setAttribute('aria-valuetext',Math.round(p.volume*100)+'%');}
  if(output)output.textContent=Math.round(p.volume*100)+'%';
  if(now)now.textContent=!available?'仍可正常游玩。':!p.enabled?'背景音乐已关闭，训练提示音保持独立。':`当前：${api.scenes[s.scene]?.title||'日常旋律'}。首次操作后播放，离开页面暂停；手操时轻轻让位。`;
}
function syncSceneMusic(scene) {
  const api=window.FitnessMusic;if(!api)return;
  const overlay=document.getElementById('overlay');
  if(scene&&overlay&&!overlay.hidden)overlay.dataset.musicScene=scene;
  const cinema=state.weekly?.run?.status==='running'?state.weekly.run.cinema:null;
  const base=tab==='food'?'food':tab==='plan'?'plan':tab==='growth'?'growth':cinema?.phase==='meal'?'food':cinema?.phase==='recovery'?'recovery':cinema?.phase==='activity'?(state.weekly.run.currentExercise?'training':'recovery'):state.done?'success':todayTrain()?'gym':'recovery';
  api.setScene(overlay&&!overlay.hidden?(overlay.dataset.musicScene||base):base);
  api.setDucked(!!training?.pressed);
  refreshMusicControls();
}
function musicForSheet(title,content) {
  if(/event-choices|event-choice-record|life-event/.test(content))return 'event';
  if(/stage-report/.test(content))return 'growth';
  if(/ending-story/.test(content))return 'ending';
  if(/个人纪录|向自己挑战|PR 挑战/.test(title))return 'pr';
  if(/completion-scene|新的个人纪录/.test(content+title))return 'success';
  if(/workout-preview|movement-preview/.test(content))return 'training';
  if(/营养|背面|餐食/.test(title))return 'food';
  return null;
}
function musicGallery() {
  const api=window.FitnessMusic;
  openSheet('日常原声带',`<p>为游戏编写的像素合成配乐。点选试听，返回后恢复当前场景。</p><div class="music-track-list">${Object.entries(api.scenes).map(([id,scene])=>`<button class="option-card" data-music-scene="${id}"><span><strong>${escapeHTML(scene.title||id)}</strong><small>${escapeHTML(scene.description||'循环场景配乐')}</small></span><span aria-hidden="true">♪</span></button>`).join('')}</div><p class="hint">音乐与音效可以分别关闭、调节音量。不下载音频文件，离线版也能播放。</p>`);
}
document.addEventListener('pointerdown',event=>{if(event.isTrusted)window.FitnessMusic?.unlock();},{capture:true,passive:true});
document.addEventListener('pointerup',event=>{if(event.isTrusted)window.FitnessMusic?.unlock();},{capture:true,passive:true});
document.addEventListener('click',event=>{if(event.isTrusted)window.FitnessMusic?.unlock();},{capture:true});
document.addEventListener('keydown',event=>{if(event.isTrusted&&!event.repeat&&['Enter',' ','ArrowLeft','ArrowRight'].includes(event.key))window.FitnessMusic?.unlock();},{capture:true});
document.addEventListener('click',event=>{
  const el=event.target.closest('button');if(!el||el.disabled)return;
  if(el.hasAttribute('data-music-toggle')){const api=window.FitnessMusic;api.setPreference('enabled',!api.preferences().enabled);if(api.preferences().enabled)api.unlock();refreshMusicControls();}
  if(el.dataset.musicScene){window.FitnessMusic.setPreference('enabled',true);window.FitnessMusic.unlock();syncSceneMusic(el.dataset.musicScene);document.querySelectorAll('[data-music-scene]').forEach(button=>button.classList.toggle('selected',button===el));}
});
document.addEventListener('input',event=>{if(event.target.id==='music-volume'){window.FitnessMusic.setPreference('volume',Number(event.target.value)/100);window.FitnessMusic.unlock();refreshMusicControls();}});
