/* program.js — StrongLifts 5x5 program rules
 * Pure functions: given a profile, produce the next workout, compute
 * progression/deload after a session, warmup sets, and plate breakdowns.
 */
(function (WT) {
  'use strict';

  // Workout A: Squat, Bench, Row.  Workout B: Squat, OHP, Deadlift.
  // Deadlift is the only 1x5; everything else is 5x5.
  const TEMPLATES = {
    A: [
      { name: 'Squat', sets: 5, reps: 5 },
      { name: 'Bench Press', sets: 5, reps: 5 },
      { name: 'Barbell Row', sets: 5, reps: 5 },
    ],
    B: [
      { name: 'Squat', sets: 5, reps: 5 },
      { name: 'Overhead Press', sets: 5, reps: 5 },
      { name: 'Deadlift', sets: 1, reps: 5 },
    ],
  };

  const CORE_EXERCISES = ['Squat', 'Bench Press', 'Barbell Row', 'Overhead Press', 'Deadlift'];

  function roundToIncrement(weight, unit) {
    // Round to the smallest loadable increment (smallest plate * 2).
    const step = unit === 'kg' ? 2.5 : 2.5; // smallest pair on the bar -> 1.25/2.5 each
    return Math.round(weight / step) * step;
  }

  // Build the workout the lifter should do right now, from saved state.
  function buildNextWorkout(profile) {
    const which = profile.state.nextWorkout || 'A';
    const tmpl = TEMPLATES[which];
    const exercises = tmpl.map((t) => {
      const st = profile.state.exercises[t.name] || { weight: profile.settings.startingWeights[t.name] || profile.settings.barWeight, fails: 0 };
      const weight = st.weight;
      return {
        name: t.name,
        targetSets: t.sets,
        targetReps: t.reps,
        weight: weight,
        warmups: profile.settings.warmupEnabled ? warmupSets(weight, profile.settings) : [],
        sets: Array.from({ length: t.sets }, () => ({ reps: null, done: false, target: t.reps })),
      };
    });
    return {
      name: which,
      date: new Date().toISOString(),
      exercises,
    };
  }

  // StrongLifts warmup: 2x5 with the empty bar, then ramp in a few steps to
  // the working weight with decreasing reps. Returns [] when working weight
  // is at/near the bar.
  function warmupSets(workWeight, settings) {
    const bar = settings.barWeight;
    if (workWeight <= bar + smallestPair(settings)) return [];
    const sets = [{ weight: bar, reps: 5 }, { weight: bar, reps: 5 }];
    const gap = workWeight - bar;
    // number of ramp steps scales with how heavy the work set is
    let steps = gap > 4 * smallestPair(settings) ? 3 : 2;
    const repsByStep = [5, 3, 2];
    for (let i = 1; i <= steps; i++) {
      const raw = bar + (gap * i) / (steps + 1);
      const w = roundLoadable(raw, settings);
      if (w >= workWeight) continue;
      const prev = sets[sets.length - 1];
      if (prev && prev.weight === w) continue; // skip duplicates
      sets.push({ weight: w, reps: repsByStep[Math.min(i - 1, repsByStep.length - 1)] });
    }
    return sets;
  }

  // Plates may be stored either as plain numbers (legacy) or as { w, count }
  // objects (count = total owned across both sides). Normalize to objects.
  function normalizePlates(plates) {
    if (!plates || !plates.length) return [];
    return plates
      .map((p) => (typeof p === 'number'
        ? { w: p, count: Infinity }
        : { w: Number(p.w), count: (p.count == null ? Infinity : Number(p.count)) }))
      .filter((p) => p.w > 0)
      .sort((a, b) => b.w - a.w);
  }

  function smallestPair(settings) {
    const ws = normalizePlates(settings.plates).filter((p) => p.count > 0).map((p) => p.w);
    if (!ws.length) return settings.unit === 'kg' ? 2.5 : 5;
    return Math.min.apply(null, ws) * 2;
  }

  function roundLoadable(weight, settings) {
    const step = smallestPair(settings);
    return Math.round(weight / step) * step;
  }

  // Given a completed session, advance state: progress on success, repeat on
  // first/second failure, deload on the configured failure count.
  // Returns a summary of what changed per exercise.
  function applyResults(profile, session) {
    const changes = [];
    session.exercises.forEach((ex) => {
      if (CORE_EXERCISES.indexOf(ex.name) === -1) return; // accessories don't auto-progress
      const st = profile.state.exercises[ex.name];
      if (!st) return;
      const success = ex.sets.every((s) => s.done && s.reps >= ex.targetReps);
      const inc = profile.settings.increments[ex.name] || 5;
      if (success) {
        st.fails = 0;
        st.weight = st.weight + inc;
        changes.push({ name: ex.name, type: 'progress', from: ex.weight, to: st.weight });
      } else {
        st.fails = (st.fails || 0) + 1;
        if (st.fails >= profile.settings.deloadFailures) {
          const dropped = Math.max(profile.settings.barWeight, roundLoadable(st.weight * (1 - profile.settings.deloadPercent / 100), profile.settings));
          changes.push({ name: ex.name, type: 'deload', from: st.weight, to: dropped, fails: st.fails });
          st.weight = dropped;
          st.fails = 0;
        } else {
          changes.push({ name: ex.name, type: 'repeat', weight: st.weight, fails: st.fails });
        }
      }
    });
    profile.state.nextWorkout = session.name === 'A' ? 'B' : 'A';
    return changes;
  }

  // Plate breakdown per side for a target total weight.
  // Returns { perSide: [{plate, count}], leftover } where leftover is weight
  // that can't be made with available plates.
  function platesPerSide(totalWeight, settings) {
    const bar = settings.barWeight;
    const perSideWeight = (totalWeight - bar) / 2;
    const result = [];
    if (perSideWeight <= 0) return { perSide: [], leftover: 0, perSideWeight: 0 };
    const plates = normalizePlates(settings.plates);
    let remaining = perSideWeight;
    plates.forEach((p) => {
      const perSideAvail = p.count === Infinity ? Infinity : Math.floor(p.count / 2);
      let count = Math.floor(remaining / p.w + 1e-9);
      if (count > perSideAvail) count = perSideAvail;
      if (count > 0) {
        result.push({ plate: p.w, count });
        remaining -= count * p.w;
      }
    });
    return { perSide: result, leftover: Math.round(remaining * 100) / 100, perSideWeight };
  }

  // unit conversion helpers
  function lbsToKg(lbs) { return Math.round((lbs / 2.2046226218) * 100) / 100; }
  function kgToLbs(kg) { return Math.round(kg * 2.2046226218 * 100) / 100; }

  WT.Program = {
    TEMPLATES,
    CORE_EXERCISES,
    buildNextWorkout,
    warmupSets,
    applyResults,
    platesPerSide,
    roundLoadable,
    normalizePlates,
    smallestPair,
    lbsToKg,
    kgToLbs,
  };
})(window.WT = window.WT || {});
