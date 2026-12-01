(function (root) {
  'use strict';

  // Muscle classifications are from the pinned source below. Set/rep counts,
  // Chinese labels, and daily recording rules are this game's own parameters.
  const source = Object.freeze({
    repository: 'https://github.com/yuhonas/free-exercise-db',
    commit: 'f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5',
    license: 'Unlicense',
    licenseUrl: 'https://github.com/yuhonas/free-exercise-db/blob/f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/LICENSE.md',
    licensePath: 'licenses/free-exercise-db-Unlicense.txt',
    scope: '动作主练与辅助肌群分类；组数、次数和记录规则为游戏参数'
  });

  const labels = Object.freeze({
    quadriceps: '股四头肌',
    glutes: '臀肌',
    hamstrings: '腘绳肌',
    chest: '胸肌',
    shoulders: '肩部',
    triceps: '肱三头肌',
    lats: '背阔肌',
    biceps: '肱二头肌',
    'middle back': '中背部',
    'lower back': '下背部',
    traps: '斜方肌',
    abdominals: '腹肌',
    forearms: '前臂',
    calves: '小腿肌群'
  });

  const exercises = Object.freeze([
    {
      id: 'bodyweight_squat',
      nameZh: '徒手深蹲',
      shortName: '深蹲',
      sourceId: 'Bodyweight_Squat',
      category: '腿臀',
      equipmentZh: '徒手',
      primaryMuscles: ['quadriceps'],
      secondaryMuscles: ['glutes', 'hamstrings'],
      sets: 3,
      reps: 8
    },
    {
      id: 'machine_chest_press',
      nameZh: '坐姿器械推胸',
      shortName: '推胸',
      sourceId: 'Machine_Bench_Press',
      category: '胸',
      equipmentZh: '固定器械',
      primaryMuscles: ['chest'],
      secondaryMuscles: ['shoulders', 'triceps'],
      sets: 3,
      reps: 8
    },
    {
      id: 'wide_grip_lat_pulldown',
      nameZh: '宽握颈前高位下拉',
      shortName: '下拉',
      sourceId: 'Wide-Grip_Lat_Pulldown',
      category: '背',
      equipmentZh: '绳索器械',
      primaryMuscles: ['lats'],
      secondaryMuscles: ['biceps', 'middle back', 'shoulders'],
      sets: 3,
      reps: 8
    },
    {
      id: 'pushups',
      nameZh: '俯卧撑',
      shortName: '俯卧撑',
      sourceId: 'Pushups',
      category: '胸',
      equipmentZh: '徒手',
      primaryMuscles: ['chest'],
      secondaryMuscles: ['shoulders', 'triceps'],
      sets: 3,
      reps: 8
    },
    {
      id: 'dumbbell_bench_press',
      nameZh: '哑铃卧推',
      shortName: '哑铃卧推',
      sourceId: 'Dumbbell_Bench_Press',
      category: '胸',
      equipmentZh: '哑铃',
      primaryMuscles: ['chest'],
      secondaryMuscles: ['shoulders', 'triceps'],
      sets: 3,
      reps: 8
    },
    {
      id: 'seated_cable_row',
      nameZh: '坐姿绳索划船',
      shortName: '坐姿划船',
      sourceId: 'Seated_Cable_Rows',
      category: '背',
      equipmentZh: '绳索器械',
      primaryMuscles: ['middle back'],
      secondaryMuscles: ['biceps', 'lats', 'shoulders'],
      sets: 3,
      reps: 8
    },
    {
      id: 'dumbbell_shoulder_press',
      nameZh: '哑铃肩推',
      shortName: '哑铃肩推',
      sourceId: 'Dumbbell_Shoulder_Press',
      category: '肩',
      equipmentZh: '哑铃',
      primaryMuscles: ['shoulders'],
      secondaryMuscles: ['triceps'],
      sets: 3,
      reps: 8
    },
    {
      id: 'dumbbell_bicep_curl',
      nameZh: '哑铃弯举',
      shortName: '哑铃弯举',
      sourceId: 'Dumbbell_Bicep_Curl',
      category: '手臂',
      equipmentZh: '哑铃',
      primaryMuscles: ['biceps'],
      secondaryMuscles: ['forearms'],
      sets: 3,
      reps: 8
    },
    {
      id: 'triceps_pushdown',
      nameZh: '绳索下压',
      shortName: '绳索下压',
      sourceId: 'Triceps_Pushdown',
      category: '手臂',
      equipmentZh: '绳索器械',
      primaryMuscles: ['triceps'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'dumbbell_lunges',
      nameZh: '哑铃弓步',
      shortName: '哑铃弓步',
      sourceId: 'Dumbbell_Lunges',
      category: '腿臀',
      equipmentZh: '哑铃',
      primaryMuscles: ['quadriceps'],
      secondaryMuscles: ['calves', 'glutes', 'hamstrings'],
      sets: 3,
      reps: 8
    },
    {
      id: 'lying_leg_curl',
      nameZh: '俯卧腿弯举',
      shortName: '腿弯举',
      sourceId: 'Lying_Leg_Curls',
      category: '腿臀',
      equipmentZh: '固定器械',
      primaryMuscles: ['hamstrings'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'crunches',
      nameZh: '卷腹',
      shortName: '卷腹',
      sourceId: 'Crunches',
      category: '核心',
      equipmentZh: '徒手',
      primaryMuscles: ['abdominals'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'dumbbell_lateral_raise',
      nameZh: '哑铃侧平举',
      shortName: '侧平举',
      sourceId: 'Side_Lateral_Raise',
      category: '肩',
      equipmentZh: '哑铃',
      primaryMuscles: ['shoulders'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'face_pull',
      nameZh: '绳索面拉',
      shortName: '面拉',
      sourceId: 'Face_Pull',
      category: '肩',
      equipmentZh: '绳索器械',
      primaryMuscles: ['shoulders'],
      secondaryMuscles: ['middle back'],
      sets: 3,
      reps: 8
    },
    {
      id: 'barbell_romanian_deadlift',
      nameZh: '杠铃罗马尼亚硬拉',
      shortName: '罗马尼亚硬拉',
      sourceId: 'Romanian_Deadlift',
      category: '腿臀',
      equipmentZh: '杠铃',
      primaryMuscles: ['hamstrings'],
      secondaryMuscles: ['calves', 'glutes', 'lower back'],
      sets: 3,
      reps: 8
    },
    {
      id: 'barbell_hip_thrust',
      nameZh: '杠铃臀推',
      shortName: '臀推',
      sourceId: 'Barbell_Hip_Thrust',
      category: '腿臀',
      equipmentZh: '杠铃',
      primaryMuscles: ['glutes'],
      secondaryMuscles: ['calves', 'hamstrings'],
      sets: 3,
      reps: 8
    },
    {
      id: 'leg_extensions',
      nameZh: '器械腿屈伸',
      shortName: '腿屈伸',
      sourceId: 'Leg_Extensions',
      category: '腿臀',
      equipmentZh: '固定器械',
      primaryMuscles: ['quadriceps'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'standing_calf_raise',
      nameZh: '器械站姿提踵',
      shortName: '站姿提踵',
      sourceId: 'Standing_Calf_Raises',
      category: '腿臀',
      equipmentZh: '固定器械',
      primaryMuscles: ['calves'],
      secondaryMuscles: [],
      sets: 3,
      reps: 8
    },
    {
      id: 'pullups',
      nameZh: '引体向上',
      shortName: '引体向上',
      sourceId: 'Pullups',
      category: '背',
      equipmentZh: '单杠（自重）',
      primaryMuscles: ['lats'],
      secondaryMuscles: ['biceps', 'middle back'],
      sets: 3,
      reps: 8
    }
  ].map(function (exercise) {
    Object.freeze(exercise.primaryMuscles);
    Object.freeze(exercise.secondaryMuscles);
    return Object.freeze(exercise);
  }));

  const exerciseById = new Map(exercises.map(function (exercise) {
    return [exercise.id, exercise];
  }));

  function normalizeMode(mode) {
    return mode === 'manual' || mode === 'auto' ? mode : 'migrated';
  }

  /**
   * Records belong to ONE game day. The caller owns the date/day boundary.
   * A numeric workout stores the actual completed sets, including an exercise
   * stopped early. Legacy workouts retain their original three-set meaning.
   * Quantities come from validated results, never from a saved `sets` number.
   * First valid completion wins, including its mode. No input is mutated.
   */
  function normalizeRecords(input) {
    if (!Array.isArray(input)) return [];
    const result = [];
    const seen = new Set();

    input.forEach(function (record) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) return;
      if (!exerciseById.has(record.exerciseId)) return;
      if (record.type !== 'workout' && record.type !== 'pr') return;

      const key = record.type + ':' + record.exerciseId;
      if (seen.has(key)) return;
      if (record.type === 'workout') {
        const workout = {
          type: 'workout',
          exerciseId: record.exerciseId,
          mode: normalizeMode(record.mode),
          sets: exerciseById.get(record.exerciseId).sets
        };
        if (Object.prototype.hasOwnProperty.call(record, 'training')) {
          const training = normalizedTraining(record.exerciseId, record.training);
          if (!training || !training.setResults.length) return;
          workout.training = training;
          workout.sets = training.setResults.length;
        }
        result.push(workout);
      } else {
        result.push({ type: 'pr', exerciseId: record.exerciseId, attempts: 1 });
      }
      seen.add(key);
    });
    return result;
  }

  function normalizedTraining(id, result) {
    // training.js is loaded after this catalog; resolve it at call time.
    const api = root.FitnessTraining;
    return api && typeof api.normalizeResult === 'function' ? api.normalizeResult(id, result) : null;
  }

  function recordWorkout(records, id, mode, result) {
    const normalized = normalizeRecords(records);
    if (!exerciseById.has(id)) return normalized;
    if (normalized.some(function (record) {
      return record.type === 'workout' && record.exerciseId === id;
    })) return normalized;

    const workout = {
      type: 'workout',
      exerciseId: id,
      mode: normalizeMode(mode),
      sets: exerciseById.get(id).sets
    };
    if (result !== undefined) {
      const training = normalizedTraining(id, result);
      if (!training || !training.setResults.length) return normalized;
      workout.training = training;
      workout.sets = training.setResults.length;
    }
    normalized.push(workout);
    return normalized;
  }

  function recordPR(records, id) {
    const normalized = normalizeRecords(records);
    if (!exerciseById.has(id)) return normalized;
    if (normalized.some(function (record) {
      return record.type === 'pr' && record.exerciseId === id;
    })) return normalized;

    normalized.push({ type: 'pr', exerciseId: id, attempts: 1 });
    return normalized;
  }

  function addSets(totals, muscleId, sets) {
    if (!totals.has(muscleId)) {
      totals.set(muscleId, { id: muscleId, name: labels[muscleId], sets: 0 });
    }
    totals.get(muscleId).sets += sets;
  }

  function summarize(records) {
    const normalized = normalizeRecords(records);
    const workouts = new Map();
    const prs = new Set();
    normalized.forEach(function (record) {
      if (record.type === 'workout') workouts.set(record.exerciseId, record);
      else prs.add(record.exerciseId);
    });

    const primary = new Map();
    const secondary = new Map();
    const prMuscles = new Map();
    let totalSets = 0;

    // Stable source order makes restored and newly completed days display alike.
    exercises.forEach(function (exercise) {
      if (workouts.has(exercise.id)) {
        const sets = workouts.get(exercise.id).sets;
        totalSets += sets;
        exercise.primaryMuscles.forEach(function (muscleId) {
          addSets(primary, muscleId, sets);
        });
        exercise.secondaryMuscles.forEach(function (muscleId) {
          addSets(secondary, muscleId, sets);
        });
      }

      if (prs.has(exercise.id)) {
        // PR involvement is a separate count, not regular sets or a growth bonus.
        new Set(exercise.primaryMuscles.concat(exercise.secondaryMuscles))
          .forEach(function (muscleId) {
            if (!prMuscles.has(muscleId)) {
              prMuscles.set(muscleId, {
                id: muscleId,
                name: labels[muscleId],
                count: 0
              });
            }
            prMuscles.get(muscleId).count += 1;
          });
      }
    });

    return {
      exerciseCount: workouts.size,
      totalSets: totalSets,
      primary: Array.from(primary.values()),
      secondary: Array.from(secondary.values()),
      prCount: prs.size,
      prMuscles: Array.from(prMuscles.values())
    };
  }

  root.FitnessMuscles = Object.freeze({
    schemaVersion: 1,
    exercises: exercises,
    labels: labels,
    source: source,
    normalizeRecords: normalizeRecords,
    summarize: summarize,
    recordWorkout: recordWorkout,
    recordPR: recordPR
  });
})(typeof window !== 'undefined' ? window : globalThis);
