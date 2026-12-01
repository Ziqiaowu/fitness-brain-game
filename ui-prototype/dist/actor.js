(function (root) {
  'use strict';
  // Select whole frames from real horizontal image strips. No drawing, body
  // coordinates, pose interpolation, or image deformation happens at runtime.
  const MODES = ['preview', 'training', 'idle', 'walk', 'rest', 'meal', 'success'];
  // Input-driven pose changes may arrive at display refresh rate. Cap DOM
  // writes at 30 Hz while retaining each strip's own authored pose timing.
  const FRAME_INTERVAL = 1000 / 30;
  const tracks = new Map(), doc = root.document;
  let enabled = true, raf = 0, observer = null;
  const own = (value, key) => value && Object.prototype.hasOwnProperty.call(value, key);
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const modeName = mode => MODES.includes(mode) ? mode : 'preview';
  const now = () => root.performance?.now ? root.performance.now() : Date.now();

  function imageSource(id, source) {
    const embedded = own(root.UI_SPRITES, id) ? root.UI_SPRITES[id] : '';
    if (typeof embedded === 'string' && /^data:image\/(?:png|webp);base64,[a-z0-9+/=\s]+$/i.test(embedded)) return embedded;
    return typeof source === 'string' && /^assets\/sprites\/[a-z0-9_-]+\.(?:webp|png)$/i.test(source) ? source : '';
  }
  function meta(id) {
    const data = root.FitnessSpriteData;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(id) || !own(data?.animations, id)) return null;
    const animation = data.animations[id];
    if (!animation || !Number.isInteger(data.frameWidth) || data.frameWidth < 1 || data.frameWidth > 2048 ||
        !Number.isInteger(data.frameHeight) || data.frameHeight < 1 || data.frameHeight > 2048 ||
        !Number.isInteger(animation.frames) || animation.frames < 1 || animation.frames > 32 ||
        !Array.isArray(animation.sequence) || !animation.sequence.length || animation.sequence.length > 128 ||
        animation.sequence.some(frame => !Number.isInteger(frame) || frame < 0 || frame >= animation.frames) ||
        !Number.isFinite(animation.durationMs) || animation.durationMs < 100 || animation.durationMs > 60000) return null;
    const source = imageSource(id, animation.src);
    if (!source) return null;
    return Object.freeze({ id, src: source, frames: animation.frames, sequence: Object.freeze(animation.sequence.slice()),
      durationMs: animation.durationMs, frameWidth: data.frameWidth, frameHeight: data.frameHeight,
      label: typeof animation.label === 'string' && animation.label ? animation.label : id });
  }
  function progressFrame(animation, value) {
    const p = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    if (!animation || p === 0 || p === 1) return 0;
    return animation.sequence[Math.min(animation.sequence.length - 1, Math.floor(p * animation.sequence.length))];
  }
  function frameForProgress(id, value) { return progressFrame(meta(id), value); }
  function selectedId(exerciseId, mode) {
    if (meta(exerciseId)) return exerciseId;
    return ['idle', 'walk', 'rest', 'meal', 'success'].includes(mode) ? mode : 'idle';
  }
  function markup(options = {}) {
    const mode = modeName(options.mode), id = selectedId(options.exerciseId, mode), animation = meta(id);
    const label = typeof options.label === 'string' && options.label ? options.label : animation?.label || '像素角色';
    const exerciseId = typeof options.exerciseId === 'string' && meta(options.exerciseId) ? options.exerciseId : '';
    const frames = animation?.frames || 1, width = animation?.frameWidth || 320, height = animation?.frameHeight || 220;
    return '<div class="pixel-actor sprite-actor" role="img" aria-label="' + esc(label) +
      '" data-exercise-id="' + esc(exerciseId) + '" data-actor-mode="' + mode + '" data-sprite-id="' + esc(id) +
      '" data-frame="0" style="--sprite-frames:' + frames + ';--sprite-ratio:' + width + '/' + height +
      '"><span class="sprite-viewport">' + (animation ? '<img class="sprite-strip" src="' + esc(animation.src) +
        '" width="' + frames * width + '" height="' + height +
        '" alt="" aria-hidden="true" draggable="false" decoding="async" style="transform:translateX(0%)">' : '') +
      '</span><span class="sprite-fallback"' + (animation ? ' hidden' : '') + '>' +
      esc(label + '动画暂不可用，仍可继续训练。') + '</span></div>';
  }
  function visible(track) {
    const element = track.element;
    if (!element.isConnected || element.hidden || element.closest?.('[inert], [hidden]') || track.visible === false || doc?.hidden) return false;
    const bounds = element.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || bounds.bottom <= 0 || bounds.right <= 0 ||
        bounds.top >= (root.innerHeight || Infinity) || bounds.left >= (root.innerWidth || Infinity)) return false;
    const style = root.getComputedStyle?.(element);
    return !style || (style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none');
  }
  function desiredFrame(track, time) {
    if (!enabled || !track.animation) return 0;
    if (track.progress !== null) return progressFrame(track.animation, track.progress);
    if (modeName(track.element.dataset.actorMode) === 'training') return 0;
    const elapsed = Math.max(0, time - track.startedAt) % track.animation.durationMs;
    return track.animation.sequence[Math.floor(elapsed / track.animation.durationMs * track.animation.sequence.length)];
  }
  function clearPulse(track) {
    track.element.classList.remove('actor-pulse', 'sprite-pulse-success', 'sprite-pulse-warning'); track.pulseUntil = 0;
  }
  function paint(track, time, force = false) {
    if (!visible(track)) return;
    if (!enabled || (track.pulseUntil && track.pulseUntil <= time)) clearPulse(track);
    if (!track.loaded) return;
    const frame = desiredFrame(track, time);
    if (frame === track.frame || (!force && time - track.lastPaint < FRAME_INTERVAL)) return;
    track.frame = frame; track.element.dataset.frame = String(frame);
    track.img.style.transform = 'translateX(' + (frame ? -frame * 100 / track.animation.frames : 0) + '%)';
    track.lastPaint = time;
  }
  function canAnimate(track, time) {
    if (!enabled || !track.loaded || !visible(track)) return false;
    if (track.pulseUntil > time || desiredFrame(track, time) !== track.frame) return true;
    return track.progress === null && modeName(track.element.dataset.actorMode) !== 'training' &&
      track.animation.frames > 1 && new Set(track.animation.sequence).size > 1;
  }
  function stop() { if (raf) root.cancelAnimationFrame(raf); raf = 0; }
  function release(track) {
    if (observer) observer.unobserve(track.element);
    track.img?.removeEventListener('load', track.onLoad); track.img?.removeEventListener('error', track.onError);
    clearPulse(track); tracks.delete(track.element);
  }
  function cleanup() { tracks.forEach(track => { if (!track.element.isConnected) release(track); }); }
  function shouldRun() { const time = now(); return !doc?.hidden && Array.from(tracks.values()).some(track => canAnimate(track, time)); }
  function ensureFrame() {
    if (!shouldRun()) { stop(); return; }
    if (!raf && typeof root.requestAnimationFrame === 'function') raf = root.requestAnimationFrame(frame);
  }
  function frame(time) { raf = 0; cleanup(); tracks.forEach(track => paint(track, time)); ensureFrame(); }
  function failed(track) {
    track.loaded = false; clearPulse(track);
    if (track.img) track.img.hidden = true;
    if (track.fallback) track.fallback.hidden = false;
    track.element.classList.add('sprite-unavailable');
    track.element.setAttribute('aria-label', track.label + '，动画暂不可用，仍可继续训练'); ensureFrame();
  }
  function loaded(track) {
    if (!track.element.isConnected) return;
    // Wrong dimensions indicate an invalid export: never expose a tiled sheet.
    if (!track.animation || !track.img || track.img.naturalWidth !== track.animation.frames * track.animation.frameWidth ||
        track.img.naturalHeight !== track.animation.frameHeight) { failed(track); return; }
    track.loaded = true; track.img.hidden = false;
    if (track.fallback) track.fallback.hidden = true;
    track.element.classList.remove('sprite-unavailable'); track.element.setAttribute('aria-label', track.label);
    track.frame = -1; paint(track, now(), true); ensureFrame();
  }
  function register(element) {
    if (!element?.isConnected) return null;
    const existing = tracks.get(element);
    if (existing && existing.id === element.dataset.spriteId && existing.img === element.querySelector('.sprite-strip')) return existing;
    if (existing) release(existing);
    const id = element.dataset.spriteId, animation = meta(id), img = element.querySelector('.sprite-strip');
    const track = { element, id, animation, img, fallback: element.querySelector('.sprite-fallback'),
      label: element.getAttribute('aria-label') || animation?.label || '像素角色', loaded: false, visible: true,
      frame: -1, progress: null, startedAt: now(), lastPaint: -Infinity, pulseUntil: 0 };
    track.onLoad = () => loaded(track); track.onError = () => failed(track); tracks.set(element, track);
    if (typeof root.IntersectionObserver === 'function') {
      if (!observer) observer = new root.IntersectionObserver(entries => {
        entries.forEach(entry => { const active = tracks.get(entry.target);
          if (active) { active.visible = entry.isIntersecting; paint(active, now(), true); } }); ensureFrame();
      }, { threshold: 0 });
      observer.observe(element);
    }
    if (!animation || !img) failed(track);
    else { img.addEventListener('load', track.onLoad); img.addEventListener('error', track.onError); if (img.complete) loaded(track); }
    return track;
  }
  function sync(surface = doc) {
    cleanup();
    if (surface?.matches?.('.pixel-actor.sprite-actor')) register(surface);
    surface?.querySelectorAll?.('.pixel-actor.sprite-actor').forEach(register);
    tracks.forEach(track => paint(track, now(), true)); ensureFrame();
  }
  function setProgress(element, value) {
    const track = tracks.get(element) || (element ? register(element) : null);
    if (!track) return;
    track.progress = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : null;
    paint(track, now(), value === null || value === 0 || value === 1 || !enabled); ensureFrame();
  }
  function pulse(element, kind = 'success') {
    const track = tracks.get(element) || (element ? register(element) : null);
    if (!track) return;
    clearPulse(track);
    if (!enabled || !track.loaded || !visible(track)) return;
    track.element.classList.add('actor-pulse', kind === 'warning' ? 'sprite-pulse-warning' : 'sprite-pulse-success');
    track.pulseUntil = now() + 440; ensureFrame();
  }
  function setEnabled(value) {
    enabled = !!value; if (!enabled) { stop(); tracks.forEach(clearPulse); }
    cleanup(); tracks.forEach(track => paint(track, now(), true)); ensureFrame();
  }
  function stats() {
    cleanup(); if (!shouldRun()) stop();
    const activeSprites = tracks.size, visibleSprites = Array.from(tracks.values()).filter(visible).length;
    return { activeSprites, visibleSprites, activeCanvases: activeSprites, visibleCanvases: visibleSprites, rafActive: !!raf, enabled };
  }
  if (doc?.addEventListener) doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) stop(); else { tracks.forEach(track => paint(track, now(), true)); ensureFrame(); }
  });
  root.FitnessActor = Object.freeze({ markup, sync, setProgress, pulse, setEnabled, stats, meta, frameForProgress });
})(typeof window !== 'undefined' ? window : globalThis);
