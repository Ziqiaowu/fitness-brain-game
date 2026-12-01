'use strict';
function feedbackSettings(){
  const prefs=window.FitnessFeedback.preferences(),caps=window.FitnessFeedback.capabilities();
  return `<section class="feedback-settings" aria-label="声音与震动"><h3>声音与震动</h3><p class="hint">轻音量、短震动，跟着手操节奏给你反馈。</p><div class="feedback-switches"><button type="button" role="switch" data-feedback-toggle="sound" aria-checked="${prefs.sound}" ${caps.audio?'':'disabled'}>音效${prefs.sound?'开启':'关闭'}</button><button type="button" role="switch" data-feedback-toggle="haptics" aria-checked="${prefs.haptics}" ${caps.vibration?'':'disabled'}>震动${prefs.haptics?'开启':'关闭'}</button></div><label class="feedback-volume-label" for="feedback-volume">音效音量 <output id="feedback-volume-value" for="feedback-volume">${Math.round(prefs.volume*100)}%</output></label><input id="feedback-volume" type="range" min="0" max="100" step="5" value="${Math.round(prefs.volume*100)}" ${prefs.sound&&caps.audio?'':'disabled'} aria-label="音效音量"><p class="hint" id="feedback-capability-note"></p><button class="secondary full" type="button" data-feedback-preview>试一下反馈</button></section>`;
}
function refreshFeedbackControls(){
  const api=window.FitnessFeedback,prefs=api.preferences(),caps=api.capabilities();
  document.querySelectorAll('[data-feedback-toggle]').forEach(button=>{
    const name=button.dataset.feedbackToggle,on=prefs[name],available=name==='sound'?caps.audio:caps.vibration;
    button.setAttribute('aria-checked',String(on));button.disabled=!available;
    button.textContent=(name==='sound'?'音效':'震动')+(!available?'不可用':on?'开启':'关闭');
  });
  const range=document.getElementById('feedback-volume'),value=document.getElementById('feedback-volume-value');
  if(range){range.value=Math.round(prefs.volume*100);range.disabled=!prefs.sound||!caps.audio;range.setAttribute('aria-valuetext',Math.round(prefs.volume*100)+'%');}
  if(value)value.textContent=Math.round(prefs.volume*100)+'%';
  const note=document.getElementById('feedback-capability-note');
  if(note)note.textContent=!caps.audio&&!caps.vibration?'当前浏览器无法使用音效和震动，仍可按画面提示操作。':!caps.vibration?'当前浏览器无法使用网页震动；音效仍可单独开启。':!caps.audio?'当前浏览器无法使用训练音效；震动是否生效取决于手机和系统设置。':'震动是否生效取决于手机、浏览器和系统设置。音效从你的操作开始播放。';
}
function toggleFeedbackPreference(name){
  if(!['sound','haptics'].includes(name))return;
  const api=window.FitnessFeedback;api.setPreference(name,!api.preferences()[name]);
  if(name==='sound'&&api.preferences().sound)api.unlock();
  refreshFeedbackControls();
}
function previewFeedback(){
  const api=window.FitnessFeedback,prefs=api.preferences(),caps=api.capabilities();
  if(!(prefs.sound&&prefs.volume>0&&caps.audio)&&!(prefs.haptics&&caps.vibration)){toast('先开启音效或震动，再试一下。');return;}
  api.preview();
  toast(prefs.sound&&prefs.volume>0&&caps.audio?'已试播；若未听见，请检查手机音量。':'已尝试短震动，请感受手机反馈。');
}
