(function (root) {
  'use strict';

  const DAYS = 7;
  const MAX_DAILY_EXERCISES = 5;
  const MAX_SHARE_LENGTH = 10000;
  const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  // Read the catalog on every call: new exercises may be added without changing
  // this module, while the first three remain the legacy default workout.
  function catalogIds() {
    const exercises = root.FitnessMuscles && root.FitnessMuscles.exercises;
    if (!Array.isArray(exercises) || exercises.length < 3) {
      throw new Error('动作目录尚未加载，请刷新后重试。');
    }
    const ids = exercises.map(exercise => exercise && exercise.id);
    if (ids.some(id => typeof id !== 'string' || !id.length) || new Set(ids).size !== ids.length) {
      throw new Error('动作目录不完整，请刷新后重试。');
    }
    return ids;
  }

  function checkDay(ids, known) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { valid: false, message: '每天请至少选择 1 个动作。' };
    }
    if (ids.length > MAX_DAILY_EXERCISES) {
      return { valid: false, message: '每天最多选择 5 个动作，请给恢复留出时间。' };
    }
    const seen = new Set();
    for (const id of ids) {
      if (typeof id !== 'string' || !known.has(id)) {
        return { valid: false, message: '计划包含未收录的动作，请重新选择。' };
      }
      if (seen.has(id)) {
        return { valid: false, message: '同一天不能重复选择同一个动作。' };
      }
      seen.add(id);
    }
    return { valid: true, message: '' };
  }

  function validateDay(ids) {
    return checkDay(ids, new Set(catalogIds()));
  }

  // Storage recovery is deliberately forgiving, unlike share-code import.
  // An invalid day falls back as a whole; valid ordering is never rearranged.
  function normalizePlan(input) {
    const ids = catalogIds();
    const known = new Set(ids);
    const defaults = ids.slice(0, 3);
    return Array.from({ length: DAYS }, (_, day) => {
      const selected = Array.isArray(input) ? input[day] : undefined;
      return checkDay(selected, known).valid ? selected.slice() : defaults.slice();
    });
  }

  function checkedWeek(week) {
    if (!Array.isArray(week) || week.length !== DAYS) {
      throw new Error('周计划必须包含完整的 7 天。');
    }
    let trainingDays = 0;
    for (const day of week) {
      if (day !== 'train' && day !== 'rest') {
        throw new Error('每天只能安排训练或恢复。');
      }
      if (day === 'train') trainingDays++;
    }
    if (trainingDays < 1 || trainingDays > 4) {
      throw new Error('每周需要安排 1～4 个训练日。');
    }
    return week.slice();
  }

  function checkedPlan(input) {
    if (!Array.isArray(input) || input.length !== DAYS) {
      throw new Error('动作计划必须包含完整的 7 天。');
    }
    const known = new Set(catalogIds());
    const result = [];
    for (let day = 0; day < DAYS; day++) {
      const check = checkDay(input[day], known);
      if (!check.valid) throw new Error('第 ' + (day + 1) + ' 天：' + check.message);
      result.push(input[day].slice());
    }
    return result;
  }

  function snapshotPlan(week, exercisePlan) {
    const savedWeek = Object.freeze(checkedWeek(week));
    const savedPlan = Object.freeze(checkedPlan(exercisePlan).map(day => Object.freeze(day)));
    return Object.freeze({ week: savedWeek, exercisePlan: savedPlan });
  }

  // Self-contained ASCII base64url, without DOM, Buffer, atob/btoa or a bundler.
  // Non-ASCII catalog IDs are JSON-escaped before encoding, so the wire format
  // remains portable ASCII even if a later catalog contains such an ID.
  function encodeAscii(text) {
    let encoded = '';
    for (let i = 0; i < text.length; i += 3) {
      const a = text.charCodeAt(i);
      const b = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      const c = i + 2 < text.length ? text.charCodeAt(i + 2) : 0;
      encoded += BASE64URL[a >> 2];
      encoded += BASE64URL[((a & 3) << 4) | (b >> 4)];
      if (i + 1 < text.length) encoded += BASE64URL[((b & 15) << 2) | (c >> 6)];
      if (i + 2 < text.length) encoded += BASE64URL[c & 63];
    }
    return encoded;
  }

  function decodeAscii(encoded) {
    if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) {
      throw new Error('分享码格式不对，请重新复制完整分享码。');
    }
    let decoded = '';
    let buffer = 0;
    let bits = 0;
    for (const character of encoded) {
      buffer = (buffer << 6) | BASE64URL.indexOf(character);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        const byte = buffer >> bits;
        if (byte > 127) throw new Error('分享码内容无法识别，请重新复制。');
        decoded += String.fromCharCode(byte);
        buffer &= (1 << bits) - 1;
      }
    }
    if (buffer !== 0) throw new Error('分享码内容不完整，请重新复制。');
    return decoded;
  }

  function encodeShare(week, exercisePlan) {
    const snapshot = snapshotPlan(week, exercisePlan);
    const payload = JSON.stringify({
      w: snapshot.week.map(day => day === 'train' ? 'T' : 'R').join(''),
      p: snapshot.exercisePlan
    }).replace(/[\u0080-\uFFFF]/g, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
    const code = 'JN2-' + encodeAscii(payload);
    if (code.length > MAX_SHARE_LENGTH) throw new Error('分享码过长，最多支持 10000 个字符。');
    return code;
  }

  function parseShare(code) {
    if (typeof code !== 'string' || !code.trim()) {
      throw new Error('请先粘贴训练计划分享码。');
    }
    if (code.length > MAX_SHARE_LENGTH) throw new Error('分享码过长，最多支持 10000 个字符。');
    const value = code.trim();
    // Only the prefix/legacy flags ignore case. A JN2 payload must retain case.
    if (/^JN1-/i.test(value)) {
      if (!/^JN1-[TR]{7}$/i.test(value)) throw new Error('旧版分享码格式不对，例如 JN1-TRTRTRR。');
      const week = checkedWeek(value.slice(4).toUpperCase().split('').map(day => day === 'T' ? 'train' : 'rest'));
      return { week, exercisePlan: normalizePlan() };
    }
    if (!/^JN2-/i.test(value)) throw new Error('不支持这个分享码版本，请使用 JN1 或 JN2 分享码。');
    let payload;
    try {
      payload = JSON.parse(decodeAscii(value.slice(4)));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('分享码内容已损坏，请重新复制完整分享码。');
      throw error;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        Object.keys(payload).length !== 2 || !Object.prototype.hasOwnProperty.call(payload, 'w') ||
        !Object.prototype.hasOwnProperty.call(payload, 'p') || typeof payload.w !== 'string' ||
        !/^[TR]{7}$/.test(payload.w)) {
      throw new Error('分享码中的周计划不完整或格式不对。');
    }
    const week = checkedWeek(payload.w.split('').map(day => day === 'T' ? 'train' : 'rest'));
    return { week, exercisePlan: checkedPlan(payload.p) };
  }

  function normalizeSkills(input) {
    return catalogIds().map((_, index) => {
      const value = Array.isArray(input) ? input[index] : undefined;
      return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
    });
  }

  root.FitnessPlans = Object.freeze({
    schemaVersion: 2,
    maxShareLength: MAX_SHARE_LENGTH,
    maxDailyExercises: MAX_DAILY_EXERCISES,
    get defaultIds() { return catalogIds().slice(0, 3); },
    normalizePlan,
    validateDay,
    parseShare,
    encodeShare,
    normalizeSkills,
    snapshotPlan
  });
})(typeof window !== 'undefined' ? window : globalThis);
