/* app.js — UI controller, routing, and active-workout flow. */
(function (WT) {
  'use strict';
  const { Storage, Program, Timer, IO, Charts, RunProgram, RunPlayer } = WT;

  let profile = null;        // current profile object (mutable, saved on change)
  let active = null;         // in-progress lifting session (not yet saved)
  let activeRun = null;      // in-progress guided run { session, startedISO }
  let tab = 'workout';

  const TABS = [
    ['workout', 'Lift', '🏋️'],
    ['run', 'Run', '🏃'],
    ['history', 'History', '📋'],
    ['progress', 'Progress', '📈'],
    ['settings', 'Settings', '⚙️'],
  ];

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const el = (tag, attrs, children) => {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.startsWith('on') && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (children || []).forEach((c) => { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  };

  const unit = () => profile.settings.unit;
  const fmtW = (w) => (w == null ? '–' : (Math.round(w * 100) / 100) + ' ' + unit());

  const playAsleep = () => profile.settings.soundWhileAsleep !== false; // on by default
  const distUnit = () => profile.settings.distanceUnit || 'km';
  const fmtDist = (d) => (d == null ? '–' : (Math.round(d * 100) / 100) + ' ' + distUnit());
  // pace in mm:ss per distance unit, from distance + seconds
  function fmtPace(distance, seconds) {
    if (!distance || !seconds) return '–';
    return RunProgram.fmtMMSS(seconds / distance) + '/' + distUnit();
  }

  function save() { Storage.saveProfile(profile); }

  // older profiles may predate running support — backfill the fields
  function ensureRunFields() {
    if (!profile) return;
    if (!profile.runs) profile.runs = [];
    if (!profile.runState) profile.runState = { nextSessionIndex: 0 };
    if (!profile.settings.distanceUnit) profile.settings.distanceUnit = 'km';
  }

  // ---------------------------------------------------------------- bootstrap
  function init() {
    profile = Storage.getCurrentProfile();
    if (profile) ensureRunFields();
    renderChrome();
    if (!profile) { renderOnboarding(); return; }
    render();
    registerSW();
  }

  function renderChrome() {
    const app = $('#app');
    app.innerHTML = '';
    app.appendChild(el('header', { class: 'topbar' }, [
      el('div', { class: 'brand' }, ['🏋️ Workout Tracker']),
      el('button', { class: 'profile-btn', id: 'profileBtn', onclick: openProfiles },
        [profile ? profile.name : 'Profile']),
    ]));
    app.appendChild(el('main', { id: 'view' }));
    app.appendChild(el('nav', { class: 'tabbar', id: 'tabbar' },
      TABS.map(([id, label, icon]) => el('button', {
        class: 'tab' + (tab === id ? ' active' : ''),
        onclick: () => { tab = id; render(); },
      }, [el('span', { class: 'ti' }, [icon]), el('span', {}, [label])]))));
  }

  function render() {
    if (!profile) { renderOnboarding(); return; }
    $('#profileBtn').textContent = profile.name;
    $$('#tabbar .tab').forEach((b, i) => {
      b.classList.toggle('active', TABS[i][0] === tab);
    });
    const v = $('#view');
    v.innerHTML = '';
    if (tab === 'workout') renderWorkout(v);
    else if (tab === 'run') renderRun(v);
    else if (tab === 'history') renderHistory(v);
    else if (tab === 'progress') renderProgress(v);
    else if (tab === 'settings') renderSettings(v);
  }

  // --------------------------------------------------------------- onboarding
  function renderOnboarding() {
    const v = $('#view') || (function () { renderChrome(); return $('#view'); })();
    v.innerHTML = '';
    v.appendChild(el('div', { class: 'card center' }, [
      el('h2', {}, ['Welcome 👋']),
      el('p', { class: 'muted' }, ['Create a profile to start tracking your 5×5 workouts. Your data stays on this device — export anytime.']),
      el('input', { id: 'newName', class: 'input', placeholder: 'Your name', maxlength: '40' }),
      el('button', { class: 'btn primary block', onclick: () => {
        const name = ($('#newName').value || '').trim() || 'Lifter';
        profile = Storage.createProfile(name);
        renderChrome(); render();
      } }, ['Create profile']),
      el('div', { class: 'hr' }),
      el('button', { class: 'btn block', onclick: () => importProfileFile() }, ['Import a profile backup (.json)']),
    ]));
  }

  // ----------------------------------------------------------------- workout
  function renderWorkout(v) {
    if (!active) {
      const next = Program.buildNextWorkout(profile);
      const last = profile.workouts[profile.workouts.length - 1];
      v.appendChild(el('div', { class: 'card' }, [
        el('div', { class: 'row between' }, [
          el('h2', {}, ['Workout ' + next.name]),
          el('span', { class: 'pill' }, [next.exercises.length + ' exercises']),
        ]),
        last ? el('p', { class: 'muted small' }, ['Last: Workout ' + last.name + ' · ' + fmtDate(last.date)]) : el('p', { class: 'muted small' }, ['Your first workout!']),
        el('ul', { class: 'preview' }, next.exercises.map((ex) =>
          el('li', {}, [el('span', {}, [ex.name]), el('span', { class: 'muted' }, [ex.targetSets + '×' + ex.targetReps + ' · ' + fmtW(ex.weight)])]))),
        el('button', { class: 'btn primary block big', onclick: () => { active = next; render(); } }, ['Start Workout ' + next.name]),
      ]));
      renderBodyWeightCard(v);
      return;
    }

    // active workout
    v.appendChild(el('div', { class: 'row between sticky-h' }, [
      el('h2', {}, ['Workout ' + active.name]),
      el('button', { class: 'btn ghost small', onclick: cancelWorkout }, ['Cancel']),
    ]));

    active.exercises.forEach((ex, exIdx) => v.appendChild(exerciseCard(ex, exIdx)));

    v.appendChild(el('div', { id: 'timerBar', class: 'timer-bar hidden' }));
    v.appendChild(el('button', { class: 'btn primary block big', onclick: finishWorkout }, ['Finish & Save']));

    // restore the rest timer if it's still running after a re-render
    if (Timer.isRunning()) { showTimerBar(); updateTimerBar(Timer.remaining()); }
    else document.body.classList.remove('timer-active');
  }

  function exerciseCard(ex, exIdx) {
    const breakdown = Program.platesPerSide(ex.weight, profile.settings);
    const plateStr = breakdown.perSide.length
      ? breakdown.perSide.map((p) => p.count + '×' + p.plate).join('  ') + (breakdown.leftover ? '  (+' + breakdown.leftover + ' short)' : '')
      : 'empty bar';

    const setRow = el('div', { class: 'sets' });
    ex.sets.forEach((s, i) => setRow.appendChild(setCircle(ex, exIdx, i, s)));

    const warm = (ex.warmups && ex.warmups.length)
      ? el('details', { class: 'warmups' }, [
          el('summary', {}, ['Warmup (' + ex.warmups.length + ' sets)']),
          el('ul', {}, ex.warmups.map((wu) => el('li', {}, [fmtW(wu.weight) + ' × ' + wu.reps])))])
      : null;

    return el('div', { class: 'card exercise' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, [ex.name]),
        el('div', { class: 'weight-edit' }, [
          el('button', { class: 'stepper', onclick: () => bumpWeight(exIdx, -smallStep()) }, ['–']),
          el('span', { class: 'weight' }, [fmtW(ex.weight)]),
          el('button', { class: 'stepper', onclick: () => bumpWeight(exIdx, smallStep()) }, ['+']),
        ]),
      ]),
      el('div', { class: 'muted small plates' }, ['Per side: ' + plateStr]),
      warm,
      setRow,
      el('div', { class: 'muted small' }, [ex.targetSets + '×' + ex.targetReps + ' target · tap a set to log, tap again for fewer reps']),
    ]);
  }

  function setCircle(ex, exIdx, setIdx, s) {
    let cls = 'set';
    let label = String(s.target);
    if (s.done) {
      if (s.reps >= s.target) { cls += ' ok'; }
      else if (s.reps > 0) { cls += ' partial'; }
      else { cls += ' miss'; }
      label = String(s.reps);
    }
    return el('button', { class: cls, onclick: () => tapSet(exIdx, setIdx) }, [label]);
  }

  // tap cycle: untapped -> target reps (done) -> target-1 -> ... -> 0 -> untapped
  function tapSet(exIdx, setIdx) {
    const ex = active.exercises[exIdx];
    const s = ex.sets[setIdx];
    if (!s.done) { s.done = true; s.reps = s.target; startRest('normal'); }
    else if (s.reps > 0) { s.reps -= 1; if (s.reps < s.target) {/* partial */} }
    else { s.done = false; s.reps = null; }
    persistActive();
    render();
  }

  function bumpWeight(exIdx, delta) {
    const ex = active.exercises[exIdx];
    ex.weight = Math.max(profile.settings.barWeight, Math.round((ex.weight + delta) * 100) / 100);
    ex.warmups = profile.settings.warmupEnabled ? Program.warmupSets(ex.weight, profile.settings) : [];
    render();
  }

  function smallStep() { return Program.smallestPair(profile.settings); }

  function startRest(kind) {
    const secs = profile.settings.restSeconds[kind] || profile.settings.restSeconds.normal;
    Timer.start(secs, updateTimerBar, playAsleep());
    showTimerBar();
  }

  function showTimerBar() {
    const bar = $('#timerBar');
    if (!bar) return;
    bar.classList.remove('hidden');
    document.body.classList.add('timer-active');
  }

  function hideTimerBar() {
    const bar = $('#timerBar');
    if (bar) bar.classList.add('hidden');
    document.body.classList.remove('timer-active');
  }

  function updateTimerBar(remaining, total) {
    const bar = $('#timerBar');
    if (!bar) return;
    bar.classList.remove('hidden');
    if (remaining <= 0) {
      bar.innerHTML = '';
      bar.appendChild(el('div', { class: 'timer-done' }, ['Rest complete — go!']));
      setTimeout(hideTimerBar, 4000);
      return;
    }
    const mm = Math.floor(remaining / 60), ss = remaining % 60;
    bar.innerHTML = '';
    bar.appendChild(el('div', { class: 'timer-row' }, [
      el('button', { class: 'btn ghost small', onclick: () => { Timer.addSeconds(-15); } }, ['−15s']),
      el('div', { class: 'timer-clock' }, [mm + ':' + (ss < 10 ? '0' : '') + ss]),
      el('button', { class: 'btn ghost small', onclick: () => { Timer.addSeconds(15); } }, ['+15s']),
      el('button', { class: 'btn ghost small', onclick: () => { Timer.stop(); hideTimerBar(); } }, ['Skip']),
    ]));
  }

  function cancelWorkout() {
    if (!confirm('Discard this workout?')) return;
    Timer.stop();
    hideTimerBar();
    active = null;
    clearActivePersist();
    render();
  }

  function finishWorkout() {
    const anyLogged = active.exercises.some((ex) => ex.sets.some((s) => s.done));
    if (!anyLogged && !confirm('No sets logged. Save anyway?')) return;
    Timer.stop();
    hideTimerBar();

    const session = {
      id: Storage.uid(),
      name: active.name,
      date: new Date().toISOString(),
      exercises: active.exercises.map((ex) => ({
        name: ex.name,
        targetReps: ex.targetReps,
        weight: ex.weight,
        sets: ex.sets.map((s) => ({ reps: s.done ? s.reps : 0, weight: ex.weight, done: !!s.done })),
      })),
      bodyWeight: latestBodyWeight(),
    };
    const changes = Program.applyResults(profile, session);
    profile.workouts.push(session);
    save();
    active = null;
    clearActivePersist();
    showSummary(session, changes);
  }

  function showSummary(session, changes) {
    const v = $('#view');
    v.innerHTML = '';
    v.appendChild(el('div', { class: 'card' }, [
      el('h2', {}, ['Workout ' + session.name + ' saved ✅']),
      el('p', { class: 'muted small' }, [fmtDate(session.date)]),
      el('div', {}, changes.map((c) => {
        if (c.type === 'progress') return el('div', { class: 'change up' }, ['▲ ' + c.name + ': ' + fmtW(c.from) + ' → ' + fmtW(c.to)]);
        if (c.type === 'deload') return el('div', { class: 'change down' }, ['▼ ' + c.name + ' deload: ' + fmtW(c.from) + ' → ' + fmtW(c.to) + ' (failed ' + c.fails + '×)']);
        return el('div', { class: 'change flat' }, ['• ' + c.name + ': repeat ' + fmtW(c.weight) + ' (' + c.fails + ' fail' + (c.fails > 1 ? 's' : '') + ')']);
      })),
      el('p', { class: 'muted small' }, ['Next time: Workout ' + profile.state.nextWorkout]),
      el('button', { class: 'btn primary block', onclick: () => { tab = 'workout'; render(); } }, ['Done']),
    ]));
  }

  // -------------------------------------------------------------- body weight
  function latestBodyWeight() {
    const bw = profile.bodyWeights;
    return bw.length ? bw[bw.length - 1].weight : null;
  }

  function renderBodyWeightCard(v) {
    const last = latestBodyWeight();
    v.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, ['Body weight']),
        el('span', { class: 'muted' }, [last ? fmtW(last) : 'not logged']),
      ]),
      el('div', { class: 'row gap' }, [
        el('input', { id: 'bwInput', class: 'input', type: 'number', step: '0.1', inputmode: 'decimal', placeholder: 'Today (' + unit() + ')' }),
        el('button', { class: 'btn', onclick: () => {
          const val = parseFloat($('#bwInput').value);
          if (!val) return;
          const today = new Date().toISOString().slice(0, 10);
          const existing = profile.bodyWeights.find((b) => b.date === today);
          if (existing) existing.weight = val; else profile.bodyWeights.push({ date: today, weight: val });
          profile.bodyWeights.sort((a, b) => (a.date < b.date ? -1 : 1));
          save(); render();
        } }, ['Log']),
      ]),
    ]));
  }

  // --------------------------------------------------------------------- run
  function renderRun(v) {
    if (activeRun) { renderActiveRun(v); return; }

    const idx = profile.runState.nextSessionIndex || 0;
    const total = RunProgram.totalSessions();
    const done = Math.min(idx, total);
    const finishedProgram = idx >= total;
    const sel = RunProgram.getSession(Math.min(idx, total - 1));

    // C25K card
    const sessionPicker = el('select', { class: 'input', id: 'c25kPick' },
      RunProgram.LIST.map((s) => {
        const o = el('option', { value: s.index }, ['Week ' + s.week + ' · Day ' + s.day + (s.index < done ? ' ✓' : '')]);
        if (s.index === Math.min(idx, total - 1)) o.selected = true;
        return o;
      }));

    v.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h2', {}, ['Couch to 5K']),
        el('span', { class: 'pill' }, [done + ' / ' + total + ' done']),
      ]),
      el('div', { class: 'progressbar' }, [el('div', { class: 'progressbar-fill', style: 'width:' + Math.round((done / total) * 100) + '%' })]),
      finishedProgram
        ? el('p', { class: 'muted' }, ['🎉 Program complete! Pick any session to repeat, or log a custom run below.'])
        : el('p', { class: 'muted small' }, ['Next: Week ' + sel.week + ' · Day ' + sel.day]),
      el('label', { class: 'field' }, [el('span', {}, ['Session']), sessionPicker]),
      (function () {
        const picked = RunProgram.getSession(Math.min(idx, total - 1));
        const dur = RunProgram.sessionDuration(picked);
        return el('div', { class: 'run-summary', id: 'runSummary' }, [
          el('div', {}, [picked.summary]),
          el('div', { class: 'muted small' }, ['Total ~' + Math.round(dur / 60) + ' min (incl. 5-min warm-up & cool-down)']),
        ]);
      })(),
      el('button', { class: 'btn primary block big', onclick: () => {
        const i = parseInt($('#c25kPick').value, 10) || 0;
        startGuidedRun(i);
      } }, ['Start guided run']),
    ]));

    // update summary when picker changes
    sessionPicker.addEventListener('change', () => {
      const s = RunProgram.getSession(parseInt(sessionPicker.value, 10) || 0);
      const sum = $('#runSummary');
      if (sum) {
        sum.innerHTML = '';
        sum.appendChild(el('div', {}, [s.summary]));
        sum.appendChild(el('div', { class: 'muted small' }, ['Total ~' + Math.round(RunProgram.sessionDuration(s) / 60) + ' min (incl. warm-up & cool-down)']));
      }
    });

    // custom run logger
    v.appendChild(el('div', { class: 'card' }, [
      el('h3', {}, ['Log a custom run']),
      el('div', { class: 'row gap' }, [
        el('label', { class: 'field grow' }, [el('span', {}, ['Distance (' + distUnit() + ')']),
          el('input', { id: 'runDist', class: 'input', type: 'number', step: 'any', inputmode: 'decimal', placeholder: '5.0' })]),
        el('label', { class: 'field grow' }, [el('span', {}, ['Time (min:sec)']),
          el('input', { id: 'runTime', class: 'input', type: 'text', inputmode: 'numeric', placeholder: '30:00' })]),
      ]),
      el('label', { class: 'field' }, [el('span', {}, ['Notes (optional)']),
        el('input', { id: 'runNotes', class: 'input', placeholder: 'How did it feel?' })]),
      el('button', { class: 'btn block', onclick: saveCustomRun }, ['Save run']),
    ]));

    // recent runs
    if (profile.runs.length) {
      const recent = profile.runs.slice().reverse().slice(0, 5);
      v.appendChild(el('div', { class: 'card' }, [
        el('h3', {}, ['Recent runs']),
        el('ul', { class: 'preview' }, recent.map((r) => el('li', {}, [
          el('span', {}, [runLabel(r)]),
          el('span', { class: 'muted' }, [fmtDate(r.date)]),
        ]))),
      ]));
    }
  }

  function parseTimeToSeconds(str) {
    if (!str) return null;
    str = String(str).trim();
    if (str.indexOf(':') >= 0) {
      const parts = str.split(':').map((x) => parseInt(x, 10) || 0);
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return parts[0] * 60 + parts[1];
    }
    const m = parseFloat(str);
    return isNaN(m) ? null : Math.round(m * 60); // bare number = minutes
  }

  function saveCustomRun() {
    const dist = parseFloat($('#runDist').value);
    const secs = parseTimeToSeconds($('#runTime').value);
    if (!dist && !secs) { alert('Enter a distance and/or time.'); return; }
    profile.runs.push({
      id: Storage.uid(),
      kind: 'custom',
      date: new Date().toISOString(),
      distance: dist || null,
      durationSec: secs || null,
      notes: ($('#runNotes').value || '').trim(),
    });
    profile.runs.sort((a, b) => (a.date < b.date ? -1 : 1));
    save();
    render();
  }

  function runLabel(r) {
    if (r.kind === 'c25k') {
      return 'C25K W' + r.week + 'D' + r.day + (r.durationSec ? ' · ' + RunProgram.fmtMMSS(r.durationSec) : '');
    }
    const parts = [];
    if (r.distance) parts.push(fmtDist(r.distance));
    if (r.durationSec) parts.push(RunProgram.fmtMMSS(r.durationSec));
    if (r.distance && r.durationSec) parts.push(fmtPace(r.distance, r.durationSec));
    return parts.join(' · ') || 'Run';
  }

  // ---- guided run player ----
  function startGuidedRun(sessionIndex) {
    const session = RunProgram.getSession(sessionIndex);
    activeRun = { index: sessionIndex, week: session.week, day: session.day, startedISO: new Date().toISOString() };
    RunPlayer.load(session.intervals, {
      onTick: updateRunUI,
      onIntervalChange: updateRunUI,
      onComplete: onRunComplete,
    }, { playAsleep: playAsleep(), title: 'Couch to 5K · Week ' + session.week + ' Day ' + session.day });
    render();
    RunPlayer.start();
  }

  function renderActiveRun(v) {
    const session = RunProgram.getSession(activeRun.index);
    v.appendChild(el('div', { class: 'row between' }, [
      el('h2', {}, ['Week ' + session.week + ' · Day ' + session.day]),
      el('button', { class: 'btn ghost small', onclick: cancelRun }, ['Stop']),
    ]));
    v.appendChild(el('div', { class: 'run-stage', id: 'runStage' }, [
      el('div', { class: 'run-phase', id: 'runPhase' }, ['Warm up']),
      el('div', { class: 'run-clock', id: 'runClock' }, ['0:00']),
      el('div', { class: 'run-next muted', id: 'runNext' }, ['']),
      el('div', { class: 'run-prog muted small', id: 'runProg' }, ['']),
    ]));
    v.appendChild(el('div', { class: 'run-controls' }, [
      el('button', { class: 'btn', 'aria-label': 'Back to previous interval', onclick: () => { RunPlayer.back(); } }, ['◂ Back']),
      el('button', { class: 'btn', id: 'runPause', onclick: () => { RunPlayer.togglePause(); } }, ['Pause']),
      el('button', { class: 'btn', onclick: () => { RunPlayer.skip(); } }, ['Skip ▸']),
    ]));
    v.appendChild(el('button', { class: 'btn primary block', onclick: finishRunEarly }, ['Finish']));
    // populate immediately
    updateRunUI(RunPlayer.snapshot());
  }

  function updateRunUI(snap) {
    if (!snap || !snap.interval) return;
    const stage = $('#runStage');
    if (stage) stage.className = 'run-stage phase-' + snap.interval.type + (snap.paused ? ' paused' : '');
    const phase = $('#runPhase');
    if (phase) phase.textContent = RunProgram.intervalLabel(snap.interval.type) + (snap.paused ? ' (paused)' : '');
    const clock = $('#runClock');
    if (clock) clock.textContent = RunProgram.fmtMMSS(snap.remaining);
    const next = $('#runNext');
    if (next) {
      const session = RunProgram.getSession(activeRun.index);
      const nx = session.intervals[snap.index + 1];
      next.textContent = nx ? ('Next: ' + RunProgram.intervalLabel(nx.type) + ' ' + RunProgram.fmtMMSS(nx.seconds)) : 'Last interval — finish strong!';
    }
    const prog = $('#runProg');
    if (prog) prog.textContent = 'Interval ' + (snap.index + 1) + ' / ' + snap.total + ' · total ' + RunProgram.fmtMMSS(snap.elapsed) + ' / ' + RunProgram.fmtMMSS(RunPlayer.totalDuration());
    const pauseBtn = $('#runPause');
    if (pauseBtn) pauseBtn.textContent = snap.paused ? 'Resume' : 'Pause';
  }

  function onRunComplete() {
    saveRun(true);
  }

  function finishRunEarly() {
    if (!confirm('Finish this run now and save it?')) return;
    saveRun(false);
  }

  function cancelRun() {
    if (!confirm('Stop and discard this run?')) return;
    RunPlayer.stop();
    activeRun = null;
    render();
  }

  function saveRun(completed) {
    const snap = RunPlayer.snapshot();
    const elapsed = Math.round(snap.elapsed || RunPlayer.totalDuration());
    RunPlayer.stop();
    const session = RunProgram.getSession(activeRun.index);
    profile.runs.push({
      id: Storage.uid(),
      kind: 'c25k',
      date: new Date().toISOString(),
      week: session.week,
      day: session.day,
      sessionIndex: activeRun.index,
      durationSec: elapsed,
      completed: !!completed,
    });
    profile.runs.sort((a, b) => (a.date < b.date ? -1 : 1));
    // advance the plan only if this was the current "next" session and completed
    if (completed && activeRun.index === (profile.runState.nextSessionIndex || 0)) {
      profile.runState.nextSessionIndex = Math.min(RunProgram.totalSessions(), activeRun.index + 1);
    }
    save();
    activeRun = null;
    showRunSummary(session, elapsed, completed);
  }

  function showRunSummary(session, elapsed, completed) {
    const v = $('#view');
    v.innerHTML = '';
    v.appendChild(el('div', { class: 'card center' }, [
      el('h2', {}, [completed ? 'Run complete ✅' : 'Run saved']),
      el('p', {}, ['Week ' + session.week + ' · Day ' + session.day]),
      el('p', { class: 'muted' }, ['Time: ' + RunProgram.fmtMMSS(elapsed)]),
      profile.runState.nextSessionIndex < RunProgram.totalSessions()
        ? el('p', { class: 'muted small' }, ['Next: Week ' + RunProgram.getSession(profile.runState.nextSessionIndex).week + ' · Day ' + RunProgram.getSession(profile.runState.nextSessionIndex).day])
        : el('p', { class: 'muted small' }, ['🎉 You finished the whole program!']),
      el('button', { class: 'btn primary block', onclick: () => { render(); } }, ['Done']),
    ]));
  }

  // ----------------------------------------------------------------- history
  function renderHistory(v) {
    const lifts = (profile.workouts || []).map((w) => ({ type: 'lift', date: w.date, data: w }));
    const runs = (profile.runs || []).map((r) => ({ type: 'run', date: r.date, data: r }));
    const all = lifts.concat(runs).sort((a, b) => (a.date < b.date ? 1 : -1)); // newest first

    if (!all.length) {
      v.appendChild(el('div', { class: 'card center' }, [el('p', { class: 'muted' }, ['No workouts yet.'])]));
      return;
    }
    v.appendChild(el('div', { class: 'row between' }, [
      el('h2', {}, ['History']),
      el('span', { class: 'pill' }, [lifts.length + ' lifts · ' + runs.length + ' runs']),
    ]));
    all.forEach((item) => v.appendChild(item.type === 'lift' ? liftHistoryCard(item.data) : runHistoryCard(item.data)));
  }

  function liftHistoryCard(w) {
    const top = w.exercises.map((ex) => {
      const best = ex.sets.reduce((m, s) => (s.weight > m ? s.weight : m), 0);
      return el('li', {}, [
        el('span', {}, [ex.name]),
        el('span', { class: 'muted' }, [fmtW(best) + ' · ' + ex.sets.map((s) => s.done ? s.reps : '–').join('/')]),
      ]);
    });
    return el('details', { class: 'card hist' }, [
      el('summary', {}, [
        el('span', { class: 'badge' }, [w.name]),
        el('span', {}, [' ' + fmtDate(w.date)]),
        w.bodyWeight ? el('span', { class: 'muted right' }, ['BW ' + fmtW(w.bodyWeight)]) : null,
      ]),
      el('ul', { class: 'preview' }, top),
      el('button', { class: 'btn ghost small', onclick: () => { if (confirm('Delete this workout?')) { profile.workouts = profile.workouts.filter((x) => x.id !== w.id); save(); render(); } } }, ['Delete']),
    ]);
  }

  function runHistoryCard(r) {
    return el('details', { class: 'card hist' }, [
      el('summary', {}, [
        el('span', { class: 'badge run' }, ['🏃']),
        el('span', {}, [' ' + fmtDate(r.date)]),
        el('span', { class: 'muted right' }, [runLabel(r)]),
      ]),
      el('ul', { class: 'preview' }, [
        el('li', {}, [el('span', {}, [r.kind === 'c25k' ? 'Couch to 5K' : 'Custom run']), el('span', { class: 'muted' }, [runLabel(r)])]),
        r.notes ? el('li', {}, [el('span', { class: 'muted' }, [r.notes])]) : null,
      ]),
      el('button', { class: 'btn ghost small', onclick: () => { if (confirm('Delete this run?')) { profile.runs = profile.runs.filter((x) => x.id !== r.id); save(); render(); } } }, ['Delete']),
    ]);
  }

  // ---------------------------------------------------------------- progress
  function renderProgress(v) {
    const exNames = Program.CORE_EXERCISES.slice();
    // include any accessory exercises seen in history
    profile.workouts.forEach((w) => w.exercises.forEach((ex) => { if (exNames.indexOf(ex.name) === -1) exNames.push(ex.name); }));

    const sel = el('select', { class: 'input', onchange: (e) => drawExercise(e.target.value) }, exNames.map((n) => el('option', { value: n }, [n])));
    v.appendChild(el('div', { class: 'card' }, [
      el('h2', {}, ['Progress']),
      sel,
      el('canvas', { id: 'exChart', class: 'chart' }),
      el('div', { class: 'muted small', id: 'exStat' }),
    ]));

    v.appendChild(el('div', { class: 'card' }, [
      el('h3', {}, ['Body weight']),
      el('canvas', { id: 'bwChart', class: 'chart' }),
    ]));

    // running
    const c25kDone = Math.min(profile.runState ? (profile.runState.nextSessionIndex || 0) : 0, RunProgram.totalSessions());
    v.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'row between' }, [
        el('h3', {}, ['Running pace']),
        el('span', { class: 'muted small' }, ['min/' + distUnit()]),
      ]),
      el('canvas', { id: 'runChart', class: 'chart' }),
      el('div', { class: 'muted small', id: 'runStat' }, [
        (profile.runs || []).length + ' runs logged · C25K ' + c25kDone + '/' + RunProgram.totalSessions() + ' sessions',
      ]),
    ]));

    drawExercise(exNames[0]);
    drawBodyWeight();
    drawRuns();
  }

  function drawRuns() {
    const pts = (profile.runs || [])
      .filter((r) => r.kind === 'custom' && r.distance && r.durationSec)
      .map((r) => ({ x: new Date(r.date).getTime(), y: (r.durationSec / r.distance) / 60, date: r.date }));
    const canvas = $('#runChart');
    if (canvas) Charts.drawLineChart(canvas, pts, {
      color: '#ff9f0a',
      xLabels: pts.length ? [fmtDate(pts[0].date), fmtDate(pts[pts.length - 1].date)] : null,
      format: (p) => [fmtDate(p.date), RunProgram.fmtMMSS(p.y * 60) + '/' + distUnit()],
    });
  }

  function drawExercise(name) {
    const pts = [];
    profile.workouts.forEach((w) => {
      const ex = w.exercises.find((e) => e.name === name);
      if (!ex) return;
      const top = ex.sets.reduce((m, s) => (s.weight > m ? s.weight : m), 0);
      if (top > 0) pts.push({ x: new Date(w.date).getTime(), y: top, date: w.date });
    });
    const canvas = $('#exChart');
    if (canvas) Charts.drawLineChart(canvas, pts, {
      color: '#4f8cff',
      xLabels: pts.length ? [fmtDate(pts[0].date), fmtDate(pts[pts.length - 1].date)] : null,
      format: (p) => [fmtDate(p.date), fmtW(p.y)],
    });
    const stat = $('#exStat');
    if (stat && pts.length) {
      const max = Math.max.apply(null, pts.map((p) => p.y));
      stat.textContent = pts.length + ' sessions · top set max ' + fmtW(max) + ' · current ' + fmtW(pts[pts.length - 1].y);
    } else if (stat) stat.textContent = '';
  }

  function drawBodyWeight() {
    const pts = profile.bodyWeights.map((b) => ({ x: new Date(b.date).getTime(), y: b.weight, date: b.date }));
    const canvas = $('#bwChart');
    if (canvas) Charts.drawLineChart(canvas, pts, {
      color: '#34c759',
      xLabels: pts.length ? [fmtDate(pts[0].date), fmtDate(pts[pts.length - 1].date)] : null,
      format: (p) => [fmtDate(p.date), fmtW(p.y)],
    });
  }

  // ----------------------------------------------------------------- settings
  function renderSettings(v) {
    const s = profile.settings;
    v.appendChild(el('div', { class: 'card' }, [
      el('h2', {}, ['Settings']),
      settingSelect('Weight units', s.unit, [['lbs', 'Pounds (lbs)'], ['kg', 'Kilograms (kg)']], (val) => {
        if (val === s.unit) return;
        convertUnits(val); save(); render();
      }),
      settingSelect('Run distance units', s.distanceUnit || 'km', [['km', 'Kilometers (km)'], ['mi', 'Miles (mi)']], (val) => {
        s.distanceUnit = val; save(); render();
      }),
      checkboxField('Sound while phone is asleep', playAsleep(), (val) => { s.soundWhileAsleep = val; save(); }),
      el('div', { class: 'muted small' }, ['Run cues and the rest timer keep sounding with the screen locked. This may pause music from other apps; turn it off to keep your music playing.']),
      numberField('Bar weight (' + s.unit + ')', s.barWeight, (val) => { s.barWeight = val; save(); }),
      el('div', { class: 'hr' }),
      el('h3', {}, ['Current working weights']),
      ...Program.CORE_EXERCISES.map((n) => numberField(n, profile.state.exercises[n] ? profile.state.exercises[n].weight : 0, (val) => {
        profile.state.exercises[n] = profile.state.exercises[n] || { fails: 0 };
        profile.state.exercises[n].weight = val; save();
      })),
      el('div', { class: 'hr' }),
      el('h3', {}, ['Progression increment']),
      ...Program.CORE_EXERCISES.map((n) => numberField(n, s.increments[n], (val) => { s.increments[n] = val; save(); })),
      el('div', { class: 'hr' }),
      el('h3', {}, ['Deload & rest']),
      numberField('Failures before deload', s.deloadFailures, (val) => { s.deloadFailures = val; save(); }),
      numberField('Deload drop (%)', s.deloadPercent, (val) => { s.deloadPercent = val; save(); }),
      numberField('Rest timer (seconds)', s.restSeconds.normal, (val) => { s.restSeconds.normal = val; save(); }),
      checkboxField('Show warmup sets', s.warmupEnabled, (val) => { s.warmupEnabled = val; save(); }),
      el('div', { class: 'hr' }),
      el('h3', {}, ['Next workout']),
      settingSelect('Next is', profile.state.nextWorkout, [['A', 'Workout A'], ['B', 'Workout B']], (val) => { profile.state.nextWorkout = val; save(); }),
    ]));

    v.appendChild(platesCard());

    v.appendChild(el('div', { class: 'card' }, [
      el('h3', {}, ['Data']),
      el('button', { class: 'btn block', onclick: () => IO.exportProfileJSON(profile) }, ['Export this profile (.json)']),
      el('button', { class: 'btn block', onclick: () => importStrongLiftsFile() }, ['Import StrongLifts CSV']),
      el('button', { class: 'btn block', onclick: () => importProfileFile() }, ['Import profile backup (.json)']),
    ]));
  }

  // Plates panel: add a plate of any weight and set how many you own.
  function platesCard() {
    const s = profile.settings;
    // migrate legacy number arrays -> { w, count }
    s.plates = Program.normalizePlates(s.plates).map((p) => ({ w: p.w, count: p.count === Infinity ? 4 : p.count }));

    const list = el('div', { class: 'plate-list' });
    const card = el('div', { class: 'card' }, [
      el('h3', {}, ['Plates owned (' + s.unit + ')']),
      el('div', { class: 'muted small' }, ['Set how many of each plate you own (total, both sides). The bar loads pairs, so the calculator uses half.']),
      list,
      el('button', { class: 'btn small', onclick: () => {
        s.plates.push({ w: 0, count: 2 });
        save(); refresh();
      } }, ['+ Add plate']),
    ]);

    function commitSort() {
      s.plates = s.plates.filter((p) => p.w > 0).sort((a, b) => b.w - a.w);
    }

    function refresh() {
      list.innerHTML = '';
      s.plates.forEach((p, idx) => {
        const wInput = el('input', { class: 'input plate-w', type: 'number', step: 'any', inputmode: 'decimal', value: p.w || '' });
        wInput.addEventListener('change', () => { const v = parseFloat(wInput.value); p.w = isNaN(v) ? 0 : v; commitSort(); save(); refresh(); });
        list.appendChild(el('div', { class: 'plate-row' }, [
          el('div', { class: 'plate-wwrap' }, [wInput, el('span', { class: 'muted small' }, [s.unit])]),
          el('div', { class: 'plate-count' }, [
            el('button', { class: 'stepper', onclick: () => { p.count = Math.max(0, (p.count || 0) - 1); save(); refresh(); } }, ['–']),
            el('span', { class: 'pcount' }, [String(p.count || 0)]),
            el('button', { class: 'stepper', onclick: () => { p.count = (p.count || 0) + 1; save(); refresh(); } }, ['+']),
          ]),
          el('button', { class: 'btn ghost small', onclick: () => { s.plates.splice(idx, 1); save(); refresh(); } }, ['🗑']),
        ]));
      });
      if (!s.plates.length) list.appendChild(el('div', { class: 'muted small' }, ['No plates yet — add some.']));
    }

    refresh();
    return card;
  }

  function convertUnits(to) {
    const s = profile.settings;
    const conv = to === 'kg' ? Program.lbsToKg : Program.kgToLbs;
    const kgPlates = [{ w: 25, count: 4 }, { w: 20, count: 4 }, { w: 15, count: 2 }, { w: 10, count: 4 }, { w: 5, count: 4 }, { w: 2.5, count: 2 }, { w: 1.25, count: 2 }];
    const lbPlates = [{ w: 45, count: 4 }, { w: 35, count: 0 }, { w: 25, count: 4 }, { w: 10, count: 4 }, { w: 5, count: 4 }, { w: 2.5, count: 2 }];
    const r = (x) => Program.roundLoadable(conv(x), { unit: to, plates: to === 'kg' ? kgPlates : lbPlates });
    s.barWeight = to === 'kg' ? 20 : 45;
    s.plates = to === 'kg' ? kgPlates : lbPlates;
    Program.CORE_EXERCISES.forEach((n) => {
      if (profile.state.exercises[n]) profile.state.exercises[n].weight = r(profile.state.exercises[n].weight);
      if (s.increments[n] != null) s.increments[n] = conv(s.increments[n]);
      if (s.startingWeights[n] != null) s.startingWeights[n] = r(s.startingWeights[n]);
    });
    profile.bodyWeights.forEach((b) => { b.weight = Math.round(conv(b.weight) * 10) / 10; });
    s.unit = to;
  }

  // -------------------------------------------------------------- form helpers
  function numberField(label, value, onSave) {
    const input = el('input', { class: 'input', type: 'number', step: 'any', inputmode: 'decimal', value: value == null ? '' : value });
    input.addEventListener('change', () => { const v = parseFloat(input.value); if (!isNaN(v)) onSave(v); });
    return el('label', { class: 'field' }, [el('span', {}, [label]), input]);
  }
  function settingSelect(label, value, opts, onChange) {
    const sel = el('select', { class: 'input', onchange: (e) => onChange(e.target.value) },
      opts.map(([v, t]) => { const o = el('option', { value: v }, [t]); if (v === value) o.selected = true; return o; }));
    return el('label', { class: 'field' }, [el('span', {}, [label]), sel]);
  }
  function checkboxField(label, value, onChange) {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = !!value;
    cb.addEventListener('change', () => onChange(cb.checked));
    return el('label', { class: 'field row' }, [cb, el('span', {}, [label])]);
  }

  // ---------------------------------------------------------------- profiles
  function openProfiles() {
    const overlay = el('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) overlay.remove(); } });
    const sheet = el('div', { class: 'sheet' }, [
      el('h2', {}, ['Profiles']),
      el('div', { class: 'plist' }, Storage.listProfiles().map((p) => el('div', {
        class: 'prow' + (profile && p.id === profile.id ? ' active' : ''),
      }, [
        el('button', { class: 'prow-main', onclick: () => { RunPlayer.stop(); profile = Storage.setCurrentProfile(p.id); ensureRunFields(); overlay.remove(); renderChrome(); tab = 'workout'; active = null; activeRun = null; render(); } },
          [el('strong', {}, [p.name]), el('span', { class: 'muted small' }, [' ' + (p.workouts ? p.workouts.length : 0) + ' workouts'])]),
        el('button', { class: 'btn ghost small', onclick: () => { if (Storage.listProfiles().length <= 1) { alert('Keep at least one profile.'); return; } if (confirm('Delete profile "' + p.name + '"? This cannot be undone.')) { Storage.deleteProfile(p.id); profile = Storage.getCurrentProfile(); overlay.remove(); renderChrome(); render(); } } }, ['🗑']),
      ]))),
      el('div', { class: 'hr' }),
      el('div', { class: 'row gap' }, [
        el('input', { id: 'addProfName', class: 'input', placeholder: 'New profile name' }),
        el('button', { class: 'btn primary', onclick: () => {
          const name = ($('#addProfName').value || '').trim() || 'Lifter';
          profile = Storage.createProfile(name);
          overlay.remove(); renderChrome(); tab = 'settings'; render();
        } }, ['Add']),
      ]),
    ]);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
  }

  function importProfileFile() {
    pickFile('.json,application/json', (text) => {
      try {
        const obj = JSON.parse(text);
        const p = Storage.importProfile(obj);
        profile = p; renderChrome(); tab = 'workout'; render();
        alert('Imported profile "' + p.name + '".');
      } catch (e) { alert('Could not import: ' + e.message); }
    });
  }

  function importStrongLiftsFile() {
    pickFile('.csv,text/csv', (text) => {
      try {
        const { workouts, bodyWeights } = IO.parseStrongLifts(text);
        if (!workouts.length) { alert('No workouts found in that CSV.'); return; }
        const merge = profile.workouts.length && confirm('Add ' + workouts.length + ' imported workouts to "' + profile.name + '"?\n\nOK = merge into this profile.\nCancel = create a NEW profile from the CSV.');
        let target = profile;
        if (!merge && profile.workouts.length) {
          target = Storage.createProfile('Imported ' + new Date().toISOString().slice(0, 10));
        }
        // de-dupe by date+name when merging
        const existing = new Set(target.workouts.map((w) => w.name + '|' + w.date.slice(0, 10)));
        workouts.forEach((w) => {
          const key = w.name + '|' + (w.date || '').slice(0, 10);
          if (existing.has(key)) return;
          target.workouts.push({
            id: Storage.uid(),
            name: w.name,
            date: (w.date || new Date().toISOString().slice(0, 10)) + 'T12:00:00.000Z',
            bodyWeight: w.bodyWeight,
            notes: w.notes,
            exercises: w.exercises.map((ex) => ({
              name: ex.name,
              targetReps: 5,
              weight: Math.max.apply(null, ex.sets.map((s) => s.weight || 0).concat(0)),
              sets: ex.sets,
            })),
          });
        });
        target.workouts.sort((a, b) => (a.date < b.date ? -1 : 1));
        // merge body weights
        const bwDates = new Set(target.bodyWeights.map((b) => b.date));
        bodyWeights.forEach((b) => { if (!bwDates.has(b.date)) target.bodyWeights.push(b); });
        target.bodyWeights.sort((a, b) => (a.date < b.date ? -1 : 1));
        IO.seedStateFromHistory(target);
        Storage.saveProfile(target);
        profile = Storage.setCurrentProfile(target.id);
        renderChrome(); tab = 'history'; render();
        alert('Imported ' + workouts.length + ' workouts.');
      } catch (e) { alert('Import failed: ' + e.message); }
    });
  }

  function pickFile(accept, cb) {
    const input = el('input', { type: 'file', accept });
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const f = input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => cb(reader.result);
      reader.readAsText(f);
    });
    document.body.appendChild(input);
    input.click();
    setTimeout(() => input.remove(), 1000);
  }

  // -------------------------------------------- persist in-progress workout
  const ACTIVE_KEY = 'workout-tracker:active';
  function persistActive() {
    try { localStorage.setItem(ACTIVE_KEY, JSON.stringify({ profileId: profile.id, active })); } catch (e) {}
  }
  function clearActivePersist() { try { localStorage.removeItem(ACTIVE_KEY); } catch (e) {} }
  function restoreActive() {
    try {
      const raw = localStorage.getItem(ACTIVE_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (obj && profile && obj.profileId === profile.id && obj.active) active = obj.active;
    } catch (e) {}
  }

  // ----------------------------------------------------------------- helpers
  function fmtDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function registerSW() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    init();
    restoreActive();
    if (active) render();
  });

  WT.App = { init };
})(window.WT = window.WT || {});
