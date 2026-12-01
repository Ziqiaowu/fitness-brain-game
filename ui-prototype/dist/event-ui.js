'use strict';
function eventSheet(){
  const offer=currentEventOffer(),selected=currentEventSelection();
  if(!offer){openSheet('今天，按自己的节奏来',`<p>当前没有待处理的训练事件。恢复日、已完成的动作和旧存档已经处理过的提醒，不会补抽风险。</p>${eventStatusPanel()}<button class="primary" data-action="close">返回安排</button>`);return;}
  const exercise=EXERCISES.find(item=>item.id===offer.exerciseId);
  const intro=`<span class="tag gold-tag">训练事件 · ${escapeHTML(exercise.nameZh)}</span><p class="event-story">${escapeHTML(offer.description)}</p>`;
  if(selected){
    const names={cautious:'谨慎',balanced:'均衡',aggressive:'激进'},out=selected.outcome;
    const status=out?out.hurt?'这次进入恢复，先给相关肌群留位置。':out.bonusRate?'本次已完成：额外成长积累 +0.05。':'本次已完成，按正常训练记录结算。':state.done?'今天已结束，关联动作未执行；没有判定受伤。':'选择已保存，完成关联动作后结算一次。';
    openSheet(offer.title,`${intro}<div class="event-choice-record"><b>已选择：${names[selected.choice]}${selected.choice==='aggressive'?' · 不推荐':''}</b><p>${status}</p><small>本次概率 ${Math.round(eventApi().riskFor(selected.choice)*100)}% · 不能反复改档或刷新重抽</small></div>${eventMoveNote(offer.exerciseId)}${eventStatusPanel()}${!state.done?'<button class="primary" data-action="continue-training">继续今日安排</button>':''}<button class="text-button full" data-action="close">返回安排</button>`);return;
  }
  const choices=[
    {id:'cautious',tag:'谨慎',title:offer.cautious,summary:'先花准备时间，把风险降下来。',cost:'准备 +15 分钟',benefit:'正常成长 · 正常训练疲劳',risk:'1%'},
    {id:'balanced',tag:'均衡 · 推荐',title:offer.balanced,summary:'沿用原计划，收益与消耗保持基准。',cost:'没有事件额外耗时',benefit:'正常成长 · 正常训练疲劳',risk:'2%'},
    {id:'aggressive',tag:'激进 · 不推荐',title:offer.aggressive,summary:'每组多尝试 2 次；收益很小，风险明显提高。',cost:'额外挑战 +5 分钟 · 疲劳另 +3',benefit:'实际追加、成功且未伤：本次成长积累最多 +5%',risk:'6%'}
  ];
  const cards=choices.map(item=>`<button class="event-choice event-choice-${item.id}" data-event-choice="${item.id}" ${item.id==='cautious'&&eventRemainingMinutes()<15?'disabled':''}><span class="event-choice-heading"><span class="event-choice-tag">${item.tag}</span><span class="event-risk">受伤概率 <b>${item.risk}</b></span></span><strong>${escapeHTML(item.title)}</strong><span>${item.summary}</span><span class="event-choice-cost">${item.cost}</span><small>${item.benefit}</small>${item.id==='cautious'&&eventRemainingMinutes()<15?'<small>准备时间不足，可先调整三餐安排。</small>':''}</button>`).join('');
  openSheet(offer.title,`${intro}<p class="event-scope">仅作用于这一次${escapeHTML(exercise.shortName)}。选择后锁定，实际完成训练才判定一次；关闭弹窗可以暂不训练。</p><div class="event-choices" aria-label="选择事件处理方式">${cards}</div><p class="model-caption">概率、分钟和成长均为游戏参数，不是现实伤病率。保持动作标准是所有选项的前提。受伤会暂停相关动作两个后续计划训练日，恢复也计入习惯。</p><button class="text-button full" data-action="event-time">剩余 ${eventRemainingMinutes()} 分钟 · 看看时间账</button><button class="text-button full" data-action="close">先返回，稍后再决定</button>`);
}
