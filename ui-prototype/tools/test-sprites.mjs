import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const code = await readFile(new URL('../dist/actor.js', import.meta.url), 'utf8');
const ids = ['bodyweight_squat', 'machine_chest_press', 'wide_grip_lat_pulldown', 'pushups', 'dumbbell_bench_press',
  'seated_cable_row', 'dumbbell_shoulder_press', 'dumbbell_bicep_curl', 'triceps_pushdown', 'dumbbell_lunges',
  'lying_leg_curl', 'crunches', 'dumbbell_lateral_raise', 'face_pull', 'barbell_romanian_deadlift',
  'barbell_hip_thrust', 'leg_extensions', 'standing_calf_raise', 'pullups', 'idle', 'walk', 'rest', 'meal', 'success'];
const ambientIds = ['idle', 'walk', 'rest', 'meal', 'success'];
const smoothSequence = [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1];
// The four-frame fixture retains compatibility coverage for ambient/old strips.
const data = () => ({ frameWidth: 320, frameHeight: 220, animations: Object.fromEntries(ids.map(id => [id,
  { src: 'assets/sprites/' + id + '.webp', frames: 4, sequence: [0, 1, 2, 3, 2, 1], durationMs: 2400, label: id }])) });
const plain = value => JSON.parse(JSON.stringify(value));
class Events {
  handlers = new Map();
  addEventListener(type, fn) { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type).add(fn); }
  removeEventListener(type, fn) { this.handlers.get(type)?.delete(fn); }
  emit(type) { for (const fn of this.handlers.get(type) || []) fn({ type }); }
}
function fixture() {
  let time = 0, counter = 0;
  const callbacks = new Map(), elements = [], observers = [], document = new Events();
  document.hidden = false; document.querySelectorAll = () => elements.filter(element => element.isConnected);
  const window = {
    document, FitnessSpriteData: data(), innerWidth: 1200, innerHeight: 900, performance: { now: () => time },
    requestAnimationFrame(fn) { callbacks.set(++counter, fn); return counter; },
    cancelAnimationFrame(id) { callbacks.delete(id); },
    getComputedStyle: element => ({ display: 'block', visibility: element.cssHidden ? 'hidden' : 'visible' }),
    IntersectionObserver: class {
      targets = new Set();
      constructor(fn) { this.callback = fn; observers.push(this); }
      observe(element) { this.targets.add(element); }
      unobserve(element) { this.targets.delete(element); }
      report(element, isIntersecting) { this.callback([{ target: element, isIntersecting }]); }
    }
  };
  vm.runInContext(code, vm.createContext({ window }));
  function element(id = 'bodyweight_squat', mode = 'preview', loaded = true) {
    const img = new Events();
    Object.assign(img, { complete: loaded, naturalWidth: loaded ? window.FitnessSpriteData.animations[id].frames * 320 : 0, naturalHeight: loaded ? 220 : 0, style: {}, hidden: false });
    const fallback = { hidden: true }, classes = new Set(['pixel-actor', 'sprite-actor']), attrs = new Map([['aria-label', '动作示意']]);
    const node = {
      dataset: { spriteId: id, actorMode: mode, exerciseId: id, frame: '0' }, img, fallback,
      isConnected: true, hidden: false, inertParent: false, cssHidden: false, offscreen: false,
      classList: { add(...names) { names.forEach(name => classes.add(name)); }, remove(...names) { names.forEach(name => classes.delete(name)); }, contains(name) { return classes.has(name); } },
      closest() { return this.inertParent ? {} : null; }, matches(selector) { return selector === '.pixel-actor.sprite-actor'; },
      querySelector(selector) { return selector === '.sprite-strip' ? img : selector === '.sprite-fallback' ? fallback : null; },
      getAttribute(name) { return attrs.get(name); }, setAttribute(name, value) { attrs.set(name, value); },
      getBoundingClientRect() { return { width: 320, height: 220, left: 0, right: 320, top: this.offscreen ? 950 : 0, bottom: this.offscreen ? 1170 : 220 }; }
    };
    elements.push(node); return node;
  }
  function step(ms = 120) {
    time += ms; const queued = [...callbacks.values()]; callbacks.clear(); queued.forEach(fn => fn(time));
    assert.ok(callbacks.size <= 1, 'one scheduling loop only');
  }
  return { api: window.FitnessActor, window, document, element, step, callbacks, observers };
}

test('metadata is detached and movement cycles reach the deepest frame and return', () => {
  const { api } = fixture();
  for (const id of ids) {
    assert.equal(api.meta(id).frames, 4);
    assert.deepEqual([0, 1 / 6, 1 / 3, .5, 2 / 3, 5 / 6, 1].map(p => api.frameForProgress(id, p)), [0, 1, 2, 3, 2, 1, 0]);
    assert.equal(api.frameForProgress(id, -2), 0); assert.equal(api.frameForProgress(id, Infinity), 0);
  }
  assert.equal(api.meta('__proto__'), null); assert.equal(api.meta('unknown'), null);
  assert.equal(api.frameForProgress('unknown', .5), 0);
  assert.throws(() => api.meta('idle').sequence.push(8), { name: 'TypeError' });
});

test('markup is an accessible real image strip, uses embedded export data and escapes labels', () => {
  const { api, window } = fixture(); window.UI_SPRITES = { pushups: 'data:image/webp;base64,UklGRg==' };
  const markup = api.markup({ exerciseId: 'pushups', mode: 'training', label: '<img onerror="bad">' });
  assert.match(markup, /class="pixel-actor sprite-actor"/); assert.match(markup, /role="img"/);
  assert.match(markup, /data-sprite-id="pushups"/); assert.match(markup, /data-frame="0"/);
  assert.match(markup, /<span class="sprite-viewport"><img class="sprite-strip"/);
  assert.match(markup, /src="data:image\/webp;base64,UklGRg=="/);
  assert.match(markup, /width="1280" height="220"/); assert.match(markup, /alt="" aria-hidden="true"/);
  assert.match(markup, /&lt;img onerror=&quot;bad&quot;&gt;/); assert.doesNotMatch(markup, /<(?:canvas|svg)\b|\sid="/);
  assert.equal((markup.match(/<img\b/g) || []).length, 1);
  assert.match(api.markup({ mode: 'meal' }), /data-sprite-id="meal"/);
  assert.match(api.markup({ exerciseId: 'pushups' }), /data-actor-mode="preview"/);
});

test('malformed metadata and unsafe URLs fail safely', () => {
  const { api, window } = fixture();
  for (const invalid of [[], [-1], [4], [1.2], ['1']]) {
    window.FitnessSpriteData.animations.pushups.sequence = invalid; assert.equal(api.meta('pushups'), null);
  }
  window.FitnessSpriteData = data(); window.FitnessSpriteData.animations.pushups.src = 'javascript:alert(1)';
  assert.equal(api.meta('pushups'), null); window.FitnessSpriteData.animations.idle.src = '../secrets.png';
  assert.doesNotMatch(api.markup({}), /<img\b/); assert.match(api.markup({}), /动画暂不可用/);
  window.FitnessSpriteData = data(); window.UI_SPRITES = { pushups: 'data:text/html;base64,AAAA' };
  assert.equal(api.meta('pushups').src, 'assets/sprites/pushups.webp');
});

test('preview advances whole frames with one RAF and without replacing image source', () => {
  const { api, element, step, callbacks } = fixture();
  const first = element(), second = element('walk', 'walk'); api.sync(); api.sync();
  assert.equal(callbacks.size, 1); assert.equal(api.stats().activeSprites, 2);
  assert.equal(first.dataset.frame, '0'); step(410);
  assert.equal(first.dataset.frame, '1'); assert.equal(first.img.style.transform, 'translateX(-25%)');
  assert.equal(second.dataset.frame, '1'); step(800);
  assert.equal(first.dataset.frame, '3'); assert.equal(first.img.style.transform, 'translateX(-75%)');
  step(1200); assert.equal(first.dataset.frame, '0');
});

test('training awaits progress, resets on cancel and locks frame zero when motion is disabled', () => {
  const { api, element, step, callbacks } = fixture(); const actor = element('pushups', 'training'); api.sync();
  assert.equal(callbacks.size, 0); step(1000); assert.equal(actor.dataset.frame, '0');
  api.setProgress(actor, .5); step(); assert.equal(actor.dataset.frame, '3'); assert.equal(callbacks.size, 0);
  api.setProgress(actor, 1); assert.equal(actor.dataset.frame, '0');
  api.setProgress(actor, .5); step(); api.setProgress(actor, null); assert.equal(actor.dataset.frame, '0');
  api.setProgress(actor, .5); step(); api.pulse(actor); api.setEnabled(false);
  assert.equal(actor.dataset.frame, '0'); assert.equal(actor.classList.contains('actor-pulse'), false);
  api.setProgress(actor, .2); step(); api.setProgress(actor, .5); step(); api.pulse(actor);
  assert.equal(actor.dataset.frame, '0'); assert.equal(callbacks.size, 0);
  assert.equal(actor.classList.contains('sprite-pulse-success'), false);
  api.setEnabled(true); assert.equal(actor.dataset.frame, '3');
});

test('eight-pose training updates within 34 ms, stays on whole frames and shares one RAF', () => {
  const { api, window, element, step, callbacks } = fixture();
  window.FitnessSpriteData.animations.pullups = {
    src: 'assets/sprites/pullups-smooth.webp', frames: 8,
    sequence: smoothSequence.slice(), durationMs: 1800, label: '引体向上'
  };
  const actor = element('pullups', 'training'); api.sync();
  assert.equal(actor.img.naturalWidth, 2560);
  assert.match(api.markup({ exerciseId: 'pullups' }), /width="2560" height="220"/);
  assert.equal(actor.dataset.frame, '0');
  api.setProgress(actor, 2 / 14); step(16);
  assert.equal(actor.dataset.frame, '0', 'a pending frame is not drawn before the throttle interval');
  step(18);
  assert.equal(actor.dataset.frame, '2', 'the pending pose is visible in about one 30 Hz interval');
  assert.equal(actor.img.style.transform, 'translateX(-25%)');
  assert.equal(callbacks.size, 0, 'a settled manual pose does not keep an idle RAF loop');
  api.setProgress(actor, 4 / 14); step(16); assert.equal(actor.dataset.frame, '2');
  step(18); assert.equal(actor.dataset.frame, '4');
  assert.equal(actor.img.style.transform, 'translateX(-50%)');
  api.setProgress(actor, .5); step(34); assert.equal(actor.dataset.frame, '7');
  assert.equal(actor.img.style.transform, 'translateX(-87.5%)');
  api.setProgress(actor, 1); assert.equal(actor.dataset.frame, '0', 'completion resets synchronously');
  api.setProgress(actor, .5); step(34); api.setProgress(actor, null);
  assert.equal(actor.dataset.frame, '0', 'cancellation resets synchronously');
  for (let index = 0; index < smoothSequence.length; index++) {
    assert.equal(api.frameForProgress('pullups', (index + .1) / smoothSequence.length), smoothSequence[index]);
  }
  assert.equal(api.frameForProgress('pullups', 1), 0);
  api.setEnabled(false); api.setProgress(actor, .5); step(34);
  assert.equal(actor.dataset.frame, '0'); assert.equal(callbacks.size, 0);
});

test('one eight-pose preview cycle visits all eight unique frames and returns in 1.8 seconds', () => {
  const { api, window, element, step } = fixture();
  window.FitnessSpriteData.animations.pullups = {
    src: 'assets/sprites/pullups-smooth.webp', frames: 8,
    sequence: smoothSequence.slice(), durationMs: 1800, label: '引体向上'
  };
  const actor = element('pullups'); api.sync();
  const seen = new Set([actor.dataset.frame]);
  for (let n = 0; n < 36; n++) { step(50); seen.add(actor.dataset.frame); }
  assert.equal(seen.size, 8); assert.equal(actor.dataset.frame, '0');
});

test('inert, offscreen, CSS-hidden and background sprites pause and resume correctly', () => {
  const { api, element, step, document, callbacks, observers } = fixture(); const actor = element(); api.sync();
  actor.inertParent = true; api.sync(); assert.equal(api.stats().visibleSprites, 0); assert.equal(callbacks.size, 0);
  step(800); assert.equal(actor.dataset.frame, '0'); actor.inertParent = false; api.sync(); assert.equal(callbacks.size, 1);
  observers[0].report(actor, false); assert.equal(callbacks.size, 0); observers[0].report(actor, true); assert.equal(callbacks.size, 1);
  actor.cssHidden = true; api.sync(); assert.equal(callbacks.size, 0);
  actor.cssHidden = false; actor.offscreen = true; api.sync(); assert.equal(callbacks.size, 0);
  actor.offscreen = false; api.sync(); document.hidden = true; document.emit('visibilitychange'); assert.equal(callbacks.size, 0);
  document.hidden = false; document.emit('visibilitychange'); assert.equal(callbacks.size, 1);
});

test('missing or wrong-sized images produce accessible fallback without blocking progress calls', () => {
  const { api, element, callbacks } = fixture(); const pending = element('idle', 'idle', false); api.sync();
  assert.equal(callbacks.size, 0); pending.img.complete = true; pending.img.naturalWidth = 1280; pending.img.naturalHeight = 220;
  pending.img.emit('load'); assert.equal(callbacks.size, 1); assert.equal(pending.fallback.hidden, true);
  pending.img.emit('error'); assert.equal(pending.img.hidden, true); assert.equal(pending.fallback.hidden, false);
  assert.match(pending.getAttribute('aria-label'), /动画暂不可用/); assert.equal(callbacks.size, 0);
  api.setProgress(pending, .5); api.pulse(pending); assert.equal(callbacks.size, 0);
  const wrong = element('pushups'); wrong.img.naturalHeight = 440; api.sync();
  assert.equal(wrong.fallback.hidden, false); assert.equal(wrong.img.hidden, true);
});

test('pulse expires in the shared loop and removed sprites release listeners and observers', () => {
  const { api, element, step, observers, callbacks } = fixture(); const actor = element('pushups', 'training'); api.sync();
  api.pulse(actor, 'warning'); assert.equal(actor.classList.contains('actor-pulse'), true); assert.equal(callbacks.size, 1);
  step(500); assert.equal(actor.classList.contains('actor-pulse'), false); assert.equal(callbacks.size, 0);
  actor.isConnected = false; api.sync(); assert.equal(api.stats().activeSprites, 0); assert.equal(callbacks.size, 0);
  assert.equal(observers[0].targets.size, 0); assert.equal(actor.img.handlers.get('load').size, 0);
  assert.equal(actor.img.handlers.get('error').size, 0);
});

test('metadata is read dynamically and the pure helpers need no browser APIs', () => {
  const context = vm.createContext({}); vm.runInContext(code, context); assert.equal(context.FitnessActor.meta('idle'), null);
  context.FitnessSpriteData = data(); assert.equal(context.FitnessActor.meta('idle').frames, 4);
  assert.equal(context.FitnessActor.frameForProgress('idle', .5), 3);
  assert.deepEqual(plain(context.FitnessActor.stats()), {
    activeSprites: 0, visibleSprites: 0, activeCanvases: 0, visibleCanvases: 0, rafActive: false, enabled: true
  });
});

function webpSize(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), start = offset + 8;
    assert.ok(start + length <= bytes.length, 'complete WebP chunk');
    if (kind === 'VP8L') {
      assert.ok(length >= 5); assert.equal(bytes[start], 0x2f);
      const bits = bytes.readUInt32LE(start + 1); return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') { assert.ok(length >= 10); return { width: bytes.readUIntLE(start + 4, 3) + 1, height: bytes.readUIntLE(start + 7, 3) + 1 }; }
    if (kind === 'VP8 ') {
      assert.ok(length >= 10); assert.equal(bytes.toString('hex', start + 3, start + 6), '9d012a');
      return { width: bytes.readUInt16LE(start + 6) & 0x3fff, height: bytes.readUInt16LE(start + 8) & 0x3fff };
    }
    offset = start + length + (length % 2);
  }
  throw new Error('WebP has no image dimension chunk');
}

test('shipped catalog has 19 eight-pose movements and five four-pose ambient strips', async () => {
  const manifest = await readFile(new URL('../dist/data/actor-sprites.js', import.meta.url), 'utf8');
  const context = vm.createContext({}); vm.runInContext(manifest, context); vm.runInContext(code, context);
  const catalog = await readFile(new URL('../dist/data/exercise-muscles.js', import.meta.url), 'utf8');
  vm.runInContext(catalog, context);
  const exerciseIds = Array.from(context.FitnessMuscles.exercises, exercise => exercise.id);
  assert.equal(exerciseIds.length, 19); assert.ok(exerciseIds.includes('pullups'));
  assert.deepEqual(Object.keys(context.FitnessSpriteData.animations).sort(), exerciseIds.concat(ambientIds).sort());
  for (const id of exerciseIds.concat(ambientIds)) {
    const animation = context.FitnessActor.meta(id); assert.ok(animation, id);
    const ambient = ambientIds.includes(id), frames = ambient ? 4 : 8;
    assert.equal(animation.frames, frames); assert.equal(animation.frameWidth, 320); assert.equal(animation.frameHeight, 220);
    const bytes = await readFile(new URL('../dist/' + animation.src, import.meta.url));
    assert.deepEqual(webpSize(bytes), { width: frames * animation.frameWidth, height: animation.frameHeight }, id);
    if (!ambient) {
      assert.equal(animation.src, 'assets/sprites/' + id + '-smooth.webp');
      assert.deepEqual(Array.from(animation.sequence), smoothSequence);
      assert.equal(animation.durationMs, 1800);
      assert.equal(context.FitnessActor.frameForProgress(id, .5), frames - 1, id);
      assert.equal(context.FitnessActor.frameForProgress(id, 1), 0, id);
    }
  }
});
