/* storage.js — profiles & persistence layer (localStorage)
 * All app data lives under a single key. Multiple profiles are supported;
 * each profile is fully self-contained and can be exported/imported.
 */
(function (WT) {
  'use strict';

  const ROOT_KEY = 'workout-tracker:v1';

  function uid() {
    return 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function defaultSettings() {
    return {
      unit: 'lbs',            // weight unit: 'lbs' | 'kg'
      distanceUnit: 'km',     // run distance unit: 'km' | 'mi'
      barWeight: 45,
      increments: { Squat: 5, 'Bench Press': 5, 'Barbell Row': 5, 'Overhead Press': 5, Deadlift: 10 },
      startingWeights: { Squat: 45, 'Bench Press': 45, 'Barbell Row': 65, 'Overhead Press': 45, Deadlift: 95 },
      deloadFailures: 3,      // failures before a deload
      deloadPercent: 10,      // % drop on deload
      restSeconds: { normal: 90, hard: 180, fail: 300 },
      warmupEnabled: true,
      // plates owned: { w: weight, count: total owned across both sides }.
      // The calculator loads pairs, so per side it can use floor(count / 2).
      plates: [
        { w: 45, count: 4 },
        { w: 35, count: 0 },
        { w: 25, count: 4 },
        { w: 10, count: 4 },
        { w: 5, count: 4 },
        { w: 2.5, count: 2 },
      ],
    };
  }

  function defaultProfile(name) {
    const s = defaultSettings();
    return {
      id: uid(),
      name: name || 'Lifter',
      created: new Date().toISOString(),
      settings: s,
      // working weight + consecutive-failure counter per exercise
      state: {
        nextWorkout: 'A',
        exercises: {
          Squat: { weight: s.startingWeights.Squat, fails: 0 },
          'Bench Press': { weight: s.startingWeights['Bench Press'], fails: 0 },
          'Barbell Row': { weight: s.startingWeights['Barbell Row'], fails: 0 },
          'Overhead Press': { weight: s.startingWeights['Overhead Press'], fails: 0 },
          Deadlift: { weight: s.startingWeights.Deadlift, fails: 0 },
        },
      },
      workouts: [],        // completed lifting sessions, newest pushed
      runs: [],            // completed runs: c25k or custom
      runState: { nextSessionIndex: 0 }, // progress through the C25K plan (0..26)
      bodyWeights: [],     // { date, weight }
    };
  }

  function emptyRoot() {
    return { version: 1, currentProfileId: null, profiles: {} };
  }

  function read() {
    try {
      const raw = localStorage.getItem(ROOT_KEY);
      if (!raw) return emptyRoot();
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !data.profiles) return emptyRoot();
      return data;
    } catch (e) {
      console.error('storage read failed', e);
      return emptyRoot();
    }
  }

  function write(data) {
    localStorage.setItem(ROOT_KEY, JSON.stringify(data));
  }

  const Storage = {
    uid,
    defaultSettings,
    defaultProfile,

    getRoot: read,

    listProfiles() {
      const r = read();
      return Object.values(r.profiles).sort((a, b) => (a.created < b.created ? -1 : 1));
    },

    currentProfileId() {
      return read().currentProfileId;
    },

    getCurrentProfile() {
      const r = read();
      if (!r.currentProfileId) return null;
      return r.profiles[r.currentProfileId] || null;
    },

    setCurrentProfile(id) {
      const r = read();
      if (r.profiles[id]) {
        r.currentProfileId = id;
        write(r);
      }
      return r.profiles[id] || null;
    },

    createProfile(name) {
      const r = read();
      const p = defaultProfile(name);
      r.profiles[p.id] = p;
      r.currentProfileId = p.id;
      write(r);
      return p;
    },

    saveProfile(profile) {
      const r = read();
      r.profiles[profile.id] = profile;
      write(r);
      return profile;
    },

    deleteProfile(id) {
      const r = read();
      delete r.profiles[id];
      if (r.currentProfileId === id) {
        const remaining = Object.keys(r.profiles);
        r.currentProfileId = remaining.length ? remaining[0] : null;
      }
      write(r);
    },

    // Import a profile object (e.g. from a JSON export). Always gets a fresh id
    // so it never clobbers an existing profile.
    importProfile(profile) {
      const r = read();
      const clone = JSON.parse(JSON.stringify(profile));
      clone.id = uid();
      if (!clone.name) clone.name = 'Imported';
      // merge missing settings/state defaults so older exports stay valid
      const d = defaultProfile(clone.name);
      clone.settings = Object.assign({}, d.settings, clone.settings || {});
      clone.settings.increments = Object.assign({}, d.settings.increments, (clone.settings || {}).increments || {});
      clone.settings.startingWeights = Object.assign({}, d.settings.startingWeights, (clone.settings || {}).startingWeights || {});
      clone.settings.restSeconds = Object.assign({}, d.settings.restSeconds, (clone.settings || {}).restSeconds || {});
      clone.state = clone.state || d.state;
      clone.workouts = clone.workouts || [];
      clone.runs = clone.runs || [];
      clone.runState = clone.runState || { nextSessionIndex: 0 };
      clone.bodyWeights = clone.bodyWeights || [];
      r.profiles[clone.id] = clone;
      r.currentProfileId = clone.id;
      write(r);
      return clone;
    },
  };

  WT.Storage = Storage;
})(window.WT = window.WT || {});
