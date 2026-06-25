/* io.js — import / export
 *  - StrongLifts CSV  -> workout history (one row per exercise, grouped by workout #)
 *  - Profile JSON     -> full-fidelity export/import for backup & sharing between devices
 */
(function (WT) {
  'use strict';

  // --- minimal RFC-4180-ish CSV parser (handles quotes, commas, newlines) ---
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else {
        if (c === '"') inQuotes = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\r') { /* skip */ }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function col(headers, name) {
    return headers.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  }

  function workoutLetter(workoutName) {
    if (/B/i.test(workoutName) && /workout\s*b/i.test(workoutName)) return 'B';
    if (/workout\s*b/i.test(workoutName)) return 'B';
    if (/workout\s*a/i.test(workoutName)) return 'A';
    return workoutName.trim().slice(-1).toUpperCase() === 'B' ? 'B' : 'A';
  }

  // Parse a StrongLifts CSV export into { workouts, bodyWeights }.
  function parseStrongLifts(text) {
    const rows = parseCSV(text).filter((r) => r.length > 1 && r.some((c) => c !== ''));
    if (!rows.length) throw new Error('Empty CSV');
    const headers = rows[0];
    const iDate = col(headers, 'Date (yyyy/mm/dd)') >= 0 ? col(headers, 'Date (yyyy/mm/dd)') : col(headers, 'Date');
    const iWorkoutNum = col(headers, 'Workout');
    const iWorkoutName = col(headers, 'Workout Name');
    const iBody = headers.findIndex((h) => /body weight/i.test(h));
    const iExercise = col(headers, 'Exercise');
    const iNotes = col(headers, 'Notes');
    const iDuration = headers.findIndex((h) => /duration/i.test(h));
    // set columns
    const setCols = [];
    for (let n = 1; n <= 5; n++) {
      const r = headers.findIndex((h) => new RegExp('set\\s*' + n + '\\s*\\(reps', 'i').test(h));
      const w = headers.findIndex((h) => new RegExp('set\\s*' + n + '\\s*\\(lbs', 'i').test(h) || new RegExp('set\\s*' + n + '\\s*\\(kg', 'i').test(h));
      if (r >= 0 && w >= 0) setCols.push({ r, w });
    }

    const byWorkout = new Map();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const key = (row[iWorkoutNum] || '') + '|' + (row[iDate] || '');
      if (!byWorkout.has(key)) {
        byWorkout.set(key, {
          num: row[iWorkoutNum],
          date: normDate(row[iDate]),
          name: iWorkoutName >= 0 ? workoutLetter(row[iWorkoutName] || '') : 'A',
          bodyWeight: iBody >= 0 ? num(row[iBody]) : null,
          duration: iDuration >= 0 ? num(row[iDuration]) : null,
          notes: iNotes >= 0 ? (row[iNotes] || '') : '',
          exercises: [],
        });
      }
      const wk = byWorkout.get(key);
      const sets = [];
      setCols.forEach(({ r, w }) => {
        const reps = num(row[r]);
        const weight = num(row[w]);
        if (weight != null && weight !== 0 || (reps != null && reps > 0)) {
          sets.push({ reps: reps || 0, weight: weight || 0, done: (reps || 0) > 0 });
        }
      });
      if (sets.length) {
        wk.exercises.push({ name: (row[iExercise] || '').trim(), sets });
      }
    }

    const workouts = Array.from(byWorkout.values())
      .filter((w) => w.exercises.length)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    const bodyWeights = [];
    const seenDates = new Set();
    workouts.forEach((w) => {
      if (w.bodyWeight && !seenDates.has(w.date)) {
        bodyWeights.push({ date: w.date, weight: w.bodyWeight });
        seenDates.add(w.date);
      }
    });

    return { workouts, bodyWeights };
  }

  function num(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (s === '') return null;
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  function normDate(s) {
    if (!s) return '';
    // accepts yyyy/mm/dd or yyyy-mm-dd
    return String(s).trim().replace(/\//g, '-');
  }

  // Seed a profile's current working weights from the most recent occurrence of
  // each core lift, and set the next workout to alternate from the last one.
  function seedStateFromHistory(profile) {
    const core = WT.Program.CORE_EXERCISES;
    const wk = profile.workouts;
    for (let i = wk.length - 1; i >= 0; i--) {
      wk[i].exercises.forEach((ex) => {
        if (core.indexOf(ex.name) === -1) return;
        if (profile.state.exercises[ex.name] && profile.state.exercises[ex.name]._seeded) return;
        const topWeight = Math.max.apply(null, ex.sets.map((s) => s.weight || 0).concat(0));
        if (topWeight > 0) {
          profile.state.exercises[ex.name] = { weight: topWeight, fails: 0, _seeded: true };
        }
      });
    }
    core.forEach((n) => { if (profile.state.exercises[n]) delete profile.state.exercises[n]._seeded; });
    if (wk.length) {
      const last = wk[wk.length - 1];
      profile.state.nextWorkout = last.name === 'A' ? 'B' : 'A';
    }
    return profile;
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type: type || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportProfileJSON(profile) {
    const clean = JSON.parse(JSON.stringify(profile));
    download((profile.name || 'profile').replace(/\s+/g, '_') + '-workout-tracker.json',
      JSON.stringify(clean, null, 2), 'application/json');
  }

  WT.IO = {
    parseCSV,
    parseStrongLifts,
    seedStateFromHistory,
    download,
    exportProfileJSON,
  };
})(window.WT = window.WT || {});
