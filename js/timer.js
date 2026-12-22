/* timer.js — rest timer between sets. Tick-based, survives screen sleep by
 * computing remaining time from a target timestamp. Beeps + vibrates at zero.
 * With playAsleep, the beep comes from an audio track so it sounds on a locked phone.
 */
(function (WT) {
  'use strict';

  let endAt = null;
  let intervalId = null;
  let onTick = null;
  let totalSeconds = 0;

  let background = false;
  let track = null;

  function msLeft() { return endAt - Date.now(); }

  // (re)build the audio track so its beep lands when the timer hits zero
  function startTrack() {
    if (track) track.stop();
    track = null;
    if (!background || msLeft() <= 0) return;
    track = WT.Sound.createTrack([{ at: msLeft() / 1000, type: 'rest' }], 'Rest timer');
    track.play();
  }

  const Timer = {
    start(seconds, tickCb, playAsleep) {
      this.stop();
      totalSeconds = seconds;
      endAt = Date.now() + seconds * 1000;
      onTick = tickCb;
      background = !!playAsleep;
      startTrack();
      const fire = () => {
        const remaining = Math.max(0, Math.round((endAt - Date.now()) / 1000));
        if (onTick && msLeft() > 0) onTick(Math.max(1, remaining), totalSeconds);
        if (msLeft() <= 0) {
          const covered = track && track.coversCue();
          if (covered) track = null; // let its beep finish playing
          this.stop();
          if (!covered) WT.Sound.beep('rest');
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
      startTrack();
    },

    stop() {
      if (intervalId) clearInterval(intervalId);
      intervalId = null;
      endAt = null;
      if (track) track.stop();
      track = null;
    },

    isRunning() { return endAt != null; },

    remaining() {
      if (endAt == null) return 0;
      return Math.max(0, Math.round((endAt - Date.now()) / 1000));
    },
  };

  WT.Timer = Timer;
})(window.WT = window.WT || {});
