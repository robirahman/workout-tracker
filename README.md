# Workout Tracker · 5×5

A free, offline-first strength-training tracker that recreates the core of
**StrongLifts 5×5**. Pure static site — HTML + vanilla JS, no build step, no
backend, no accounts. All data is stored locally in your browser and can be
exported/imported as JSON.

🔗 **Live:** https://robirahman.com/workout-tracker

## Features

### Lifting (StrongLifts 5×5)
- **Workout A / Workout B**, alternating automatically
  - A: Squat · Bench Press · Barbell Row (5×5)
  - B: Squat · Overhead Press (5×5) · Deadlift (1×5)
- **Tap-to-log sets** — tap a circle to mark 5 reps, tap again to log fewer
- **Automatic progression** — +5 lb on Squat/Bench/Row/OHP, +10 lb on Deadlift (all editable)
- **Deload** after 3 consecutive failures (−10%, configurable)
- **Warmup sets** auto-calculated (empty bar → working weight)
- **Plate calculator** per side for every set
- **Rest timer** with beep + vibrate, ±15s, skip
- **Body-weight logging** and **progress charts** (per lift + body weight)

### Running
- **Couch to 5K** — the classic 9-week plan (27 guided sessions)
  - Full-screen interval player: RUN/walk phases, big countdown, next-interval
    preview, audio + vibration cues at every transition, pause/skip/back
  - Auto-advances through the program as you complete sessions
- **Custom runs** — log distance, time, notes; pace auto-calculated
- **km or miles**, with min/km (or min/mi) pace
- Runs appear in the merged **History** and a running **pace chart** in Progress

### Everything
- **Sound while the phone is asleep** — run cues and the rest timer play with the
  screen locked (may pause other apps' music; can be turned off in Settings)
- **Multiple profiles** — several people can use the same install
- **Import / export**
  - Import a StrongLifts CSV export (full history)
  - Export / import any profile as a JSON backup
- **Works offline** — installable PWA (service worker)
- **lbs or kg**, with automatic conversion

## Privacy

There is no server. Every profile lives only in your browser's `localStorage`.
Nothing is uploaded anywhere. Use **Settings → Export** to back up or move data
between devices. Personal data files (`*.csv`, profile JSON exports) are
git-ignored and never committed.

## Local development

It's a static site — just serve the folder:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

(A server is needed rather than opening `index.html` directly, so the service
worker and module loading work.)

## Deployment

Deployed via **GitHub Pages, served directly from the `main` branch** (no build
step — it's a static site).

Because the app is served at `robirahman.com/workout-tracker` (a **project page**
under the apex domain), all asset paths are relative and there is **no `CNAME`
file in this repo** — the apex domain is owned by the `robirahman.github.io`
user-site repo. To set up:

1. In **this** repo: Settings → Pages → Source = **Deploy from a branch** →
   Branch = `main`, folder = `/ (root)` → Save.
2. Ensure your `robirahman.github.io` repo has `robirahman.com` configured as its
   custom domain (DNS `A`/`AAAA` + `CNAME` records pointing at GitHub Pages).
   Project pages are then served automatically at `robirahman.com/<repo>`.

To deploy somewhere else, just change nothing — relative paths make the app
location-independent.

## Tech notes

| File | Responsibility |
|------|----------------|
| `js/storage.js` | Profiles + `localStorage` persistence |
| `js/program.js` | StrongLifts rules: templates, progression, deload, warmups, plate math |
| `js/run-program.js` | Couch to 5K plan data (9 weeks × 3 sessions) + helpers |
| `js/sound.js`   | Cue beeps, and audio tracks that keep playing while the phone sleeps |
| `js/timer.js`   | Rest timer (timestamp-based, survives sleep) |
| `js/runner.js`  | Guided interval player for C25K (cues, pause/skip/back) |
| `js/io.js`      | StrongLifts CSV parser + JSON profile export/import |
| `js/charts.js`  | Tiny dependency-free `<canvas>` line charts |
| `js/app.js`     | UI, routing, active-workout flow |
| `sw.js`         | Offline service worker (bump `CACHE` on asset changes) |

## License

MIT
