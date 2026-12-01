(function (root) {
  'use strict';
  // Authored fiction and game balance only. Weather time, fatigue and illness
  // counters are not forecasts, medical estimates or real recovery timelines.
  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.values(value).forEach(deepFreeze); Object.freeze(value);
    }
    return value;
  };
  const safeDay = day => Number.isSafeInteger(day) && day > 0 ? day : 1;
  const safeSeed = seed => typeof seed === 'string' && seed ? seed.slice(0, 128) : typeof seed === 'number' && Number.isFinite(seed) ? String(seed) : 'fitness-world-v1';
  function roll(seed, day, channel) {
    const text = JSON.stringify([safeSeed(seed), safeDay(day), channel]);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    hash ^= hash >>> 16; hash = Math.imul(hash, 0x7feb352d);
    hash ^= hash >>> 15; hash = Math.imul(hash, 0x846ca68b); hash ^= hash >>> 16;
    return (hash >>> 0) / 4294967296;
  }
  const WEATHER = deepFreeze({
    sunny: { weather: 'sunny', label: '晴天', commuteExtra: 0, description: '阳光上线。通勤按平常安排，不额外改变训练收益。' },
    cloudy: { weather: 'cloudy', label: '多云', commuteExtra: 0, description: '云替太阳值班。今天照自己的计划来。' },
    rainy: { weather: 'rainy', label: '小雨', commuteExtra: 5, description: '带伞、绕过积水：今天首次健身房往返多占 5 游戏分钟。' }
  });
  function conditions(seed, day) {
    const value = roll(seed, day, 'weather');
    return WEATHER[value < .48 ? 'sunny' : value < .78 ? 'cloudy' : 'rainy'];
  }
  function choice(id, title, description, timeCost = 0, fatigueDelta = 0, cashDelta = 0, recoveryMultiplier = 1, illDays = 0) {
    return { id, title, description, timeCost, fatigueDelta, cashDelta, recoveryMultiplier, illDays };
  }
  const LIFE_EVENTS = deepFreeze({
    overtime: {
      id: 'overtime', title: '下班了，但消息没下班', description: '工作群又亮了。今天还留多少力气给自己，由你决定。',
      choices: [
        choice('cautious', '给下班办个离职手续', '花 15 分钟把交接列清楚，减少反复惦记。疲劳 -4。', 15, -4),
        choice('balanced', '做完约定的，准点收工', '维持原定日程，今天的时间、资金与恢复不变。'),
        choice('aggressive', '再接一单，钱包练腿', '额外收入 ¥35，疲劳 +8，今晚恢复效率降至 85%。', 0, 8, 35, .85)
      ]
    },
    meal_sale: {
      id: 'meal_sale', title: '满减算得比热量还熟', description: '餐食优惠跳了出来。价格合适只是第一步，份量和营养标签也在这里。',
      choices: [
        choice('cautious', '先研究标签，再研究满减', '花 15 分钟核对、分装，疲劳 -2；餐食仍按已选方案记账。', 15, -2),
        choice('balanced', '照常买，吃得明明白白', '沿用今日餐食与预算，不额外改变摄入。'),
        choice('aggressive', '为了 ¥15，跟页面斗到底', '领到 ¥15 购物返现，疲劳 +4；不会凭空增加蛋白质或训练收益。', 0, 4, 15, .95)
      ]
    },
    late_gaming: {
      id: 'late_gaming', title: '再来一局，是世界名画', description: '睡前的朋友邀约又来了。明天的你，暂时还没有投票权。',
      choices: [
        choice('cautious', '手机也该练关机了', '花 15 分钟收拾和放松，疲劳 -5，今晚恢复效率提高到 110%。', 15, -5, 0, 1.1),
        choice('balanced', '约好时间，到了就撤', '守住原定作息，恢复照常。'),
        choice('aggressive', '赢一局就睡，真的', '疲劳 +10，今晚恢复效率降至 70%；熬夜没有力量奖励。', 0, 10, 0, .7)
      ]
    },
    sore_day: {
      id: 'sore_day', title: '楼梯：今天该我上强度了', description: '角色感到疲劳，普通的楼梯也很有存在感。今天可以重新安排节奏。',
      choices: [
        choice('cautious', '给日程松一格螺丝', '花 20 分钟做轻松活动与休息，疲劳 -6，今晚恢复效率为 110%。', 20, -6, 0, 1.1),
        choice('balanced', '照计划，留够余力', '不额外增加动作或组数，按现有疲劳结算。'),
        choice('aggressive', '嘴说没事，腿说有事', '继续挤压休息，疲劳 +8，今晚恢复效率为 80%；没有额外增肌奖励。', 0, 8, 0, .8)
      ]
    },
    cold: {
      id: 'cold', title: '鼻子先替你打了个喷嚏', description: '角色进入“身体不适”剧情。训练暂缓，三种选择都不会获得力量奖励；天数只是游戏恢复计数。',
      choices: [
        choice('cautious', '今天的 PR：安心休息', '预留 20 分钟处理日常、把休息排好。疲劳 -5，游戏不适计数设为 1 天。', 20, -5, 0, 1.1, 1),
        choice('balanced', '照顾好自己，训练顺延', '暂停训练，维持正常休息。游戏不适计数设为 2 天。', 0, 0, 0, 1, 2),
        choice('aggressive', '训练停了，杂事还想卷', '训练仍暂停；额外疲劳 +8，恢复效率 75%，游戏不适计数设为 3 天。', 0, 8, 0, .75, 3)
      ]
    },
    maintenance: {
      id: 'maintenance', title: '器械挂牌：今天我休息', description: '器械挂出了维修提示。正常训练请选择其他可用器械；危险剧情需要另行明确确认。', dangerKind: 'accident',
      choices: [
        choice('cautious', '先报修，再排替代动作', '花 15 分钟确认可用区域，疲劳 -2，给今天留一点余地。', 15, -2),
        choice('balanced', '牌子写休息，那就听牌子的', '避开故障器械，按可用动作安排；不额外加组。'),
        choice('aggressive', '练不到的，先去讨个说法', '交涉拿到 ¥20 补偿，疲劳 +5；故障器械依旧不可用于正常训练。', 0, 5, 20, .9)
      ]
    },
    weekend_walk: {
      id: 'weekend_walk', title: '朋友约散步，步数先兴奋了', description: '今天的户外邀约很轻松。把活动、时间与恢复一起安排，也算经营生活。',
      choices: [
        choice('cautious', '慢慢走，顺便把脑子透透气', '留 20 分钟轻松活动，疲劳 -4，恢复照常。', 20, -4),
        choice('balanced', '照原计划，改天也可以', '不改变今天的日程与恢复。'),
        choice('aggressive', '散步顺便接个跑腿单', '额外收入 ¥15，疲劳 +6，今晚恢复效率为 90%。', 0, 6, 15, .9)
      ]
    },
    commute_delay: {
      id: 'commute_delay', title: '路程不长，红灯挺忙', description: '临时的出行安排打乱了节奏。赶路和训练，都要占今天的精力。',
      choices: [
        choice('cautious', '提前一点，心态准点', '多留 15 分钟缓冲，疲劳 -3，不再靠赶路追时间。', 15, -3),
        choice('balanced', '照常走，安排照旧', '保持原定交通和时间安排。'),
        choice('aggressive', '省下车费，双腿上岗', '节省 ¥10 交通支出，疲劳 +5；不把赶路算成力量训练。', 0, 5, 10, .9)
      ]
    }
  });
  function lifeOffer(seed, day, input = {}) {
    const current = safeDay(day), context = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    if (context.done === true) return null;
    const week = Math.floor((current - 1) / 7) + 1, weekday = (current - 1) % 7;
    const early = Math.floor(roll(seed, week, 'life-early-day') * 3);
    const late = 4 + Math.floor(roll(seed, week, 'life-late-day') * 3);
    if (weekday !== early && weekday !== late) return null;
    const fatigue = typeof context.fatigue === 'number' && Number.isFinite(context.fatigue) ? context.fatigue : 0;
    const recent = Array.isArray(context.recentIds) ? context.recentIds.filter(id => typeof id === 'string').slice(-2) : [];
    const recentEvents = Array.isArray(context.recentEvents) ? context.recentEvents.filter(row =>
      row && typeof row === 'object' && Number.isSafeInteger(row.day) && row.day > 0 && row.day <= current) : [];
    const chapter = Math.floor((current - 1) / 28);
    const coldOnCooldown = recentEvents.some(row => row.id === 'cold' &&
      (current - row.day < 14 || Math.floor((row.day - 1) / 28) === chapter));
    let candidates = Object.keys(LIFE_EVENTS).filter(id =>
      (id !== 'cold' || (current >= 8 && !coldOnCooldown && !(typeof context.illDays === 'number' && context.illDays > 0))) &&
      (id !== 'sore_day' || fatigue >= 35) &&
      (id !== 'maintenance' || context.trainingDay !== false));
    const fresh = candidates.filter(id => !recent.includes(id));
    if (fresh.length) candidates = fresh;
    const id = candidates[Math.floor(roll(seed, current, 'life-kind') * candidates.length)];
    return LIFE_EVENTS[id];
  }
  const ENDINGS = deepFreeze(Object.fromEntries([
    ['thin', '薄肌初成', '身体目标与稳定习惯一起达标，练出来的成果有了自己的节奏。', '达到游戏内身体目标，并完成阶段评估。', 'ending'],
    ['habit', '习惯成自然', '从“今天还得练”，到“今天照计划”。恢复日也算数。', '稳定执行计划，让习惯与动作熟练度支持日程托管。', 'achievement'],
    ['pr', '个人纪录突破', '更了解自己的余力之后，终于把旧纪录留在身后。', '成功完成一次游戏内 PR 挑战。', 'achievement'],
    ['charity', '年卡慈善家', '会籍按时续了，器械却一直没见过你。下次先选一个愿意常去的地方。', '一个完整阶段里保有会籍，却很少实际训练。', 'ending'],
    ['powder', '增肌粉乌龙', '便宜是真便宜，标签也是真没看。发现并调整，比继续硬喝更有用。', '食用一份增肌粉，将它计入当天的营养账本。', 'achievement'],
    ['traps', '斜方肌抢戏', '本来给背阔肌排的戏，斜方肌自己加了角色。动作还可以慢慢学。', '遇见并处理一次斜方肌代偿事件。', 'achievement'],
    ['accident', '健身房事故', '维修提示已经出现。这段危险剧情，让本轮培养停在了这里。', '仅在维修事件后，主动确认进入虚构危险剧情。', 'bad-ending'],
    ['sudden', '猝死剧情', '角色已经发出停止信号，仍被选择推向了终点。下一局，让休息也进入计划。', '仅在危险剧情解锁后，主动确认虚构坏结局。', 'bad-ending']
  ].map(([id, name, description, unlockHint, kind]) => [id, { id, name, title: name, description, unlockHint, kind, terminal: kind === 'bad-ending' }])));
  const HIDDEN_ENDING = deepFreeze({ id: 'hidden', name: '脑袋尖尖', title: '脑袋尖尖',
    description: '你集齐了八种故事，最后才发现：最该练熟的，是做决定的脑袋。',
    unlockHint: '收藏全部八种结局与经历后解锁。', kind: 'hidden', terminal: false, required: Object.keys(ENDINGS) });
  const DANGER_STORIES = deepFreeze({
    accident: { kind: 'accident', title: '维修牌不是装饰品',
      description: '故障器械已经被标记停用。你可以报修离开，平安继续培养；也可以主动查看忽视警示的虚构事故结局。',
      warning: '这是主动选择的虚构危险剧情。确认继续会结束本轮培养，普通训练和随机事件不会自动触发此结局。',
      abortLabel: '报修离开，平安收工', continueLabel: '确认进入事故坏结局', ending: 'accident', requiresConfirmation: true },
    sudden: { kind: 'sudden', title: '今天到这里，已经够了',
      description: '角色已经疲惫不堪，身体发出了明显的停止信号。你可以立即停止并求助，保留这轮培养；危险分支只用于展示虚构剧情。',
      warning: '这不是现实猝死概率或诊断。确认继续将直接进入虚构猝死结局、结束本轮；不会从普通训练随机抽取。',
      abortLabel: '立刻停止并求助', continueLabel: '确认进入猝死坏结局', ending: 'sudden', requiresConfirmation: true }
  });
  function dangerStory(kind) { return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(DANGER_STORIES, kind) ? DANGER_STORIES[kind] : null; }
  root.FitnessWorld = Object.freeze({ conditions, lifeOffer, dangerStory, ENDINGS, HIDDEN_ENDING, LIFE_EVENTS });
})(typeof window !== 'undefined' ? window : globalThis);
