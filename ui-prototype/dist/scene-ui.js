// Scene preferences are independent of a character's save or preview progress.
const MOTION_STORAGE = 'fitness-brain-motion-v1';
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let motionPreference = 'auto';
try { if(localStorage.getItem(MOTION_STORAGE)==='off')motionPreference='off'; } catch { /* In-memory settings still work. */ }
let galleryScene = 'gym';
function sceneMotionEnabled() {
  return motionPreference!=='off'&&!reducedMotionQuery.matches;
}
function refreshSceneAnimations() {
  const enabled=sceneMotionEnabled();
  document.documentElement.dataset.motion=enabled?'on':'off';
  document.documentElement.dataset.pageHidden=String(document.hidden);
  window.FitnessActor?.setEnabled(enabled);
  window.FitnessActor?.sync(document);
  const status=document.querySelector('#motion-status');
  if(status)status.textContent=reducedMotionQuery.matches?'系统已选择减少动态，当前展示静态场景。':enabled?'环境和角色动画已开启。':'已关闭场景动画；训练节奏操作仍然可用。';
  document.querySelectorAll('[data-motion-setting]').forEach(button=>{
    const selected=button.dataset.motionSetting===motionPreference;
    button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));
  });
}
function setSceneMotion(preference) {
  if(!['auto','off'].includes(preference))return;
  motionPreference=preference;
  try{localStorage.setItem(MOTION_STORAGE,preference);}catch{ /* Does not alter game progress. */ }
  refreshSceneAnimations();
}
function motionSettings() {
  return `<section class="motion-settings" aria-label="场景动画设置"><h3>场景动画</h3><div class="segmented" role="group" aria-label="动画偏好"><button data-motion-setting="auto" aria-pressed="${motionPreference==='auto'}" class="${motionPreference==='auto'?'selected':''}">跟随系统</button><button data-motion-setting="off" aria-pressed="${motionPreference==='off'}" class="${motionPreference==='off'?'selected':''}">关闭动态</button></div><p class="hint" id="motion-status"></p><button class="secondary full" data-action="scene-gallery">逛逛三个日常场景</button></section>`;
}
function sceneGalleryMarkup() {
  const names={gym:'健身房',recovery:'恢复庭院',meal:'备餐厨房'};
  return `<div class="scene-gallery-tabs" role="group" aria-label="选择场景">${Object.entries(names).map(([key,name])=>`<button data-scene-choice="${key}" class="${galleryScene===key?'selected':''}" aria-pressed="${galleryScene===key}">${name}</button>`).join('')}</div><div class="scene-gallery-preview">${SCENES.mini(galleryScene,{assets:ASSETS,day:state.day,label:names[galleryScene]})}</div><p class="hint">训练、恢复和吃饭，都有自己的节奏。这里仅预览场景，不推进日期。</p><p class="model-caption">动作动画为游戏表现，不用于判断现实训练姿势。</p><button class="primary" data-action="close">回到今天</button>`;
}
function openSceneGallery(kind='gym') {
  if(['gym','recovery','meal'].includes(kind))galleryScene=kind;
  openSheet('把日常，过得有声有色',sceneGalleryMarkup(),galleryScene==='meal'?'food':galleryScene);
}
function movementScene(exercise,mode='preview') {
  return `<div class="movement-preview" aria-label="${escapeHTML(exercise.nameZh)}的游戏动画"><img src="${ASSETS.gym}" alt="" decoding="async">${SCENES.ambient({kind:'gym',weather:'sunny'})}${ACTOR.markup({exerciseId:exercise.id,mode,label:exercise.nameZh+'像素动画'})}<span class="movement-preview-label">${escapeHTML(exercise.shortName)} · 动作预览</span></div>`;
}
reducedMotionQuery.addEventListener('change',refreshSceneAnimations);
document.addEventListener('visibilitychange',refreshSceneAnimations);
