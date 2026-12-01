(function (root) {
  'use strict';
  // Original, authored 16-bar scores rendered locally with Web Audio. No remote
  // recordings, copyrighted game melodies, random note generation, or game state.
  const STORAGE = 'fitness-brain-music-v1';
  const FADE = .55, LOOKAHEAD = .16, TICK_MS = 45, MAX_VOICES = 64;
  const definitions = {
    gym:      ['灯亮，开练', '健身房 · 温暖的像素小镇', 92, 48, 'major', .11, 1, 0],
    training: ['稳稳一组', '训练 · 轻快节拍', 108, 48, 'major', .14, 2, 1],
    recovery: ['风替你数拍', '恢复庭院 · 舒缓留白', 66, 50, 'major', .08, 0, 2],
    food:     ['厨房有好事', '饮食与补剂 · 轻巧拨弦', 96, 53, 'major', .12, 1, 3],
    plan:     ['把明天排好', '周计划 · 安静的思考', 78, 48, 'major', .09, 0, 1],
    growth:   ['一点点变强', '成长记录 · 明亮回望', 84, 55, 'major', .10, 0, 0],
    event:    ['先想一拍', '随机事件 · 轻微悬念', 82, 50, 'minor', .09, 1, 2],
    pr:       ['下一次，突破', 'PR 挑战 · 紧张推进', 120, 45, 'minor', .13, 2, 3],
    success:  ['今天也做到了', '训练完成 · 温柔庆祝', 104, 48, 'major', .13, 1, 3],
    ending:   ['日常的远方', '阶段结算 · 舒展收束', 72, 53, 'major', .10, 0, 0]
  };
  const scenes = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([id, row]) => [id,
    Object.freeze({ id, title: row[0], description: row[1], bpm: row[2], bars: 16 })])));
  const scales = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
  // Four four-bar phrases, with a contrasting bridge and a resolving last bar.
  const harmony = [0, 5, 3, 4, 0, 2, 3, 4, 5, 3, 0, 4, 3, 4, 0, 0];
  const motifs = [
    [[2, null, 4, 2, 1, null, 0, null], [0, 2, null, 4, 5, 4, 2, null], [4, null, 5, 4, 2, null, 1, 0], [2, 1, 0, null, 2, null, 0, null]],
    [[0, null, 2, 4, null, 2, 1, null], [2, null, 4, null, 6, 4, 2, null], [4, 2, null, 1, 0, null, 2, 4], [1, null, 2, 1, 0, null, null, null]],
    [[4, null, null, 2, null, null, 0, null], [2, null, 4, null, null, 2, null, null], [5, null, 4, null, 2, null, null, 1], [2, null, null, 1, 0, null, null, null]],
    [[0, 2, null, 4, 2, null, 4, null], [4, null, 2, 0, 2, null, 1, null], [2, 4, 5, null, 4, 2, null, 1], [2, null, 1, null, 0, null, 0, null]]
  ];
  let prefs = { enabled: true, volume: .28 };
  try {
    const saved = JSON.parse(root.localStorage?.getItem(STORAGE) || 'null');
    if (typeof saved?.enabled === 'boolean') prefs.enabled = saved.enabled;
    if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume)) prefs.volume = Math.max(0, Math.min(1, saved.volume));
  } catch { /* Storage is optional, including local-file browsing. */ }
  let context = null, master = null, limiter = null, filter = null;
  let scene = 'gym', activated = false, paused = false, ducked = false;
  let current = null, fading = null, timer = null, generation = 0;
  const allVoices = new Set();
  const visible = () => !root.document?.hidden;
  const constructor = () => root.AudioContext || root.webkitAudioContext;
  const canPlay = () => activated && !paused && visible() && prefs.enabled && prefs.volume > 0 && context?.state === 'running';
  const preferences = () => Object.freeze({ ...prefs });
  const capabilities = () => Object.freeze({ audio: typeof constructor() === 'function' });

  function disconnect(node) { try { node?.disconnect(); } catch { /* Already released. */ } }
  function discardVoice(voice) {
    allVoices.delete(voice); voice.session.voices.delete(voice);
    voice.oscillator.onended = null;
    try { voice.oscillator.stop(); } catch { /* Already ended. */ }
    disconnect(voice.oscillator); disconnect(voice.gain);
  }
  function releaseSession(session) {
    if (!session) return;
    if (session.cleanup !== null) root.clearTimeout(session.cleanup);
    session.cleanup = null;
    [...session.voices].forEach(discardVoice); disconnect(session.bus);
    if (fading === session) fading = null;
  }
  function stopPlayback() {
    if (timer !== null) root.clearTimeout(timer);
    timer = null;
    releaseSession(current); releaseSession(fading); current = null; fading = null;
    [...allVoices].forEach(discardVoice);
  }
  function pause() {
    generation++; paused = true; ducked = false; stopPlayback(); updateVolume(0);
  }
  function ramp(parameter, target, seconds) {
    const now = context.currentTime;
    if (typeof parameter.cancelAndHoldAtTime === 'function') parameter.cancelAndHoldAtTime(now);
    else { const value = parameter.value; parameter.cancelScheduledValues(now); parameter.setValueAtTime(value, now); }
    parameter.linearRampToValueAtTime(target, now + seconds);
  }
  function updateVolume(seconds = .09) {
    if (!master || !context) return;
    try { ramp(master.gain, prefs.enabled && !paused ? prefs.volume * .6 * (ducked ? .23 : 1) : 0, seconds); }
    catch { stopPlayback(); }
  }
  function makeContext() {
    if (context && context.state !== 'closed' && master) return true;
    try {
      disconnect(master); disconnect(filter); disconnect(limiter);
      const audio = new (constructor())(); context = audio;
      master = audio.createGain(); master.gain.setValueAtTime(0, audio.currentTime);
      filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 4400; filter.Q.value = .5;
      limiter = audio.createDynamicsCompressor(); limiter.threshold.value = -14; limiter.knee.value = 12;
      limiter.ratio.value = 8; limiter.attack.value = .004; limiter.release.value = .2;
      master.connect(filter); filter.connect(limiter); limiter.connect(audio.destination);
      audio.addEventListener?.('statechange', () => {
        if (audio !== context) return;
        // Returning from an OS interruption needs another gesture. Pending tails
        // are discarded instead of being played in a burst after the interruption.
        if (audio.state !== 'running') { paused = true; generation++; stopPlayback(); }
      });
      return true;
    } catch { stopPlayback(); disconnect(master); disconnect(filter); disconnect(limiter); master = null; return false; }
  }
  function unlock() {
    if (!visible() || !prefs.enabled || prefs.volume === 0 || !capabilities().audio) return false;
    if (!makeContext()) return false;
    activated = true; paused = false; updateVolume();
    const request = ++generation, audio = context;
    if (audio.state === 'running') { startPlayback(); return true; }
    try {
      // Do not latch a pending resume: a later trusted touch may succeed even if
      // an earlier autoplay-blocked promise never settles.
      Promise.resolve(audio.resume()).then(() => {
        if (request === generation && audio === context && canPlay()) startPlayback();
      }).catch(() => {});
    } catch { /* A later trusted gesture may retry. */ }
    return false;
  }
  function frequency(note) { return 440 * Math.pow(2, (note - 69) / 12); }
  function scaleNote(key, mode, degree) {
    const octave = Math.floor(degree / 7), index = ((degree % 7) + 7) % 7;
    return key + octave * 12 + scales[mode][index];
  }
  function note(session, midi, when, duration, level, type = 'triangle', attack = .018, endFrequency = null) {
    if (!canPlay() || allVoices.size >= MAX_VOICES) return;
    let oscillator, gain, voice;
    try {
      oscillator = context.createOscillator(); gain = context.createGain();
      oscillator.type = type; oscillator.frequency.setValueAtTime(frequency(midi), when);
      if (endFrequency !== null) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, when + duration);
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(level, when + Math.min(attack, duration * .2));
      gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
      oscillator.connect(gain); gain.connect(session.bus);
      voice = { oscillator, gain, session }; allVoices.add(voice); session.voices.add(voice);
      oscillator.onended = () => { allVoices.delete(voice); session.voices.delete(voice); disconnect(oscillator); disconnect(gain); };
      oscillator.start(when); oscillator.stop(when + duration + .025);
    } catch {
      if (voice) discardVoice(voice);
      else { try { oscillator?.stop(); } catch { /* Partial node initialization. */ } disconnect(oscillator); disconnect(gain); }
    }
  }
  function scheduleStep(session, step, when) {
    const row = definitions[session.scene], bpm = row[2], key = row[3], mode = row[4];
    const level = row[5], rhythm = row[6], motif = row[7], beat = 60 / bpm;
    const bar = Math.floor(step / 8), eighth = step % 8, chord = harmony[bar];
    const phrase = Math.floor(bar / 4), pattern = motifs[motif][bar % 4];
    // A restrained upper answer in bars 5–8; bridge melody returns down in 9–12.
    const answer = phrase === 1 && bar % 2 === 1 ? 7 : 0;
    if (eighth === 0) {
      [0, 2, 4].forEach(interval => note(session, scaleNote(key, mode, chord + interval), when, beat * 3.7, .034, 'sine', .13));
      note(session, scaleNote(key - 12, mode, chord), when, beat * 1.6, .14, 'sine', .015);
    }
    if (eighth === 4) note(session, scaleNote(key - 12, mode, chord + (bar % 2 ? 4 : 0)), when, beat * 1.5, .11, 'sine');
    const degree = pattern[eighth];
    if (degree !== null) {
      const lastBar = bar === 15;
      const lead = lastBar && eighth >= 4 ? 0 : chord + degree + answer;
      note(session, scaleNote(key + 12, mode, lead), when, beat * (eighth === 6 && pattern[7] === null ? 1.6 : .85), level, session.scene === 'recovery' || session.scene === 'ending' ? 'sine' : 'triangle');
    }
    if (phrase > 0 && eighth % 2 === 1 && rhythm > 0) {
      note(session, scaleNote(key + 12, mode, chord + [0, 2, 4, 2][Math.floor(eighth / 2)]), when, beat * .36, .025, 'sine');
    }
    if (rhythm > 0 && (eighth === 0 || eighth === 4)) note(session, 38, when, .11, rhythm === 2 ? .17 : .09, 'sine', .004, 38);
    if (rhythm > 0 && (eighth === 2 || eighth === 6)) note(session, 64, when, .055, .045, 'triangle', .003, 115);
    if (rhythm === 2 && eighth % 2 === 1) note(session, 104, when, .025, .012, 'triangle', .002, 1000);
  }
  function schedule() {
    timer = null;
    if (!canPlay() || !current) { stopPlayback(); return; }
    const session = current, now = context.currentTime, eighth = 30 / definitions[session.scene][2];
    // Slow/background tabs never catch up by emitting many overdue notes.
    if (session.nextTime < now - .15) session.nextTime = now + .025;
    let scheduled = 0;
    while (session.nextTime < now + LOOKAHEAD && scheduled++ < 4) {
      scheduleStep(session, session.step, session.nextTime);
      session.step = (session.step + 1) % 128; session.nextTime += eighth;
    }
    timer = root.setTimeout(schedule, TICK_MS);
  }
  function startPlayback() {
    if (!canPlay() || !master) return false;
    if (current?.scene === scene) { if (timer === null) schedule(); return true; }
    if (timer !== null) root.clearTimeout(timer); timer = null;
    // Keep at most one outgoing track; rapidly changing tabs cannot accumulate
    // music buses, oscillators or competing schedulers.
    releaseSession(fading);
    if (current) {
      fading = current; const outgoing = fading;
      try { ramp(outgoing.bus.gain, 0, FADE); } catch { /* The cleanup below still runs. */ }
      outgoing.cleanup = root.setTimeout(() => releaseSession(outgoing), (FADE + .04) * 1000);
    }
    try {
      const bus = context.createGain(); bus.gain.setValueAtTime(0, context.currentTime);
      bus.gain.linearRampToValueAtTime(1, context.currentTime + FADE); bus.connect(master);
      current = { scene, bus, voices: new Set(), cleanup: null, step: 0, nextTime: context.currentTime + .025 };
      updateVolume(); schedule(); return true;
    } catch { stopPlayback(); return false; }
  }
  function setScene(value) {
    if (!Object.prototype.hasOwnProperty.call(scenes, value)) return scene;
    if (scene === value) return scene;
    scene = value; if (canPlay()) startPlayback(); return scene;
  }
  function setPreference(name, value) {
    if (name === 'enabled' && typeof value === 'boolean') prefs.enabled = value;
    else if (name === 'volume' && typeof value === 'number' && Number.isFinite(value)) prefs.volume = Math.max(0, Math.min(1, value));
    else return preferences();
    if (!prefs.enabled || prefs.volume === 0) { generation++; stopPlayback(); }
    updateVolume();
    if (canPlay()) startPlayback();
    try { root.localStorage?.setItem(STORAGE, JSON.stringify(prefs)); } catch { /* In-memory settings remain usable. */ }
    return preferences();
  }
  function setDucked(value) { ducked = !!value; updateVolume(value ? .055 : .22); }
  function status() {
    return Object.freeze({ scene, title: scenes[scene].title, playing: !!current && canPlay(), unlocked: activated,
      activeVoices: allVoices.size, timerActive: timer !== null, ducked, contextState: context?.state || 'not-created', bars: 16 });
  }
  root.document?.addEventListener?.('visibilitychange', () => { if (!visible()) pause(); });
  root.addEventListener?.('pagehide', pause);
  root.addEventListener?.('blur', pause);
  // Deliberately do not resume on visibility/focus alone; the next real touch or
  // key action calls unlock(), satisfying browsers that revoke audio activation.
  root.FitnessMusic = Object.freeze({ scenes, preferences, capabilities, setPreference, setScene, unlock, setDucked, pause, status });
})(typeof window !== 'undefined' ? window : globalThis);
