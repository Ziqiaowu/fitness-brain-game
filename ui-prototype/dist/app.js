'use strict';
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const STORAGE = 'fitness-brain-ui-v1';
const ASSETS = window.UI_ASSETS || { gym: 'assets/gym-interior-v2.webp', athlete: 'assets/athlete.png', recovery: 'assets/recovery-garden.webp', kitchen: 'assets/meal-kitchen.webp' };
const ACTOR = window.FitnessActor;
const QTE = window.FitnessQTE;
const FEEDBACK = window.FitnessFeedback;
const SCENES = window.FitnessScenes;
const MUSCLES = window.FitnessMuscles;
const MUSCLE_UI = window.FitnessMuscleUI;
const PLANS = window.FitnessPlans;
const TRAINING = window.FitnessTraining;
const EXERCISES = MUSCLES.exercises;
const MOVES = EXERCISES.map(exercise => exercise.shortName);
const DAYS = ['一', '二', '三', '四', '五', '六', '日'];
const MEALS = [
  { name: '自己做，心里有数', short: '备餐', desc: '鸡肉 · 米饭 · 时蔬 · 日常加餐', kcal: 2100, protein: 120, price: 35, art: 'homecooked' },
  { name: '均衡餐盒，省点心', short: '均衡餐盒', desc: '三餐组合 · 不用花时间备餐', kcal: 2200, protein: 125, price: 50, art: 'boxmeal' },
  { name: '今天想吃点好的', short: '外卖', desc: '三餐组合 · 享受生活也要记账', kcal: 2650, protein: 100, price: 70, art: 'takeout' }
];
const PRODUCTS = [
  { name: '原味乳清蛋白粉', type: '蛋白粉', price: 180, serve: '30 g', kcal: 120, protein: 24, carbs: 3, fat: 1.3, servings: 20, label: 'W' },
  { name: '大力增重营养粉', type: '增肌粉', price: 99, serve: '100 g', kcal: 380, protein: 18, carbs: 70, fat: 3.1, servings: 20, label: 'M' }
];
const BODIES = [
  { name: '均衡', tier: '入门', weight: 70, fat: 18, muscle: 31 },
  { name: '瘦猴', tier: '挑战', weight: 55, fat: 12, muscle: 25 },
  { name: '肥胖', tier: '挑战', weight: 95, fat: 32, muscle: 34 }
];
const freshState = () => ({ version: 4, prescriptionPlan: TRAINING.normalizePrescriptionPlan(), trainingProgress: Object.fromEntries(EXERCISES.map(exercise=>[exercise.id,{factor:1,qualityStreak:0,sessions:0}])), prBest: null, prAttemptDay: 0, day: 8, money: 860, fatigue: 18, habit: 34, skills: EXERCISES.map((_,i)=>[20,40,20][i]||0), exercisePlan: PLANS.normalizePlan(), week: ['train', 'rest', 'train', 'rest', 'train', 'rest', 'rest'], meal: 0, inventory: [0, 0], consumed: [0, 0], gym: 0, body: 0, done: false, finishedMoves: [], trainingRecords: [], muscleEvents: [], trainingHistory: [], recoveryAdjusted:false, eventSeen: false, pr: false, endings: [], planHits: 3, restCredits: 0, demoStage: 'week2' });
let state;
try { state = MUSCLE_UI.restoreState(JSON.parse(localStorage.getItem(STORAGE)), freshState()); } catch { state = freshState(); }
let tab = 'home', foodTab = 'meals', selectedDay = (state.day-1)%7, draftPlan = [...state.week], draftExercisePlan = state.exercisePlan.map(ids=>[...ids]), draftPrescriptionPlan = TRAINING.normalizePrescriptionPlan(state.prescriptionPlan), lastFocus = null, toastTimer, training = null;
const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 10 7-10 7Z"/></svg>';
const escapeHTML = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n).toLocaleString('zh-CN');
const dayIndex = () => (state.day - 1) % 7;
const weekNo = () => Math.ceil(state.day / 7);
const foodReserve = () => (7-dayIndex()) * 35 + Math.max(0,MEALS[state.meal].price-35);
const todayTrain = () => state.week[dayIndex()] === 'train';
const todayIndices = () => state.exercisePlan[dayIndex()].map(id=>EXERCISES.findIndex(exercise=>exercise.id===id));
const weeklyIndices = () => [...new Set(state.week.flatMap((type,day)=>type==='train'?state.exercisePlan[day]:[]))].map(id=>EXERCISES.findIndex(exercise=>exercise.id===id));
const plannedSkillsReady = () => weeklyIndices().every(index=>state.skills[index]>=40);
const autoReady = () => state.habit >= 60 && plannedSkillsReady() && state.planHits >= 3;
function save() { try { localStorage.setItem(STORAGE, JSON.stringify(state)); } catch { toast('浏览器暂时不能保存，当前预览仍可继续'); } }
function toast(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').classList.add('visible'); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3200); }
function render(keepScroll = false) {
  initializeEventState();
  const scroll = $('#view').scrollTop;
  const active = document.activeElement;
  const focusAttr = $('#view').contains(active) ? [...active.attributes].find(a=>a.name.startsWith('data-')) : null;
  $('#date-label').textContent = `第 ${String(weekNo()).padStart(2, '0')} 周 · 周${DAYS[dayIndex()]}`;
  $('#money').textContent = fmt(state.money);
  $$('.bottom-nav button').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#view').innerHTML = ({ home: homeView, plan: planView, food: foodView, growth: growthView })[tab]();
  $('#view').scrollTop = keepScroll ? scroll : 0;
  refreshSceneAnimations();
  if(focusAttr) $('#view').querySelector(`[${focusAttr.name}="${CSS.escape(focusAttr.value)}"]`)?.focus({preventScroll:true});
}
function head(eyebrow, title, subtitle, action = '') { return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`; }
function homeView() {
  const train = todayTrain(), indices=todayIndices();
  return `${SCENES.home({day:state.day,done:state.done,train,gym:state.gym,assets:ASSETS})}
  <div class="home-content"><div class="resources"><div class="resource"><div class="resource-head"><span>疲劳</span><b>${state.fatigue}<small> / 100</small></b></div><div class="bar"><i style="--value:${state.fatigue}%"></i></div></div><button class="resource" data-action="habit" style="text-align:left"><div class="resource-head"><span>习惯稳定度</span><b class="gold">${state.habit}<small> / 100</small></b></div><div class="bar gold-bar"><i style="--value:${state.habit}%"></i></div></button></div>
  <div class="section-heading"><div><h2>${state.done ? '今天，已经很不错了' : train ? '今天，练得刚刚好' : '休息，也是计划的一部分'}</h2><p>${state.done ? '完成计划，给身体一点时间。' : train ? '不贪多。把每个动作做熟。' : '恢复日不需要额外加练。'}</p></div><button class="text-button" data-tab="plan">看计划</button></div>
  <article class="workout-card"><div class="workout-top"><div class="pixel-dumbbell" aria-hidden="true"></div><div><h3>${train ? '我的今日训练' : '主动恢复日'}</h3><p class="workout-meta">${train ? `${indices.length} 个动作 · ${indices.reduce((sum,i)=>sum+prescriptionFor(EXERCISES[i].id).sets,0)} 组` : '散步 30 分钟 · 留足睡眠'}</p></div><span class="tag ${state.done ? '' : 'gold-tag'}">${state.done ? '已完成' : train ? '训练日' : '恢复日'}</span></div><div class="movement-chips">${train ? indices.map(i=>`<button class="exercise-chip" data-exercise="${i}" aria-label="查看${EXERCISES[i].nameZh}的目标肌群">${MOVES[i]}<em>${state.finishedMoves.includes(i) ? '✓' : !eventTrainingIndices().includes(i) ? '休' : '›'}</em></button>`).join('') : '<span>轻松活动</span><span>照常吃饭</span><span>好好睡觉</span>'}</div><button class="primary start-button" data-action="${state.done ? 'next-day' : train ? 'start-training' : 'rest'}">${playIcon}${state.done ? '结束今天' : train ? state.finishedMoves.length ? '继续今日训练' : '开始今日训练' : '按计划恢复'}</button></article>
  ${muscleEntry()}
  ${eventStatusPanel()}
  ${eventBanner()}
  </div>`;
}
function foodView() {
  const meal = MEALS[state.meal], kcal = meal.kcal + state.consumed.reduce((sum,n,i)=>sum+n*PRODUCTS[i].kcal,0), protein = meal.protein + state.consumed.reduce((sum,n,i)=>sum+n*PRODUCTS[i].protein,0);
  return `<div class="page">${head('EAT & RECOVER', '吃明白，练得更踏实', '薄肌养成 · 今日饮食安排')}
  <div class="food-living-scene">${SCENES.mini('meal',{assets:ASSETS,day:state.day,label:'好好吃饭，也是今天的计划'})}</div>
  <section class="paper-card panel-corners"><div class="card-heading"><h3>今日预计摄入</h3><span class="tag">全天合计</span></div><div class="nutrition"><div><div class="number">${fmt(kcal)}<small>kcal</small></div><p class="caption">能量</p><div class="bar gold-bar"><i style="--value:${Math.min(100,kcal/2400*100)}%"></i></div></div><div><div class="number">${protein}<small>g</small></div><p class="caption">蛋白质</p><div class="bar"><i style="--value:${Math.min(100,protein/140*100)}%"></i></div></div></div><p class="hint" style="margin-top:14px">${kcal>2400?'当前搭配能量较高，可以调整餐食或补剂份量。':'已包含三餐、加餐与今天食用的补剂。'}</p></section>
  <div class="food-tabs" role="tablist" aria-label="饮食分类"><button role="tab" aria-selected="${foodTab==='meals'}" data-food-tab="meals" class="${foodTab==='meals'?'selected':''}">三餐安排</button><button role="tab" aria-selected="${foodTab==='shop'}" data-food-tab="shop" class="${foodTab==='shop'?'selected':''}">补剂商店</button><button role="tab" aria-selected="${foodTab==='bag'}" data-food-tab="bag" class="${foodTab==='bag'?'selected':''}">背包</button></div>
  ${foodTab==='meals' ? MEALS.map((m,i)=>`<button class="meal-card ${state.meal===i?'selected':''}" data-meal="${i}" aria-pressed="${state.meal===i}"><span class="meal-art ${m.art}"><span class="pixel-bowl"></span></span><span class="meal-copy"><h3>${m.name}</h3><p>${m.kcal} kcal · 蛋白质 ${m.protein} g</p><span class="price">¥${m.price} / 天 · ${window.FitnessEvents.BUDGET.mealReservation[i]} 分钟</span></span><span class="select-mark">${state.meal===i?'✓':''}</span></button>`).join('') + `<p class="hint">选择后成为今日安排，在结束今天时扣除餐费。${state.done?'今天已完成，仍可调整餐食。':''}</p>` : foodTab==='shop' ? PRODUCTS.map((p,i)=>`<button class="meal-card" data-product="${i}"><span class="meal-art"><span class="powder-art ${i?'mass':''}">${p.label}</span></span><span class="meal-copy"><h3>${p.name}</h3><p>${p.servings} 份 / 袋 · 点击看营养成分</p><span class="price">¥${p.price}<small class="muted"> / 袋</small></span></span><span class="tag ${i?'gold-tag':''}">${i?'特价':'常规'}</span></button>`).join('') + '<p class="hint">价格差不少，先翻到营养成分表再决定。</p>' : PRODUCTS.map((p,i)=>`<div class="paper-card"><div class="card-heading"><h3>${p.name}</h3><span class="tag">${state.inventory[i]} 份</span></div><p>每份 ${p.kcal} kcal · 蛋白质 ${p.protein} g</p><button class="secondary full" data-use="${i}" ${state.inventory[i]?'':'disabled'} style="margin-top:15px">${state.inventory[i]?'食用 1 份':'背包里还没有'}</button></div>`).join('') + '<p class="hint">购买不会自动食用。用过的补剂会计入今天的营养账本。</p>'}</div>`;
}
function growthView() {
  const body = BODIES[state.body];
  return `<div class="page">${head('SLOW IS A START', '慢慢来，身体记得', '每一步都算数，不必每天都破纪录。', '<button class="text-button" data-action="report">阶段报告</button>')}
  <section class="paper-card panel-corners"><div class="profile"><div class="portrait"><img src="${ASSETS.athlete}" alt="穿青色上衣的像素角色"></div><div><h3>阿练 <span class="tag">${body.name}开局</span></h3><p>175 cm · 目标：薄肌</p><button class="text-button" data-action="body" style="min-height:30px;padding:0">查看初始体型</button></div></div><div class="stat-grid"><div class="stat-item"><b>${body.weight.toFixed(1)}<small>kg</small></b><span>体重</span></div><div class="stat-item"><b>${body.fat.toFixed(1)}<small>%</small></b><span>体脂率</span></div><div class="stat-item"><b>${body.muscle.toFixed(1)}<small>kg</small></b><span>骨骼肌量</span></div></div><p class="hint" style="margin-top:15px">身体面板展示开局基准；负重训练记录已动态结算，肌肉 kg 尚未接入成长模型。</p></section>
  <section class="paper-card"><div class="card-heading"><h3>习惯，比意志更可靠</h3><span class="tag">${autoReady()?'日程可托管':state.habit>=60?'托管条件待完成':'正在磨合'}</span></div><div class="progress-info"><strong>${state.habit}<small> / 100</small></strong><span>按计划训练<br>按计划休息</span></div><div class="bar gold-bar"><i style="--value:${state.habit}%"></i></div><div class="milestones"><div class="milestone active"><b>开始</b>亲手磨合</div><div class="milestone ${state.habit>=30?'active':''}"><b>30</b>重复日程</div><div class="milestone ${autoReady()?'active':''}"><b>60</b>每周托管</div></div></section>
  <section class="paper-card"><div class="card-heading"><h3>动作熟练度</h3><button class="text-button" data-action="pr">挑战 PR</button></div>${MOVES.map((m,i)=>`<div class="list-row"><div><button class="exercise-link" data-exercise="${i}">${EXERCISES[i].nameZh}</button><p>${state.skills[i]>=40?'已熟悉 · 可自动做组':'磨合中 · 短手操练习'}</p></div><span class="value">${state.skills[i]} / 100</span></div>`).join('')}</section>
  ${trainingLogPanel()}${eventGrowthPanel()}<section class="paper-card"><h3>练过的每一组，都有记录</h3>${muscleEntry()}${state.trainingHistory.length?`<button class="text-button full" data-action="previous-muscles">查看第 ${state.trainingHistory.at(-1).day} 天肌群记录</button>`:''}</section>
  <div class="section-heading"><div><h2>你的健身故事</h2><p>结局图鉴 · ${state.endings.length} / 8</p></div><button class="text-button" data-action="endings">全部</button></div><div class="ending-grid"><button class="ending-card ${state.endings.includes('habit')?'unlocked':''}" data-action="ending-habit"><span class="ending-symbol">恒</span><span>习惯成自然</span></button><button class="ending-card ${state.pr?'unlocked':''}" data-action="pr"><span class="ending-symbol">PR</span><span>突破自己</span></button><button class="ending-card ${state.endings.includes('powder')?'unlocked':''}" data-action="ending-powder"><span class="ending-symbol">粉</span><span>增肌粉乌龙</span></button><button class="ending-card hidden-ending" data-action="hidden-ending"><span class="ending-symbol">?</span><span>集齐 8 个结局，揭开最后一个秘密</span></button></div></div>`;
}
function openSheet(title, content) {
  clearTimeout(toastTimer); $('#toast').classList.remove('visible');
  if ($('#overlay').hidden) lastFocus = document.activeElement;
  $('#overlay').innerHTML = `<section class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}" tabindex="-1"><div class="sheet-handle"></div><div class="sheet-head"><h2>${title}</h2><button class="icon-button" data-action="close" aria-label="关闭">${closeIcon}</button></div><div class="sheet-body">${content}</div></section>`;
  $('#overlay').hidden = false; $('#app').inert = true;
  $('#overlay .sheet').focus();
  refreshSceneAnimations();
  refreshFeedbackControls();
}
function closeOverlay() {
  pickerState=null;
  FEEDBACK.stop();
  if (training) { cancelAnimationFrame(training.raf); clearTimeout(training.finishTimer); QTE.reset($('#overlay .training-stage')); training = null; }
  $('#overlay').hidden = true; $('#overlay').innerHTML = ''; $('#app').inert = false;
  refreshSceneAnimations();
  if (lastFocus?.isConnected) lastFocus.focus(); else $('.bottom-nav .active').focus();
}
function budgetSheet() { openSheet('把预算留给长期', `<p>当前可用 <strong class="gold">¥${fmt(state.money)}</strong>。以下为已选方案的预算预估。</p><div class="list-row"><span>每周固定收入</span><strong class="mint">+ ¥700</strong></div><div class="list-row"><span>${MEALS[state.meal].short} · 每周</span><strong>¥${MEALS[state.meal].price * 7}</strong></div><div class="list-row"><span>${state.gym?'楼下':'社区'}健身房 · 每 28 天</span><strong>¥${state.gym?400:200}</strong></div><p class="hint-block">饮食在结束当天时扣款；补剂在购买时扣款。健身房本周期费用已包含在示例存档中。</p><button class="primary" data-action="close">心里有数了</button>`); }
function habitSheet() { openSheet('先慢一点，后来会更快', `<p>习惯稳定度 <strong class="gold">${state.habit} / 100</strong>。执行自己定好的计划，才是这里的打卡方式。</p><div class="list-row"><div><strong>训练日按计划完成</strong><p>当天 +8 稳定度</p></div><span class="tag">练得适量</span></div><div class="list-row"><div><strong>恢复日按计划休息</strong><p>当天 +2，每周最多 4 次</p></div><span class="tag">休得安心</span></div><div class="list-row"><div><strong>动作熟练度达到 40</strong><p>该动作可自动做组</p></div></div><div class="list-row"><div><strong>习惯达到 60，计划执行稳定</strong><p>所有动作熟悉后，可以托管一周</p></div></div><p class="hint-block">短暂中断不等于白练；恢复日更不需要靠加练证明自己。</p><button class="primary" data-action="close">按自己的节奏来</button>`); }
function gymSheet() { openSheet('选一个愿意常来的地方', `<p>本周期已办理会籍。这里先预览两种选择，下周期再调整预算。</p>${[{name:'社区健身房',desc:'步行 20 分钟 · 器械够用',price:200},{name:'楼下健身房',desc:'步行 5 分钟 · 更容易坚持',price:400}].map((g,i)=>`<button class="option-card ${state.gym===i?'selected':''}" data-gym="${i}"><span><strong>${g.name}</strong><small>${g.desc}</small></span><span class="option-price">¥${g.price}<small>/ 28 天</small></span></button>`).join('')}<p class="hint">切换仅预览地点方案，不重复扣除本周期会费。</p>`); }
function productSheet(i) {
  const p=PRODUCTS[i];
  openSheet('先看背面，再看价格', `<div class="product-head"><div class="powder-art ${i?'mass':''}">${p.label}</div><div><h3>${p.name}</h3><span class="tag ${i?'gold-tag':''}">${p.type}</span></div></div><table class="label-table"><tbody><tr><th>每份用量</th><td>${p.serve}</td></tr><tr><th>能量</th><td>${p.kcal} kcal</td></tr><tr><th>蛋白质</th><td>${p.protein} g</td></tr><tr><th>碳水化合物</th><td>${p.carbs} g</td></tr><tr><th>脂肪</th><td>${p.fat} g</td></tr></tbody></table><p>${i?'这是以碳水为主的增肌粉，和乳清不是一回事。是否合适，要看你当天的总摄入。':'乳清可以补充蛋白质，三餐能吃够时也不必额外买。'}</p><p class="hint">每袋 ${p.servings} 份。购买后放入背包，不自动食用。本周基础餐费至少预留 ¥${foodReserve()}。</p><button class="primary" data-buy="${i}" ${state.money-p.price<foodReserve()?'disabled':''}>${state.money-p.price<foodReserve()?'先留够本周餐费':`买入背包 · ¥${p.price}`}</button>`);
}
function bodySheet() { openSheet('三种起点，同一个方向', `<p>175 cm 成年男性模板。体型改变成长难度，不改变习惯和动作学习规则。</p>${BODIES.map((b,i)=>`<button class="option-card ${state.body===i?'selected':''}" data-body="${i}"><span><strong>${b.name} <span class="tag">${b.tier}</span></strong><small>${b.weight.toFixed(1)} kg · 体脂率 ${b.fat.toFixed(1)}%<br>骨骼肌量 ${b.muscle.toFixed(1)} kg</small></span></button>`).join('')}<p class="hint">试玩中切换模板会立即影响训练能力与 PR 判断，现有进度和纪录会保留。人物美术目前使用同一张均衡体型样张。</p>`); }
function reportSheet() { openSheet('阶段报告 · 好习惯的雏形', `<span class="tag gold-tag">第 4 周报告 · 排版示例</span><p class="report-quote">“一开始要提醒自己，<br>后来就顺手做了。”</p><div class="stat-grid"><div class="stat-item"><b>10<small>/12</small></b><span>计划训练</span></div><div class="stat-item"><b>14<small>天</small></b><span>计划恢复</span></div><div class="stat-item"><b>64</b><span>习惯稳定度</span></div></div><svg class="trend" viewBox="0 0 320 112" role="img" aria-label="示例趋势：习惯稳定度从第1周12逐步增长到第4周64"><path class="grid" d="M22 20H300M22 50H300M22 80H300"/><path d="M25 79 115 62 205 40 295 21 295 85 25 85Z" fill="#9bd4b61a"/><path class="plot" d="m25 79 90-17 90-22 90-19"/><circle cx="25" cy="79" r="4"/><circle cx="115" cy="62" r="4"/><circle cx="205" cy="40" r="4"/><circle cx="295" cy="21" r="4"/><text x="12" y="107">第1周</text><text x="100" y="107">第2周</text><text x="190" y="107">第3周</text><text x="280" y="107">第4周</text></svg><h3>下个阶段：让日常自动运转</h3><p>保留每周 3 次基础训练。熟悉的动作交给托管，遇到新的动作或重要事件再亲手决定。</p><p class="hint">本报告采用固定示例数据，用于确认四周复盘的界面；不覆盖当前预览进度。</p><button class="primary" data-action="report-plan">回到周计划</button>`); }
function shareSheet() {
  if(planIsDirty()){toast('先保存周计划，再分享你的动作安排');return;}
  const code=PLANS.encodeShare(state.week,state.exercisePlan,state.prescriptionPlan);
  openSheet('把好计划分享出去', `<p>每周 ${state.week.filter(day=>day==='train').length} 个训练日，包含每天的动作、顺序、组数、次数、负重与目标余力。</p><label class="form-label" for="share-code">计划分享码</label><textarea class="code-field" id="share-code" readonly>${escapeHTML(code)}</textarea><button class="primary" data-action="copy-share">复制分享码</button><p class="hint" style="margin-top:14px">朋友导入后先检查负重与余力，再保存。不同角色的能力不同，不宜直接照搬重量。分享码只包含计划，不包含身体数据、熟练度或存档。</p>`);
}
function importSheet() { openSheet('导入一份周计划', `<p>粘贴朋友的分享码，检查训练日与动作安排后再保存。也支持之前的 JN1 / JN2 分享码。</p><label class="form-label" for="import-code">计划分享码</label><textarea class="code-field" id="import-code" placeholder="粘贴 JN3-、JN2- 或 JN1- 开头的分享码" spellcheck="false" maxlength="${PLANS.maxShareLength}"></textarea><button class="primary" data-action="apply-import">查看这份计划</button>`); }
function settingsSheet() { openSheet('界面预览', `<p>这是一版可点选的 UI 原型，默认打开第 2 周的示例存档。场景采用 AI 背景与像素角色动画。</p>${motionSettings()}${feedbackSettings()}<h3>选择预览进度</h3><button class="option-card" data-stage="start"><span><strong>刚刚开始 · 第 1 周</strong><small>习惯与熟练度从 0 开始</small></span></button><button class="option-card" data-stage="week2"><span><strong>正在磨合 · 第 2 周</strong><small>体验训练、饮食与计划配置</small></span></button><button class="option-card" data-stage="auto"><span><strong>习惯成形 · 第 3 周</strong><small>体验日程托管与事件暂停</small></span></button><p class="hint">切换会重置这份原型的本地示例进度。</p><div class="settings-divider"></div><button class="secondary full" data-action="about">查看本版完成范围</button>`); }
function aboutSheet() { openSheet('健身先健脑 · 负重与余力试玩', `<p>先把日常安排好，再慢慢变强。</p><p>本版可体验负重、次数、组数与 RIR 配置，短手操或自动做组的统一结算，每组记录与最近七天肌群台账。还包括周计划分享、饮食、补剂和动态 PR 挑战。每个训练日可从 ${EXERCISES.length} 个动作中自选 1～5 个，调整顺序并分享。动作完成后显示主练、辅助肌群图，每天可查看实际训练记录。</p><p>本版有健身房、恢复庭院和备餐厨房，支持光影、微雨、落叶和 ${EXERCISES.length} 种训练动作动画；按住按钮时角色随节奏运动。场景与角色帧均采用 AI 像素图片，人物通过切换图片帧播放，尚非真实 3D。新增三档事件、每日时间与局部恢复：谨慎 1%、均衡 2%、激进 6% 均为游戏事件概率。身体成长计算、完整四周模拟与严重结局剧情将在后续接入。</p><p class="hint">示例营养和游戏参数仅用于界面验证，不是现实训练处方。交互进度保存在当前浏览器。</p><div class="muscle-credits"><h3>开放数据与素材</h3><p>动作分类：<a href="https://github.com/yuhonas/free-exercise-db/tree/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5" target="_blank" rel="noopener noreferrer">free-exercise-db</a> · Unlicense。中文标签与组数规则为本游戏整理。</p><p>人体图：<a href="https://github.com/Jsplice/MuscleMap/tree/170cfacda79376dd59ac0cf2f7dfab8ff9f4443a" target="_blank" rel="noopener noreferrer">MuscleMap</a> · MIT · © 2026 Jsplice / MuscleMap contributors。固定版本的完整许可证随游戏发布。</p></div><button class="primary" data-action="close">回到健身房</button>`); }
function prTarget() {
  const id=EXERCISES[1].id, profile=TRAINING.profile(id);
  const initial=Math.max(profile.step,Math.floor(TRAINING.estimateMax(id,{fatigue:0,body:state.body,strength:1})/profile.step)*profile.step-profile.step*2);
  const best=Number.isFinite(state.prBest)&&state.prBest>0?state.prBest:initial;
  return Math.min(profile.max,best+profile.step);
}
function prSheet() {
  const target=prTarget(), step=TRAINING.profile(EXERCISES[1].id).step, attempted=state.prAttemptDay===state.day;
  openSheet('这次，向自己挑战', `<span class="tag gold-tag">个人纪录 · 器械推胸</span><p style="margin-top:16px">${state.prBest?'当前纪录':'开局示例纪录'} <strong>${state.prBest||target-step} kg × 1 次</strong>，尝试 <strong class="gold">${target} kg × 1 次</strong>。</p><div class="list-row"><span>动作熟练度</span><strong>${state.skills[1]} / 100</strong></div><div class="list-row"><span>当前疲劳</span><strong>${state.fatigue} / 100</strong></div><p class="hint-block">节奏完成后，还要看角色当日能力。PR 不计常规训练组，不额外发放增肌刺激；每天最多尝试一次，可以随时退出。</p><p class="model-caption">重量、能力和疲劳阈值为游戏模拟，不是现实 1RM 测试指导。PR 需另留 10 分钟；恢复中的相关肌群暂停挑战。</p><button class="primary" data-action="start-pr" ${attempted?'disabled':''}>${attempted?'今天已经尝试过':'状态可以，试一次'}</button><button class="text-button full" data-action="close">今天先不冲</button>`);
}
function daySnapshot() { return {day:state.day,planType:todayTrain()?'train':'rest',planCompleted:state.done,recoveryAdjusted:!!state.recoveryAdjusted,plannedExercises:todayTrain()?[...state.exercisePlan[dayIndex()]]:[],records:MUSCLES.normalizeRecords(state.trainingRecords),events:state.muscleEvents.map(event=>({...event}))}; }
function muscleEntry() {
  const totals = MUSCLES.summarize(state.trainingRecords);
  return `<button class="muscle-entry" data-action="today-muscles"><span><strong>今日肌群 · ${totals.totalSets} 组</strong><small>${totals.exerciseCount} 个动作已完成${totals.prCount?' · PR 已记录':''} · 点击查看人体图</small></span><span aria-hidden="true">›</span></button>`;
}
function exerciseSheet(i) {
  if (!EXERCISES[i]) return;
  openSheet('这个动作，练哪里？', `${movementScene(EXERCISES[i])}${MUSCLE_UI.exercisePanel(EXERCISES[i],{prescription:prescriptionFor(EXERCISES[i].id,tab==='plan'?selectedDay:dayIndex())})}<p class="muscle-note">动作分类来源：free-exercise-db。组数与次数为本游戏的计划配置。</p><div class="sheet-actions"><button class="primary" data-action="close">明白了，回到安排</button></div>`);
}
function dailyMuscleSheet(mode='today', snapshot=daySnapshot()) {
  const historical = mode === 'history';
  const title = historical ? `第 ${snapshot.day} 天 · 肌群记录` : mode==='checkout' ? '结束今天 · 肌群回顾' : snapshot.planCompleted ? '今天的安排，执行了' : '今日肌群 · 练到哪里了';
  const intro = snapshot.recoveryAdjusted ? '今天已调整为恢复。保留实际完成的组数，未练动作不补记；恢复也计入习惯。' : snapshot.planCompleted ? snapshot.planType==='train' ? '动作安排已经执行，实际完成量以记录为准。给身体留出吃饭和恢复的时间。' : '按计划恢复，也是长期养成的一部分。' : '按已完成动作统计；暂停的动作不会提前计入。';
  openSheet(title, `<p class="hint">${intro}</p>${snapshot.planCompleted?`<div class="completion-scene">${SCENES.mini(snapshot.planType==='rest'?'recovery':'success',{assets:ASSETS,day:snapshot.day,label:snapshot.planType==='rest'?'让身体慢慢恢复':'今天的坚持，记下来了'})}</div>`:''}${MUSCLE_UI.dailyPanel(snapshot)}<div class="sheet-actions">${mode==='checkout'?`<button class="primary" data-action="advance-day">结算 ¥${MEALS[state.meal].price} 餐费，进入明天</button><button class="text-button full" data-action="close">继续安排今天</button>`:historical?'<button class="primary" data-action="close">回到今天</button>':`${snapshot.planCompleted?'<button class="primary" data-action="go-food">安排今天的饮食</button>':''}<button class="${snapshot.planCompleted?'text-button full':'primary'}" data-action="close">回到健身房</button>`}</div>`);
}
function endDay() { if(state.done)dailyMuscleSheet('checkout'); }
function advanceDay() {
  if(!state.done)return;
  const price = MEALS[state.meal].price;
  if (state.money - price < (6-dayIndex()) * 35) { openSheet('先把本周的饭安排好', `<p>当前余额 ¥${state.money}，所选餐食需要 ¥${price}；本周后续还需至少 ¥${(6-dayIndex())*35} 基础餐费。先换一个更合适的三餐方案。</p><button class="primary" data-action="go-food">调整三餐</button>`); return; }
  state.trainingHistory = [...state.trainingHistory.filter(day=>day.day!==state.day),daySnapshot()].slice(-28);
  state.money -= price; state.day++; if (dayIndex()===0) { state.money += 700; state.restCredits = 0; }
  const mealAdjusted=state.money-MEALS[state.meal].price<(6-dayIndex())*35;
  if(mealAdjusted)state.meal=0;
  state.fatigue = Math.max(0,state.fatigue - 12); state.consumed = [0,0]; state.done = false; state.finishedMoves = []; state.trainingRecords=[]; state.muscleEvents=[]; state.recoveryAdjusted=false; advanceEventDay(); closeOverlay(); save(); render(); toast(mealAdjusted?'新的一天，已切换基础备餐以保留本周餐费':'新的一天，昨日肌群记录已保存');
}
function finishDay(train) {
  if(state.done)return;
  keepTodayDraft();state.done=true;state.recoveryAdjusted=!train&&todayTrain();
  finishEventDay(train);
  const habitGain=train?8:state.restCredits<4?2:0;
  if(!train)state.restCredits++;
  state.habit=Math.min(100,state.habit+habitGain);
  // New workouts already pay fatigue at exercise completion. Only old records
  // awaiting daily checkout retain the legacy day's fatigue settlement.
  const legacySets=state.trainingRecords.filter(record=>record.type==='workout'&&!record.training).reduce((sum,record)=>sum+record.sets,0);
  state.fatigue=Math.max(0,Math.min(100,state.fatigue+(train?Math.round(legacySets*20/9):-18)));
  if(train)state.planHits=Math.min(4,state.planHits+1);
  if(state.habit>=60&&!state.endings.includes('habit'))state.endings.push('habit');
  save();render(true);
}
function startTraining(pr=false) {
  if(pr){if(state.prAttemptDay===state.day){prSheet();return;}if(!eventPrGate())return;showTraining(1,true);return;}
  if(!todayTrain()||state.done){dailyMuscleSheet();return;}
  if(todayDraftDiffers()){pendingPlanSheet('start-training');return;}
  const available=eventTrainingIndices();
  const i=available.find(i=>!state.finishedMoves.includes(i));
  if(i===undefined){
    if(todayIndices().some(index=>!state.finishedMoves.includes(index))&&!state.done){openSheet('今天，给恢复留位置', `${eventStatusPanel()}<p>剩余动作涉及恢复中的肌群。今天可按恢复结束，已完成训练仍保留，未练动作不会补记。</p><button class="primary" data-action="end-recovery">按恢复结束今天</button><button class="text-button full" data-action="close">先返回安排</button>`);return;}
    completeTraining();return;
  }
  prepareMove(i);
}
function showTraining(i,pr=false) {
  FEEDBACK.stop();
  clearTimeout(toastTimer); $('#toast').classList.remove('visible');
  if ($('#overlay').hidden) lastFocus = document.activeElement;
  if(training){cancelAnimationFrame(training.raf);clearTimeout(training.finishTimer);}
  training={i,pr,rep:0,pressed:false,value:0,raf:0,start:0,resolving:false,finishTimer:0,inputSource:null,keyCode:null};
  $('#overlay').innerHTML=`<section class="training" role="dialog" aria-modal="true" aria-label="${pr?'PR 挑战':MOVES[i]+'动作练习'}" tabindex="-1"><div class="training-top"><div><small>${pr?'PERSONAL RECORD':`今日训练 · ${todayIndices().indexOf(i)+1} / ${todayIndices().length}`}</small><h3>${pr?`器械推胸 · ${prTarget()} kg`:EXERCISES[i].nameZh}</h3></div><button class="text-button" data-action="leave-training">${pr?'放弃挑战':'暂停返回'}</button></div><div class="training-stage animated-training-stage"><img class="training-bg" src="${ASSETS.gym}" alt="">${SCENES.ambient({kind:'gym',weather:SCENES.weatherForDay(state.day)})}${ACTOR.markup({exerciseId:EXERCISES[i].id,mode:'training',label:EXERCISES[i].nameZh+' · 随操作变化的像素动画'})}<div class="qte-cue" aria-hidden="true"><strong id="qte-label">READY</strong><span id="qte-subtitle">按住发力</span></div><div class="stage-bubble" id="training-tip" role="status" aria-live="polite">${pr?'稳住节奏，别急着加速':'先找到舒服、稳定的节奏'}</div><div class="rep-count"><span id="rep-number">0</span><small> / ${pr?'1 次尝试':'2 段节奏'}</small></div></div><div class="training-controls">${!pr&&pendingTraining?`<p class="session-training-plan">${loadLabel(EXERCISES[i].id,pendingTraining.prescription.load)} · ${pendingTraining.prescription.sets} 组 × ${pendingTraining.prescription.reps} 次 · RIR ${pendingTraining.prescription.rir}${pendingTraining.extraReps?' · 追加尝试':''}</p>`:''}<div class="training-targets"><b>主练 ${EXERCISES[i].primaryMuscles.map(id=>MUSCLES.labels[id]).join("、")}</b><br>辅助 ${EXERCISES[i].secondaryMuscles.length?EXERCISES[i].secondaryMuscles.map(id=>MUSCLES.labels[id]).join("、"):"未单列"}</div><div class="training-title"><h2>${pr?'试着突破自己':'把动作节奏做稳'}</h2><span class="tag">${pr?'PR':'短手操'}</span></div><p class="training-caption" id="timing-help">按住发力，人物轮廓由细白光变成厚金光；金色区内松手。</p><div class="timing-meter" role="meter" aria-label="动作节奏" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="timing-zone"></span><span class="timing-tick"></span></div><div class="meter-labels"><span>准备</span><span class="gold">金色区松手</span><span>过晚</span></div><button class="hold-button" id="hold-button" aria-pressed="false" aria-describedby="timing-help">按住 · 稳住</button><p class="training-footer">${pr?'你可以随时放弃这次挑战。':'两段节奏代表动作练习；完成后按负重、次数与余力结算全部组。'}</p></div></section>`;
  $('#overlay').hidden=false; $('#app').inert = true; $('#overlay .training').focus();
  refreshSceneAnimations();
  const hold=$('#hold-button');
  hold.addEventListener('pointerdown', e=>{ if(e.button!==0 || !e.isPrimary)return; e.preventDefault(); if(beginHold(e.pointerId))hold.setPointerCapture(e.pointerId); });
  hold.addEventListener('pointerup', e=>{ if(training?.pointerId!==e.pointerId)return; e.preventDefault(); releaseHold(false); });
  hold.addEventListener('pointercancel', e=>{if(training?.pointerId===e.pointerId)releaseHold(true);});
  hold.addEventListener('lostpointercapture', e=>{ if(training?.pressed&&training.pointerId===e.pointerId)releaseHold(true); });
  hold.addEventListener('keydown', e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(!e.repeat)beginHold(null,e.code);}});
  hold.addEventListener('keyup', e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(training?.inputSource==='keyboard'&&training.keyCode===e.code)releaseHold(false);}});
  hold.addEventListener('blur',()=>{if(training?.pressed)releaseHold(true);});
  hold.addEventListener('contextmenu',e=>e.preventDefault());
}
function paintHold(value) {
  training.value=value;
  $('.timing-tick').style.left=value+'%';$('.timing-meter').setAttribute('aria-valuenow',Math.round(value));
  ACTOR.setProgress($('#overlay .sprite-actor'),Math.min(1,value/68));
  const sample=QTE.update($('#overlay .training-stage'),value);
  FEEDBACK.update(value);
  const cue=sample.phase==='release'?['RELEASE','现在松手']:sample.phase==='late'?['TOO LATE','已经按过头了']:['HOLD',value<31?'稳住，继续按住':'接近了，留意金光'];
  $('#qte-label').textContent=cue[0];$('#qte-subtitle').textContent=cue[1];
  $('.timing-meter').setAttribute('aria-valuetext',cue[1]);
}
function beginHold(pointerId=null,keyCode=null) {
  if(!training || training.pressed || training.resolving)return false;
  training.pressed=true;training.pointerId=pointerId;training.keyCode=keyCode;training.inputSource=pointerId===null?'keyboard':'pointer';training.start=performance.now();training.value=0;
  $('#hold-button').classList.add('pressed');$('#hold-button').setAttribute('aria-pressed','true');$('#hold-button').textContent='稳住…金光亮起时松手';
  $('#training-tip').textContent='看轮廓金光，找准松手时机';
  FEEDBACK.begin();
  QTE.begin($('#overlay .training-stage'));paintHold(0);
  const active=training;
  const tick=now=>{if(training!==active||!active.pressed)return;paintHold(Math.min(100,(now-active.start)/18));if(active.value===100){releaseHold(false);return;}active.raf=requestAnimationFrame(tick);};
  training.raf=requestAnimationFrame(tick);
  return true;
}
function releaseHold(cancelled) {
  if(!training?.pressed)return;
  const active=training,stage=$('#overlay .training-stage'),hold=$('#hold-button');
  cancelAnimationFrame(active.raf);active.raf=0;
  paintHold(cancelled?0:Math.min(100,(performance.now()-active.start)/18));
  active.pressed=false;active.pointerId=null;active.inputSource=null;active.keyCode=null;
  hold.classList.remove('pressed');hold.setAttribute('aria-pressed','false');hold.textContent='按住 · 稳住';
  ACTOR.setProgress($('#overlay .sprite-actor'),null);
  if(cancelled){FEEDBACK.finish('cancel');QTE.finish(stage,'cancel');$('#qte-label').textContent='READY';$('#qte-subtitle').textContent='随时再来';$('.timing-meter').setAttribute('aria-valuetext','已取消，准备重新开始');$('#training-tip').textContent='已暂停，这次操作不计入结果';return;}
  if(active.value>=57 && active.value<=79) {
    FEEDBACK.finish('success');
    ACTOR.setProgress($('#overlay .sprite-actor'),1);QTE.finish(stage,'success');
    active.rep++;$('#rep-number').textContent=active.rep;$('#qte-label').textContent='PERFECT';$('#qte-subtitle').textContent='稳稳拿下！';$('#training-tip').textContent='精准松手，节奏正好';
    if(active.rep>=(active.pr?1:2)){
      active.resolving=true;hold.setAttribute('aria-disabled','true');hold.textContent='稳稳完成';
      // Let the feedback be seen before replacing the stage. Closing the dialog
      // cancels this callback; stale callbacks can never settle a new session.
      active.finishTimer=setTimeout(()=>{if(training!==active)return;active.finishTimer=0;training=null;if(active.pr)finishPR();else finishMove(active.i);},240);
    }
  }else{
    const early=active.value<57;FEEDBACK.finish(early?'early':'late');QTE.finish(stage,early?'early':'late');$('#qte-label').textContent=early?'TOO SOON':'A LITTLE LATE';$('#qte-subtitle').textContent=early?'再稳一会儿':'松手晚了一点';$('#training-tip').textContent=early?'稍早了一点，再稳一会儿':'按得稍久了，下次看到金光就松手';
  }
}
function finishPR() {
  if(state.prAttemptDay===state.day){prSheet();return;}
  if(!eventPrGate()||!settleEventPr())return;
  const id=EXERCISES[1].id, target=prTarget(), success=target<=TRAINING.estimateMax(id,workoutContext(id));
  state.prAttemptDay=state.day;state.fatigue=Math.min(100,state.fatigue+(success?12:8));
  if(success){state.pr=true;state.prBest=target;if(!state.endings.includes('pr'))state.endings.push('pr');state.trainingRecords=MUSCLES.recordPR(state.trainingRecords,id);}
  save();render(true);
  openSheet(success?'新的个人纪录':'今天，先留在这里', `${SCENES.mini(success?'success':'recovery',{assets:ASSETS,day:state.day,label:success?'新的纪录，值得庆祝':'留一点力气，下一次再来'})}<div class="muscle-result-heading"><h3>${success?`${target} kg，稳稳拿下`:'节奏完成，负重尚未突破'}</h3><p>${success?'纪录已保存 · 已收录「突破自己」':'当前能力与恢复状态还不足，之后再来。未完成的挑战不计肌群训练组。'}</p></div>${success?MUSCLE_UI.exercisePanel(EXERCISES[1],{completed:true,pr:true}):''}<p class="model-caption">PR 表现与常规训练分开，单次挑战不额外奖励肌肉增长。</p><div class="sheet-actions"><button class="primary" data-action="today-muscles">查看今日肌群</button><button class="text-button full" data-action="close">回到健身房</button></div>`);
}
function finishMove(i,mode='manual') {
  if(!canCompleteMove(i))return;
  const exercise=EXERCISES[i];
  const result=pendingTraining?.day===state.day&&pendingTraining.i===i&&pendingTraining.result?pendingTraining.result:TRAINING.simulate(exercise.id,prescriptionFor(exercise.id),{...workoutContext(exercise.id),extraReps:currentEventForMove(exercise.id)?.choice==='aggressive'?2:0});
  if(!eventTrainingGate(i,result.prescription))return;
  pendingTraining=null;
  if(!result.setResults.length){
    openSheet('这次负重超出当前能力','<p>没有完成可记录的训练组，也没有发放熟练度或训练刺激。减轻负重后再尝试。</p><button class="primary" data-action="continue-training">重新选择负重</button><button class="text-button full" data-action="close">先返回安排</button>');return;
  }
  const eventResult=settleEventMove(i,result);
  if(eventResult.ok===false)return;
  state.trainingRecords=MUSCLES.recordWorkout(state.trainingRecords,exercise.id,mode,result);
  state.finishedMoves.push(i);state.skills[i]=Math.min(100,state.skills[i]+20);
  state.fatigue=Math.min(100,state.fatigue+result.fatigueCost+eventResult.extraFatigue);
  const gained=recordTrainingProgress(exercise.id,result,eventResult.bonusRate);
  keepTodayDraft();save();render(true);
  const all=eventTrainingIndices().every(index=>state.finishedMoves.includes(index)), [title,explanation]=trainingFeedback(result);
  openSheet('这一组组，练明白了', `<div class="completion-scene">${SCENES.mini('success',{assets:ASSETS,day:state.day,label:mode==='auto'?'熟悉的动作，交给习惯':'又练熟了一点点'})}</div><div class="muscle-result-heading"><h3>${exercise.nameZh}</h3><p>熟练度 ${state.skills[i]} / 100 · ${mode==='auto'?'自动做组':'手动练习'} · 实际 ${result.setResults.length} / 计划 ${result.prescription.sets} 组</p></div>${resultTable(exercise.id,result)}${eventResult.html}<div class="training-feedback"><strong>${title}</strong><p>${explanation}</p>${gained?'<p class="mint">适配训练积累达标，角色动作力量小幅提升（游戏进步）。</p>':''}</div>${MUSCLE_UI.exercisePanel(exercise,{completed:true,prescription:{...result.prescription,sets:result.setResults.length}})}<p class="model-caption">刺激分与疲劳用于游戏取舍，不等于肌肉增长量；每组次数以上方实际记录为准。</p><div class="sheet-actions"><button class="primary" data-action="${all?'complete-training':'continue-training'}">${all?'结束今日训练':'继续下一个动作'}</button><button class="text-button full" data-action="today-muscles">看看今天练到了哪里</button></div>`);
}
function completeTraining() {
  if(!todayTrain()||!eventTrainingIndices().every(index=>state.finishedMoves.includes(index))){dailyMuscleSheet();return;}
  if(!state.done&&todayIndices().some(index=>!state.finishedMoves.includes(index))){openSheet('今天，给恢复留位置', `${eventStatusPanel()}<p>剩余动作暂停，按恢复结束今天。已完成的训练记录保留，恢复获得习惯积累。</p><button class="primary" data-action="end-recovery">按恢复结束今天</button><button class="text-button full" data-action="close">返回安排</button>`);return;}
  if(!state.done)finishDay(true);
  dailyMuscleSheet();
}
function autoSheet() { openSheet('托管准备好了', '<p>将按你的周计划处理训练与恢复，熟悉的动作自动做组。</p><p class="hint-block">重要事件仍由你选择。此原型演示一次“托管遇到事件暂停”，不结算整周身体变化。</p><button class="primary" data-action="run-auto">开始托管预览</button>'); }
async function action(name) {
  switch(name){
    case 'close': closeOverlay(); break;
    case 'about': aboutSheet(); break;
    case 'settings': FEEDBACK.unlock();settingsSheet(); break;
    case 'scene-gallery': openSceneGallery(todayTrain()?'gym':'recovery'); break;
    case 'budget': budgetSheet(); break;
    case 'habit': habitSheet(); break;
    case 'gym': gymSheet(); break;
    case 'event': eventSheet(); break;
    case 'event-time': eventTimeSheet(); break;
    case 'end-recovery': if(!state.done){finishDay(false);dailyMuscleSheet();}break;
    case 'body': bodySheet(); break;
    case 'report': reportSheet(); break;
    case 'share': shareSheet(); break;
    case 'import': importSheet(); break;
    case 'pr': prSheet(); break;
    case 'start-pr': FEEDBACK.unlock();startTraining(true); break;
    case 'start-training': case 'continue-training': startTraining(); break;
    case 'complete-training': completeTraining(); break;
    case 'leave-training': closeOverlay(); toast('练习已暂停，已完成动作会保留'); break;
    case 'rest': if(!todayTrain()){if(!state.done&&todayDraftDiffers()){pendingPlanSheet('rest');break;}if(!state.done)finishDay(false);dailyMuscleSheet();}break;
    case 'next-day': endDay(); break;
    case 'advance-day': advanceDay(); break;
    case 'today-muscles': dailyMuscleSheet(); break;
    case 'previous-muscles': if(state.trainingHistory.length)dailyMuscleSheet('history',state.trainingHistory.at(-1)); break;
    case 'go-food': closeOverlay(); tab='food';foodTab='meals';render();break;
    case 'report-plan': closeOverlay();tab='plan';render();break;
    case 'choose-exercises': openExercisePicker();break;
    case 'apply-prescription': applyPrescriptionEditor();break;
    case 'rir-help': rirHelpSheet();break;
    case 'back-to-workout': showPreparedMove();break;
    case 'review-today-plan': closeOverlay();tab='plan';selectedDay=dayIndex();render();break;
    case 'apply-exercises': applyPickerExercises();break;
    case 'reset-plan-draft': resetPlanDraft();render(true);toast('已恢复保存的计划');break;
    case 'save-plan': {
      let checked;
      try{checked=PLANS.snapshotPlan(draftPlan,draftExercisePlan,draftPrescriptionPlan);}catch(error){toast(error.message);break;}
      if(planDayLocked(dayIndex())&&todayDraftDiffers()){toast('今天已开始执行，请保留今天的动作与训练参数，只调整其他日期');break;}
      state.week=[...checked.week];state.exercisePlan=checked.exercisePlan.map(ids=>[...ids]);state.prescriptionPlan=TRAINING.normalizePrescriptionPlan(checked.prescriptionPlan);resetPlanDraft();save();render(true);toast('周计划与动作安排已保存');break;
    }
    case 'copy-share': {
      const field=$('#share-code');field.select();
      try {await navigator.clipboard.writeText(field.value);toast('计划分享码已复制');}catch{toast('已选中分享码，请长按复制或按 Ctrl+C');}break;
    }
    case 'apply-import': {
      try{const imported=PLANS.parseShare($('#import-code').value);draftPlan=[...imported.week];draftExercisePlan=imported.exercisePlan.map(ids=>[...ids]);draftPrescriptionPlan=TRAINING.normalizePrescriptionPlan(imported.prescriptionPlan);const locked=planDayLocked(dayIndex());if(locked)keepTodayDraft();closeOverlay();tab='plan';selectedDay=0;render();toast(locked?'今日已执行，保留今日安排；其余日期已载入草稿':'已载入计划草稿，请检查各天动作后保存');}catch(error){toast(error.message);}break;
    }
    case 'auto-week': if(autoReady())autoSheet();else habitSheet();break;
    case 'run-auto': openSheet('托管暂停 · 等你做决定', '<span class="tag gold-tag">突发事件 · 器械维护</span><p style="margin-top:16px">今天的健身房临时维护。自动日程停了下来，保留你选择的动作安排，等你决定如何调整。</p><button class="option-card" data-auto-event="wait"><span><strong>改约下一个训练日</strong><small>返回周计划，自己调整安排</small></span></button><button class="option-card" data-auto-event="coach"><span><strong>先了解替代动作</strong><small>新动作需要从短手操重新熟悉</small></span></button>');break;
    case 'ending-habit': openSheet('习惯成自然', `<p>${state.endings.includes('habit')?'已收录。你开始依靠安排，而不只是临时的动力。':'习惯稳定度达到 60 后解锁。按计划训练与恢复，都在向这里靠近。'}</p><button class="primary" data-action="close">继续慢慢积累</button>`);break;
    case 'ending-powder': openSheet('增肌粉乌龙', `<p>${state.endings.includes('powder')?'已收录。你发现便宜的营养粉和乳清不是同一种东西；把它记进饮食账本，再调整后续搭配。':'在补剂商店认识不同营养粉，购买与食用会产生不同反馈。'}</p><p class="hint">不会因为一次误购就立即改变体型。后续版本将在周期复盘中呈现持续摄入的影响。</p><button class="primary" data-action="close">记住这次经验</button>`);break;
    case 'endings': openSheet('你的健身故事', `<p>普通结局与失败经历都会记进图鉴。</p>${['薄肌初成','习惯成自然','个人纪录突破','年卡慈善家','增肌粉乌龙','斜方肌抢戏','健身房事故','猝死剧情'].map((n,i)=>`<div class="list-row"><span>${n}</span><span class="muted small">${[1,2,4].includes(i)?'首版预览':'后续剧情'}</span></div>`).join('')}<p class="hint-block">事故与猝死仅作为后续虚构剧情设计，本原型不触发；危险选择会明确提示并允许退出。</p>`);break;
    case 'hidden-ending': openSheet('还差一点点，就能想明白', `<div class="result"><div class="success-emblem">?</div><h2>脑袋尖尖</h2><p>集齐全部 8 个结局后解锁。<br>当前收录 ${state.endings.length} / 8。</p></div><button class="primary" data-action="close">先把今天过明白</button>`);break;
  }
}
document.addEventListener('click', e=>{
  const el=e.target.closest('button'); if(!el||el.disabled)return;
  if(el.dataset.motionSetting){setSceneMotion(el.dataset.motionSetting);return;}
  if(el.dataset.feedbackToggle){toggleFeedbackPreference(el.dataset.feedbackToggle);return;}
  if(el.hasAttribute('data-feedback-preview')){previewFeedback();return;}
  if(el.dataset.sceneChoice){openSceneGallery(el.dataset.sceneChoice);return;}
  if(el.dataset.tab){FEEDBACK.stop();tab=el.dataset.tab;render();return;}
  if(el.dataset.action){action(el.dataset.action);return;}
  if(el.dataset.day!==undefined){selectedDay=Number(el.dataset.day);render(true);return;}
  if(el.dataset.planType){if(planDayLocked(selectedDay))return;draftPlan[selectedDay]=el.dataset.planType;render(true);return;}
  if(el.dataset.executeSaved){keepTodayDraft();closeOverlay();action(el.dataset.executeSaved);return;}
  if(el.dataset.exerciseFilter){if(!pickerState)return;pickerState.category=el.dataset.exerciseFilter;updateExercisePicker();return;}
  if(el.dataset.pickExercise){togglePickerExercise(el.dataset.pickExercise);return;}
  if(el.dataset.moveUp!==undefined){movePlannedExercise(Number(el.dataset.moveUp),-1);return;}
  if(el.dataset.moveDown!==undefined){movePlannedExercise(Number(el.dataset.moveDown),1);return;}
  if(el.dataset.removeExercise){removePlannedExercise(el.dataset.removeExercise);return;}
  if(el.dataset.editPrescription){openPrescriptionEditor(el.dataset.editPrescription);return;}
  if(el.dataset.sessionLoad){stepSessionLoad(Number(el.dataset.sessionLoad));return;}
  if(el.dataset.sessionExtra!==undefined&&pendingTraining){pendingTraining.extraReps=Number(el.dataset.sessionExtra);updateWorkoutPreview();return;}
  if(el.dataset.foodTab){foodTab=el.dataset.foodTab;render(true);return;}
  if(el.dataset.meal!==undefined){if(!eventChangeMeal(Number(el.dataset.meal)))return;state.meal=Number(el.dataset.meal);save();render(true);toast('今日三餐安排已更新');return;}
  if(el.dataset.product!==undefined){productSheet(Number(el.dataset.product));return;}
  if(el.dataset.buy!==undefined){const i=Number(el.dataset.buy),p=PRODUCTS[i];if(state.money-p.price<foodReserve())return;state.money-=p.price;state.inventory[i]+=p.servings;save();closeOverlay();foodTab='bag';render();toast(`${p.name}已入背包 · 尚未食用`);return;}
  if(el.dataset.use!==undefined){const i=Number(el.dataset.use);if(state.inventory[i]<1)return;if(state.consumed[i]>=2){toast('原型每天最多体验 2 份，避免重复点击');return;}state.inventory[i]--;state.consumed[i]++;if(i===1&&!state.endings.includes('powder'))state.endings.push('powder');save();render(true);toast(`已计入今日摄入 · +${PRODUCTS[i].kcal} kcal`);return;}
  if(el.dataset.gym!==undefined){if(!eventChangeGym(Number(el.dataset.gym)))return;state.gym=Number(el.dataset.gym);save();closeOverlay();render(true);toast('健身房方案已切换预览');return;}
  if(el.dataset.body!==undefined){state.body=Number(el.dataset.body);save();closeOverlay();render(true);toast('已切换体型模板，训练能力随之调整');return;}
  if(el.dataset.eventChoice){chooseEventOption(el.dataset.eventChoice);return;}
  if(el.dataset.autoMove!==undefined){beginPreparedMove(Number(el.dataset.autoMove),'auto');return;}
  if(el.dataset.exercise!==undefined){exerciseSheet(Number(el.dataset.exercise));return;}
  if(el.dataset.manualMove!==undefined){FEEDBACK.unlock();beginPreparedMove(Number(el.dataset.manualMove),'manual');return;}
  if(el.dataset.autoEvent){closeOverlay();tab='plan';render();if(el.dataset.autoEvent==='coach')toast('新动作练习将在后续可玩 Demo 中接入');return;}
  if(el.dataset.stage){state=freshState();state.demoStage=el.dataset.stage;if(el.dataset.stage==='start'){Object.assign(state,{day:1,money:1000,fatigue:0,habit:0,skills:EXERCISES.map(()=>0),planHits:0});}if(el.dataset.stage==='auto'){Object.assign(state,{day:15,money:780,fatigue:12,habit:64,skills:EXERCISES.map((_,i)=>[60,80,60][i]||0),eventSeen:true,endings:['habit']});}resetPlanDraft();save();closeOverlay();tab='home';render();toast('已载入新的示例进度');}
});
document.addEventListener('input',e=>{if(e.target.id==='feedback-volume'){FEEDBACK.setPreference('volume',Number(e.target.value)/100);refreshFeedbackControls();return;}if(e.target.id==='exercise-search'&&pickerState){pickerState.query=e.target.value;updateExercisePicker();}if(['session-load','session-reps','session-rir'].includes(e.target.id))updateWorkoutPreview();});
document.addEventListener('change',e=>{if(['session-load','session-reps','session-rir'].includes(e.target.id))updateWorkoutPreview();});
$('#overlay').addEventListener('click',e=>{if(e.target.id==='overlay'&&!training)closeOverlay();});
document.addEventListener('keydown',e=>{
  if($('#overlay').hidden)return;
  if(e.key==='Escape'){e.preventDefault();closeOverlay();}
  if(e.key==='Tab'){
    const focusable=$$('button:not([disabled]), textarea, input, select, a[href], summary, [tabindex="0"]',$('#overlay'));
    if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&(document.activeElement===first||document.activeElement===$('#overlay').firstElementChild)){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  }
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&training?.pressed)releaseHold(true);});
window.addEventListener('blur',()=>{if(training?.pressed)releaseHold(true);});
render();
