(function (root) {
  'use strict';

  // Atmosphere only: no clock, random values, network, progress or game effects.
  const WEATHERS = ['sunny', 'rain', 'breeze'];
  const WEATHER_LABELS = { sunny: '晴光', rain: '细雨', breeze: '微风' };
  const ICONS = {
    sunny: '<path d="M8 6h6v8H6V8h2V6Zm0-5h4v3H8V1ZM8 16h4v3H8v-3ZM1 8h3v4H1V8Zm15 0h3v4h-3V8ZM3 3h3v3H3V3Zm11 11h3v3h-3v-3ZM14 3h3v3h-3V3ZM3 14h3v3H3v-3Z"/>',
    rain: '<path d="M5 3h8v2h3v2h2v4H2V7h3V3Zm0 10h2v4H5v-4Zm5 2h2v4h-2v-4Zm5-2h2v4h-2v-4Z"/>',
    breeze: '<path d="M2 5h11V3h4v2h2v4H7V7h10V5h-2v2H2V5Zm0 6h10v2H2v-2Zm4 4h10v-2h2v4h-2v2h-4v-2H6v-2Z"/>'
  };

  function escape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function weatherForDay(day) {
    const value = Number.isFinite(day) && day >= 1 ? Math.floor(day) : 1;
    return WEATHERS[(value - 1) % WEATHERS.length];
  }

  function weatherName(weather) {
    return WEATHERS.includes(weather) ? weather : 'sunny';
  }

  function placeKind(kind) {
    if (kind === 'garden' || kind === 'recovery') return 'garden';
    if (kind === 'kitchen' || kind === 'meal') return 'kitchen';
    return 'gym';
  }

  function particle(className, index, x, y, delay, duration) {
    return '<i class="' + className + '" style="--particle-x:' + x + '%;--particle-y:' + y +
      '%;--particle-delay:-' + delay + 's;--particle-duration:' + duration + 's;--particle-index:' + index + '"></i>';
  }

  function ambient(options = {}) {
    const weather = weatherName(options.weather);
    const place = placeKind(options.kind);
    const success = options.kind === 'success';
    let weatherLayer = '';
    if (weather === 'sunny') {
      weatherLayer = '<i class="ambient-ray ambient-ray-one"></i><i class="ambient-ray ambient-ray-two"></i>';
      for (let i = 0; i < 5; i++) weatherLayer += particle('ambient-mote', i, 16 + i * 16, 24 + (i * 13) % 49, i * 1.7, 10 + i);
    } else if (weather === 'rain') {
      for (let i = 0; i < 9; i++) weatherLayer += particle('ambient-rain', i, 8 + i * 11, (i * 19 + 7) % 76, i * 0.57, 2.2 + (i % 3) * 0.4);
    } else {
      for (let i = 0; i < 4; i++) weatherLayer += particle('ambient-leaf', i, 12 + i * 24, 21 + (i * 17) % 46, i * 2.3, 11 + i * 1.4);
      for (let i = 0; i < 3; i++) weatherLayer += particle('ambient-mote', i, 26 + i * 24, 30 + i * 16, i * 2.1, 12 + i);
    }
    let accents = '<i class="ambient-lamp ambient-lamp-one"></i><i class="ambient-lamp ambient-lamp-two"></i>';
    if (place === 'kitchen') {
      for (let i = 0; i < 3; i++) accents += particle('ambient-steam', i, 48 + i * 3, 29, i * 1.1, 4.8);
    }
    if (success) {
      for (let i = 0; i < 5; i++) accents += particle('ambient-spark', i, 33 + i * 9, 32 + (i % 3) * 12, i * 0.8, 6.5);
    }
    return '<div class="scene-ambient ambient-weather-' + weather + (success ? ' ambient-success' : '') +
      '" data-ambient-kind="' + place + '" aria-hidden="true"><div class="ambient-weather-layer">' +
      weatherLayer + '</div>' + accents + '</div>';
  }

  function backdrop(assets, key) {
    const source = assets && typeof assets[key] === 'string' ? assets[key].trim() : '';
    // Missing assets leave the CSS fallback landscape; never request "undefined".
    return source ? '<img class="scene-backdrop" src="' + escape(source) + '" alt="" draggable="false" decoding="async">' : '';
  }

  function actor(mode, label) {
    const api = root.FitnessActor;
    return api && typeof api.markup === 'function' ? api.markup({ mode, label }) : '';
  }

  function home(options = {}) {
    const train = options.train !== false;
    const done = Boolean(options.done);
    const place = train ? 'gym' : 'garden';
    const weather = options.weather ? weatherName(options.weather) : weatherForDay(options.day);
    const time = done ? 'evening' : 'day';
    const placeLabel = train ? (options.gym ? '楼下健身房' : '社区健身房') : '恢复庭院';
    const sceneLabel = placeLabel + '，' + WEATHER_LABELS[weather] + (done ? '，柔和傍晚' : '');
    const context = done ? '今日已完成 · 让节奏慢下来' : train ? '训练日 · 从一组开始' : '恢复日 · 留一点空闲';
    return '<section class="scene living-scene" data-scene-kind="' + place + '" data-weather="' + weather +
      '" data-scene-time="' + time + '" aria-label="' + escape(sceneLabel) + '">' +
      backdrop(options.assets, train ? 'gym' : 'recovery') + '<div class="scene-tone" aria-hidden="true"></div>' +
      '<div class="scene-floor" aria-hidden="true"></div>' + ambient({ weather, kind: place }) +
      '<div class="scene-actor' + (train ? '' : ' scene-actor-walking') + '">' +
      actor(train ? 'idle' : 'walk', train ? '在健身房稍作准备的像素角色' : '在庭院轻松散步的像素角色') + '</div>' +
      '<div class="scene-top"><div class="chapter-label"><small>CHAPTER ' + String(Math.max(1,Math.floor(Number(options.chapter)||1))).padStart(2,'0') + '</small>把开始，变成日常</div>' +
      '<button class="scene-label" data-action="' + (train ? 'gym' : 'scene-gallery') + '">' + escape(placeLabel) + '</button></div>' +
      '<p class="scene-context">' + context + '</p>' +
      '<button class="scene-pin" data-action="event" aria-label="查看教练提醒"><span aria-hidden="true">!</span></button>' +
      '<div class="weather scene-weather"><svg class="scene-weather-icon" viewBox="0 0 20 20" aria-hidden="true">' + ICONS[weather] +
      '</svg><span>' + WEATHER_LABELS[weather] + '</span><em>' + (done ? '傍晚 · ' : '') + '场景氛围</em></div></section>';
  }

  function mini(kind = 'gym', options = {}) {
    const allowed = ['gym', 'meal', 'recovery', 'success'];
    const variant = allowed.includes(kind) ? kind : 'gym';
    const place = placeKind(variant);
    const key = { gym: 'gym', kitchen: 'kitchen', garden: 'recovery' }[place];
    const mode = { gym: 'idle', meal: 'meal', recovery: 'rest', success: 'success' }[variant];
    const weather = options.weather ? weatherName(options.weather) : weatherForDay(options.day);
    const label = options.label || { gym: '暖灯下的健身房', meal: '厨房里，一餐慢慢准备好', recovery: '庭院里，给今天留一点空闲', success: '完成今天的练习，轻轻庆祝' }[variant];
    return '<figure class="mini-scene scene-mini-' + variant + '" data-scene-kind="' + place +
      '" data-weather="' + weather + '" data-scene-time="' + (variant === 'success' ? 'evening' : 'day') +
      '" aria-label="' + escape(label) + '">' + backdrop(options.assets, key) +
      '<div class="scene-tone" aria-hidden="true"></div><div class="scene-floor" aria-hidden="true"></div>' +
      ambient({ weather, kind: variant }) + '<div class="scene-actor' + (mode === 'walk' ? ' scene-actor-walking' : '') + '">' +
      actor(mode, label) + '</div><figcaption class="scene-description">' + escape(label) + '</figcaption></figure>';
  }

  root.FitnessScenes = Object.freeze({ home, mini, ambient, weatherForDay });
})(typeof window !== 'undefined' ? window : globalThis);
