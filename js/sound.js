/* sound.js — cue sounds, including cues that keep playing with the phone asleep.
 *
 * Phones suspend page timers when the screen locks, so a beep fired from JS
 * arrives late or never. A track instead pre-renders the whole countdown as one
 * audio file (near-silence with beeps at the right moments) and hands it to the
 * OS media player, which carries on while the page is suspended.
 */
(function (WT) {
  'use strict';

  const RATE = 8000; // Hz, 16-bit mono
  const CHUNK_SECONDS = 60;

  // each cue: [frequency, start offset, duration]
  const CUES = {
    run: [[990, 0, 0.25], [990, 0.28, 0.25]],
    walk: [[520, 0, 0.45]],
    done: [[660, 0, 0.6]],
    rest: [[880, 0, 0.6]],
  };
  const notes = (type) => CUES[type] || CUES.walk;

  // immediate beep, for when no track is playing
  function beep(type) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      let last;
      notes(type).forEach(([freq, offset, dur]) => {
        const t = ctx.currentTime + offset;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.start(t); o.stop(t + dur);
        last = o;
      });
      last.onended = () => ctx.close();
    } catch (e) { /* audio may be blocked; ignore */ }
  }

  // Filler between cues: an inaudible 30 Hz tone at -60 dB. Not pure silence,
  // because browsers may freeze background pages they consider inaudible.
  let filler = null;
  function getFiller() {
    if (!filler) {
      filler = new Int16Array(RATE * CHUNK_SECONDS);
      for (let i = 0; i < filler.length; i++) filler[i] = Math.round(33 * Math.sin(2 * Math.PI * 30 * i / RATE));
    }
    return filler;
  }

  function renderCue(type) {
    const out = new Int16Array(RATE); // one second
    notes(type).forEach(([freq, offset, dur]) => {
      const start = Math.round(offset * RATE), n = Math.round(dur * RATE);
      for (let i = 0; i < n; i++) {
        const t = i / RATE;
        const env = Math.min(1, t / 0.02) * Math.pow(1 - i / n, 2);
        out[start + i] = Math.round(0.5 * 32767 * env * Math.sin(2 * Math.PI * freq * t));
      }
    });
    return out;
  }

  // cues: [{ at: seconds, type }], in order and at least a second apart
  function buildWav(cues) {
    const parts = [];
    let pos = 0; // samples written
    cues.forEach((c) => {
      let gap = Math.max(0, Math.round(c.at * RATE) - pos);
      pos += gap;
      while (gap > 0) {
        const n = Math.min(gap, RATE * CHUNK_SECONDS);
        parts.push(getFiller().subarray(0, n));
        gap -= n;
      }
      const s = renderCue(c.type);
      parts.push(s);
      pos += s.length;
    });
    const h = new DataView(new ArrayBuffer(44));
    const text = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); h.setUint32(4, 36 + pos * 2, true); text(8, 'WAVEfmt ');
    h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, RATE, true); h.setUint32(28, RATE * 2, true);
    h.setUint16(32, 2, true); h.setUint16(34, 16, true);
    text(36, 'data'); h.setUint32(40, pos * 2, true);
    return new Blob([h.buffer].concat(parts), { type: 'audio/wav' });
  }

  // lock-screen title and buttons; pass nothing to clear
  function setMediaSession(title, handlers) {
    const ms = navigator.mediaSession;
    if (!ms) return;
    try { ms.metadata = title && window.MediaMetadata ? new MediaMetadata({ title: title, artist: 'Workout Tracker' }) : null; } catch (e) { /* ignore */ }
    ['play', 'pause', 'previoustrack', 'nexttrack'].forEach((a) => {
      try { ms.setActionHandler(a, (handlers && handlers[a]) || null); } catch (e) { /* unsupported action */ }
    });
  }

  let current = null; // the track that owns the lock-screen controls

  // Create from a tap handler, or the browser may refuse to play it.
  function createTrack(cues, title, handlers) {
    const url = URL.createObjectURL(buildWav(cues));
    const audio = new Audio(url);
    let failed = false, disposed = false;
    audio.addEventListener('error', () => { failed = true; });
    audio.addEventListener('ended', dispose);

    function dispose() {
      if (disposed) return;
      disposed = true;
      URL.revokeObjectURL(url);
      if (current === track) { current = null; setMediaSession(null); }
    }

    const track = {
      play() {
        if (disposed) return;
        current = track;
        setMediaSession(title, handlers);
        const p = audio.play();
        if (p && p.catch) p.catch(() => { /* blocked or interrupted: callers fall back to beep() */ });
      },
      pause() { audio.pause(); },
      seek(seconds) { try { audio.currentTime = seconds; } catch (e) { /* not loaded yet; sync() catches up */ } },
      // correct drift against the caller's clock
      sync(seconds) { if (track.isPlaying() && Math.abs(audio.currentTime - seconds) > 0.75) track.seek(seconds); },
      isPlaying() { return !failed && !audio.paused && !audio.ended; },
      // true when the track itself sounds the cue, so no beep() is needed
      coversCue() { return !failed && (audio.ended || !audio.paused); },
      stop() { audio.pause(); dispose(); },
    };
    return track;
  }

  WT.Sound = { beep, createTrack };
})(window.WT = window.WT || {});
