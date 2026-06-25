/* charts.js — tiny dependency-free line chart on <canvas>. */
(function (WT) {
  'use strict';

  function drawLineChart(canvas, series, opts) {
    opts = opts || {};
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 320;
    const cssH = canvas.clientHeight || 180;
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { l: 38, r: 10, t: 12, b: 22 };
    const w = cssW - pad.l - pad.r;
    const h = cssH - pad.t - pad.b;

    const pts = series.filter((p) => p.y != null && !isNaN(p.y));
    if (pts.length === 0) {
      ctx.fillStyle = '#888';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('No data yet', pad.l, pad.t + h / 2);
      return;
    }

    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min.apply(null, xs);
    const maxX = Math.max.apply(null, xs);
    let minY = Math.min.apply(null, ys);
    let maxY = Math.max.apply(null, ys);
    if (minY === maxY) { minY -= 5; maxY += 5; }
    const padY = (maxY - minY) * 0.1;
    minY -= padY; maxY += padY;

    const sx = (x) => pad.l + (maxX === minX ? w / 2 : ((x - minX) / (maxX - minX)) * w);
    const sy = (y) => pad.t + h - ((y - minY) / (maxY - minY)) * h;

    // axes / gridlines
    ctx.strokeStyle = '#2a2f3a';
    ctx.fillStyle = '#8a93a6';
    ctx.font = '11px system-ui, sans-serif';
    ctx.lineWidth = 1;
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const val = minY + ((maxY - minY) * i) / ticks;
      const yy = sy(val);
      ctx.beginPath();
      ctx.moveTo(pad.l, yy); ctx.lineTo(pad.l + w, yy);
      ctx.stroke();
      ctx.fillText(Math.round(val), 4, yy + 3);
    }

    // line
    ctx.strokeStyle = opts.color || '#4f8cff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const X = sx(p.x), Y = sy(p.y);
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    });
    ctx.stroke();

    // points (only if few)
    if (pts.length <= 60) {
      ctx.fillStyle = opts.color || '#4f8cff';
      pts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(sx(p.x), sy(p.y), 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // x labels: first & last date
    ctx.fillStyle = '#8a93a6';
    if (opts.xLabels) {
      ctx.fillText(opts.xLabels[0], pad.l, cssH - 6);
      const lbl = opts.xLabels[1];
      ctx.fillText(lbl, pad.l + w - ctx.measureText(lbl).width, cssH - 6);
    }
  }

  WT.Charts = { drawLineChart };
})(window.WT = window.WT || {});
