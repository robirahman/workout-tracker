/* runner.js — guided interval player for C25K sessions.
 * Timestamp-based so it stays accurate across screen sleep. Fires callbacks;
 * the view updates DOM in place (no full re-render) to keep timing smooth.
 */
(function (WT) {
  'use strict';

  function cue(type) {
    if (!(track && track.coversCue())) WT.Sound.beep(type);
    if (navigator.vibrate) navigator.vibrate({ run: [180, 90, 180], done: [200, 100, 200, 100, 200] }[type] || [220]);
  }

  let intervals = [], idx = 0, endAt = null, paused = false, pausedRemaining = 0, timerId = null, cbs = {};

  function curr() { return intervals[idx]; }
  function clearTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  // audio track (optional) whose timeline matches the session's
  let playAsleep = false, title = '', track = null;

  function startOf(i) {
    let t = 0;
    for (let k = 0; k < i; k++) t += intervals[k].seconds;
    return t;
  }
  function position() {
    const left = paused ? pausedRemaining : (endAt - Date.now()) / 1000;
    return startOf(idx) + curr().seconds - left;
  }

  function startTrack() {
    if (track) track.stop();
    track = null;
    if (!playAsleep) return;
    const cues = intervals.map((iv, i) => ({ at: startOf(i), type: iv.type })).slice(1);
    cues.push({ at: startOf(intervals.length), type: 'done' });
    track = WT.Sound.createTrack(cues, title, {
      play: () => { if (paused) Player.resume(); else if (catchUp(true) && track) { track.seek(position()); track.play(); } },
      pause: () => Player.pause(),
      previoustrack: () => Player.back(),
      nexttrack: () => Player.skip(),
    });
    track.play();
  }

  function complete() {
    clearTimer(); endAt = null; paused = false;
    cue('done');
    if (track && track.coversCue()) track = null; // let its final beep finish playing
    if (cbs.onComplete) cbs.onComplete();
  }

  // user-initiated jump to the start of interval i; stays paused if paused
  function jumpTo(i) {
    idx = i;
    if (idx >= intervals.length) {
      if (track) track.stop();
      track = null;
      complete();
      return;
    }
    endAt = Date.now() + curr().seconds * 1000;
    pausedRemaining = curr().seconds;
    if (track) track.seek(startOf(idx)); // the cue is at the start of the interval
    if (!paused) cue(curr().type);
    if (cbs.onIntervalChange) cbs.onIntervalChange(snapshot());
  }

  // time ran out: move to whichever interval we should be in by now. That can be
  // several ahead if the page was suspended while the phone slept.
  // Returns false if there is no session left to control.
  function catchUp(silent) {
    if (endAt == null) return false;
    if (paused || Date.now() < endAt) return true;
    while (Date.now() >= endAt) {
      idx++;
      if (idx >= intervals.length) { complete(); return false; }
      endAt += curr().seconds * 1000;
    }
    if (!silent) cue(curr().type);
    if (cbs.onIntervalChange) cbs.onIntervalChange(snapshot());
    return true;
  }

  function remainingNow() {
    if (paused) return Math.round(pausedRemaining);
    if (endAt == null) return 0;
    return Math.max(0, Math.round((endAt - Date.now()) / 1000));
  }

  function elapsedTotal() {
    // seconds elapsed across all completed + current intervals
    let done = 0;
    for (let i = 0; i < idx; i++) done += intervals[i].seconds;
    return done + (curr() ? curr().seconds - remainingNow() : 0);
  }

  function snapshot() {
    return {
      index: idx,
      total: intervals.length,
      interval: curr(),
      remaining: remainingNow(),
      paused: paused,
      elapsed: elapsedTotal(),
    };
  }

  function tick() {
    if (!catchUp()) return; // session finished
    if (track && !paused) track.sync(position());
    if (cbs.onTick) cbs.onTick(snapshot());
  }

  const Player = {
    load(ivs, callbacks, opts) {
      this.stop();
      playAsleep = !!(opts && opts.playAsleep); title = (opts && opts.title) || '';
      intervals = ivs.slice(); cbs = callbacks || {}; idx = 0;
    },
    start() {
      idx = 0; paused = false;
      clearTimer();
      endAt = Date.now() + curr().seconds * 1000; // first interval: no cue beyond UI
      startTrack();
      timerId = setInterval(tick, 250);
      tick();
    },
    // Controls catch up first: lock-screen buttons can arrive before tick() has
    // run on a page whose timers were suspended.
    pause() { if (paused || !catchUp(true)) return; pausedRemaining = Math.max(0, (endAt - Date.now()) / 1000); paused = true; if (track) track.pause(); if (cbs.onTick) cbs.onTick(snapshot()); },
    resume() { if (!paused) return; endAt = Date.now() + pausedRemaining * 1000; paused = false; if (track) { track.seek(position()); track.play(); } if (cbs.onTick) cbs.onTick(snapshot()); },
    togglePause() { paused ? this.resume() : this.pause(); },
    skip() { if (!catchUp(true)) return; jumpTo(idx + 1); },
    // go to the start of the previous interval (on the first one, restart it)
    back() { if (!catchUp(true)) return; jumpTo(Math.max(0, idx - 1)); },
    stop() { clearTimer(); if (track) track.stop(); track = null; endAt = null; idx = 0; paused = false; },
    isRunning() { return timerId != null; },
    snapshot,
    totalDuration() { return intervals.reduce((a, i) => a + i.seconds, 0); },
  };

  WT.RunPlayer = Player;
})(window.WT = window.WT || {});
