import {
  BodeFactor,
  BodePlotSpec,
  EngineeringDiagram,
  PoleZeroPlotSpec,
  PolarPlotSpec,
  SmithChartSpec,
  XYPlotSpec,
} from '../types/exam';

export interface Point2D {
  x: number;
  y: number;
}

export interface ChartLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  width: number;
  dashed?: boolean;
  arrowEnd?: boolean;
  arrowStart?: boolean;
}

export interface ChartCircle {
  cx: number;
  cy: number;
  r: number;
  stroke: string;
  fill?: string;
  width: number;
  dashed?: boolean;
}

export interface ChartPolyline {
  points: Point2D[];
  stroke: string;
  fill?: string;
  width: number;
  dashed?: boolean;
  closed?: boolean;
  arrowMid?: boolean;
  arrowEnd?: boolean;
}

export interface ChartText {
  x: number;
  y: number;
  text: string;
  align?: 'left' | 'center' | 'right';
  fontSize?: number;
  bold?: boolean;
  color?: string;
  halo?: boolean;
  fixed?: boolean;
}

export interface ChartMarker {
  x: number;
  y: number;
  kind: 'dot' | 'cross' | 'circle' | 'star';
  color: string;
  radius?: number;
  label?: string;
}

export interface RenderedChartScene {
  lines: ChartLine[];
  circles: ChartCircle[];
  polylines: ChartPolyline[];
  markers: ChartMarker[];
  texts: ChartText[];
  clipCircle?: { cx: number; cy: number; r: number };
}

function fmtNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1000 || (abs > 0 && abs < 0.01)) {
    return val.toExponential(1).replace('e+', 'e');
  }
  if (Math.abs(val - Math.round(val)) < 1e-6) return String(Math.round(val));
  if (abs >= 10) return val.toFixed(1).replace(/\.0$/, '');
  return val.toFixed(2).replace(/\.?0+$/, '');
}

function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!(max > min)) return [min];
  const span = max - min;
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = norm <= 1.5 ? mag : norm <= 3.5 ? 2 * mag : norm <= 7.5 ? 5 * mag : 10 * mag;
  const start = Math.ceil((min - 1e-9 * span) / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9 * span; v += step) {
    ticks.push(Math.abs(v) < 1e-10 ? 0 : Number(v.toPrecision(6)));
  }
  return ticks;
}

function niceLogTicks(min: number, max: number): number[] {
  const safeMin = Math.max(1e-6, min);
  const safeMax = Math.max(safeMin * 10, max);
  const dMin = Math.floor(Math.log10(safeMin));
  const dMax = Math.ceil(Math.log10(safeMax));
  const ticks: number[] = [];
  for (let d = dMin; d <= dMax; d++) {
    const val = Math.pow(10, d);
    if (val >= safeMin * 0.99 && val <= safeMax * 1.01) {
      ticks.push(val);
    }
  }
  return ticks;
}

function decollideChartTexts(
  texts: ChartText[],
  bounds: { minX?: number; maxX?: number; minY?: number; maxY?: number } = {}
) {
  const minX = bounds.minX ?? 8;
  const maxX = bounds.maxX ?? 592;
  const minY = bounds.minY ?? 10;
  const maxY = bounds.maxY ?? 330;

  const boxOf = (t: ChartText, ox = t.x, oy = t.y) => {
    const fs = t.fontSize ?? 11;
    const w = Math.max(12, t.text.length * fs * 0.62 + 6);
    const h = fs + 4;
    const left = t.align === 'left' ? ox : t.align === 'right' ? ox - w : ox - w / 2;
    return { left, right: left + w, top: oy - h / 2, bottom: oy + h / 2, w, h, cx: left + w / 2, cy: oy };
  };

  const overlapsBox = (
    ba: { left: number; right: number; top: number; bottom: number },
    bb: { left: number; right: number; top: number; bottom: number }
  ) => !(ba.right + 4 <= bb.left || bb.right + 4 <= ba.left || ba.bottom + 3 <= bb.top || bb.bottom + 3 <= ba.top);

  const clampPos = (t: ChartText, nx: number, ny: number) => {
    const b = boxOf(t, nx, ny);
    let x = nx;
    let y = ny;
    if (b.left < minX) x += minX - b.left;
    if (b.right > maxX) x -= b.right - maxX;
    y = Math.max(minY + b.h / 2, Math.min(maxY - b.h / 2, y));
    return { x, y };
  };

  const countCollisionsAt = (idx: number, nx: number, ny: number) => {
    const t = texts[idx];
    const bt = boxOf(t, nx, ny);
    let hits = 0;
    for (let k = 0; k < texts.length; k++) {
      if (k === idx) continue;
      if (overlapsBox(bt, boxOf(texts[k]))) {
        hits += texts[k].fixed ? 2 : 1;
      }
    }
    return hits;
  };

  // First ensure all movable labels start inside bounds
  for (const t of texts) {
    if (t.fixed) continue;
    const c = clampPos(t, t.x, t.y);
    t.x = c.x;
    t.y = c.y;
  }

  for (let pass = 0; pass < 32; pass++) {
    let moved = false;
    for (let i = 0; i < texts.length; i++) {
      const a = texts[i];
      if (a.fixed) continue;
      const ba = boxOf(a);

      let collidingIdx = -1;
      for (let j = 0; j < texts.length; j++) {
        if (i === j) continue;
        if (overlapsBox(ba, boxOf(texts[j]))) {
          collidingIdx = j;
          break;
        }
      }
      if (collidingIdx === -1) continue;

      const b = texts[collidingIdx];
      const bb = boxOf(b);
      const overlapY = Math.min(ba.bottom, bb.bottom) - Math.max(ba.top, bb.top) + 5;
      const overlapX = Math.min(ba.right, bb.right) - Math.max(ba.left, bb.left) + 6;
      const stepY = Math.max(8, overlapY);
      const stepX = Math.max(12, Math.min(90, overlapX));

      const preferDown = ba.cy >= bb.cy;
      const preferRight = ba.cx >= bb.cx;
      const candidates = [
        { dx: 0, dy: preferDown ? stepY : -stepY },
        { dx: 0, dy: preferDown ? -stepY : stepY },
        { dx: preferRight ? stepX : -stepX, dy: 0 },
        { dx: preferRight ? -stepX : stepX, dy: 0 },
        { dx: preferRight ? stepX : -stepX, dy: preferDown ? stepY : -stepY },
        { dx: preferRight ? -stepX : stepX, dy: preferDown ? -stepY : stepY },
        { dx: 0, dy: preferDown ? stepY * 2 : -stepY * 2 },
        { dx: 0, dy: preferDown ? -stepY * 2 : stepY * 2 },
      ];

      const baseHits = countCollisionsAt(i, a.x, a.y);
      let best = { x: a.x, y: a.y, hits: baseHits, dist: Infinity };

      for (const cand of candidates) {
        const clamped = clampPos(a, a.x + cand.dx, a.y + cand.dy);
        const hits = countCollisionsAt(i, clamped.x, clamped.y);
        const dist = Math.hypot(clamped.x - a.x, clamped.y - a.y);
        if (dist < 1) continue;
        if (hits < best.hits || (hits === best.hits && dist < best.dist && hits === 0)) {
          best = { x: clamped.x, y: clamped.y, hits, dist };
          if (hits === 0) break;
        }
      }

      if (best.hits < baseHits) {
        a.x = best.x;
        a.y = best.y;
        moved = true;
      } else if (!b.fixed) {
        // Symmetric fallback split when both labels are trapped
        const half = stepY / 2 + 2;
        if (a.y <= b.y) {
          const ca = clampPos(a, a.x, a.y - half);
          const cb = clampPos(b, b.x, b.y + half);
          a.x = ca.x; a.y = ca.y;
          b.x = cb.x; b.y = cb.y;
        } else {
          const ca = clampPos(a, a.x, a.y + half);
          const cb = clampPos(b, b.x, b.y - half);
          a.x = ca.x; a.y = ca.y;
          b.x = cb.x; b.y = cb.y;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

// ---------------------------------------------------------------------------
// 1. SMITH CHART ENGINE (Conformal Mapping Γ = (z - 1) / (z + 1))
// ---------------------------------------------------------------------------

export function zToGamma(rInput: number, xInput: number, _kind: 'z' | 'y' | 'match' = 'z'): { u: number; v: number } {
  const r = Number.isFinite(rInput) ? Math.max(0, rInput) : 1;
  const x = Number.isFinite(xInput) ? xInput : 0;
  const denom = (r + 1) * (r + 1) + x * x || 1e-9;
  const u = (r * r - 1 + x * x) / denom;
  const v = (2 * x) / denom;
  return { u, v };
}

function sampleConstantRCircle(r: number, steps = 96): Array<{ u: number; v: number }> {
  const cu = r / (r + 1);
  const rad = 1 / (r + 1);
  const pts: Array<{ u: number; v: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ u: cu + rad * Math.cos(a), v: rad * Math.sin(a) });
  }
  return pts;
}

function sampleConstantXArc(x: number, steps = 64): Array<{ u: number; v: number }> {
  if (Math.abs(x) < 1e-6) {
    return [
      { u: -1, v: 0 },
      { u: 1, v: 0 },
    ];
  }
  // Curve z = r + jx for r from 0 to infinity traces the exact constant-x arc inside |Γ| <= 1
  const pts: Array<{ u: number; v: number }> = [];
  for (let i = 0; i <= steps; i++) {
    // Nonlinear parameter t -> r in [0, 80] for uniform visual spacing along the arc
    const t = i / steps;
    const r = Math.tan(t * 1.54);
    pts.push(zToGamma(r, x, 'z'));
  }
  return pts;
}

export function buildSmithChartScene(spec: SmithChartSpec): RenderedChartScene {
  const cx = 205;
  const cy = 170;
  const R = 136;

  const toScreen = (u: number, v: number): Point2D => ({
    x: cx + u * R,
    y: cy - v * R,
  });

  const lines: ChartLine[] = [];
  const circles: ChartCircle[] = [];
  const polylines: ChartPolyline[] = [];
  const markers: ChartMarker[] = [];
  const texts: ChartText[] = [];

  // Outer unit circle |Γ| = 1
  circles.push({ cx, cy, r: R, stroke: '#1e293b', width: 2 });

  // Outer Wavelengths Toward Generator rim
  circles.push({ cx, cy, r: R + 12, stroke: '#cbd5e1', width: 1 });
  for (let k = 0; k < 10; k++) {
    const wl = k * 0.05;
    // Standard Smith chart: 0.00λ is at (-1, 0) i.e. angle π; rotating clockwise (angle decreases) toward generator
    const theta = Math.PI - (wl / 0.5) * Math.PI * 2;
    const pIn = { x: cx + (R + 1) * Math.cos(theta), y: cy - (R + 1) * Math.sin(theta) };
    const pOut = { x: cx + (R + 11) * Math.cos(theta), y: cy - (R + 11) * Math.sin(theta) };
    lines.push({ x1: pIn.x, y1: pIn.y, x2: pOut.x, y2: pOut.y, stroke: '#64748b', width: 1.1 });
    if (k % 2 === 0 || k === 5) {
      const pLbl = { x: cx + (R + 22) * Math.cos(theta), y: cy - (R + 22) * Math.sin(theta) };
      texts.push({
        x: pLbl.x,
        y: pLbl.y,
        text: `${wl.toFixed(2)}λ`,
        fontSize: 9.5,
        color: '#475569',
        align: 'center',
        fixed: true,
      });
    }
  }

  // Real resistance axis
  lines.push({ x1: cx - R, y1: cy, x2: cx + R, y2: cy, stroke: '#64748b', width: 1.2 });

  // Constant-resistance circles (r = 0.2, 0.5, 1, 2, 5)
  const rValues = [0.2, 0.5, 1, 2, 5];
  for (const rVal of rValues) {
    const pts = sampleConstantRCircle(rVal).map((p) => toScreen(p.u, p.v));
    const isPrime = rVal === 1;
    polylines.push({
      points: pts,
      stroke: isPrime ? '#0284c7' : '#cbd5e1',
      width: isPrime ? 1.5 : 1,
      closed: true,
    });
    const ptOnAxis = toScreen((rVal - 1) / (rVal + 1), 0);
    texts.push({
      x: ptOnAxis.x + 2,
      y: ptOnAxis.y + 9,
      text: fmtNum(rVal),
      fontSize: 9.5,
      color: isPrime ? '#0369a1' : '#64748b',
      bold: isPrime,
      halo: true,
      fixed: true,
    });
  }

  // Constant-reactance arcs (±0.2, ±0.5, ±1, ±2, ±5)
  const xValues = [0.2, 0.5, 1, 2, 5, -0.2, -0.5, -1, -2, -5];
  for (const xVal of xValues) {
    const pts = sampleConstantXArc(xVal).map((p) => toScreen(p.u, p.v));
    polylines.push({
      points: pts,
      stroke: '#cbd5e1',
      width: 0.95,
    });
    const rimPt = zToGamma(0, xVal, 'z');
    const scr = toScreen(rimPt.u * 0.93, rimPt.v * 0.93);
    texts.push({
      x: scr.x,
      y: scr.y,
      text: xVal > 0 ? `+j${fmtNum(xVal)}` : `-j${fmtNum(Math.abs(xVal))}`,
      fontSize: 8.5,
      color: '#64748b',
      halo: true,
      fixed: true,
    });
  }

  // Optional immittance/admittance rotated circles
  if (spec.mode === 'admittance' || spec.mode === 'immittance') {
    for (const gVal of [0.5, 1, 2]) {
      const pts = sampleConstantRCircle(gVal).map((p) => toScreen(-p.u, -p.v));
      polylines.push({
        points: pts,
        stroke: 'rgba(14, 165, 233, 0.35)',
        width: 1,
        dashed: true,
        closed: true,
      });
    }
  }

  // Center matched point (1 + j0)
  markers.push({ x: cx, y: cy, kind: 'circle', color: '#475569', radius: 3 });

  // VSWR Circles
  for (const vc of spec.vswrCircles || []) {
    if (vc.vswr > 1) {
      const gammaMag = (vc.vswr - 1) / (vc.vswr + 1);
      circles.push({
        cx,
        cy,
        r: gammaMag * R,
        stroke: '#b91c1c',
        width: 1.7,
        dashed: true,
      });
      texts.push({
        x: cx,
        y: cy - gammaMag * R - 9,
        text: vc.label || `S = ${fmtNum(vc.vswr)}`,
        fontSize: 10.5,
        bold: true,
        color: '#b91c1c',
        halo: true,
      });
    }
  }

  // Matching / Rotation Arcs
  for (const arc of spec.arcs || []) {
    const g1 = zToGamma(arc.fromR, arc.fromX, arc.fromKind || 'z');
    const g2 = zToGamma(arc.toR, arc.toX, arc.toKind || 'z');
    const arcPts: Point2D[] = [];
    const segs = 36;

    if (arc.arcType === 'constant_vswr') {
      const rad1 = Math.hypot(g1.u, g1.v);
      const rad2 = Math.hypot(g2.u, g2.v);
      const radAvg = (rad1 + rad2) / 2;
      let a1 = Math.atan2(g1.v, g1.u);
      let a2 = Math.atan2(g2.v, g2.u);
      // Smith chart rotation "toward generator" is clockwise (angle decreasing)
      let delta = a2 - a1;
      if (delta > 0) delta -= Math.PI * 2;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = a1 + delta * t;
        arcPts.push(toScreen(radAvg * Math.cos(a), radAvg * Math.sin(a)));
      }
    } else if (arc.arcType === 'constant_r') {
      const rConst = arc.fromR;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const xi = arc.fromX + (arc.toX - arc.fromX) * t;
        const g = zToGamma(rConst, xi, arc.fromKind || 'z');
        arcPts.push(toScreen(g.u, g.v));
      }
    } else if (arc.arcType === 'constant_x') {
      const xConst = arc.fromX;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const ri = arc.fromR + (arc.toR - arc.fromR) * t;
        const g = zToGamma(ri, xConst, arc.fromKind || 'z');
        arcPts.push(toScreen(g.u, g.v));
      }
    } else {
      arcPts.push(toScreen(g1.u, g1.v), toScreen(g2.u, g2.v));
    }

    polylines.push({
      points: arcPts,
      stroke: arc.arcType === 'inversion' ? '#64748b' : '#1d4ed8',
      width: arc.arcType === 'inversion' ? 1.5 : 2.3,
      dashed: arc.arcType === 'inversion',
      arrowMid: arcPts.length >= 4 && arc.arcType !== 'inversion',
      arrowEnd: arc.arcType !== 'inversion',
    });

    if (arc.label && arcPts.length > 0) {
      const mid = arcPts[Math.floor(arcPts.length / 2)];
      texts.push({
        x: mid.x,
        y: mid.y - 10,
        text: arc.label,
        fontSize: 10.5,
        bold: true,
        color: '#1d4ed8',
        halo: true,
      });
    }
  }

  // Impedance / Admittance Points
  const summaryRows: string[] = [];
  if (spec.z0) summaryRows.push(`Z₀ = ${fmtNum(spec.z0)} Ω`);

  for (const pt of spec.points || []) {
    const g = zToGamma(pt.r, pt.x, pt.kind || 'z');
    const scr = toScreen(g.u, g.v);
    const ptColor =
      pt.kind === 'y' ? '#0284c7' : pt.kind === 'match' ? '#15803d' : '#b91c1c';
    markers.push({
      x: scr.x,
      y: scr.y,
      kind: 'dot',
      color: ptColor,
      radius: 4.5,
    });
    const nudgeX = g.u >= 0 ? 10 : -10;
    const nudgeY = g.v >= 0 ? -10 : 12;
    texts.push({
      x: scr.x + nudgeX,
      y: scr.y + nudgeY,
      text: pt.label,
      align: g.u >= 0 ? 'left' : 'right',
      fontSize: 11.5,
      bold: true,
      color: ptColor,
      halo: true,
    });

    const gMag = Math.hypot(g.u, g.v);
    const gDeg = (Math.atan2(g.v, g.u) * 180) / Math.PI;
    const signStr = pt.x >= 0 ? '+' : '-';
    const sym = pt.kind === 'y' ? 'y' : 'z';
    summaryRows.push(`${pt.label}: ${sym} = ${fmtNum(pt.r)}${signStr}j${fmtNum(Math.abs(pt.x))}`);
    if (pt.kind !== 'y' && gMag > 1e-4 && summaryRows.length < 7) {
      summaryRows.push(`  |Γ|=${gMag.toFixed(2)}∠${Math.round(gDeg)}°`);
    }
  }

  for (const note of spec.annotations || []) {
    summaryRows.push(note);
  }

  // Right-side clean legend / calculation box (x = 385..588)
  if (summaryRows.length > 0) {
    const bx = 385;
    const by = 32;
    const bw = 202;
    const bh = Math.min(276, 26 + summaryRows.length * 20);
    polylines.push({
      points: [
        { x: bx, y: by },
        { x: bx + bw, y: by },
        { x: bx + bw, y: by + bh },
        { x: bx, y: by + bh },
      ],
      stroke: '#cbd5e1',
      fill: 'rgba(248, 250, 252, 0.92)',
      width: 1.2,
      closed: true,
    });
    texts.push({
      x: bx + 10,
      y: by + 14,
      text: 'SMITH CHART READOUT',
      align: 'left',
      fontSize: 10.5,
      bold: true,
      color: '#0f172a',
      fixed: true,
    });
    summaryRows.slice(0, 12).forEach((row, idx) => {
      texts.push({
        x: bx + 10,
        y: by + 34 + idx * 20,
        text: row.slice(0, 28),
        align: 'left',
        fontSize: 10.5,
        color: idx === 0 ? '#1d4ed8' : '#1e293b',
        fixed: true,
      });
    });
  }

  decollideChartTexts(texts, { minX: 8, maxX: summaryRows.length > 0 ? 376 : 588, minY: 10, maxY: 330 });
  return { lines, circles, polylines, markers, texts };
}

// ---------------------------------------------------------------------------
// 2. BODE PLOT ENGINE (Exact + Asymptotic Magnitude & Phase + GM/PM)
// ---------------------------------------------------------------------------

function evalFactor(f: BodeFactor, w: number, isZero: boolean): { db: number; deg: number } {
  const wn = Math.max(1e-6, Math.abs(f.w || 1));
  const mult = f.multiplicity || 1;
  const rhpSign = f.rhp ? -1 : 1;

  if (typeof f.damping === 'number' && Number.isFinite(f.damping)) {
    // Second-order factor: 1 + 2*zeta*(j*w/wn) - (w/wn)^2
    const u = w / wn;
    const re = 1 - u * u;
    const im = 2 * f.damping * u * rhpSign;
    const mag = Math.hypot(re, im) || 1e-9;
    const magDb = (isZero ? 1 : -1) * mult * 20 * Math.log10(mag);
    let ang = (Math.atan2(im, re) * 180) / Math.PI;
    // Ensure standard phase sweep 0 -> 180 for LHP quadratic factor
    if (rhpSign > 0 && ang < 0) ang += 360;
    const deg = (isZero ? 1 : -1) * mult * ang;
    return { db: magDb, deg };
  }

  // First-order factor: 1 + rhpSign * j*(w / wc)
  const u = w / wn;
  const mag = Math.hypot(1, u) || 1e-9;
  const magDb = (isZero ? 1 : -1) * mult * 20 * Math.log10(mag);
  const ang = (Math.atan2(rhpSign * u, 1) * 180) / Math.PI;
  const deg = (isZero ? 1 : -1) * mult * ang;
  return { db: magDb, deg };
}

function normalizeBodeSpec(spec: BodePlotSpec): BodePlotSpec {
  const originPoles = (spec.poles || []).filter((p) => !(p.w > 0));
  const originZeros = (spec.zeros || []).filter((z) => !(z.w > 0));
  const inferredType =
    typeof spec.systemType === 'number'
      ? spec.systemType
      : originPoles.reduce((a, b) => a + (b.multiplicity || 1), 0) -
        originZeros.reduce((a, b) => a + (b.multiplicity || 1), 0);

  return {
    ...spec,
    systemType: inferredType,
    poles: (spec.poles || []).filter((p) => typeof p.w === 'number' && p.w > 0),
    zeros: (spec.zeros || []).filter((z) => typeof z.w === 'number' && z.w > 0),
  };
}

function evalBodeAtW(spec: BodePlotSpec, w: number): {
  exactDb: number;
  exactDeg: number;
  asymDb: number;
  asymDeg: number;
} {
  const kGain =
    typeof spec.kGain === 'number' && spec.kGain > 0
      ? spec.kGain
      : typeof spec.dcGainDb === 'number'
        ? Math.pow(10, spec.dcGainDb / 20)
        : 1;
  const sysType = spec.systemType ?? 0;

  let exactDb = 20 * Math.log10(kGain) - sysType * 20 * Math.log10(w);
  let exactDeg = -sysType * 90;
  let asymDb = exactDb;
  let asymDeg = exactDeg;

  for (const z of spec.zeros || []) {
    if (!(z.w > 0)) continue;
    const val = evalFactor(z, w, true);
    exactDb += val.db;
    exactDeg += val.deg;

    const wn = Math.max(1e-6, Math.abs(z.w || 1));
    const mult = z.multiplicity || 1;
    const isQuad = typeof z.damping === 'number';
    const factorOrder = isQuad ? 2 * mult : mult;
    if (w > wn) {
      asymDb += factorOrder * 20 * Math.log10(w / wn);
    }
    const rhpSign = z.rhp ? -1 : 1;
    if (w >= wn * 10) {
      asymDeg += rhpSign * factorOrder * 90;
    } else if (w > wn * 0.1) {
      asymDeg += rhpSign * factorOrder * 45 * Math.log10(w / (wn * 0.1));
    }
  }

  for (const p of spec.poles || []) {
    const val = evalFactor(p, w, false);
    exactDb += val.db;
    exactDeg += val.deg;

    const wn = Math.max(1e-6, Math.abs(p.w || 1));
    const mult = p.multiplicity || 1;
    const isQuad = typeof p.damping === 'number';
    const factorOrder = isQuad ? 2 * mult : mult;
    if (w > wn) {
      asymDb -= factorOrder * 20 * Math.log10(w / wn);
    }
    const rhpSign = p.rhp ? -1 : 1;
    if (w >= wn * 10) {
      asymDeg -= rhpSign * factorOrder * 90;
    } else if (w > wn * 0.1) {
      asymDeg -= rhpSign * factorOrder * 45 * Math.log10(w / (wn * 0.1));
    }
  }

  if (spec.timeDelaySec && spec.timeDelaySec > 0) {
    const delayDeg = -((w * spec.timeDelaySec * 180) / Math.PI);
    exactDeg += delayDeg;
    asymDeg += delayDeg;
  }

  return { exactDb, exactDeg, asymDb, asymDeg };
}

export function buildBodePlotScene(rawSpec: BodePlotSpec): RenderedChartScene {
  const spec = normalizeBodeSpec(rawSpec);
  const lines: ChartLine[] = [];
  const circles: ChartCircle[] = [];
  const polylines: ChartPolyline[] = [];
  const markers: ChartMarker[] = [];
  const texts: ChartText[] = [];

  // Determine corner frequencies to auto-choose clean log decades
  const corners: number[] = [];
  for (const z of spec.zeros || []) if (z.w > 0) corners.push(z.w);
  for (const p of spec.poles || []) if (p.w > 0) corners.push(p.w);
  if (spec.gainCrossoverW && spec.gainCrossoverW > 0) corners.push(spec.gainCrossoverW);
  if (spec.phaseCrossoverW && spec.phaseCrossoverW > 0) corners.push(spec.phaseCrossoverW);

  const minC = corners.length > 0 ? Math.min(...corners) : 1;
  const maxC = corners.length > 0 ? Math.max(...corners) : 10;

  let dMin = spec.omegaMin && spec.omegaMin > 0 ? Math.floor(Math.log10(spec.omegaMin)) : Math.floor(Math.log10(minC)) - 1;
  let dMax = spec.omegaMax && spec.omegaMax > 0 ? Math.ceil(Math.log10(spec.omegaMax)) : Math.ceil(Math.log10(maxC)) + 1;
  if (dMax - dMin < 3) {
    dMin -= 1;
    dMax += 1;
  }
  dMax = Math.min(dMin + 6, dMax);

  const wMin = Math.pow(10, dMin);
  const wMax = Math.pow(10, dMax);

  const samples: Array<{ w: number; exactDb: number; exactDeg: number; asymDb: number; asymDeg: number }> = [];
  const steps = 180;
  for (let i = 0; i <= steps; i++) {
    const logW = dMin + ((dMax - dMin) * i) / steps;
    const w = Math.pow(10, logW);
    const val = evalBodeAtW(spec, w);
    samples.push({ w, ...val });
  }

  // Subplot coordinates inside 600x340
  const plotL = 68;
  const plotR = 562;
  const plotW = plotR - plotL;

  const magT = 18;
  const magB = 148;
  const phT = 172;
  const phB = 304;

  // Magnitude range rounded cleanly to multiples of 20 dB
  const allDb = samples.flatMap((s) => [s.exactDb, s.asymDb]);
  const rawDbMin = Math.min(...allDb, -20);
  const rawDbMax = Math.max(...allDb, 20);
  const dbMin = Math.max(-140, Math.floor(rawDbMin / 20) * 20);
  const dbMax = Math.min(140, Math.ceil(rawDbMax / 20) * 20);

  // Phase range rounded cleanly to multiples of 45 deg
  const allDeg = samples.map((s) => s.exactDeg);
  const rawPhMin = Math.min(...allDeg, -180);
  const rawPhMax = Math.max(...allDeg, 0);
  const phMin = Math.max(-360, Math.floor(rawPhMin / 45) * 45);
  const phMax = Math.min(180, Math.ceil(rawPhMax / 45) * 45);

  const xOfW = (w: number) => plotL + ((Math.log10(Math.max(wMin, Math.min(wMax, w))) - dMin) / (dMax - dMin)) * plotW;
  const yOfDb = (db: number) => magB - ((Math.max(dbMin, Math.min(dbMax, db)) - dbMin) / (dbMax - dbMin || 1)) * (magB - magT);
  const yOfPh = (deg: number) => phB - ((Math.max(phMin, Math.min(phMax, deg)) - phMin) / (phMax - phMin || 1)) * (phB - phT);

  // Semi-log decade vertical grid lines + intermediate 2, 5 minor ticks
  for (let d = dMin; d <= dMax; d++) {
    const xDec = xOfW(Math.pow(10, d));
    lines.push({ x1: xDec, y1: magT, x2: xDec, y2: magB, stroke: '#cbd5e1', width: 1.1 });
    lines.push({ x1: xDec, y1: phT, x2: xDec, y2: phB, stroke: '#cbd5e1', width: 1.1 });
    texts.push({
      x: xDec,
      y: phB + 12,
      text: d === 0 ? '1' : d === 1 ? '10' : d === -1 ? '0.1' : `10^${d}`,
      fontSize: 10.5,
      color: '#334155',
      fixed: true,
    });
    if (d < dMax) {
      for (const mult of [2, 3, 5]) {
        const xm = xOfW(mult * Math.pow(10, d));
        lines.push({ x1: xm, y1: magT, x2: xm, y2: magB, stroke: '#f1f5f9', width: 0.9 });
        lines.push({ x1: xm, y1: phT, x2: xm, y2: phB, stroke: '#f1f5f9', width: 0.9 });
      }
    }
  }

  // Magnitude dB horizontal grid lines
  const dbStep = dbMax - dbMin > 100 ? 40 : 20;
  for (let db = dbMin; db <= dbMax; db += dbStep) {
    const y = yOfDb(db);
    const isZero = db === 0;
    lines.push({
      x1: plotL,
      y1: y,
      x2: plotR,
      y2: y,
      stroke: isZero ? '#475569' : '#e2e8f0',
      width: isZero ? 1.4 : 0.9,
      dashed: isZero,
    });
    texts.push({
      x: plotL - 8,
      y,
      text: `${db}`,
      align: 'right',
      fontSize: 10,
      color: isZero ? '#0f172a' : '#475569',
      bold: isZero,
      fixed: true,
    });
  }

  // Phase horizontal grid lines
  const phStep = phMax - phMin > 225 ? 90 : 45;
  for (let ph = phMin; ph <= phMax; ph += phStep) {
    const y = yOfPh(ph);
    const isMinus180 = ph === -180;
    lines.push({
      x1: plotL,
      y1: y,
      x2: plotR,
      y2: y,
      stroke: isMinus180 ? '#b91c1c' : '#e2e8f0',
      width: isMinus180 ? 1.4 : 0.9,
      dashed: isMinus180,
    });
    texts.push({
      x: plotL - 8,
      y,
      text: `${ph}°`,
      align: 'right',
      fontSize: 10,
      color: isMinus180 ? '#b91c1c' : '#475569',
      bold: isMinus180,
      fixed: true,
    });
  }

  // Subplot borders
  polylines.push({
    points: [
      { x: plotL, y: magT },
      { x: plotR, y: magT },
      { x: plotR, y: magB },
      { x: plotL, y: magB },
    ],
    stroke: '#334155',
    width: 1.5,
    closed: true,
  });
  polylines.push({
    points: [
      { x: plotL, y: phT },
      { x: plotR, y: phT },
      { x: plotR, y: phB },
      { x: plotL, y: phB },
    ],
    stroke: '#334155',
    width: 1.5,
    closed: true,
  });

  // Axis Titles
  texts.push({ x: plotL + 6, y: magT + 11, text: 'Magnitude |G(jω)| (dB)', align: 'left', fontSize: 10.5, bold: true, color: '#0f172a', halo: true, fixed: true });
  texts.push({ x: plotL + 6, y: phT + 11, text: 'Phase ∠G(jω) (deg)', align: 'left', fontSize: 10.5, bold: true, color: '#0f172a', halo: true, fixed: true });
  texts.push({ x: (plotL + plotR) / 2, y: phB + 26, text: 'Frequency ω (rad/s) [Log Scale]', fontSize: 11, bold: true, color: '#0f172a', fixed: true });

  // Asymptotic Curves (dashed)
  if (spec.showAsymptotic !== false) {
    polylines.push({
      points: samples.map((s) => ({ x: xOfW(s.w), y: yOfDb(s.asymDb) })),
      stroke: '#64748b',
      width: 1.6,
      dashed: true,
    });
    polylines.push({
      points: samples.map((s) => ({ x: xOfW(s.w), y: yOfPh(s.asymDeg) })),
      stroke: '#64748b',
      width: 1.5,
      dashed: true,
    });
  }

  // Exact Curves (solid crisp blue)
  polylines.push({
    points: samples.map((s) => ({ x: xOfW(s.w), y: yOfDb(s.exactDb) })),
    stroke: '#1d4ed8',
    width: 2.3,
  });
  polylines.push({
    points: samples.map((s) => ({ x: xOfW(s.w), y: yOfPh(s.exactDeg) })),
    stroke: '#1d4ed8',
    width: 2.3,
  });

  // Corner frequency markers on magnitude plot
  for (const c of [...(spec.zeros || []), ...(spec.poles || [])]) {
    if (c.w >= wMin && c.w <= wMax) {
      const xc = xOfW(c.w);
      const val = evalBodeAtW(spec, c.w);
      const yc = yOfDb(val.asymDb);
      markers.push({ x: xc, y: yc, kind: 'dot', color: '#0f172a', radius: 3.2 });
      texts.push({
        x: xc,
        y: yc - 10,
        text: c.label || `ω=${fmtNum(c.w)}`,
        fontSize: 9.5,
        color: '#0f172a',
        halo: true,
      });
    }
  }

  // Automatically find Gain Crossover ω_gc & Phase Crossover ω_pc if not overridden
  let wgc = spec.gainCrossoverW;
  let pmDeg = spec.phaseMarginDeg;
  if (!wgc) {
    for (let i = 1; i < samples.length; i++) {
      if ((samples[i - 1].exactDb >= 0 && samples[i].exactDb <= 0) || (samples[i - 1].exactDb <= 0 && samples[i].exactDb >= 0)) {
        const denom = samples[i].exactDb - samples[i - 1].exactDb || 1;
        const frac = (0 - samples[i - 1].exactDb) / denom;
        const wCross = samples[i - 1].w + frac * (samples[i].w - samples[i - 1].w);
        wgc = wCross;
        pmDeg = 180 + evalBodeAtW(spec, wCross).exactDeg;
        break;
      }
    }
  }

  let wpc = spec.phaseCrossoverW;
  let gmDb = spec.gainMarginDb;
  if (!wpc) {
    for (let i = 1; i < samples.length; i++) {
      if ((samples[i - 1].exactDeg >= -180 && samples[i].exactDeg <= -180) || (samples[i - 1].exactDeg <= -180 && samples[i].exactDeg >= -180)) {
        const denom = samples[i].exactDeg - samples[i - 1].exactDeg || 1;
        const frac = (-180 - samples[i - 1].exactDeg) / denom;
        const wCross = samples[i - 1].w + frac * (samples[i].w - samples[i - 1].w);
        wpc = wCross;
        gmDb = -evalBodeAtW(spec, wCross).exactDb;
        break;
      }
    }
  }

  // Draw ω_gc and Phase Margin indicator
  if (wgc && wgc >= wMin && wgc <= wMax) {
    const xgc = xOfW(wgc);
    const val = evalBodeAtW(spec, wgc);
    const y0 = yOfDb(0);
    const yPh = yOfPh(val.exactDeg);
    const y180 = yOfPh(-180);
    lines.push({ x1: xgc, y1: y0, x2: xgc, y2: yPh, stroke: '#15803d', width: 1.2, dashed: true });
    markers.push({ x: xgc, y: y0, kind: 'circle', color: '#15803d', radius: 4 });
    lines.push({ x1: xgc, y1: y180, x2: xgc, y2: yPh, stroke: '#15803d', width: 2, arrowEnd: true, arrowStart: true });
    texts.push({
      x: xgc > 410 ? xgc - 8 : xgc + 8,
      y: (y180 + yPh) / 2,
      text: `PM = ${fmtNum(pmDeg ?? 180 + val.exactDeg)}° (ωgc=${fmtNum(wgc)})`,
      align: xgc > 410 ? 'right' : 'left',
      fontSize: 10,
      bold: true,
      color: '#15803d',
      halo: true,
    });
  }

  // Draw ω_pc and Gain Margin indicator
  if (wpc && wpc >= wMin && wpc <= wMax) {
    const xpc = xOfW(wpc);
    const val = evalBodeAtW(spec, wpc);
    const y0 = yOfDb(0);
    const yMag = yOfDb(val.exactDb);
    const y180 = yOfPh(-180);
    lines.push({ x1: xpc, y1: yMag, x2: xpc, y2: y180, stroke: '#b91c1c', width: 1.2, dashed: true });
    lines.push({ x1: xpc, y1: y0, x2: xpc, y2: yMag, stroke: '#b91c1c', width: 2, arrowEnd: true, arrowStart: true });
    markers.push({ x: xpc, y: y180, kind: 'circle', color: '#b91c1c', radius: 4 });
    texts.push({
      x: xpc > 410 ? xpc - 8 : xpc + 8,
      y: (y0 + yMag) / 2,
      text: `GM = ${fmtNum(gmDb ?? -val.exactDb)} dB (ωpc=${fmtNum(wpc)})`,
      align: xpc > 410 ? 'right' : 'left',
      fontSize: 10,
      bold: true,
      color: '#b91c1c',
      halo: true,
    });
  }

  // Top-right legend
  texts.push({
    x: plotR - 6,
    y: magT + 11,
    text: '— Exact   -- Asymptotic',
    align: 'right',
    fontSize: 10,
    color: '#334155',
    halo: true,
    fixed: true,
  });

  decollideChartTexts(texts, { minX: plotL + 4, maxX: plotR - 4, minY: magT + 4, maxY: phB - 4 });
  return { lines, circles, polylines, markers, texts };
}

// ---------------------------------------------------------------------------
// 3. CARTESIAN / SEMI-LOG ENGINEERING XY PLOT ENGINE
// ---------------------------------------------------------------------------

export function buildXYPlotScene(spec: XYPlotSpec): RenderedChartScene {
  const lines: ChartLine[] = [];
  const circles: ChartCircle[] = [];
  const polylines: ChartPolyline[] = [];
  const markers: ChartMarker[] = [];
  const texts: ChartText[] = [];

  const allX = (spec.series || []).flatMap((s) => s.points.map((p) => p.x));
  const allY = (spec.series || []).flatMap((s) => s.points.map((p) => p.y));
  for (const m of spec.markers || []) {
    allX.push(m.x);
    allY.push(m.y);
  }

  let xMin = spec.xMin ?? (allX.length ? Math.min(...allX) : 0);
  let xMax = spec.xMax ?? (allX.length ? Math.max(...allX) : 10);
  let yMin = spec.yMin ?? (allY.length ? Math.min(...allY) : 0);
  let yMax = spec.yMax ?? (allY.length ? Math.max(...allY) : 10);

  if (xMin === xMax) {
    xMin -= 1;
    xMax += 1;
  }
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  if (!spec.xMin && !spec.xLog) xMin -= (xMax - xMin) * 0.04;
  if (!spec.xMax && !spec.xLog) xMax += (xMax - xMin) * 0.04;
  if (!spec.yMin && !spec.yLog) yMin -= (yMax - yMin) * 0.08;
  if (!spec.yMax && !spec.yLog) yMax += (yMax - yMin) * 0.1;

  const plotL = 74;
  const plotR = 556;
  const plotT = 26;
  const plotB = 290;

  const mapX = (x: number) => {
    if (spec.xLog) {
      const lxMin = Math.log10(Math.max(1e-6, xMin));
      const lxMax = Math.log10(Math.max(1e-5, xMax));
      const lx = Math.log10(Math.max(1e-6, x));
      return plotL + ((lx - lxMin) / (lxMax - lxMin || 1)) * (plotR - plotL);
    }
    return plotL + ((x - xMin) / (xMax - xMin || 1)) * (plotR - plotL);
  };

  const mapY = (y: number) => {
    if (spec.yLog) {
      const lyMin = Math.log10(Math.max(1e-6, yMin));
      const lyMax = Math.log10(Math.max(1e-5, yMax));
      const ly = Math.log10(Math.max(1e-6, y));
      return plotB - ((ly - lyMin) / (lyMax - lyMin || 1)) * (plotB - plotT);
    }
    return plotB - ((y - yMin) / (yMax - yMin || 1)) * (plotB - plotT);
  };

  const xTicks = spec.xLog ? niceLogTicks(xMin, xMax) : niceTicks(xMin, xMax, 6);
  const yTicks = spec.yLog ? niceLogTicks(yMin, yMax) : niceTicks(yMin, yMax, 5);

  for (const xt of xTicks) {
    const px = mapX(xt);
    lines.push({ x1: px, y1: plotT, x2: px, y2: plotB, stroke: '#e2e8f0', width: 1 });
    texts.push({ x: px, y: plotB + 14, text: fmtNum(xt), fontSize: 10.5, color: '#475569', fixed: true });
  }
  for (const yt of yTicks) {
    const py = mapY(yt);
    lines.push({ x1: plotL, y1: py, x2: plotR, y2: py, stroke: '#e2e8f0', width: 1 });
    texts.push({ x: plotL - 8, y: py, text: fmtNum(yt), align: 'right', fontSize: 10.5, color: '#475569', fixed: true });
  }

  // Zero origin axes if inside view
  if (spec.showZeroAxes !== false) {
    if (!spec.xLog && xMin < 0 && xMax > 0) {
      const zx = mapX(0);
      lines.push({ x1: zx, y1: plotT, x2: zx, y2: plotB, stroke: '#64748b', width: 1.4 });
    }
    if (!spec.yLog && yMin < 0 && yMax > 0) {
      const zy = mapY(0);
      lines.push({ x1: plotL, y1: zy, x2: plotR, y2: zy, stroke: '#64748b', width: 1.4 });
    }
  }

  // Frame axes
  lines.push({ x1: plotL, y1: plotB, x2: plotR + 10, y2: plotB, stroke: '#0f172a', width: 1.8, arrowEnd: true });
  lines.push({ x1: plotL, y1: plotB, x2: plotL, y2: plotT - 10, stroke: '#0f172a', width: 1.8, arrowEnd: true });

  texts.push({ x: (plotL + plotR) / 2, y: plotB + 32, text: spec.xLabel, fontSize: 11.5, bold: true, color: '#0f172a', fixed: true });
  texts.push({ x: plotL + 6, y: plotT - 14, text: spec.yLabel, align: 'left', fontSize: 11.5, bold: true, color: '#0f172a', fixed: true });

  // Reference lines
  for (const vl of spec.vLines || []) {
    const px = mapX(vl.x);
    lines.push({ x1: px, y1: plotT, x2: px, y2: plotB, stroke: '#94a3b8', width: 1.3, dashed: vl.dashed !== false });
    if (vl.label) {
      texts.push({ x: px + 4, y: plotT + 14, text: vl.label, align: 'left', fontSize: 10, color: '#334155', halo: true });
    }
  }
  for (const hl of spec.hLines || []) {
    const py = mapY(hl.y);
    lines.push({ x1: plotL, y1: py, x2: plotR, y2: py, stroke: '#94a3b8', width: 1.3, dashed: hl.dashed !== false });
    if (hl.label) {
      texts.push({ x: plotR - 6, y: py - 9, text: hl.label, align: 'right', fontSize: 10, color: '#334155', halo: true });
    }
  }

  const palette = ['#1d4ed8', '#b91c1c', '#0f766e', '#0f172a'];
  (spec.series || []).forEach((s, idx) => {
    const col =
      s.color === 'force' || s.color === 'moment'
        ? '#b91c1c'
        : s.color === 'accent' || s.color === 'reaction'
          ? '#1d4ed8'
          : palette[idx % palette.length];
    const pts = s.points.map((p) => ({ x: mapX(p.x), y: mapY(p.y) }));
    if (pts.length >= 2) {
      polylines.push({
        points: pts,
        stroke: col,
        fill: s.fill ? (col === '#b91c1c' ? 'rgba(185,28,28,0.12)' : 'rgba(29,78,216,0.12)') : undefined,
        width: 2.4,
        dashed: s.dashed,
      });
    }
    s.points.forEach((p) => {
      if (p.label) {
        const mp = { x: mapX(p.x), y: mapY(p.y) };
        markers.push({ x: mp.x, y: mp.y, kind: 'dot', color: col, radius: 3.5 });
        texts.push({ x: mp.x, y: mp.y - 11, text: p.label, fontSize: 10, bold: true, color: col, halo: true });
      }
    });
    if ((spec.series || []).length > 1 && s.name) {
      texts.push({
        x: plotR - 8,
        y: plotT + 14 + idx * 16,
        text: `${s.dashed ? '--' : '—'} ${s.name}`,
        align: 'right',
        fontSize: 10.5,
        bold: true,
        color: col,
        halo: true,
        fixed: true,
      });
    }
  });

  for (const m of spec.markers || []) {
    const mx = mapX(m.x);
    const my = mapY(m.y);
    const col = m.color === 'force' ? '#b91c1c' : m.color === 'accent' ? '#1d4ed8' : '#0f172a';
    markers.push({ x: mx, y: my, kind: 'dot', color: col, radius: 4.5 });
    texts.push({ x: mx + 8, y: my - 10, text: m.label, align: 'left', fontSize: 10.5, bold: true, color: col, halo: true });
  }

  decollideChartTexts(texts, { minX: plotL + 4, maxX: plotR - 4, minY: plotT + 4, maxY: plotB - 4 });
  return { lines, circles, polylines, markers, texts };
}

// ---------------------------------------------------------------------------
// 4. POLAR / NYQUIST / PHASOR ENGINE
// ---------------------------------------------------------------------------

export function buildPolarPlotScene(spec: PolarPlotSpec): RenderedChartScene {
  const cx = 290;
  const cy = 172;
  const R = 132;

  const allR = [
    ...(spec.curves || []).flatMap((c) => c.points.map((p) => Math.abs(p.r))),
    ...(spec.vectors || []).map((v) => Math.abs(v.r)),
    spec.markMinusOne ? 1.2 : 0,
  ];
  const maxRad = Math.max(0.5, spec.maxRadius || Math.max(...allR, 1) * 1.15);

  const toScreen = (r: number, angleDeg: number): Point2D => {
    const rad = (angleDeg * Math.PI) / 180;
    const rr = (r / maxRad) * R;
    return { x: cx + rr * Math.cos(rad), y: cy - rr * Math.sin(rad) };
  };

  const lines: ChartLine[] = [];
  const circles: ChartCircle[] = [];
  const polylines: ChartPolyline[] = [];
  const markers: ChartMarker[] = [];
  const texts: ChartText[] = [];

  for (const frac of [0.33, 0.66, 1.0]) {
    circles.push({ cx, cy, r: R * frac, stroke: '#cbd5e1', width: 1 });
    texts.push({
      x: cx + R * frac + 4,
      y: cy + 10,
      text: fmtNum(maxRad * frac),
      align: 'left',
      fontSize: 9.5,
      color: '#64748b',
      halo: true,
      fixed: true,
    });
  }

  if (spec.showUnitCircle && maxRad >= 1) {
    circles.push({ cx, cy, r: (1 / maxRad) * R, stroke: '#94a3b8', width: 1.3, dashed: true });
  }

  for (let deg = 0; deg < 360; deg += 45) {
    const end = toScreen(maxRad, deg);
    lines.push({ x1: cx, y1: cy, x2: end.x, y2: end.y, stroke: deg % 90 === 0 ? '#64748b' : '#e2e8f0', width: deg % 90 === 0 ? 1.3 : 0.9 });
    if (deg % 90 === 0) {
      const lblPt = toScreen(maxRad * 1.11, deg);
      texts.push({
        x: lblPt.x,
        y: lblPt.y,
        text: deg === 0 ? '0° (Re)' : deg === 90 ? '90° (+jIm)' : deg === 180 ? '180° (-Re)' : '-90° (-jIm)',
        fontSize: 10,
        color: '#334155',
        bold: true,
        fixed: true,
      });
    }
  }

  if (spec.markMinusOne) {
    const m1 = toScreen(1, 180);
    markers.push({ x: m1.x, y: m1.y, kind: 'cross', color: '#b91c1c', radius: 5 });
    texts.push({ x: m1.x - 6, y: m1.y - 12, text: '(-1, j0)', align: 'right', fontSize: 10.5, bold: true, color: '#b91c1c', halo: true });
  }

  for (const c of spec.curves || []) {
    const col = c.color === 'force' ? '#b91c1c' : c.color === 'accent' ? '#1d4ed8' : '#0f172a';
    const pts = c.points.map((p) => toScreen(p.r, p.angleDeg));
    polylines.push({
      points: pts,
      stroke: col,
      width: 2.3,
      dashed: c.dashed,
      arrowMid: c.arrowMid !== false && pts.length >= 3,
      arrowEnd: true,
    });
    c.points.forEach((p) => {
      if (p.label) {
        const sp = toScreen(p.r, p.angleDeg);
        markers.push({ x: sp.x, y: sp.y, kind: 'dot', color: col, radius: 3.5 });
        texts.push({ x: sp.x + 6, y: sp.y - 9, text: p.label, align: 'left', fontSize: 10, bold: true, color: col, halo: true });
      }
    });
  }

  for (const v of spec.vectors || []) {
    const col = v.color === 'force' ? '#b91c1c' : v.color === 'accent' || v.color === 'reaction' ? '#1d4ed8' : '#0f172a';
    const tip = toScreen(v.r, v.angleDeg);
    lines.push({ x1: cx, y1: cy, x2: tip.x, y2: tip.y, stroke: col, width: 2.4, arrowEnd: true });
    texts.push({
      x: tip.x + (tip.x >= cx ? 8 : -8),
      y: tip.y + (tip.y >= cy ? 8 : -8),
      text: v.label,
      align: tip.x >= cx ? 'left' : 'right',
      fontSize: 11,
      bold: true,
      color: col,
      halo: true,
    });
  }

  decollideChartTexts(texts);
  return { lines, circles, polylines, markers, texts };
}

// ---------------------------------------------------------------------------
// 5. POLE-ZERO / ROOT LOCUS PLOT ENGINE
// ---------------------------------------------------------------------------

export function buildPoleZeroScene(spec: PoleZeroPlotSpec): RenderedChartScene {
  const lines: ChartLine[] = [];
  const circles: ChartCircle[] = [];
  const polylines: ChartPolyline[] = [];
  const markers: ChartMarker[] = [];
  const texts: ChartText[] = [];

  const allRe = [
    ...(spec.poles || []).map((p) => p.re),
    ...(spec.zeros || []).map((z) => z.re),
    ...(spec.loci || []).flatMap((l) => l.points.map((p) => p.re)),
    spec.domain === 'z' ? 1.2 : 1,
    spec.domain === 'z' ? -1.2 : -1,
  ];
  const allIm = [
    ...(spec.poles || []).map((p) => p.im),
    ...(spec.zeros || []).map((z) => z.im),
    ...(spec.loci || []).flatMap((l) => l.points.map((p) => p.im)),
    spec.domain === 'z' ? 1.2 : 2,
    spec.domain === 'z' ? -1.2 : -2,
  ];

  const xMin = spec.xMin ?? Math.min(...allRe) - 1;
  const xMax = spec.xMax ?? Math.max(...allRe) + 1;
  const yMin = spec.yMin ?? Math.min(...allIm) - 1;
  const yMax = spec.yMax ?? Math.max(...allIm) + 1;

  const plotL = 74;
  const plotR = 546;
  const plotT = 26;
  const plotB = 292;

  const mapX = (re: number) => plotL + ((re - xMin) / (xMax - xMin || 1)) * (plotR - plotL);
  const mapY = (im: number) => plotB - ((im - yMin) / (yMax - yMin || 1)) * (plotB - plotT);

  for (const xt of niceTicks(xMin, xMax, 6)) {
    const px = mapX(xt);
    lines.push({ x1: px, y1: plotT, x2: px, y2: plotB, stroke: xt === 0 ? '#334155' : '#e2e8f0', width: xt === 0 ? 1.8 : 1 });
    texts.push({ x: px, y: plotB + 14, text: fmtNum(xt), fontSize: 10, color: '#475569', fixed: true });
  }
  for (const yt of niceTicks(yMin, yMax, 5)) {
    const py = mapY(yt);
    lines.push({ x1: plotL, y1: py, x2: plotR, y2: py, stroke: yt === 0 ? '#334155' : '#e2e8f0', width: yt === 0 ? 1.8 : 1 });
    texts.push({ x: plotL - 8, y: py, text: yt === 0 ? '0' : `${fmtNum(yt)}j`, align: 'right', fontSize: 10, color: '#475569', fixed: true });
  }

  texts.push({ x: plotR + 6, y: mapY(0), text: spec.domain === 'z' ? 'Re(z)' : 'σ', align: 'left', fontSize: 11.5, bold: true, color: '#0f172a', fixed: true });
  texts.push({ x: mapX(0), y: plotT - 12, text: spec.domain === 'z' ? 'Im(z)' : 'jω', fontSize: 11.5, bold: true, color: '#0f172a', fixed: true });

  if (spec.domain === 'z') {
    const ox = mapX(0);
    const oy = mapY(0);
    const rx = Math.abs(mapX(1) - ox);
    const ry = Math.abs(mapY(1) - oy);
    const steps = 72;
    const pts: Point2D[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: ox + rx * Math.cos(a), y: oy - ry * Math.sin(a) });
    }
    polylines.push({ points: pts, stroke: '#64748b', width: 1.5, dashed: true, closed: true });
  }

  for (const locus of spec.loci || []) {
    const pts = locus.points.map((p) => ({ x: mapX(p.re), y: mapY(p.im) }));
    polylines.push({
      points: pts,
      stroke: locus.dashed ? '#64748b' : '#1d4ed8',
      width: locus.dashed ? 1.4 : 2.3,
      dashed: locus.dashed,
      arrowMid: !locus.dashed && pts.length >= 3,
    });
    if (locus.label && pts.length > 0) {
      const mid = pts[Math.floor(pts.length / 2)];
      texts.push({ x: mid.x + 6, y: mid.y - 10, text: locus.label, align: 'left', fontSize: 10, color: '#1d4ed8', halo: true });
    }
  }

  for (const p of spec.poles || []) {
    const px = mapX(p.re);
    const py = mapY(p.im);
    markers.push({ x: px, y: py, kind: 'cross', color: '#b91c1c', radius: 5.5 });
    if (p.label) {
      texts.push({ x: px + 8, y: py - 10, text: p.label, align: 'left', fontSize: 10.5, bold: true, color: '#b91c1c', halo: true });
    }
  }

  for (const z of spec.zeros || []) {
    const zx = mapX(z.re);
    const zy = mapY(z.im);
    markers.push({ x: zx, y: zy, kind: 'circle', color: '#1d4ed8', radius: 5 });
    if (z.label) {
      texts.push({ x: zx + 8, y: zy - 10, text: z.label, align: 'left', fontSize: 10.5, bold: true, color: '#1d4ed8', halo: true });
    }
  }

  decollideChartTexts(texts, { minX: plotL + 4, maxX: plotR - 4, minY: plotT + 4, maxY: plotB - 4 });
  return { lines, circles, polylines, markers, texts };
}

export function buildChartScene(diagram: EngineeringDiagram): RenderedChartScene | null {
  const spec = diagram.chartSpec;
  if (!spec) return null;

  if (spec.kind === 'smith_chart' || spec.smithChart) {
    return spec.smithChart ? buildSmithChartScene(spec.smithChart) : null;
  }
  if (spec.kind === 'bode_plot' || spec.bodePlot) {
    return spec.bodePlot ? buildBodePlotScene(spec.bodePlot) : null;
  }
  if (spec.kind === 'polar_plot' || spec.polarPlot) {
    return spec.polarPlot ? buildPolarPlotScene(spec.polarPlot) : null;
  }
  if (spec.kind === 'pole_zero' || spec.poleZeroPlot) {
    return spec.poleZeroPlot ? buildPoleZeroScene(spec.poleZeroPlot) : null;
  }
  if (spec.kind === 'xy_plot' || spec.xyPlot) {
    return spec.xyPlot ? buildXYPlotScene(spec.xyPlot) : null;
  }
  return null;
}

