/* run-program.js — Couch to 5K (classic 9-week Cool Running plan).
 * 3 sessions/week = 27 sessions. Each session is a list of timed intervals.
 * Interval types: 'warmup' (brisk walk), 'run', 'walk', 'cooldown' (walk).
 */
(function (WT) {
  'use strict';

  const WU = () => ({ type: 'warmup', seconds: 300 });
  const CD = () => ({ type: 'cooldown', seconds: 300 });
  const R = (s) => ({ type: 'run', seconds: s });
  const W = (s) => ({ type: 'walk', seconds: s });
  function rep(n, segs) { const out = []; for (let i = 0; i < n; i++) segs.forEach((s) => out.push(Object.assign({}, s))); return out; }
  function session(summary, mid) { return { summary, intervals: [WU()].concat(mid, [CD()]) }; }

  // Weeks 1-4 and 7-9: all three sessions identical. Weeks 5-6: distinct per day.
  const WEEKS = [
    // Week 1 — run 60s / walk 90s × 8
    [ session('Run 60s / walk 90s × 8', rep(8, [R(60), W(90)])) ].concat([0, 0]),
    // Week 2 — run 90s / walk 2min × 6
    [ session('Run 90s / walk 2min × 6', rep(6, [R(90), W(120)])) ].concat([0, 0]),
    // Week 3 — 2× (run 90s, walk 90s, run 3min, walk 3min)
    [ session('2× (run 90s, walk 90s, run 3min, walk 3min)', rep(2, [R(90), W(90), R(180), W(180)])) ].concat([0, 0]),
    // Week 4 — 3,5,3,5 min runs
    [ session('Run 3min, 5min, 3min, 5min (walks between)', [R(180), W(90), R(300), W(150), R(180), W(90), R(300)]) ].concat([0, 0]),
    // Week 5 — three different sessions
    [
      session('Run 5min × 3 (3min walks)', [R(300), W(180), R(300), W(180), R(300)]),
      session('Run 8min × 2 (5min walk)', [R(480), W(300), R(480)]),
      session('Run 20min, no walking', [R(1200)]),
    ],
    // Week 6 — three different sessions
    [
      session('Run 5min, 8min, 5min (3min walks)', [R(300), W(180), R(480), W(180), R(300)]),
      session('Run 10min × 2 (3min walk)', [R(600), W(180), R(600)]),
      session('Run 25min, no walking', [R(1500)]),
    ],
    // Week 7 — run 25min
    [ session('Run 25min', [R(1500)]) ].concat([0, 0]),
    // Week 8 — run 28min
    [ session('Run 28min', [R(1680)]) ].concat([0, 0]),
    // Week 9 — run 30min (≈5K)
    [ session('Run 30min', [R(1800)]) ].concat([0, 0]),
  ];

  // expand the "same 3 sessions" weeks (where days 2 & 3 are the placeholder 0)
  function weekSessions(weekIdx) {
    const wk = WEEKS[weekIdx];
    if (wk[1] === 0) return [wk[0], wk[0], wk[0]];
    return wk;
  }

  // Flat list of all 27 sessions with week/day metadata.
  function buildList() {
    const list = [];
    for (let w = 0; w < WEEKS.length; w++) {
      const ss = weekSessions(w);
      for (let d = 0; d < 3; d++) {
        list.push({ index: list.length, week: w + 1, day: d + 1, summary: ss[d].summary, intervals: ss[d].intervals });
      }
    }
    return list;
  }

  const LIST = buildList();

  function totalSessions() { return LIST.length; }
  function getSession(index) { return LIST[Math.max(0, Math.min(LIST.length - 1, index))]; }
  function sessionDuration(s) { return s.intervals.reduce((a, i) => a + i.seconds, 0); }
  function runDuration(s) { return s.intervals.filter((i) => i.type === 'run').reduce((a, i) => a + i.seconds, 0); }

  function intervalLabel(type) {
    return { warmup: 'Warm up', run: 'RUN', walk: 'Walk', cooldown: 'Cool down' }[type] || type;
  }

  function fmtMMSS(secs) {
    secs = Math.max(0, Math.round(secs));
    const m = Math.floor(secs / 60), s = secs % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  WT.RunProgram = {
    LIST,
    totalSessions,
    getSession,
    sessionDuration,
    runDuration,
    intervalLabel,
    fmtMMSS,
  };
})(window.WT = window.WT || {});
