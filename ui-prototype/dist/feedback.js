(function (root) {
  'use strict';
  // Optional sensory feedback. This module never reads or mutates game state.
  const STORAGE = 'fitness-brain-feedback-v1';
  const defaults = Object.freeze({ sound: true, haptics: true, volume: .35 });
  let prefs = { ...defaults }, context = null, master = null;
  let active = false, enteredGold = false, passedGold = false, lastValue = 0;
  const defaultWindow = Object.freeze({ start: 57, end: 79 });
  let successWindow = defaultWindow;
  function normalizeWindow(value) {
    return value && typeof value.start === 'number' && Number.isFinite(value.start) && typeof value.end === 'number' && Number.isFinite(value.end) &&
      value.start >= 0 && value.start < value.end && value.end < 100 ? { start: value.start, end: value.end } : defaultWindow;
  }
  const voices = new Set();
  try {
    const saved = JSON.parse(root.localStorage?.getItem(STORAGE) || 'null');
    if (saved && typeof saved === 'object') {
      if (typeof saved.sound === 'boolean') prefs.sound = saved.sound;
      if (typeof saved.haptics === 'boolean') prefs.haptics = saved.haptics;
      if (typeof saved.volume === 'number' && Number.isFinite(saved.volume)) prefs.volume = Math.max(0, Math.min(1, saved.volume));
    }
  } catch { /* Preferences remain usable when storage is blocked. */ }
  const visible = () => !root.document?.hidden;
  const audioConstructor = () => root.AudioContext || root.webkitAudioContext;
  function capabilities() {
    return Object.freeze({ audio: typeof audioConstructor() === 'function', vibration: typeof root.navigator?.vibrate === 'function' });
  }
  function preferences() { return Object.freeze({ ...prefs }); }
  function silenceVoices() {
    voices.forEach(voice => {
      try { voice.oscillator.onended = null; voice.oscillator.stop(); } catch { /* Already ended. */ }
      try { voice.oscillator.disconnect(); } catch { /* Optional browser cleanup. */ }
      try { voice.gain.disconnect(); } catch { /* Optional browser cleanup. */ }
    });
    voices.clear();
  }
  function vibrate(pattern) {
    if (!capabilities().vibration || (pattern !== 0 && (!prefs.haptics || !visible()))) return false;
    try { return root.navigator.vibrate(pattern) === true; } catch { return false; }
  }
  function setVolume() {
    if (!master || !context) return;
    try {
      master.gain.cancelScheduledValues(context.currentTime);
      master.gain.setValueAtTime(prefs.sound ? prefs.volume * .3 : 0, context.currentTime);
    } catch { silenceVoices(); }
  }
  function setPreference(name, value) {
    if ((name === 'sound' || name === 'haptics') && typeof value === 'boolean') prefs[name] = value;
    else if (name === 'volume' && typeof value === 'number' && Number.isFinite(value)) prefs.volume = Math.max(0, Math.min(1, value));
    else return preferences();
    if (!prefs.sound || prefs.volume === 0) silenceVoices();
    if (!prefs.haptics) vibrate(0);
    setVolume();
    try { root.localStorage?.setItem(STORAGE, JSON.stringify(prefs)); } catch { /* Keep in memory. */ }
    return preferences();
  }
  function unlock() {
    if (!prefs.sound || prefs.volume === 0 || !visible() || !capabilities().audio) return false;
    try {
      if (!context) {
        context = new (audioConstructor())();
        context.addEventListener?.('statechange', () => {
          // An OS audio interruption must not leave queued note tails to replay.
          if (context.state !== 'running') silenceVoices();
        });
      }
      if (context.state === 'closed') return false;
      if (!master) { master = context.createGain(); master.connect(context.destination); setVolume(); }
      if (context.state !== 'running') {
        // Resuming never schedules a cue. A cancelled gesture cannot sound later.
        // Retry on every explicit user gesture: an autoplay-blocked resume may
        // remain pending indefinitely and must not lock out a later valid tap.
        Promise.resolve(context.resume()).catch(() => {});
      }
      return context.state === 'running';
    } catch { return false; }
  }
  function tone(frequency, duration, offset = 0, level = .45, endFrequency = frequency) {
    if (!prefs.sound || prefs.volume === 0 || !visible() || context?.state !== 'running' || !master) return false;
    let oscillator, gain;
    try {
      const start = context.currentTime + offset;
      oscillator = context.createOscillator(); gain = context.createGain();
      oscillator.type = 'triangle'; oscillator.frequency.setValueAtTime(frequency, start);
      if (endFrequency !== frequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + .004);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(gain); gain.connect(master);
      const voice = { oscillator, gain }; voices.add(voice);
      oscillator.onended = () => {
        voices.delete(voice);
        try { oscillator.disconnect(); gain.disconnect(); } catch { /* Harmless after stop(). */ }
      };
      oscillator.start(start); oscillator.stop(start + duration + .012);
      return true;
    } catch {
      if (oscillator) { try { oscillator.stop(); oscillator.disconnect(); } catch { /* Unavailable audio route. */ } }
      if (gain) { try { gain.disconnect(); } catch { /* Unavailable audio route. */ } }
      voices.forEach(voice => { if (voice.oscillator === oscillator) voices.delete(voice); });
      return false;
    }
  }
  function emit(kind) {
    if (!visible()) return;
    if (kind === 'press') { tone(220, .035, 0, .25, 290); vibrate(12); }
    else if (kind === 'gold') { tone(880, .055, 0, .4); vibrate(15); }
    else if (kind === 'success') { tone(523.25, .10, 0, .48); tone(783.99, .14, .07, .42); vibrate([20, 30, 30]); }
    else if (kind === 'early' || kind === 'late') { tone(196, .085, 0, .26, 147); vibrate(12); }
  }
  function stop() {
    active = false; enteredGold = false; passedGold = false; lastValue = 0;
    successWindow = defaultWindow;
    silenceVoices(); vibrate(0);
  }
  function begin(timing) {
    if (!visible() || active) return false;
    silenceVoices(); unlock();
    active = true; enteredGold = false; passedGold = false; lastValue = 0;
    successWindow = normalizeWindow(timing);
    emit('press'); return true;
  }
  function update(value) {
    if (!active || !visible() || typeof value !== 'number' || !Number.isFinite(value) || value < lastValue) return false;
    lastValue = value;
    if (value > successWindow.end) passedGold = true;
    if (value >= successWindow.start && value <= successWindow.end && !enteredGold && !passedGold) {
      enteredGold = true; emit('gold'); return true;
    }
    return false;
  }
  function finish(kind) {
    if (kind === 'cancel') { stop(); return false; }
    if (!active || !['success', 'early', 'late'].includes(kind)) return false;
    active = false; silenceVoices(); emit(kind); return true;
  }
  function preview() {
    stop(); if (!visible()) return false;
    unlock(); emit('success');
    return (prefs.sound && prefs.volume > 0 && context?.state === 'running') || (prefs.haptics && capabilities().vibration);
  }
  root.document?.addEventListener?.('visibilitychange', () => { if (!visible()) stop(); });
  root.addEventListener?.('pagehide', stop);
  root.addEventListener?.('blur', stop);
  root.FitnessFeedback = Object.freeze({ preferences, capabilities, setPreference, unlock, begin, update, finish, stop, preview });
})(typeof window !== 'undefined' ? window : globalThis);
