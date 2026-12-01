(function (root) {
  'use strict';

  // Original, code-drawn pixel art. Logical pixels are drawn at 160 × 110 and
  // enlarged without smoothing to the public 320 × 220 canvas. No image assets,
  // game state, rewards, timers or external animation packages are required.
  const COLORS = {
    ink: '#182833', deep: '#233440', steel: '#536977', edge: '#8aa1a4',
    teal: '#388f88', tealDark: '#24635f', tealLight: '#64b6a2',
    skin: '#dfad83', skinLight: '#f5c89b', skinDark: '#ae745e',
    shorts: '#344651', shortsDark: '#23333d', shoe: '#e8e8d8',
    sole: '#a6b7b3', hair: '#3d2b2b', hairLight: '#68504a', gold: '#dfbb70'
  };
  const META = Object.freeze({
    bodyweight_squat: Object.freeze({ name: '徒手深蹲', equipment: '地垫' }),
    machine_chest_press: Object.freeze({ name: '坐姿器械推胸', equipment: '推胸机' }),
    wide_grip_lat_pulldown: Object.freeze({ name: '宽握颈前高位下拉', equipment: '高位下拉机' }),
    pushups: Object.freeze({ name: '俯卧撑', equipment: '地垫' }),
    dumbbell_bench_press: Object.freeze({ name: '哑铃卧推', equipment: '卧推凳与一对哑铃' }),
    seated_cable_row: Object.freeze({ name: '坐姿绳索划船', equipment: '划船器械' }),
    dumbbell_shoulder_press: Object.freeze({ name: '哑铃肩推', equipment: '一对哑铃' }),
    dumbbell_bicep_curl: Object.freeze({ name: '哑铃弯举', equipment: '一对哑铃' }),
    triceps_pushdown: Object.freeze({ name: '绳索下压', equipment: '绳索器械' }),
    dumbbell_lunges: Object.freeze({ name: '哑铃弓步', equipment: '一对哑铃' }),
    lying_leg_curl: Object.freeze({ name: '俯卧腿弯举', equipment: '腿弯举机与脚踝滚垫' }),
    crunches: Object.freeze({ name: '卷腹', equipment: '地垫' })
  });
  const MODES = ['idle', 'walk', 'rest', 'meal', 'success', 'preview', 'training'];
  const tracks = new Map();
  let enabled = true, raf = 0, observer = null, lastFrame = -Infinity;
  const doc = root.document;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const pair = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const shift = (point, x, y) => [point[0] + x, point[1] + y];
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const known = id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(META, id);
  const modeName = mode => MODES.includes(mode) ? mode : mode === 'eat' ? 'meal' : mode === 'celebrate' ? 'success' : 'idle';

  // Points: shoulder/hip/head; elbows, hands, knees and ankles are far/near pairs.
  // Full-cycle progress has equal start/end poses and reaches contraction at .5.
  function pose(exerciseId, progress) {
    const p = Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
    const t = p === 0 || p === 1 ? 0 : Math.pow(Math.sin(Math.PI * p), 2);
    const at = (a, b) => pair(a, b, t);
    const body = {
      shoulder: [79, 43], hip: [80, 69], head: [79, 29], headAngle: 0,
      elbows: [[67, 59], [93, 59]], hands: [[66, 76], [95, 76]],
      knees: [[73, 85], [86, 85]], ankles: [[72, 101], [88, 101]],
      toes: [[81, 102], [98, 102]], id: known(exerciseId) ? exerciseId : '', phase: t
    };
    switch (exerciseId) {
      case 'bodyweight_squat':
        body.shoulder = at([79, 43], [83, 61]); body.hip = at([80, 69], [73, 82]);
        body.head = at([79, 29], [84, 47]);
        body.elbows = [at([89, 53], [94, 64]), at([94, 54], [98, 66])];
        body.hands = [at([103, 49], [108, 60]), at([108, 51], [112, 62])];
        body.knees = [at([71, 85], [62, 84]), at([91, 85], [97, 85])];
        body.ankles = [[65, 101], [96, 101]]; body.toes = [[75, 102], [106, 102]];
        break;
      case 'machine_chest_press':
        body.shoulder = [73, 48]; body.hip = [73, 79]; body.head = [73, 34];
        body.elbows = [at([80, 61], [103, 48]), at([83, 65], [106, 52])];
        body.hands = [at([88, 48], [122, 46]), at([92, 52], [126, 50])];
        body.knees = [[88, 82], [95, 84]]; body.ankles = [[88, 101], [97, 102]];
        body.toes = [[99, 102], [108, 103]];
        break;
      case 'wide_grip_lat_pulldown':
        body.shoulder = at([78, 55], [78, 58]); body.hip = [78, 81]; body.head = at([78, 41], [78, 44]);
        body.elbows = [at([62, 33], [59, 66]), at([98, 33], [100, 66])];
        body.hands = [at([63, 18], [64, 51]), at([99, 18], [99, 51])];
        body.knees = [[91, 84], [99, 85]]; body.ankles = [[92, 101], [101, 102]];
        body.toes = [[102, 102], [111, 103]];
        break;
      case 'pushups':
        body.shoulder = at([105, 67], [101, 86]); body.hip = at([65, 77], [66, 88]);
        body.head = at([119, 65], [116, 85]); body.headAngle = 45;
        body.elbows = [at([106, 84], [99, 96]), at([114, 84], [106, 99])];
        body.hands = [[111, 102], [120, 103]];
        body.knees = [at([47, 87], [47, 94]), at([50, 89], [50, 96])];
        body.ankles = [[29, 100], [33, 102]]; body.toes = [[23, 102], [27, 104]];
        break;
      case 'dumbbell_bench_press':
        body.shoulder = [64, 70]; body.hip = [101, 74]; body.head = [49, 67]; body.headAngle = -90;
        body.elbows = [at([53, 55], [62, 47]), at([84, 58], [80, 48])];
        body.hands = [at([57, 42], [64, 28]), at([84, 44], [81, 29])];
        body.knees = [[112, 86], [119, 88]]; body.ankles = [[111, 101], [121, 102]];
        body.toes = [[122, 102], [132, 103]];
        break;
      case 'seated_cable_row':
        body.shoulder = at([77, 49], [67, 48]); body.hip = [72, 79]; body.head = at([78, 35], [67, 34]);
        body.elbows = [at([93, 54], [80, 65]), at([97, 58], [85, 68])];
        body.hands = [at([113, 60], [82, 54]), at([118, 64], [86, 58])];
        body.knees = [[93, 84], [100, 87]]; body.ankles = [[109, 96], [115, 99]];
        body.toes = [[115, 101], [122, 103]];
        break;
      case 'dumbbell_shoulder_press':
        body.elbows = [at([61, 51], [64, 30]), at([98, 51], [95, 30])];
        body.hands = [at([63, 33], [70, 12]), at([96, 33], [89, 12])];
        break;
      case 'dumbbell_bicep_curl':
        body.elbows = [[66, 60], [94, 60]];
        body.hands = [at([65, 80], [65, 42]), at([97, 80], [97, 42])];
        break;
      case 'triceps_pushdown':
        body.shoulder = [75, 43]; body.hip = [76, 69]; body.head = [77, 29];
        body.elbows = [[85, 57], [88, 60]];
        body.hands = [at([98, 50], [96, 78]), at([103, 53], [101, 81])];
        break;
      case 'dumbbell_lunges':
        body.shoulder = at([79, 42], [75, 54]); body.hip = at([79, 68], [75, 81]); body.head = at([79, 28], [75, 40]);
        body.knees = [at([63, 83], [53, 82]), at([99, 83], [100, 98])];
        body.ankles = [[51, 101], [116, 102]]; body.toes = [[63, 102], [123, 103]];
        body.elbows = [at([64, 60], [61, 73]), at([94, 60], [91, 73])];
        body.hands = [at([62, 81], [59, 94]), at([95, 81], [92, 94])];
        break;
      case 'lying_leg_curl':
        body.shoulder = [59, 74]; body.hip = [92, 73]; body.head = [44, 73]; body.headAngle = 90;
        body.elbows = [[50, 88], [57, 91]]; body.hands = [[36, 89], [41, 93]];
        body.knees = [[112, 73], [116, 77]];
        body.ankles = [at([135, 75], [114, 47]), at([139, 79], [119, 50])];
        body.toes = [at([144, 78], [124, 45]), at([148, 82], [129, 48])];
        break;
      case 'crunches':
        body.shoulder = at([65, 88], [73, 71]); body.hip = [95, 93]; body.head = at([51, 83], [66, 57]);
        body.headAngle = -35;
        body.elbows = [at([56, 70], [59, 61]), at([65, 73], [77, 62])];
        body.hands = [at([49, 76], [61, 54]), at([56, 79], [70, 57])];
        body.knees = [[108, 72], [116, 77]]; body.ankles = [[120, 100], [130, 102]];
        body.toes = [[131, 102], [141, 104]];
        break;
    }
    return body;
  }

  function ambientPose(mode, time) {
    const body = pose('', 0), beat = time / 1000, wave = Math.sin(beat * 3.5);
    if (mode === 'walk') {
      body.shoulder[1] += Math.abs(wave) * 1.5; body.hip[1] += Math.abs(wave) * 1.5;
      body.head[1] += Math.abs(wave) * 1.5;
      body.knees = [[77 - wave * 10, 86], [83 + wave * 10, 86]];
      body.ankles = [[80 - wave * 18, 101 - Math.max(0, wave) * 5], [80 + wave * 18, 101 - Math.max(0, -wave) * 5]];
      body.toes = body.ankles.map(point => shift(point, 10, 1));
      body.elbows = [[68 + wave * 9, 58], [91 - wave * 9, 58]];
      body.hands = [[67 + wave * 15, 76], [95 - wave * 15, 76]];
    } else if (mode === 'rest' || mode === 'meal') {
      body.shoulder = [77, 54]; body.hip = [74, 80]; body.head = [79, 40];
      body.knees = [[92, 83], [100, 87]]; body.ankles = [[91, 101], [101, 102]];
      body.toes = [[102, 102], [112, 103]];
      body.elbows = [[83, 70], [91, 70]]; body.hands = [[90, 83], [96, 83]];
      if (mode === 'meal') {
        const bite = (1 - Math.cos(beat * 2.3)) / 2;
        body.elbows[1] = pair([94, 66], [94, 53], bite);
        body.hands[1] = pair([113, 66], [88, 40], bite);
      } else {
        body.head[1] += Math.sin(beat * 1.5) * 0.8;
      }
    } else if (mode === 'success') {
      const bounce = Math.max(0, wave) * 2;
      body.elbows = [[59, 32 - bounce], [100, 32 - bounce]];
      body.hands = [[58, 13 - bounce], [103, 13 - bounce]];
      body.head[1] -= bounce;
    } else {
      body.elbows[1] = [98, 57]; body.hands[1] = [91, 68];
      const breath = Math.sin(beat * 1.8) * 0.7;
      body.shoulder[1] += breath; body.head[1] += breath;
    }
    return body;
  }

  function rect(ctx, x, y, width, height, color) {
    ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  }
  function poly(ctx, points, color) {
    ctx.fillStyle = color; ctx.beginPath();
    points.forEach((point, index) => ctx[index ? 'lineTo' : 'moveTo'](Math.round(point[0]), Math.round(point[1])));
    ctx.closePath(); ctx.fill();
  }
  // Square-ended layered segments retain pixel outlines at every joint angle.
  function segment(ctx, a, b, width, color) {
    if (width <= 1) {
      // Rasterize thin cables explicitly: rounding a narrow diagonal polygon
      // can collapse it to zero area and make a machine's cable disappear.
      let x = Math.round(a[0]), y = Math.round(a[1]);
      const endX = Math.round(b[0]), endY = Math.round(b[1]);
      const deltaX = Math.abs(endX - x), deltaY = -Math.abs(endY - y);
      const stepX = x < endX ? 1 : -1, stepY = y < endY ? 1 : -1;
      let error = deltaX + deltaY;
      while (true) {
        rect(ctx, x, y, 1, 1, color);
        if (x === endX && y === endY) break;
        const twice = error * 2;
        if (twice >= deltaY) { error += deltaY; x += stepX; }
        if (twice <= deltaX) { error += deltaX; y += stepY; }
      }
      return;
    }
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1;
    const x = -dy / length * width / 2, y = dx / length * width / 2;
    poly(ctx, [[a[0] + x, a[1] + y], [b[0] + x, b[1] + y], [b[0] - x, b[1] - y], [a[0] - x, a[1] - y]], color);
    const end = Math.max(2, Math.round(width * 0.62));
    rect(ctx, a[0] - end / 2, a[1] - end / 2, end, end, color);
    rect(ctx, b[0] - end / 2, b[1] - end / 2, end, end, color);
  }
  function metal(ctx, a, b, width = 4) {
    segment(ctx, a, b, width + 2, COLORS.ink);
    segment(ctx, a, b, width, COLORS.steel);
    segment(ctx, shift(a, -1, -1), shift(b, -1, -1), 1, COLORS.edge);
  }
  function bench(ctx, x, y, width, back = false) {
    metal(ctx, [x + 7, y + 2], [x + 4, 103], 4);
    metal(ctx, [x + width - 8, y + 2], [x + width - 4, 103], 4);
    rect(ctx, x - 2, y - 2, width + 4, 7, COLORS.ink);
    rect(ctx, x, y - 2, width, 4, '#52777a'); rect(ctx, x + 1, y - 2, width - 2, 1, '#83a5a0');
    if (back) {
      rect(ctx, x - 2, y - 39, 9, 38, COLORS.ink);
      rect(ctx, x - 1, y - 38, 7, 35, '#45686c'); rect(ctx, x, y - 36, 2, 31, '#739795');
    }
  }
  function stack(ctx, x, y, width = 14) {
    rect(ctx, x - 2, y - 3, width + 4, 37, COLORS.ink);
    for (let i = 0; i < 6; i++) {
      rect(ctx, x, y + i * 5, width, 4, i % 2 ? '#47535e' : '#5b6870');
      rect(ctx, x + 2, y + i * 5, width - 4, 1, '#849394');
    }
    rect(ctx, x + width - 2, y + 17, 5, 2, COLORS.gold);
  }
  function mat(ctx) {
    poly(ctx, [[24, 100], [135, 100], [148, 106], [30, 106]], '#244c50');
    rect(ctx, 31, 105, 114, 2, '#18383e'); rect(ctx, 33, 101, 99, 1, '#42817d');
  }
  function equipment(ctx, body, mode, front) {
    const id = body.id, hand = body.hands[1];
    if (!front) {
      if (['bodyweight_squat', 'pushups', 'crunches'].includes(id)) mat(ctx);
      if (id === 'machine_chest_press') {
        bench(ctx, 65, 79, 27, true); metal(ctx, [49, 102], [49, 26]);
        metal(ctx, [49, 26], [139, 26]); metal(ctx, [139, 26], [139, 103]); stack(ctx, 125, 68);
        metal(ctx, [139, 88], shift(hand, 6, 0), 4);
      } else if (id === 'wide_grip_lat_pulldown') {
        metal(ctx, [43, 103], [43, 7]); metal(ctx, [43, 7], [119, 7]);
        metal(ctx, [119, 7], [119, 103]); stack(ctx, 124, 69); bench(ctx, 65, 82, 31);
        rect(ctx, 77, 7, 8, 6, COLORS.ink); rect(ctx, 79, 8, 4, 3, COLORS.gold);
        segment(ctx, [81, 12], [81, body.hands[0][1] - 2], 1, '#c1c7b4');
        metal(ctx, shift(body.hands[0], -6, 1), shift(body.hands[1], 6, 1), 3);
      } else if (id === 'dumbbell_bench_press') {
        bench(ctx, 43, 80, 71);
      } else if (id === 'seated_cable_row') {
        bench(ctx, 61, 81, 31); metal(ctx, [139, 28], [139, 103]); stack(ctx, 129, 69);
        metal(ctx, [116, 101], [119, 85], 5); segment(ctx, [139, 62], hand, 1, '#b8c3b3');
      } else if (id === 'triceps_pushdown') {
        metal(ctx, [125, 103], [125, 10]); metal(ctx, [106, 10], [146, 10]);
        metal(ctx, [146, 10], [146, 103]); stack(ctx, 134, 69);
        rect(ctx, 108, 10, 6, 6, COLORS.gold); segment(ctx, [111, 15], [hand[0], hand[1] - 3], 1, '#b8c3b3');
      } else if (id === 'lying_leg_curl') {
        bench(ctx, 50, 82, 70); metal(ctx, [119, 100], body.ankles[1], 4);
        stack(ctx, 18, 69, 11); metal(ctx, [27, 103], [46, 103], 3);
      } else if (mode === 'rest' || mode === 'meal') {
        bench(ctx, 62, 82, 36);
        if (mode === 'meal') {
          metal(ctx, [116, 72], [114, 104], 3); metal(ctx, [139, 72], [141, 104], 3);
          rect(ctx, 105, 69, 43, 5, '#5f493c'); rect(ctx, 104, 67, 45, 3, '#a88959');
          rect(ctx, 116, 65, 21, 3, '#eee9d4'); rect(ctx, 119, 62, 14, 4, '#d8c5a0');
          rect(ctx, 120, 62, 5, 3, '#82a763'); rect(ctx, 126, 62, 5, 3, '#ce8d60');
          rect(ctx, 139, 58, 5, 9, '#75a6a8'); rect(ctx, 139, 58, 5, 2, '#e4dec9');
        } else {
          rect(ctx, 46, 91, 6, 12, '#438b91'); rect(ctx, 47, 89, 4, 3, '#d8d9ca');
          rect(ctx, 47, 94, 2, 6, '#87c0b5');
        }
      }
    } else {
      if (id.startsWith('dumbbell_')) body.hands.forEach(point => dumbbell(ctx, point));
      if (id === 'machine_chest_press') body.hands.forEach(point => {
        segment(ctx, shift(point, 0, -4), shift(point, 0, 4), 3, '#d0ccad');
      });
      if (id === 'seated_cable_row' || id === 'triceps_pushdown') {
        segment(ctx, body.hands[0], body.hands[1], 4, COLORS.ink);
        segment(ctx, body.hands[0], body.hands[1], 2, '#b0b9b3');
      }
      if (id === 'lying_leg_curl') {
        segment(ctx, shift(body.ankles[0], -3, 3), shift(body.ankles[1], 3, 3), 9, COLORS.ink);
        segment(ctx, shift(body.ankles[0], -3, 2), shift(body.ankles[1], 3, 2), 6, '#507b7f');
      }
      if (mode === 'meal') {
        segment(ctx, shift(hand, 0, 1), shift(hand, 6, -3), 1, '#e5d9ad');
        rect(ctx, hand[0] + 5, hand[1] - 5, 4, 3, '#dfa56b');
      }
    }
  }
  function dumbbell(ctx, point) {
    rect(ctx, point[0] - 8, point[1] - 3, 16, 6, COLORS.ink);
    rect(ctx, point[0] - 4, point[1] - 1, 8, 2, '#c0c5b8');
    [[-8, 4], [4, 4]].forEach(([x, width]) => {
      rect(ctx, point[0] + x, point[1] - 5, width, 10, COLORS.ink);
      rect(ctx, point[0] + x, point[1] - 4, width - 1, 8, '#5d6f79');
      rect(ctx, point[0] + x, point[1] - 4, width - 1, 2, '#9ca9a8');
    });
  }
  function leg(ctx, hip, knee, ankle, toe, back) {
    const skin = back ? COLORS.skinDark : COLORS.skin;
    segment(ctx, hip, knee, 11, COLORS.ink); segment(ctx, hip, knee, 8, skin);
    segment(ctx, hip, pair(hip, knee, 0.55), 12, COLORS.shortsDark);
    segment(ctx, shift(hip, 0, -1), pair(hip, knee, 0.5), 9, back ? '#2b3e47' : COLORS.shorts);
    segment(ctx, knee, ankle, 8, COLORS.ink); segment(ctx, knee, ankle, 5, skin);
    if (!back) segment(ctx, shift(knee, -1, -1), shift(pair(knee, ankle, 0.75), -1, -1), 2, COLORS.skinLight);
    segment(ctx, shift(ankle, 0, -2), toe, 8, COLORS.ink);
    segment(ctx, shift(ankle, 0, -2), shift(toe, 0, -1), 5, back ? COLORS.sole : COLORS.shoe);
    segment(ctx, shift(ankle, 0, 2), shift(toe, 1, 2), 2, '#79918f');
    rect(ctx, ankle[0], ankle[1] - 4, 3, 2, '#bed1cb');
  }
  function arm(ctx, shoulder, elbow, hand, back) {
    segment(ctx, shoulder, elbow, 9, COLORS.ink);
    segment(ctx, shoulder, elbow, 6, back ? COLORS.skinDark : COLORS.skin);
    segment(ctx, shoulder, pair(shoulder, elbow, 0.43), 10, back ? COLORS.tealDark : COLORS.teal);
    segment(ctx, elbow, hand, 7, COLORS.ink);
    segment(ctx, elbow, hand, 5, back ? COLORS.skinDark : COLORS.skin);
    if (!back) segment(ctx, shift(elbow, -1, -1), shift(pair(elbow, hand, 0.75), -1, -1), 2, COLORS.skinLight);
    rect(ctx, hand[0] - 3, hand[1] - 3, 6, 6, COLORS.ink);
    rect(ctx, hand[0] - 2, hand[1] - 2, 4, 4, back ? COLORS.skinDark : COLORS.skinLight);
  }
  function head(ctx, center, angle) {
    ctx.save(); ctx.translate(Math.round(center[0]), Math.round(center[1])); ctx.rotate(angle * Math.PI / 180);
    // A gently larger head and stepped brown locks echo the original portrait.
    // Local bounds stay within x −11…11 / y −14…10 in every existing pose.
    poly(ctx, [[-9,-8],[-7,-11],[4,-11],[8,-8],[9,-3],[11,-2],[11,3],[8,4],[7,8],[3,10],[-3,10],[-7,7],[-10,4],[-11,-3]], COLORS.ink);
    rect(ctx, -8, -8, 16, 14, COLORS.skin);
    rect(ctx, -5, -7, 12, 13, COLORS.skinLight);
    rect(ctx, 7, -2, 3, 5, COLORS.skin);
    poly(ctx, [[-7,4],[8,4],[6,8],[2,9],[-3,8]], COLORS.skin);
    rect(ctx, -3, 8, 7, 1, COLORS.skinDark);
    poly(ctx, [[-11,1],[-11,-5],[-9,-5],[-9,-9],[-7,-9],[-7,-12],[-3,-12],[-3,-14],[1,-14],[1,-12],[5,-12],[5,-14],[7,-12],[7,-9],[9,-9],[10,-6],[9,-4],[7,-4],[7,-7],[5,-5],[3,-4],[2,-7],[0,-4],[-3,-2],[-5,-1],[-6,4],[-8,4],[-8,1]], COLORS.hair);
    rect(ctx, -7, -10, 6, 2, COLORS.hairLight);
    rect(ctx, -8, -8, 3, 3, COLORS.hairLight);
    rect(ctx, -2, -12, 4, 2, COLORS.hairLight);
    rect(ctx, 2, -10, 3, 2, '#553d38');
    rect(ctx, 5, -8, 2, 2, COLORS.hairLight);
    rect(ctx, -8, 0, 4, 5, COLORS.skin);
    rect(ctx, -7, 1, 2, 3, COLORS.skinDark);
    rect(ctx, -6, 1, 1, 2, COLORS.skinLight);
    rect(ctx, 0, -3, 3, 1, COLORS.hair);
    rect(ctx, 6, -4, 3, 1, COLORS.hair);
    rect(ctx, 1, -1, 2, 3, COLORS.ink);
    rect(ctx, 6, -1, 2, 3, COLORS.ink);
    rect(ctx, 4, 5, 4, 1, '#94634e');
    rect(ctx, 5, 6, 2, 1, '#b78060');
    ctx.restore();
  }
  function character(ctx, body, mode) {
    const farHip = shift(body.hip, -3, -1), nearHip = shift(body.hip, 3, 1);
    const farShoulder = shift(body.shoulder, -5, 0), nearShoulder = shift(body.shoulder, 6, 2);
    leg(ctx, farHip, body.knees[0], body.ankles[0], body.toes[0], true);
    arm(ctx, farShoulder, body.elbows[0], body.hands[0], true);
    leg(ctx, nearHip, body.knees[1], body.ankles[1], body.toes[1], false);
    segment(ctx, body.hip, body.shoulder, 21, COLORS.ink);
    segment(ctx, shift(body.hip, 0, -1), shift(body.shoulder, 0, 1), 18, COLORS.tealDark);
    segment(ctx, shift(body.hip, 1, -2), shift(body.shoulder, 1, 1), 14, COLORS.teal);
    segment(ctx, shift(pair(body.hip, body.shoulder, 0.15), -4, -1), shift(body.shoulder, -4, 1), 3, COLORS.tealLight);
    segment(ctx, farHip, nearHip, 7, COLORS.shortsDark);
    const neck = pair(body.shoulder, body.head, 0.4);
    segment(ctx, pair(body.shoulder, body.head, 0.2), neck, 8, COLORS.skinDark);
    segment(ctx, pair(body.shoulder, body.head, 0.2), neck, 5, COLORS.skin);
    head(ctx, body.head, body.headAngle);
    arm(ctx, nearShoulder, body.elbows[1], body.hands[1], false);
    // Tiny shirt seam/logo and wristband preserve identity between poses.
    const chest = pair(body.shoulder, body.hip, 0.25);
    rect(ctx, chest[0] + 3, chest[1], 3, 2, '#b5d5b0');
    if (mode === 'rest') segment(ctx, shift(body.shoulder, -5, -2), shift(body.shoulder, -9, 13), 4, '#ccd0b6');
  }
  function sparkle(ctx, x, y, color) {
    rect(ctx, x - 1, y - 4, 2, 8, color); rect(ctx, x - 4, y - 1, 8, 2, color);
  }
  function draw(track, time) {
    const { canvas, context: output, buffer } = track;
    if (!canvas.isConnected) return;
    const ctx = track.pixels;
    ctx.clearRect(0, 0, 160, 110);
    const id = canvas.dataset.exerciseId || '', mode = modeName(canvas.dataset.actorMode);
    const movingTime = enabled ? time : 0;
    const exerciseProgress = !enabled ? 0 : track.progress === null ? (mode === 'preview' ? (time % 2600) / 2600 : 0) : track.progress;
    const body = known(id) ? pose(id, exerciseProgress) : ambientPose(mode, movingTime);
    if (known(id) && track.progress === null && enabled && mode !== 'preview') {
      const breath = Math.sin(time / 1000 * 1.8) * 0.4;
      body.head[1] += breath; body.shoulder[1] += breath;
    }
    // Transparent scenery lets the same actor sit in the gym, home or meal card.
    rect(ctx, 39, 103, 88, 3, '#15252b22'); rect(ctx, 48, 102, 68, 4, '#15252b30');
    equipment(ctx, body, mode, false); character(ctx, body, mode); equipment(ctx, body, mode, true);
    if (mode === 'success') {
      const offset = enabled ? Math.round(Math.sin(time / 400) * 2) : 0;
      sparkle(ctx, 43, 35 + offset, COLORS.gold); sparkle(ctx, 116, 23 - offset, '#a3d4b5');
      rect(ctx, 109, 52 + offset, 2, 2, COLORS.gold);
    }
    if (track.pulseUntil > time) {
      const color = track.pulseKind === 'warning' ? '#dfa275' : '#d9e7a1';
      sparkle(ctx, 52, 28, color); sparkle(ctx, 111, 39, color);
    }
    output.clearRect(0, 0, 320, 220); output.imageSmoothingEnabled = false;
    output.drawImage(buffer, 0, 0, 320, 220);
    track.lastPaint = time;
  }

  function visible(track) {
    if (!track.canvas.isConnected || track.canvas.hidden || track.canvas.closest?.('[inert]') || track.visible === false || doc?.hidden) return false;
    const bounds = track.canvas.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.right > 0 &&
      bounds.top < (root.innerHeight || Infinity) && bounds.left < (root.innerWidth || Infinity);
  }
  function stop() {
    if (raf) root.cancelAnimationFrame(raf);
    raf = 0;
  }
  function cleanup() {
    tracks.forEach((track, canvas) => {
      if (!canvas.isConnected) { if (observer) observer.unobserve(canvas); tracks.delete(canvas); }
    });
  }
  function shouldRun() {
    return enabled && !doc?.hidden && Array.from(tracks.values()).some(visible);
  }
  function ensureFrame() {
    if (!shouldRun()) { stop(); return; }
    if (!raf && typeof root.requestAnimationFrame === 'function') raf = root.requestAnimationFrame(frame);
  }
  function frame(time) {
    raf = 0; cleanup();
    if (!shouldRun()) return;
    if (time - lastFrame >= 50) {
      tracks.forEach(track => { if (visible(track) && time - track.lastPaint >= 50) draw(track, time); });
      lastFrame = time;
    }
    ensureFrame();
  }
  function now() { return root.performance?.now ? root.performance.now() : Date.now(); }
  function register(canvas) {
    if (tracks.has(canvas)) return tracks.get(canvas);
    if (!canvas.isConnected || typeof canvas.getContext !== 'function') return null;
    const context = canvas.getContext('2d');
    if (!context) return null;
    canvas.width = 320; canvas.height = 220;
    const buffer = canvas.ownerDocument.createElement('canvas'); buffer.width = 160; buffer.height = 110;
    const pixels = buffer.getContext('2d');
    if (!pixels) return null;
    const track = { canvas, context, buffer, pixels, progress: null, visible: true, lastPaint: -Infinity, pulseUntil: 0, pulseKind: '' };
    tracks.set(canvas, track);
    if (typeof root.IntersectionObserver === 'function') {
      if (!observer) observer = new root.IntersectionObserver(entries => {
        entries.forEach(entry => {
          const active = tracks.get(entry.target);
          if (active) { active.visible = entry.isIntersecting; if (visible(active)) draw(active, now()); }
        });
        ensureFrame();
      }, { threshold: 0 });
      observer.observe(canvas);
    }
    if (visible(track)) draw(track, now());
    return track;
  }
  function markup(options = {}) {
    const id = known(options.exerciseId) ? options.exerciseId : '';
    const mode = modeName(options.mode);
    const fallback = id ? META[id].name + '像素动作示意' : ({ idle: '像素角色正在准备训练', walk: '像素角色正在轻松走动', rest: '像素角色坐下恢复', meal: '像素角色正在吃饭', success: '像素角色举手庆祝' })[mode] || '像素角色正在准备训练';
    return '<canvas class="pixel-actor" width="320" height="220" role="img" aria-label="' + esc(options.label || fallback) +
      '" data-exercise-id="' + esc(id) + '" data-actor-mode="' + mode +
      '" style="image-rendering:pixelated">' + esc(options.label || fallback) + '</canvas>';
  }
  function sync(surface = doc) {
    cleanup();
    if (surface?.matches?.('canvas.pixel-actor')) register(surface);
    surface?.querySelectorAll?.('canvas.pixel-actor').forEach(register);
    // Static canvases are still refreshed after mode/dataset changes.
    tracks.forEach(track => { if (visible(track)) draw(track, now()); });
    ensureFrame();
  }
  function setProgress(canvas, value) {
    const track = tracks.get(canvas) || (canvas ? register(canvas) : null);
    if (!track) return;
    const previous = track.progress;
    track.progress = typeof value === 'number' && Number.isFinite(value) ? clamp(value, 0, 1) : null;
    const time = now();
    if (visible(track) && (time - track.lastPaint >= 50 || (previous !== track.progress && (value === null || value === 0 || value === 1)))) draw(track, time);
    ensureFrame();
  }
  function pulse(canvas, kind = 'success') {
    const track = tracks.get(canvas) || (canvas ? register(canvas) : null);
    if (!track) return;
    track.pulseKind = kind; track.pulseUntil = enabled ? now() + 420 : 0;
    if (visible(track)) draw(track, now()); ensureFrame();
  }
  function setEnabled(value) {
    enabled = !!value;
    if (!enabled) { stop(); tracks.forEach(track => { track.pulseUntil = 0; }); }
    cleanup(); tracks.forEach(track => { if (visible(track)) draw(track, now()); }); ensureFrame();
  }
  function stats() {
    cleanup();
    if (!shouldRun()) stop();
    return { activeCanvases: tracks.size, visibleCanvases: Array.from(tracks.values()).filter(visible).length, rafActive: !!raf, enabled };
  }
  if (doc?.addEventListener) doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) stop(); else { tracks.forEach(track => { if (visible(track)) draw(track, now()); }); ensureFrame(); }
  });
  root.FitnessActor = Object.freeze({ markup, sync, setProgress, pulse, setEnabled, stats, poseMeta: META, pose });
})(typeof window !== 'undefined' ? window : globalThis);
