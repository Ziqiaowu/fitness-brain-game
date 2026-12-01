(function (root) {
  'use strict';
  // Eight real raster poses per exercise, with fourteen steps per full cycle.
  // Manual progress drives the same frames without changing game state.
  const names = {
    bodyweight_squat: '徒手深蹲', machine_chest_press: '坐姿器械推胸',
    wide_grip_lat_pulldown: '宽握颈前高位下拉', pushups: '俯卧撑',
    dumbbell_bench_press: '哑铃卧推', seated_cable_row: '坐姿绳索划船',
    dumbbell_shoulder_press: '哑铃肩推', dumbbell_bicep_curl: '哑铃弯举',
    triceps_pushdown: '绳索下压', dumbbell_lunges: '哑铃弓步',
    lying_leg_curl: '俯卧腿弯举', crunches: '卷腹',
    dumbbell_lateral_raise: '哑铃侧平举', face_pull: '绳索面拉',
    barbell_romanian_deadlift: '杠铃罗马尼亚硬拉', barbell_hip_thrust: '杠铃臀推',
    leg_extensions: '器械腿屈伸', standing_calf_raise: '器械站姿提踵',
    pullups: '引体向上',
    idle: '站立呼吸', walk: '散步', rest: '坐下休息', meal: '吃饭', success: '庆祝'
  };
  const ambientDurations = {idle: 3600, walk: 900, rest: 4000, meal: 2400, success: 2000};
  const animations = Object.fromEntries(Object.entries(names).map(([id, label]) => {
    const ambient = Object.prototype.hasOwnProperty.call(ambientDurations, id);
    return [id, Object.freeze({
      src: 'assets/sprites/' + id + (ambient ? '' : '-smooth') + '.webp', frames: ambient ? 4 : 8,
      sequence: Object.freeze(ambient ? (id === 'walk' ? [0, 1, 2, 3] : [0, 1, 2, 3, 2, 1]) :
        [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1]),
      durationMs: ambient ? ambientDurations[id] : 1800,
      label
    })];
  }));
  root.FitnessSpriteData = Object.freeze({frameWidth: 320, frameHeight: 220, animations: Object.freeze(animations)});
})(typeof window !== 'undefined' ? window : globalThis);
