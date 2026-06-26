/* runner.js — guided interval player for C25K sessions.
 * Timestamp-based so it stays accurate across screen sleep. Fires callbacks;
 * the view updates DOM in place (no full re-render) to keep timing smooth.
 */
(function (WT) {
  'use strict';

  function beep(freq, dur) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.value = freq || 880;
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (dur || 0.4));
      o.start(); o.stop(ctx.currentTime + (dur || 0.4));
    } catch (e) { /* ignore */ }
  }

  function cue(type) {
    // higher double-beep for RUN, single lower beep for walk/cooldown
    if (type === 'run') { beep(990, 0.25); setTimeout(() => beep(990, 0.25), 280); }
    else { beep(520, 0.45); }
    if (navigator.vibrate) navigator.vibrate(type === 'run' ? [180, 90, 180] : [220]);
  }

  let intervals = [], idx = 0, endAt = null, paused = false, pausedRemaining = 0, timerId = null, cbs = {};

  function curr() { return intervals[idx]; }
  function clearTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  function startInterval(silent) {
    endAt = Date.now() + curr().seconds * 1000;
    if (!silent) cue(curr().type);
    if (cbs.onIntervalChange) cbs.onIntervalChange(snapshot());
  }

  function advance() {
    idx++;
    if (idx >= intervals.length) {
      clearTimer(); endAt = null;
      if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]);
      beep(660, 0.6);
      if (cbs.onComplete) cbs.onComplete();
      return;
    }
    startInterval();
  }

  function remainingNow() {
    if (paused) return pausedRemaining;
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
    if (cbs.onTick) cbs.onTick(snapshot());
    if (!paused && remainingNow() <= 0) advance();
  }

  const Player = {
    load(ivs, callbacks) { intervals = ivs.slice(); cbs = callbacks || {}; idx = 0; paused = false; endAt = null; },
    start() {
      idx = 0; paused = false;
      clearTimer();
      startInterval(true); // first interval: no cue beyond UI
      timerId = setInterval(tick, 250);
      tick();
    },
    pause() { if (paused || endAt == null) return; pausedRemaining = remainingNow(); paused = true; if (cbs.onTick) cbs.onTick(snapshot()); },
    resume() { if (!paused) return; endAt = Date.now() + pausedRemaining * 1000; paused = false; if (cbs.onTick) cbs.onTick(snapshot()); },
    togglePause() { paused ? this.resume() : this.pause(); },
    skip() { if (endAt == null) return; advance(); },
    stop() { clearTimer(); endAt = null; idx = 0; paused = false; },
    isRunning() { return timerId != null; },
    snapshot,
    totalDuration() { return intervals.reduce((a, i) => a + i.seconds, 0); },
  };

  WT.RunPlayer = Player;
})(window.WT = window.WT || {});
