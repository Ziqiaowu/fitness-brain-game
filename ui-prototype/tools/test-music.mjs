import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../dist/music.js', import.meta.url), 'utf8');
function fixture(options = {}) {
  let milliseconds = 0, nextId = 0, audio;
  const tasks = new Map(), listeners = new Map(), documentListeners = new Map();
  const calls = { contexts: [], oscillators: [], gains: [], stored: [], resumes: [], compressors: [] };
  const parameter = () => ({ value: 0, events: [], setValueAtTime(value, time) { this.value = value; this.events.push(['set', value, time]); },
    linearRampToValueAtTime(value, time) { this.value = value; this.events.push(['ramp', value, time]); },
    exponentialRampToValueAtTime(value, time) { this.value = value; this.events.push(['exponential', value, time]); },
    cancelScheduledValues() {}, cancelAndHoldAtTime() {} });
  const node = () => ({ connect(target) { this.target = target; }, disconnect() { this.disconnected = true; } });
  class Audio {
    constructor() {
      if (options.throwConstructor) throw Error('No audio route');
      audio = this; calls.contexts.push(this); this.state = options.suspended ? 'suspended' : 'running'; this.destination = {}; this.currentTime = milliseconds / 1000;
    }
    addEventListener(type, callback) { if (type === 'statechange') this.statechange = callback; }
    createGain() { const gain = { ...node(), gain: parameter() }; calls.gains.push(gain); return gain; }
    createBiquadFilter() { return { ...node(), frequency: parameter(), Q: parameter() }; }
    createDynamicsCompressor() { const compressor = { ...node(), threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter() }; calls.compressors.push(compressor); return compressor; }
    createOscillator() {
      if (options.throwNote) throw Error('Node limit');
      const oscillator = { ...node(), frequency: parameter(), start(time) { this.started = time; }, stop(time) { this.stopped = time ?? audio.currentTime; }, onended: null };
      calls.oscillators.push(oscillator); return oscillator;
    }
    resume() {
      if (options.throwResume) throw Error('Blocked');
      return new Promise((resolve, reject) => calls.resumes.push({ resolve: () => { this.state = 'running'; this.statechange?.(); resolve(); }, reject }));
    }
  }
  const document = { hidden: false, addEventListener: (name, callback) => documentListeners.set(name, callback) };
  const window = { document,
    setTimeout(callback, delay) { const id = ++nextId; tasks.set(id, { time: milliseconds + delay, callback }); return id; },
    clearTimeout(id) { tasks.delete(id); },
    addEventListener: (name, callback) => listeners.set(name, callback),
    localStorage: { getItem() { if (options.storageBlocked) throw Error('Storage denied'); return options.saved || null; },
      setItem(key, value) { if (options.storageBlocked) throw Error('Storage denied'); calls.stored.push({ key, value }); } }
  };
  if (!options.noAudio) window[options.webkit ? 'webkitAudioContext' : 'AudioContext'] = Audio;
  vm.runInContext(source, vm.createContext({ window }));
  function moveTime(time) {
    milliseconds = time; calls.contexts.forEach(context => { context.currentTime = time / 1000; });
    calls.oscillators.forEach(oscillator => { if (!oscillator.ended && oscillator.stopped <= time / 1000) { oscillator.ended = true; oscillator.onended?.(); } });
  }
  function advance(duration) {
    const target = milliseconds + duration;
    let guard = 0;
    while (true) {
      const next = [...tasks].sort((a, b) => a[1].time - b[1].time)[0];
      if (!next || next[1].time > target) break;
      assert.ok(++guard < 50000, 'scheduler terminates');
      tasks.delete(next[0]); moveTime(next[1].time); next[1].callback();
    }
    moveTime(target);
  }
  return { api: window.FitnessMusic, calls, tasks, audio: () => audio, document, advance,
    event: name => listeners.get(name)?.(), visibility(hidden) { document.hidden = hidden; documentListeners.get('visibilitychange')?.(); },
    lag(duration) { moveTime(milliseconds + duration); const next = [...tasks].find(([, task]) => task.time <= milliseconds); if (next) { tasks.delete(next[0]); next[1].callback(); } },
    interrupt(state) { audio.state = state; audio.statechange?.(); } };
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

test('all ten original scene scores have complete 16-bar arrangements and no load-time audio', () => {
  const f = fixture();
  assert.deepEqual(Object.keys(f.api.scenes), ['gym', 'training', 'recovery', 'food', 'plan', 'growth', 'event', 'pr', 'success', 'ending']);
  assert.ok(Object.values(f.api.scenes).every(score => score.bars === 16 && score.bpm >= 60 && score.bpm <= 125 && score.title && score.description));
  f.api.setScene('food'); f.api.setDucked(true); f.api.setPreference('volume', .5);
  assert.equal(f.calls.contexts.length, 0); assert.equal(f.tasks.size, 0); assert.equal(f.api.status().playing, false);
  assert.equal(f.api.setScene('__proto__'), 'food'); assert.equal(f.api.setScene('unknown'), 'food');
});

test('a user unlock starts one scheduler and reuses one context across repeated gestures', () => {
  const f = fixture(); assert.equal(f.api.unlock(), true);
  assert.equal(f.api.status().playing, true); assert.equal(f.api.status().unlocked, true);
  assert.ok(f.calls.oscillators.length > 3); assert.equal(f.tasks.size, 1);
  const count = f.calls.oscillators.length;
  for (let i = 0; i < 20; i++) { f.api.unlock(); f.api.setScene('gym'); }
  assert.equal(f.calls.contexts.length, 1); assert.equal(f.calls.oscillators.length, count); assert.equal(f.tasks.size, 1);
  assert.equal(f.calls.compressors.length, 1); assert.ok(f.calls.compressors[0].ratio.value > 1);
});

test('scene changes crossfade, rapid navigation retains at most one outgoing track', () => {
  const f = fixture(); f.api.unlock(); const first = [...f.calls.oscillators];
  f.api.setScene('food'); assert.equal(f.api.status().scene, 'food'); assert.equal(f.tasks.size, 2);
  assert.ok(first.some(node => !node.disconnected), 'old score is allowed its fade tail');
  for (const scene of Object.keys(f.api.scenes)) { f.api.setScene(scene); assert.ok(f.tasks.size <= 2); assert.ok(f.api.status().activeVoices <= 64); }
  assert.ok(first.every(node => node.disconnected), 'superseded fades are released immediately');
  f.advance(650); assert.equal(f.tasks.size, 1); assert.equal(f.api.status().scene, 'ending');
  assert.ok(f.calls.gains.some(node => node.gain.events.some(event => event[0] === 'ramp' && event[1] === 0)), 'old scene fades to silence');
});

test('each scene renders past its full phrase without voice growth or duplicate schedulers', () => {
  const f = fixture(); f.api.unlock();
  for (const scene of Object.keys(f.api.scenes)) {
    f.api.setScene(scene); const before = f.calls.oscillators.length;
    f.advance((16 * 4 * 60 / f.api.scenes[scene].bpm + 1) * 1000);
    assert.ok(f.calls.oscillators.length > before + 100, scene + ' has a continuous arrangement');
    assert.ok(f.api.status().activeVoices <= 32, scene + ' cleans up finished notes');
    assert.equal(f.tasks.size, 1, scene + ' has one scheduler');
    assert.ok(f.calls.oscillators.slice(before).every(node => Number.isFinite(node.started) && node.stopped > node.started), scene + ' has valid envelopes');
  }
});

test('silencing music clears current and scheduled notes, and enabling preserves scene', () => {
  const f = fixture(); f.api.unlock(); f.api.setScene('pr'); f.api.setPreference('enabled', false);
  assert.equal(f.api.status().activeVoices, 0); assert.equal(f.tasks.size, 0); assert.equal(f.api.status().playing, false);
  assert.ok(f.calls.oscillators.every(node => node.disconnected)); const count = f.calls.oscillators.length;
  f.advance(2000); f.api.setScene('plan'); assert.equal(f.calls.oscillators.length, count);
  f.api.setPreference('enabled', true); assert.equal(f.api.status().scene, 'plan'); assert.equal(f.api.status().playing, true);
  f.api.setPreference('volume', 0); assert.equal(f.api.status().activeVoices, 0); assert.equal(f.tasks.size, 0);
  f.api.setPreference('volume', .3); assert.equal(f.api.status().playing, true);
});

test('QTE ducking reduces only music gain and restores its preference level', () => {
  const f = fixture(); f.api.unlock(); const master = f.calls.gains[0]; const normal = master.gain.value;
  f.api.setDucked(true); assert.equal(f.api.status().ducked, true); assert.ok(master.gain.value < normal * .3);
  assert.equal(f.api.preferences().volume, .28); assert.equal(f.api.status().playing, true);
  f.api.setDucked(false); assert.equal(master.gain.value, normal);
});

test('background, blur and pagehide discard all audio; focus alone does not autoplay', () => {
  for (const event of ['hidden', 'blur', 'pagehide']) {
    const f = fixture(); f.api.unlock(); f.api.setScene('event');
    if (event === 'hidden') f.visibility(true); else f.event(event);
    assert.equal(f.api.status().playing, false); assert.equal(f.tasks.size, 0); assert.equal(f.api.status().activeVoices, 0);
    f.visibility(false); f.event('focus'); f.api.setScene('recovery'); f.advance(1000);
    assert.equal(f.api.status().playing, false); assert.equal(f.tasks.size, 0);
    f.api.unlock(); assert.equal(f.api.status().playing, true); assert.equal(f.api.status().scene, 'recovery');
  }
  const hidden = fixture(); hidden.visibility(true); hidden.api.unlock(); assert.equal(hidden.calls.contexts.length, 0);
});

test('pending resumes cannot resurrect music after mute, pause or tab backgrounding', async () => {
  for (const cancel of [f => f.api.pause(), f => f.api.setPreference('enabled', false), f => f.visibility(true), f => f.api.setPreference('volume', 0)]) {
    const f = fixture({ suspended: true }); f.api.unlock(); assert.equal(f.calls.oscillators.length, 0);
    cancel(f); f.calls.resumes[0].resolve(); await settle();
    assert.equal(f.calls.oscillators.length, 0); assert.equal(f.tasks.size, 0);
  }
});

test('later gestures retry a pending resume and play the latest selected scene only', async () => {
  const f = fixture({ suspended: true }); f.api.unlock(); f.api.setScene('recovery'); f.api.unlock();
  assert.equal(f.calls.resumes.length, 2); f.calls.resumes[0].resolve(); await settle(); assert.equal(f.calls.oscillators.length, 0);
  f.calls.resumes[1].resolve(); await settle(); assert.equal(f.api.status().playing, true); assert.equal(f.api.status().scene, 'recovery'); assert.equal(f.tasks.size, 1);
});

test('OS interruptions clear note tails; return needs a new gesture', () => {
  const f = fixture(); f.api.unlock(); f.interrupt('interrupted'); const count = f.calls.oscillators.length;
  assert.equal(f.api.status().activeVoices, 0); assert.equal(f.tasks.size, 0);
  f.interrupt('running'); f.advance(500); assert.equal(f.calls.oscillators.length, count);
  f.api.unlock(); assert.equal(f.api.status().playing, true); assert.equal(f.calls.contexts.length, 1);
  f.interrupt('closed'); f.api.unlock(); assert.equal(f.calls.contexts.length, 2); assert.equal(f.api.status().playing, true);
});

test('scheduler lag cannot queue overdue bars in a burst', () => {
  const f = fixture(); f.api.unlock(); const count = f.calls.oscillators.length;
  f.lag(45000); const added = f.calls.oscillators.slice(count);
  assert.ok(added.length <= 8); assert.ok(added.every(note => note.started >= f.audio().currentTime)); assert.equal(f.tasks.size, 1);
});

test('preferences restore independently, validate malformed data and tolerate blocked storage', () => {
  const f = fixture(); f.api.setPreference('enabled', false); f.api.setPreference('volume', .65);
  const saved = f.calls.stored.at(-1); assert.equal(saved.key, 'fitness-brain-music-v1');
  const restored = fixture({ saved: saved.value }); assert.deepEqual({ ...restored.api.preferences() }, { enabled: false, volume: .65 });
  restored.api.unlock(); assert.equal(restored.calls.contexts.length, 0);
  for (const savedValue of ['invalid', '{"enabled":"false","volume":"1"}']) {
    assert.deepEqual({ ...fixture({ saved: savedValue }).api.preferences() }, { enabled: true, volume: .28 });
  }
  const blocked = fixture({ storageBlocked: true }); blocked.api.setPreference('enabled', false); assert.equal(blocked.api.preferences().enabled, false);
  f.api.setPreference('enabled', 'true'); f.api.setPreference('volume', NaN); f.api.setPreference('sound', true);
  assert.deepEqual({ ...f.api.preferences() }, { enabled: false, volume: .65 });
  f.api.setPreference('volume', 4); assert.equal(f.api.preferences().volume, 1);
});

test('unavailable or rejected audio never throws into gameplay', async () => {
  const absent = fixture({ noAudio: true }); assert.equal(absent.api.capabilities().audio, false);
  absent.api.unlock(); absent.api.setScene('pr'); absent.api.pause(); assert.equal(absent.calls.contexts.length, 0);
  for (const options of [{ throwConstructor: true }, { throwNote: true }, { suspended: true, throwResume: true }]) {
    const f = fixture(options); f.api.unlock(); f.api.setScene('training'); f.advance(1000); f.api.pause(); assert.equal(f.tasks.size, 0);
  }
  const rejected = fixture({ suspended: true }); rejected.api.unlock(); rejected.calls.resumes[0].reject(Error('Autoplay denied')); await settle();
  assert.equal(rejected.api.status().playing, false); assert.equal(rejected.tasks.size, 0);
  const webkit = fixture({ webkit: true }); webkit.api.unlock(); assert.equal(webkit.api.status().playing, true);
});
