(function (root) {
  'use strict';
  // Only effective playback time enters this model. The runtime supplies delta
  // while playing, and supplies nothing while paused, hidden or in manual QTE.
  const DURATION_MS = 300000;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const finite = (value, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const dayNumber = (value, fallback) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
  function weekRange(startDay, targetDay) {
    const start = dayNumber(startDay, 1);
    const target = dayNumber(targetDay, start + 7);
    // targetDay is exclusive. A resumed partial week still receives five minutes.
    const totalDays = target > start ? clamp(target - start, 1, 7) : 7;
    return { start, target: start + totalDays, totalDays };
  }
  function bounds(startDay, targetDay, day) {
    const range = weekRange(startDay, targetDay);
    const current = clamp(dayNumber(day, range.start), range.start, range.target - 1);
    const index = current - range.start;
    // Round the shared boundaries, not each day's duration, to avoid accumulated
    // drift when 300000 is not divisible by the number of remaining days.
    const start = Math.round(index * DURATION_MS / range.totalDays);
    const end = Math.round((index + 1) * DURATION_MS / range.totalDays);
    const durationMs = end - start;
    const mealEnd = Math.round(start + durationMs * .24);
    const activityEnd = Math.round(start + durationMs * .8);
    return { day: current, index, totalDays: range.totalDays, start, end, durationMs,
      meal: { start, end: mealEnd }, activity: { start: mealEnd, end: activityEnd },
      recovery: { start: activityEnd, end } };
  }
  function dayBounds(run, day) {
    const source = object(run);
    return bounds(source.startDay, source.targetDay, day);
  }
  function normalize(raw, options = {}) {
    const source = object(raw), settings = object(options);
    const range = weekRange(settings.startDay, settings.targetDay);
    const current = dayNumber(settings.currentDay, range.start);
    // Old saves without a cinema clock migrate to their current day boundary.
    // A stored clock remains authoritative: pausing must never skip playback.
    const fallback = current >= range.target ? DURATION_MS : bounds(range.start, range.target, current).start;
    return { version: 1, durationMs: DURATION_MS,
      elapsedMs: clamp(finite(source.elapsedMs, fallback), 0, DURATION_MS) };
  }
  function advance(elapsed, delta, ceiling = DURATION_MS) {
    const limit = clamp(finite(ceiling, DURATION_MS), 0, DURATION_MS);
    const current = clamp(finite(elapsed), 0, limit);
    const effectiveDelta = Math.max(0, finite(delta));
    return Math.min(limit, current + effectiveDelta);
  }
  function randomUnit(key) {
    // FNV-1a plus a final avalanche: independent from Date and Math.random,
    // so reopening a save cannot redraw an event's position or response window.
    let hash = 2166136261;
    for (let index = 0; index < key.length; index++) {
      hash ^= key.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 2246822507);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 3266489909);
    hash ^= hash >>> 16;
    return (hash >>> 0) / 4294967296;
  }
  function eventTiming(runId, day, kind, phaseStart, phaseEnd) {
    const start = clamp(finite(phaseStart), 0, DURATION_MS);
    const end = clamp(finite(phaseEnd, start), start, DURATION_MS);
    const span = end - start;
    const key = JSON.stringify([String(runId ?? ''), dayNumber(day, 1), String(kind ?? ''), start, end]);
    const windowMs = Math.min(span, 8000 + Math.floor(randomUnit(key + ':window') * 2001));
    const at = start + Math.floor(randomUnit(key + ':position') * (span - windowMs + 1));
    // The clamp also protects fractional/narrow intervals supplied by callers.
    const safeAt = Math.min(at, end - windowMs);
    return { at: safeAt, expires: safeAt + windowMs, windowMs };
  }
  function format(ms) {
    const seconds = Math.ceil(clamp(finite(ms), 0, DURATION_MS) / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }
  root.FitnessWeeklyCinema = Object.freeze({ DURATION_MS, normalize, bounds, dayBounds, eventTiming, advance, format });
})(typeof window !== 'undefined' ? window : globalThis);
