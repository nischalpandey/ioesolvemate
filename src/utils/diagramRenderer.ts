import { DiagramElement, EngineeringDiagram } from '../types/exam';
import { buildChartScene } from './chartEngine';
import { computeResolvedDiagramLabels } from './diagramLayout';
import { latexToReadableUnicode } from './mathText';

// Deterministic PRNG for realistic organic pencil jitter without flicker on re-render
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pencilLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rng: () => number,
  roughness = 0.85,
  passes = 2
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;

  for (let p = 0; p < passes; p++) {
    const midX = (x1 + x2) / 2 + (rng() - 0.5) * roughness * Math.min(2.2, len * 0.015);
    const midY = (y1 + y2) / 2 + (rng() - 0.5) * roughness * Math.min(2.2, len * 0.015);
    ctx.beginPath();
    ctx.moveTo(x1 + (rng() - 0.5) * roughness * 0.5, y1 + (rng() - 0.5) * roughness * 0.5);
    ctx.quadraticCurveTo(midX, midY, x2 + (rng() - 0.5) * roughness * 0.5, y2 + (rng() - 0.5) * roughness * 0.5);
    ctx.stroke();
  }
}

function pencilArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  size: number,
  rng: () => number
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  const spread = Math.PI / 7;
  const xA = toX - size * Math.cos(angle - spread);
  const yA = toY - size * Math.sin(angle - spread);
  const xB = toX - size * Math.cos(angle + spread);
  const yB = toY - size * Math.sin(angle + spread);
  pencilLine(ctx, xA, yA, toX, toY, rng, 0.4, 2);
  pencilLine(ctx, xB, yB, toX, toY, rng, 0.4, 2);
  pencilLine(ctx, xA, yA, xB, yB, rng, 0.3, 1);
}

function pencilCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rng: () => number,
  fill = false
) {
  if (fill) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let p = 0; p < 2; p++) {
    ctx.beginPath();
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const rr = r + (rng() - 0.5) * 0.8;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

function pencilRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rng: () => number
) {
  pencilLine(ctx, x, y, x + w, y, rng);
  pencilLine(ctx, x + w, y, x + w, y + h, rng);
  pencilLine(ctx, x + w, y + h, x, y + h, rng);
  pencilLine(ctx, x, y + h, x, y, rng);
}

export function drawEngineeringDiagramOnCanvas(
  ctx: CanvasRenderingContext2D,
  diagram: EngineeringDiagram,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  seedOffset = 101
) {
  const rng = mulberry32(seedOffset + (diagram.title?.length || 1) * 37);
  const scaleX = boxW / 600;
  const scaleY = boxH / 340;
  const s = Math.min(scaleX, scaleY);
  const offsetX = boxX + (boxW - 600 * s) / 2;
  const offsetY = boxY + (boxH - 340 * s) / 2;

  const tx = (v = 0) => offsetX + v * s;
  const ty = (v = 0) => offsetY + v * s;
  const ts = (v = 1) => v * s;

  ctx.save();
  // Clean pencil figure border
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.34)';
  ctx.lineWidth = Math.max(1.1, 1.3 * s);
  ctx.setLineDash([6 * s, 4 * s]);
  ctx.strokeRect(offsetX + 4 * s, offsetY + 4 * s, 592 * s, 332 * s);
  ctx.setLineDash([]);

  const pencilColor = '#111419';
  const accentBlue = '#0f1318';
  const accentRed = '#181c23';

  const getColor = (el: { color?: DiagramElement['color'] }) => {
    if (el.color === 'force' || el.color === 'moment') return accentRed;
    if (el.color === 'reaction' || el.color === 'current' || el.color === 'accent') return accentBlue;
    return pencilColor;
  };

  // Suppress external labels inside Pass 1 geometry switch; Pass 2 renders de-collided labels on top.
  let allowInternalLabel = false;
  const drawLabel = (
    text: string | undefined,
    x: number,
    y: number,
    align: CanvasTextAlign = 'center',
    color = pencilColor,
    size = 16,
    withHalo = false,
    maxBoxW?: number
  ) => {
    if (!text) return;
    if (!allowInternalLabel && !withHalo) return;

    const rawLines = latexToReadableUnicode(String(text)).split('\n').map((l) => l.trim()).filter(Boolean);
    if (rawLines.length === 0) return;

    ctx.save();
    let fontPx = Math.max(12, Math.round(size * s));
    const buildLines = (px: number) => {
      ctx.font = `600 ${px}px "Patrick Hand", "Kalam", cursive`;
      if (!maxBoxW) return rawLines;
      const out: string[] = [];
      for (const rl of rawLines) {
        const words = rl.split(/\s+/);
        let cur = words[0] || '';
        for (let i = 1; i < words.length; i++) {
          const cand = `${cur} ${words[i]}`;
          if (ctx.measureText(cand).width <= maxBoxW) {
            cur = cand;
          } else {
            out.push(cur);
            cur = words[i];
          }
        }
        if (cur) out.push(cur);
      }
      return out;
    };

    let lines = buildLines(fontPx);
    if (maxBoxW) {
      while (fontPx > 11 && (lines.length > 3 || lines.some((l) => ctx.measureText(l).width > maxBoxW))) {
        fontPx -= 1;
        lines = buildLines(fontPx);
      }
    }

    ctx.font = `600 ${fontPx}px "Patrick Hand", "Kalam", cursive`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const lineStep = fontPx * 1.15;
    const startY = y - ((lines.length - 1) * lineStep) / 2;

    lines.forEach((ln, idx) => {
      const ly = startY + idx * lineStep;
      if (withHalo) {
        ctx.strokeStyle = '#faf6e8';
        ctx.lineWidth = Math.max(3.5, 6 * s);
        ctx.lineJoin = 'round';
        ctx.strokeText(ln, x, ly);
      }
      ctx.fillStyle = color;
      ctx.fillText(ln, x, ly);
    });
    ctx.restore();
  };

  const chartScene = buildChartScene(diagram);
  if (chartScene) {
    const mapChartColor = (hex?: string) => {
      if (!hex) return pencilColor;
      const lower = hex.toLowerCase();
      if (lower === '#e2e8f0' || lower === '#f1f5f9') return 'rgba(100, 116, 139, 0.28)';
      if (lower === '#cbd5e1') return 'rgba(71, 85, 105, 0.45)';
      if (lower === '#94a3b8' || lower === '#64748b' || lower === '#475569') return 'rgba(51, 65, 85, 0.72)';
      if (lower === '#b91c1c') return '#8f1d22';
      if (lower === '#1d4ed8' || lower === '#0284c7' || lower === '#0369a1') return '#163d8a';
      if (lower === '#15803d' || lower === '#0f766e') return '#145a32';
      return pencilColor;
    };

    for (const c of chartScene.circles) {
      ctx.save();
      ctx.strokeStyle = mapChartColor(c.stroke);
      ctx.lineWidth = Math.max(0.9, c.width * s);
      if (c.dashed) ctx.setLineDash([6 * s, 4 * s]);
      ctx.beginPath();
      ctx.arc(tx(c.cx), ty(c.cy), ts(c.r), 0, Math.PI * 2);
      if (c.fill && c.fill !== 'none') {
        ctx.fillStyle = c.fill;
        ctx.fill();
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const l of chartScene.lines) {
      ctx.save();
      ctx.strokeStyle = mapChartColor(l.stroke);
      ctx.lineWidth = Math.max(0.85, l.width * s);
      if (l.dashed) ctx.setLineDash([6 * s, 4 * s]);
      const x1 = tx(l.x1);
      const y1 = ty(l.y1);
      const x2 = tx(l.x2);
      const y2 = ty(l.y2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.arrowEnd) pencilArrowHead(ctx, x1, y1, x2, y2, 8 * s, rng);
      if (l.arrowStart) pencilArrowHead(ctx, x2, y2, x1, y1, 8 * s, rng);
      ctx.restore();
    }

    for (const pl of chartScene.polylines) {
      if (pl.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = mapChartColor(pl.stroke);
      ctx.lineWidth = Math.max(0.95, pl.width * s);
      if (pl.dashed) ctx.setLineDash([6 * s, 4 * s]);
      ctx.beginPath();
      ctx.moveTo(tx(pl.points[0].x), ty(pl.points[0].y));
      for (let i = 1; i < pl.points.length; i++) {
        ctx.lineTo(tx(pl.points[i].x), ty(pl.points[i].y));
      }
      if (pl.closed) ctx.closePath();
      if (pl.fill && pl.fill !== 'none') {
        ctx.fillStyle = pl.fill.includes('248, 250') ? 'rgba(250, 246, 232, 0.92)' : 'rgba(22, 61, 138, 0.08)';
        ctx.fill();
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (pl.arrowEnd) {
        const prev = pl.points[pl.points.length - 2];
        const last = pl.points[pl.points.length - 1];
        pencilArrowHead(ctx, tx(prev.x), ty(prev.y), tx(last.x), ty(last.y), 8 * s, rng);
      }
      if (pl.arrowMid && pl.points.length >= 3) {
        const midIdx = Math.floor(pl.points.length / 2);
        const m0 = pl.points[midIdx - 1];
        const m1 = pl.points[midIdx];
        pencilArrowHead(ctx, tx(m0.x), ty(m0.y), tx(m1.x), ty(m1.y), 7.5 * s, rng);
      }
      ctx.restore();
    }

    for (const m of chartScene.markers) {
      ctx.save();
      const mCol = mapChartColor(m.color);
      const rad = ts(m.radius ?? 4);
      const mx = tx(m.x);
      const my = ty(m.y);
      ctx.strokeStyle = mCol;
      ctx.fillStyle = mCol;
      ctx.lineWidth = Math.max(1.6, 2.1 * s);
      if (m.kind === 'cross') {
        ctx.beginPath();
        ctx.moveTo(mx - rad, my - rad);
        ctx.lineTo(mx + rad, my + rad);
        ctx.moveTo(mx - rad, my + rad);
        ctx.lineTo(mx + rad, my - rad);
        ctx.stroke();
      } else if (m.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(mx, my, rad, 0, Math.PI * 2);
        ctx.fillStyle = '#faf6e8';
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(mx, my, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const t of chartScene.texts) {
      ctx.save();
      const fontPx = Math.max(10.5, Math.round((t.fontSize ?? 11) * 1.18 * s));
      ctx.font = `${t.bold ? '700' : '600'} ${fontPx}px "Patrick Hand", "Kalam", cursive`;
      ctx.textAlign = t.align === 'left' ? 'left' : t.align === 'right' ? 'right' : 'center';
      ctx.textBaseline = 'middle';
      const x = tx(t.x);
      const y = ty(t.y);
      const cleanChartText = latexToReadableUnicode(t.text);
      if (t.halo) {
        ctx.strokeStyle = '#faf6e8';
        ctx.lineWidth = Math.max(3, 4.5 * s);
        ctx.lineJoin = 'round';
        ctx.strokeText(cleanChartText, x, y);
      }
      ctx.fillStyle = mapChartColor(t.color);
      ctx.fillText(cleanChartText, x, y);
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  const elements = diagram.elements || [];
  const resolvedLabels = computeResolvedDiagramLabels(elements);

  for (const el of elements) {
    // Allow internal symbol text (+ / -, gate/block interior text) during Pass 1
    allowInternalLabel = el.type === 'voltage_source' || el.type === 'opamp' || el.type === 'gate' || el.type === 'block';
    const strokeCol = getColor(el);
    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = strokeCol;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.6, 2.25 * s);

    switch (el.type) {
      case 'line': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        ctx.save();
        if (el.style === 'dashed') ctx.setLineDash([6 * s, 4 * s]);
        if (el.style === 'beam') ctx.lineWidth = Math.max(2.5, 4.2 * s);
        if (el.style === 'axis') {
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = Math.max(1, 1.5 * s);
        }
        pencilLine(ctx, x1, y1, x2, y2, rng, el.style === 'beam' ? 0.5 : 0.75);
        ctx.setLineDash([]);
        if (el.arrowEnd) pencilArrowHead(ctx, x1, y1, x2, y2, 9 * s, rng);
        if (el.arrowStart) pencilArrowHead(ctx, x2, y2, x1, y1, 9 * s, rng);
        if (el.arrowMid) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          pencilArrowHead(ctx, x1, y1, mx, my, 8 * s, rng);
        }
        ctx.restore();
        if (el.label) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const isVertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
          drawLabel(el.label, mx + (isVertical ? 14 * s : 0), my - (isVertical ? 0 : 12 * s), isVertical ? 'left' : 'center', strokeCol);
        }
        break;
      }

      case 'resistor': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy;
        const py = ux;
        const zigLen = Math.min(len * 0.65, 56 * s);
        const lead = (len - zigLen) / 2;
        const sx = x1 + ux * lead;
        const sy = y1 + uy * lead;
        const ex = x2 - ux * lead;
        const ey = y2 - uy * lead;
        pencilLine(ctx, x1, y1, sx, sy, rng);
        const peaks = 6;
        let prevX = sx;
        let prevY = sy;
        const amp = 7 * s;
        for (let i = 1; i <= peaks; i++) {
          const t = i / (peaks + 0.5);
          const sign = i % 2 === 1 ? 1 : -1;
          const nx = sx + ux * zigLen * (i === peaks ? 1 : t) + (i === peaks ? 0 : px * amp * sign);
          const ny = sy + uy * zigLen * (i === peaks ? 1 : t) + (i === peaks ? 0 : py * amp * sign);
          pencilLine(ctx, prevX, prevY, nx, ny, rng, 0.45, 2);
          prevX = nx;
          prevY = ny;
        }
        pencilLine(ctx, prevX, prevY, ex, ey, rng, 0.45, 1);
        pencilLine(ctx, ex, ey, x2, y2, rng);
        const mx = (x1 + x2) / 2 + px * 18 * s;
        const my = (y1 + y2) / 2 + py * 18 * s;
        drawLabel([el.label, el.value].filter(Boolean).join(' '), mx, my, 'center', pencilColor, 13);
        break;
      }

      case 'capacitor': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy;
        const py = ux;
        const gap = 8 * s;
        const plateH = 13 * s;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const p1x = mx - ux * (gap / 2);
        const p1y = my - uy * (gap / 2);
        const p2x = mx + ux * (gap / 2);
        const p2y = my + uy * (gap / 2);
        pencilLine(ctx, x1, y1, p1x, p1y, rng);
        pencilLine(ctx, p2x, p2y, x2, y2, rng);
        ctx.lineWidth = Math.max(1.8, 2.5 * s);
        pencilLine(ctx, p1x - px * plateH, p1y - py * plateH, p1x + px * plateH, p1y + py * plateH, rng, 0.4);
        pencilLine(ctx, p2x - px * plateH, p2y - py * plateH, p2x + px * plateH, p2y + py * plateH, rng, 0.4);
        drawLabel(el.label || el.value, mx + px * 20 * s, my + py * 20 * s, 'center', pencilColor, 13);
        break;
      }

      case 'inductor': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy;
        const py = ux;
        const coilLen = Math.min(len * 0.65, 54 * s);
        const lead = (len - coilLen) / 2;
        const sx = x1 + ux * lead;
        const sy = y1 + uy * lead;
        const ex = x2 - ux * lead;
        const ey = y2 - uy * lead;
        pencilLine(ctx, x1, y1, sx, sy, rng);
        const loops = 4;
        const r = coilLen / (loops * 2);
        const angle = Math.atan2(dy, dx);
        for (let i = 0; i < loops; i++) {
          const cx = sx + ux * r * (2 * i + 1);
          const cy = sy + uy * r * (2 * i + 1);
          ctx.beginPath();
          ctx.arc(cx, cy, r, angle + Math.PI, angle, false);
          ctx.stroke();
        }
        pencilLine(ctx, ex, ey, x2, y2, rng);
        drawLabel(el.label || el.value, (x1 + x2) / 2 + px * 18 * s, (y1 + y2) / 2 + py * 18 * s, 'center', pencilColor, 13);
        break;
      }

      case 'voltage_source': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const r = ts(el.r || 22);
        pencilCircle(ctx, cx, cy, r, rng);
        if (el.kind === 'ac') {
          ctx.beginPath();
          ctx.moveTo(cx - r * 0.55, cy);
          ctx.quadraticCurveTo(cx - r * 0.25, cy - r * 0.55, cx, cy);
          ctx.quadraticCurveTo(cx + r * 0.25, cy + r * 0.55, cx + r * 0.55, cy);
          ctx.stroke();
        } else {
          drawLabel('+', cx, cy - r * 0.42, 'center', accentRed, 14);
          drawLabel('−', cx, cy + r * 0.42, 'center', pencilColor, 14);
        }
        drawLabel(el.label, cx - r - 10 * s, cy, 'right', accentBlue, 13);
        break;
      }

      case 'current_source': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const r = ts(el.r || 22);
        pencilCircle(ctx, cx, cy, r, rng);
        pencilLine(ctx, cx, cy + r * 0.55, cx, cy - r * 0.55, rng);
        pencilArrowHead(ctx, cx, cy + r * 0.55, cx, cy - r * 0.55, 7 * s, rng);
        drawLabel(el.label, cx - r - 10 * s, cy, 'right', accentBlue, 13);
        break;
      }

      case 'ground': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        pencilLine(ctx, cx, cy, cx, cy + 12 * s, rng);
        pencilLine(ctx, cx - 14 * s, cy + 12 * s, cx + 14 * s, cy + 12 * s, rng);
        pencilLine(ctx, cx - 9 * s, cy + 17 * s, cx + 9 * s, cy + 17 * s, rng);
        pencilLine(ctx, cx - 4 * s, cy + 22 * s, cx + 4 * s, cy + 22 * s, rng);
        break;
      }

      case 'node': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        pencilCircle(ctx, cx, cy, ts(el.r || 4), rng, el.filled !== false);
        if (el.label) {
          drawLabel(el.label, cx, cy - 13 * s, 'center', accentBlue, 13);
        }
        break;
      }

      case 'diode': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const px = -uy;
        const py = ux;
        const sz = 11 * s;
        pencilLine(ctx, x1, y1, mx - ux * sz, my - uy * sz, rng);
        pencilLine(ctx, mx + ux * sz, my + uy * sz, x2, y2, rng);
        pencilLine(ctx, mx - ux * sz + px * sz, my - uy * sz + py * sz, mx + ux * sz, my + uy * sz, rng);
        pencilLine(ctx, mx - ux * sz - px * sz, my - uy * sz - py * sz, mx + ux * sz, my + uy * sz, rng);
        pencilLine(ctx, mx - ux * sz + px * sz, my - uy * sz + py * sz, mx - ux * sz - px * sz, my - uy * sz - py * sz, rng);
        pencilLine(ctx, mx + ux * sz + px * sz, my + uy * sz + py * sz, mx + ux * sz - px * sz, my + uy * sz - py * sz, rng);
        drawLabel(el.label, mx + px * 18 * s, my + py * 18 * s, 'center', pencilColor, 13);
        break;
      }

      case 'opamp': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const w = ts(el.w || 64);
        const h = ts(el.h || 56);
        const lx = cx - w / 2;
        const rx = cx + w / 2;
        pencilLine(ctx, lx, cy - h / 2, lx, cy + h / 2, rng);
        pencilLine(ctx, lx, cy - h / 2, rx, cy, rng);
        pencilLine(ctx, lx, cy + h / 2, rx, cy, rng);
        drawLabel('−', lx + 10 * s, cy - h * 0.22, 'center', pencilColor, 14);
        drawLabel('+', lx + 10 * s, cy + h * 0.22, 'center', pencilColor, 14);
        if (el.label) drawLabel(el.label, cx - 4 * s, cy - h * 0.65, 'center', accentBlue, 13);
        break;
      }

      case 'transistor': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const r = ts(el.r || 22);
        pencilCircle(ctx, cx, cy, r, rng);
        pencilLine(ctx, cx - r * 0.35, cy - r * 0.5, cx - r * 0.35, cy + r * 0.5, rng);
        pencilLine(ctx, cx - r, cy, cx - r * 0.35, cy, rng);
        pencilLine(ctx, cx - r * 0.35, cy - r * 0.25, cx + r * 0.55, cy - r * 0.75, rng);
        pencilLine(ctx, cx - r * 0.35, cy + r * 0.25, cx + r * 0.55, cy + r * 0.75, rng);
        pencilArrowHead(ctx, cx - r * 0.35, cy + r * 0.25, cx + r * 0.55, cy + r * 0.75, 6 * s, rng);
        if (el.label) drawLabel(el.label, cx + r + 8 * s, cy, 'left', pencilColor, 13);
        break;
      }

      case 'gate': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const w = ts(el.w || 52);
        const h = ts(el.h || 36);
        const lx = cx - w / 2;
        const tyPos = cy - h / 2;
        if (el.gateType === 'NOT') {
          pencilLine(ctx, lx, tyPos, lx, tyPos + h, rng);
          pencilLine(ctx, lx, tyPos, lx + w * 0.78, cy, rng);
          pencilLine(ctx, lx, tyPos + h, lx + w * 0.78, cy, rng);
          pencilCircle(ctx, lx + w * 0.86, cy, 4 * s, rng);
        } else {
          pencilRect(ctx, lx, tyPos, w * 0.85, h, rng);
          if (el.gateType === 'NAND' || el.gateType === 'NOR') {
            pencilCircle(ctx, lx + w * 0.93, cy, 4 * s, rng);
          }
        }
        drawLabel(el.gateType || el.label || 'GATE', cx - 3 * s, cy, 'center', accentBlue, 14, false, w * 0.78);
        break;
      }

      case 'block': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        const w = ts(el.w || 100);
        const h = ts(el.h || 46);
        if (el.shape === 'sum' || el.shape === 'circle') {
          const r = ts(el.r || 18);
          pencilCircle(ctx, cx, cy, r, rng);
          if (el.shape === 'sum') {
            pencilLine(ctx, cx - r * 0.7, cy - r * 0.7, cx + r * 0.7, cy + r * 0.7, rng, 0.35, 1);
            pencilLine(ctx, cx - r * 0.7, cy + r * 0.7, cx + r * 0.7, cy - r * 0.7, rng, 0.35, 1);
          }
          drawLabel(el.text || el.label, cx, cy - r - 11 * s, 'center', pencilColor, 14.5);
        } else if (el.shape === 'diamond') {
          pencilLine(ctx, cx, cy - h / 2, cx + w / 2, cy, rng, 0.45);
          pencilLine(ctx, cx + w / 2, cy, cx, cy + h / 2, rng, 0.45);
          pencilLine(ctx, cx, cy + h / 2, cx - w / 2, cy, rng, 0.45);
          pencilLine(ctx, cx - w / 2, cy, cx, cy - h / 2, rng, 0.45);
          drawLabel(el.text || el.label, cx, cy, 'center', pencilColor, 14, false, w * 0.74);
        } else {
          pencilRect(ctx, cx - w / 2, cy - h / 2, w, h, rng);
          drawLabel(el.text || el.label, cx, cy, 'center', pencilColor, 15, false, w - 10 * s);
        }
        break;
      }

      case 'force_arrow': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        ctx.lineWidth = Math.max(1.8, 2.4 * s);
        pencilLine(ctx, x1, y1, x2, y2, rng, 0.6);
        pencilArrowHead(ctx, x1, y1, x2, y2, 10 * s, rng);
        if (el.label) {
          const isVertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
          drawLabel(
            el.label,
            isVertical ? x1 + 8 * s : (x1 + x2) / 2,
            isVertical ? (y1 + y2) / 2 : y1 - 12 * s,
            isVertical ? 'left' : 'center',
            strokeCol,
            13
          );
        }
        break;
      }

      case 'support': {
        const cx = tx(el.x);
        const cy = ty(el.y);
        if (el.kind === 'fixed_left' || el.kind === 'fixed_right') {
          const dir = el.kind === 'fixed_left' ? -1 : 1;
          pencilLine(ctx, cx, cy - 28 * s, cx, cy + 28 * s, rng, 0.5);
          for (let hy = -24; hy <= 24; hy += 8) {
            pencilLine(ctx, cx, cy + hy * s, cx + dir * 10 * s, cy + (hy + 6) * s, rng, 0.3, 1);
          }
        } else {
          // Pin or Roller triangle
          pencilLine(ctx, cx, cy, cx - 12 * s, cy + 18 * s, rng);
          pencilLine(ctx, cx, cy, cx + 12 * s, cy + 18 * s, rng);
          pencilLine(ctx, cx - 12 * s, cy + 18 * s, cx + 12 * s, cy + 18 * s, rng);
          if (el.kind === 'roller') {
            pencilCircle(ctx, cx - 6 * s, cy + 22 * s, 3.5 * s, rng);
            pencilCircle(ctx, cx + 6 * s, cy + 22 * s, 3.5 * s, rng);
            pencilLine(ctx, cx - 15 * s, cy + 26 * s, cx + 15 * s, cy + 26 * s, rng);
          } else {
            pencilLine(ctx, cx - 15 * s, cy + 19 * s, cx + 15 * s, cy + 19 * s, rng);
          }
        }
        if (el.label) drawLabel(el.label, cx, cy + 36 * s, 'center', accentBlue, 13);
        break;
      }

      case 'udl': {
        const x1 = tx(el.x1);
        const x2 = tx(el.x2);
        const y = ty(el.y);
        const h = ts(el.height || 26);
        const topY = y - h;
        ctx.strokeStyle = '#1f232a';
        pencilLine(ctx, x1, topY, x2, topY, rng);
        const count = Math.max(4, Math.floor(Math.abs(x2 - x1) / (26 * s)));
        for (let i = 0; i <= count; i++) {
          const ax = x1 + ((x2 - x1) * i) / count;
          pencilLine(ctx, ax, topY, ax, y - 3 * s, rng, 0.4, 1);
          pencilArrowHead(ctx, ax, topY, ax, y - 3 * s, 6 * s, rng);
        }
        if (el.label) drawLabel(el.label, (x1 + x2) / 2, topY - 12 * s, 'center', '#1f232a', 13);
        break;
      }

      case 'curve': {
        const pts = el.points || [];
        if (pts.length < 2) break;
        ctx.save();
        if (el.dashed) ctx.setLineDash([6 * s, 4 * s]);
        if (el.fill) {
          ctx.beginPath();
          ctx.moveTo(tx(pts[0].x), ty(pts[0].y));
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(tx(pts[i].x), ty(pts[i].y));
          }
          if (el.closed) ctx.closePath();
          ctx.fillStyle = el.color === 'moment' ? 'rgba(28, 32, 38, 0.10)' : 'rgba(28, 32, 38, 0.07)';
          ctx.fill();
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const p1x = tx(pts[i].x);
          const p1y = ty(pts[i].y);
          const p2x = tx(pts[i + 1].x);
          const p2y = ty(pts[i + 1].y);
          pencilLine(ctx, p1x, p1y, p2x, p2y, rng, 0.55);
          if (el.arrowMid) {
            pencilArrowHead(ctx, p1x, p1y, (p1x + p2x) / 2, (p1y + p2y) / 2, 7 * s, rng);
          }
        }
        if (el.closed && pts.length > 2) {
          pencilLine(ctx, tx(pts[pts.length - 1].x), ty(pts[pts.length - 1].y), tx(pts[0].x), ty(pts[0].y), rng, 0.55);
        }
        ctx.restore();
        if (el.label) {
          const mid = pts[Math.floor(pts.length / 2)];
          drawLabel(el.label, tx(mid.x), ty(mid.y) - 12 * s, 'center', strokeCol, 13);
        }
        break;
      }

      case 'dimension': {
        const x1 = tx(el.x1);
        const y1 = ty(el.y1);
        const x2 = tx(el.x2);
        const y2 = ty(el.y2);
        const off = ts(el.offset ?? 24);
        ctx.save();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = Math.max(1, 1.2 * s);
        pencilLine(ctx, x1, y1, x1, y1 + off, rng, 0.3, 1);
        pencilLine(ctx, x2, y2, x2, y2 + off, rng, 0.3, 1);
        const dy = y1 + off - (off > 0 ? 4 * s : -4 * s);
        pencilLine(ctx, x1, dy, x2, dy, rng, 0.3, 1);
        pencilArrowHead(ctx, x2, dy, x1, dy, 6 * s, rng);
        pencilArrowHead(ctx, x1, dy, x2, dy, 6 * s, rng);
        ctx.restore();
        if (el.label) drawLabel(el.label, (x1 + x2) / 2, dy + 12 * s, 'center', '#334155', 12);
        break;
      }

      case 'hatch_rect': {
        const x = tx(el.x);
        const y = ty(el.y);
        const w = ts(el.w || 60);
        const h = ts(el.h || 40);
        pencilRect(ctx, x, y, w, h, rng);
        ctx.save();
        ctx.strokeStyle = 'rgba(52, 58, 70, 0.45)';
        ctx.lineWidth = Math.max(0.8, 1 * s);
        for (let hx = 8 * s; hx < w + h; hx += 10 * s) {
          const sx = x + Math.min(hx, w);
          const sy = y + Math.max(0, hx - w);
          const ex = x + Math.max(0, hx - h);
          const ey = y + Math.min(hx, h);
          pencilLine(ctx, sx, sy, ex, ey, rng, 0.25, 1);
        }
        ctx.restore();
        if (el.label) drawLabel(el.label, x + w / 2, y + h + 13 * s, 'center', pencilColor, 12);
        break;
      }

      case 'text': {
        break;
      }
    }
  }

  // Pass 2: Render all external labels de-collided with paper-matched halo so lines never cross through text
  for (const lbl of resolvedLabels.values()) {
    drawLabel(
      lbl.text,
      tx(lbl.x),
      ty(lbl.y),
      lbl.align,
      getColor(lbl),
      lbl.bold ? 17 : 15.5,
      true
    );
  }

  ctx.restore();
}
