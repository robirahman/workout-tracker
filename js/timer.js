/* timer.js — rest timer between sets. Tick-based, survives screen sleep by
 * computing remaining time from a target timestamp. Beeps + vibrates at zero.
 */
(function (WT) {
  'use strict';

  let endAt = null;
  let intervalId = null;
  let onTick = null;
  let totalSeconds = 0;

  function audioBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      o.start();
      o.stop(ctx.currentTime + 0.6);
    } catch (e) { /* audio may be blocked; ignore */ }
  }

  const Timer = {
    start(seconds, tickCb) {
      this.stop();
      totalSeconds = seconds;
      endAt = Date.now() + seconds * 1000;
      onTick = tickCb;
      const fire = () => {
        const remaining = Math.max(0, Math.round((endAt - Date.now()) / 1000));
        if (onTick) onTick(remaining, totalSeconds);
        if (remaining <= 0) {
          this.stop();
          audioBeep();
          if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
          if (onTick) onTick(0, totalSeconds);
        }
      };
      fire();
      intervalId = setInterval(fire, 250);
    },

    addSeconds(delta) {
      if (endAt == null) return;
      endAt += delta * 1000;
      totalSeconds += delta;
    },

    stop() {
      if (intervalId) clearInterval(intervalId);
      intervalId = null;
      endAt = null;
    },

    isRunning() { return endAt != null; },

    remaining() {
      if (endAt == null) return 0;
      return Math.max(0, Math.round((endAt - Date.now()) / 1000));
    },
  };

  WT.Timer = Timer;
})(window.WT = window.WT || {});
