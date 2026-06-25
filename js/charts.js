/* charts.js — tiny dependency-free line chart on <canvas> with hover tooltips. */
(function (WT) {
  'use strict';

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawLineChart(canvas, series, opts) {
    opts = opts || {};
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 320;
    const cssH = canvas.clientHeight || 180;
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;

    const pad = { l: 38, r: 10, t: 12, b: 22 };
    const w = cssW - pad.l - pad.r;
    const h = cssH - pad.t - pad.b;
    const pts = series.filter((p) => p.y != null && !isNaN(p.y));

    let minY, maxY, sx, sy;
    if (pts.length) {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      minY = Math.min.apply(null, ys); maxY = Math.max.apply(null, ys);
      if (minY === maxY) { minY -= 5; maxY += 5; }
      const padY = (maxY - minY) * 0.1; minY -= padY; maxY += padY;
      sx = (x) => pad.l + (maxX === minX ? w / 2 : ((x - minX) / (maxX - minX)) * w);
      sy = (y) => pad.t + h - ((y - minY) / (maxY - minY)) * h;
    }
    const screenPts = pts.map((p) => Object.assign({}, p, { sx: sx ? sx(p.x) : 0, sy: sy ? sy(p.y) : 0 }));

    function drawBase() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      if (!pts.length) {
        ctx.fillStyle = '#888'; ctx.font = '13px system-ui, sans-serif';
        ctx.fillText('No data yet', pad.l, pad.t + h / 2);
        return;
      }
      ctx.strokeStyle = '#2a2f3a'; ctx.fillStyle = '#8a93a6';
      ctx.font = '11px system-ui, sans-serif'; ctx.lineWidth = 1;
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const val = minY + ((maxY - minY) * i) / ticks;
        const yy = sy(val);
        ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(pad.l + w, yy); ctx.stroke();
        ctx.fillText(Math.round(val), 4, yy + 3);
      }
      ctx.strokeStyle = opts.color || '#4f8cff'; ctx.lineWidth = 2; ctx.beginPath();
      screenPts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy); });
      ctx.stroke();
      if (screenPts.length <= 60) {
        ctx.fillStyle = opts.color || '#4f8cff';
        screenPts.forEach((p) => { ctx.beginPath(); ctx.arc(p.sx, p.sy, 2.5, 0, Math.PI * 2); ctx.fill(); });
      }
      ctx.fillStyle = '#8a93a6';
      if (opts.xLabels) {
        ctx.fillText(opts.xLabels[0], pad.l, cssH - 6);
        const lbl = opts.xLabels[1];
        ctx.fillText(lbl, pad.l + w - ctx.measureText(lbl).width, cssH - 6);
      }
    }

    function drawHover(idx) {
      drawBase();
      const p = screenPts[idx];
      if (!p) return;
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.sx, pad.t); ctx.lineTo(p.sx, pad.t + h); ctx.stroke();
      ctx.fillStyle = opts.color || '#4f8cff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const lines = opts.format ? opts.format(p) : [String(p.y)];
      ctx.font = '12px system-ui, sans-serif';
      const tw = Math.max.apply(null, lines.map((l) => ctx.measureText(l).width)) + 16;
      const th = lines.length * 16 + 10;
      let tx = p.sx + 12; if (tx + tw > cssW - 2) tx = p.sx - tw - 12; if (tx < 2) tx = 2;
      let ty = p.sy - th - 10; if (ty < pad.t) ty = p.sy + 12; if (ty + th > cssH) ty = cssH - th - 2;
      ctx.fillStyle = 'rgba(20,25,33,0.96)'; ctx.strokeStyle = '#2a2f3a'; ctx.lineWidth = 1;
      roundRect(ctx, tx, ty, tw, th, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e6edf3'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, tx + 8, ty + 6 + i * 16));
      ctx.textBaseline = 'alphabetic';
    }

    function nearest(cssX) {
      let best = 0, bd = Infinity;
      screenPts.forEach((p, i) => { const d = Math.abs(p.sx - cssX); if (d < bd) { bd = d; best = i; } });
      return best;
    }

    drawBase();

    // (re)wire hover handlers — clean up any from a previous draw on this canvas
    if (canvas._hoverCleanup) canvas._hoverCleanup();
    if (pts.length) {
      const onMove = (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX;
        drawHover(nearest(clientX - rect.left));
      };
      const onLeave = () => drawBase();
      canvas.addEventListener('mousemove', onMove);
      canvas.addEventListener('mouseleave', onLeave);
      canvas.addEventListener('touchstart', onMove, { passive: true });
      canvas.addEventListener('touchmove', onMove, { passive: true });
      canvas.addEventListener('touchend', onLeave);
      canvas._hoverCleanup = () => {
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        canvas.removeEventListener('touchstart', onMove);
        canvas.removeEventListener('touchmove', onMove);
        canvas.removeEventListener('touchend', onLeave);
      };
    }
  }

  WT.Charts = { drawLineChart };
})(window.WT = window.WT || {});
