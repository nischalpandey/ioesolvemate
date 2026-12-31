import { Maximize2, Minimize2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DiagramElement, EngineeringDiagram } from '../types/exam';
import { buildChartScene } from '../utils/chartEngine';
import { computeResolvedDiagramLabels } from '../utils/diagramLayout';
import { latexToReadableUnicode } from '../utils/mathText';
import { RichMathText } from './MathBlock';

interface EngineeringDiagramSVGProps {
  diagram: EngineeringDiagram;
}

function getStrokeColor(el: { color?: DiagramElement['color'] }): string {
  switch (el.color) {
    case 'force':
    case 'moment':
      return '#b91c1c';
    case 'reaction':
    case 'current':
    case 'accent':
      return '#1d4ed8';
    default:
      return '#0f172a';
  }
}

function wrapBlockLines(raw: string | undefined, maxWidthPx: number): string[] {
  const parts = String(raw || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return [];
  const approxCharLimit = Math.max(8, Math.floor(maxWidthPx / 7.2));
  const out: string[] = [];
  for (const part of parts) {
    if (part.length <= approxCharLimit) {
      out.push(part);
      continue;
    }
    const words = part.split(/\s+/);
    let cur = words[0] || '';
    for (let i = 1; i < words.length; i++) {
      if (`${cur} ${words[i]}`.length <= approxCharLimit) {
        cur = `${cur} ${words[i]}`;
      } else {
        out.push(cur);
        cur = words[i];
      }
    }
    if (cur) out.push(cur);
  }
  return out.slice(0, 4);
}

function markerForColor(stroke: string): string | undefined {
  if (stroke === '#b91c1c') return 'url(#arrow-red)';
  if (stroke === '#1d4ed8') return 'url(#arrow-blue)';
  return 'url(#arrow-dark)';
}

export function EngineeringDiagramSVG({ diagram }: EngineeringDiagramSVGProps) {
  const [expanded, setExpanded] = useState(false);
  const elements = useMemo(() => diagram.elements || [], [diagram.elements]);
  const chartScene = useMemo(() => buildChartScene(diagram), [diagram]);
  const resolvedLabels = useMemo(
    () => (chartScene ? new Map() : computeResolvedDiagramLabels(elements)),
    [chartScene, elements]
  );

  return (
    <figure className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs">
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
        <figcaption className="text-sm font-semibold text-slate-800 truncate">
          <RichMathText text={diagram.title} />
        </figcaption>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono text-slate-500 whitespace-nowrap uppercase">
            {diagram.diagramType.replace('_', ' / ')}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-blue-700 bg-white border border-slate-200 rounded-md transition-colors"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {expanded ? 'Standard' : 'Larger'}
          </button>
        </div>
      </div>
      <div className="p-3 sm:p-5 bg-white">
        <svg
          viewBox="-14 -12 628 364"
          className={`w-full h-auto block ${expanded ? 'max-h-[760px]' : 'max-h-[540px]'}`}
          role="img"
          aria-label={diagram.title}
        >
          <defs>
            <pattern id="draft-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" strokeWidth="0.9" />
            </pattern>
            <marker id="arrow-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0f172a" />
            </marker>
            <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#b91c1c" />
            </marker>
            <marker id="arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#1d4ed8" />
            </marker>
            <pattern id="diag-hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#64748b" strokeWidth="1.2" />
            </pattern>
          </defs>

          <rect x="0" y="0" width="600" height="340" fill={chartScene ? '#ffffff' : 'url(#draft-grid)'} rx="4" />

          {chartScene && (
            <g>
              {chartScene.circles.map((c, idx) => (
                <circle
                  key={`cc-${idx}`}
                  cx={c.cx}
                  cy={c.cy}
                  r={c.r}
                  fill={c.fill || 'none'}
                  stroke={c.stroke}
                  strokeWidth={c.width}
                  strokeDasharray={c.dashed ? '5 4' : undefined}
                />
              ))}

              {chartScene.lines.map((l, idx) => (
                <line
                  key={`cl-${idx}`}
                  x1={l.x1}
                  y1={l.y1}
                  x2={l.x2}
                  y2={l.y2}
                  stroke={l.stroke}
                  strokeWidth={l.width}
                  strokeDasharray={l.dashed ? '5 4' : undefined}
                  markerStart={l.arrowStart ? markerForColor(l.stroke) : undefined}
                  markerEnd={l.arrowEnd ? markerForColor(l.stroke) : undefined}
                />
              ))}

              {chartScene.polylines.map((pl, idx) => {
                if (pl.points.length < 2) return null;
                const ptsStr = pl.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const midIdx = Math.floor(pl.points.length / 2);
                const mFrom = pl.points[Math.max(0, midIdx - 1)];
                const mTo = pl.points[Math.min(pl.points.length - 1, midIdx)];
                return (
                  <g key={`cp-${idx}`}>
                    {pl.closed ? (
                      <polygon
                        points={ptsStr}
                        fill={pl.fill || 'none'}
                        stroke={pl.stroke}
                        strokeWidth={pl.width}
                        strokeDasharray={pl.dashed ? '5 4' : undefined}
                        strokeLinejoin="round"
                      />
                    ) : (
                      <polyline
                        points={ptsStr}
                        fill={pl.fill || 'none'}
                        stroke={pl.stroke}
                        strokeWidth={pl.width}
                        strokeDasharray={pl.dashed ? '5 4' : undefined}
                        strokeLinejoin="round"
                        markerEnd={pl.arrowEnd ? markerForColor(pl.stroke) : undefined}
                      />
                    )}
                    {pl.arrowMid && mFrom && mTo && (
                      <line
                        x1={mFrom.x}
                        y1={mFrom.y}
                        x2={mTo.x}
                        y2={mTo.y}
                        stroke="transparent"
                        strokeWidth={pl.width}
                        markerEnd={markerForColor(pl.stroke)}
                      />
                    )}
                  </g>
                );
              })}

              {chartScene.markers.map((m, idx) => {
                const rad = m.radius ?? 4;
                if (m.kind === 'cross') {
                  return (
                    <g key={`cm-${idx}`}>
                      <line x1={m.x - rad} y1={m.y - rad} x2={m.x + rad} y2={m.y + rad} stroke={m.color} strokeWidth="2.2" />
                      <line x1={m.x - rad} y1={m.y + rad} x2={m.x + rad} y2={m.y - rad} stroke={m.color} strokeWidth="2.2" />
                    </g>
                  );
                }
                if (m.kind === 'circle') {
                  return (
                    <circle
                      key={`cm-${idx}`}
                      cx={m.x}
                      cy={m.y}
                      r={rad}
                      fill="#ffffff"
                      stroke={m.color}
                      strokeWidth="2.1"
                    />
                  );
                }
                return <circle key={`cm-${idx}`} cx={m.x} cy={m.y} r={rad} fill={m.color} />;
              })}

              {chartScene.texts.map((t, idx) => (
                <text
                  key={`ct-${idx}`}
                  x={t.x}
                  y={t.y}
                  textAnchor={t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle'}
                  dominantBaseline="middle"
                  fontSize={t.fontSize ?? 11}
                  fontWeight={t.bold ? '700' : '500'}
                  fontFamily="IBM Plex Mono, monospace"
                  fill={t.color || '#0f172a'}
                  stroke={t.halo ? '#ffffff' : undefined}
                  strokeWidth={t.halo ? 3.5 : undefined}
                  strokeLinejoin="round"
                  style={t.halo ? { paintOrder: 'stroke fill' } : undefined}
                >
                  {latexToReadableUnicode(t.text)}
                </text>
              ))}
            </g>
          )}

          {/* Pass 1: Crisp Engineering Geometry */}
          {!chartScene && (
          <g>
            {elements.map((el, idx) => {
              const color = getStrokeColor(el);
              const markerId =
                color === '#b91c1c' ? 'url(#arrow-red)' : color === '#1d4ed8' ? 'url(#arrow-blue)' : 'url(#arrow-dark)';

              switch (el.type) {
                case 'line': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  return (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={el.style === 'axis' ? '#475569' : el.style === 'dashed' ? '#94a3b8' : color}
                      strokeWidth={el.style === 'beam' ? 5.5 : el.style === 'axis' ? 1.8 : el.style === 'dashed' ? 1.6 : 2.4}
                      strokeDasharray={el.style === 'dashed' ? '5 4' : undefined}
                      markerEnd={el.arrowEnd ? markerId : undefined}
                      markerStart={el.arrowStart ? markerId : undefined}
                    />
                  );
                }

                case 'resistor': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const len = Math.hypot(dx, dy) || 1;
                  const ux = dx / len;
                  const uy = dy / len;
                  const px = -uy;
                  const py = ux;
                  const zigLen = Math.min(len * 0.56, 52);
                  const lead = (len - zigLen) / 2;
                  const sx = x1 + ux * lead;
                  const sy = y1 + uy * lead;
                  const ex = x2 - ux * lead;
                  const ey = y2 - uy * lead;
                  const pts: string[] = [`${x1},${y1}`, `${sx},${sy}`];
                  const peaks = 6;
                  for (let i = 1; i <= peaks; i++) {
                    const t = i / (peaks + 0.5);
                    const sign = i % 2 === 1 ? 1 : -1;
                    const nx = sx + ux * zigLen * (i === peaks ? 1 : t) + (i === peaks ? 0 : px * 7 * sign);
                    const ny = sy + uy * zigLen * (i === peaks ? 1 : t) + (i === peaks ? 0 : py * 7 * sign);
                    pts.push(`${nx},${ny}`);
                  }
                  pts.push(`${ex},${ey}`, `${x2},${y2}`);
                  return (
                    <polyline
                      key={idx}
                      points={pts.join(' ')}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                  );
                }

                case 'capacitor': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const len = Math.hypot(dx, dy) || 1;
                  const ux = dx / len;
                  const uy = dy / len;
                  const px = -uy;
                  const py = ux;
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  const p1x = mx - ux * 4;
                  const p1y = my - uy * 4;
                  const p2x = mx + ux * 4;
                  const p2y = my + uy * 4;
                  return (
                    <g key={idx}>
                      <line x1={x1} y1={y1} x2={p1x} y2={p1y} stroke={color} strokeWidth="2" />
                      <line x1={p2x} y1={p2y} x2={x2} y2={y2} stroke={color} strokeWidth="2" />
                      <line x1={p1x - px * 13} y1={p1y - py * 13} x2={p1x + px * 13} y2={p1y + py * 13} stroke={color} strokeWidth="2.5" />
                      <line x1={p2x - px * 13} y1={p2y - py * 13} x2={p2x + px * 13} y2={p2y + py * 13} stroke={color} strokeWidth="2.5" />
                    </g>
                  );
                }

                case 'inductor': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const len = Math.hypot(dx, dy) || 1;
                  const ux = dx / len;
                  const uy = dy / len;
                  const coilLen = Math.min(len * 0.62, 54);
                  const lead = (len - coilLen) / 2;
                  const sx = x1 + ux * lead;
                  const sy = y1 + uy * lead;
                  const loops = 4;
                  const r = coilLen / (loops * 2);
                  let d = `M ${x1} ${y1} L ${sx} ${sy}`;
                  for (let i = 0; i < loops; i++) {
                    const nx = sx + ux * r * 2 * (i + 1);
                    const ny = sy + uy * r * 2 * (i + 1);
                    d += ` A ${r} ${r} 0 0 1 ${nx} ${ny}`;
                  }
                  d += ` L ${x2} ${y2}`;
                  return <path key={idx} d={d} fill="none" stroke={color} strokeWidth="2" />;
                }

                case 'voltage_source': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  const r = el.r ?? 22;
                  return (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r={r} fill="#ffffff" stroke={color} strokeWidth="2" />
                      {el.kind === 'ac' ? (
                        <path
                          d={`M ${cx - r * 0.55} ${cy} Q ${cx - r * 0.25} ${cy - r * 0.55} ${cx} ${cy} Q ${cx + r * 0.25} ${cy + r * 0.55} ${cx + r * 0.55} ${cy}`}
                          fill="none"
                          stroke={color}
                          strokeWidth="1.8"
                        />
                      ) : (
                        <>
                          <text x={cx} y={cy - r * 0.36} textAnchor="middle" dominantBaseline="middle" fontSize="14" fontWeight="700" fill="#b91c1c">
                            +
                          </text>
                          <text x={cx} y={cy + r * 0.42} textAnchor="middle" dominantBaseline="middle" fontSize="14" fontWeight="700" fill="#0f172a">
                            −
                          </text>
                        </>
                      )}
                    </g>
                  );
                }

                case 'current_source': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  const r = el.r ?? 22;
                  return (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r={r} fill="#ffffff" stroke={color} strokeWidth="2" />
                      <line x1={cx} y1={cy + r * 0.55} x2={cx} y2={cy - r * 0.55} stroke={color} strokeWidth="2" markerEnd={markerId} />
                    </g>
                  );
                }

                case 'ground': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  return (
                    <g key={idx}>
                      <line x1={cx} y1={cy} x2={cx} y2={cy + 12} stroke={color} strokeWidth="2" />
                      <line x1={cx - 14} y1={cy + 12} x2={cx + 14} y2={cy + 12} stroke={color} strokeWidth="2" />
                      <line x1={cx - 9} y1={cy + 17} x2={cx + 9} y2={cy + 17} stroke={color} strokeWidth="2" />
                      <line x1={cx - 4} y1={cy + 22} x2={cx + 4} y2={cy + 22} stroke={color} strokeWidth="2" />
                    </g>
                  );
                }

                case 'node': {
                  const cx = el.x ?? 0;
                  const cy = Math.max(10, Math.min(330, el.y ?? 0));
                  return (
                    <circle
                      key={idx}
                      cx={cx}
                      cy={cy}
                      r={el.r ?? 4}
                      fill={el.filled === false ? '#ffffff' : color}
                      stroke={color}
                      strokeWidth="2"
                    />
                  );
                }

                case 'diode': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  const angle = Math.atan2(y2 - y1, x2 - x1);
                  const ux = Math.cos(angle);
                  const uy = Math.sin(angle);
                  const px = -uy;
                  const py = ux;
                  const sz = 11;
                  return (
                    <g key={idx}>
                      <line x1={x1} y1={y1} x2={mx - ux * sz} y2={my - uy * sz} stroke={color} strokeWidth="2" />
                      <line x1={mx + ux * sz} y1={my + uy * sz} x2={x2} y2={y2} stroke={color} strokeWidth="2" />
                      <polygon
                        points={`${mx - ux * sz + px * sz},${my - uy * sz + py * sz} ${mx - ux * sz - px * sz},${my - uy * sz - py * sz} ${mx + ux * sz},${my + uy * sz}`}
                        fill="#fff"
                        stroke={color}
                        strokeWidth="2"
                      />
                      <line
                        x1={mx + ux * sz + px * sz}
                        y1={my + uy * sz + py * sz}
                        x2={mx + ux * sz - px * sz}
                        y2={my + uy * sz - py * sz}
                        stroke={color}
                        strokeWidth="2.2"
                      />
                    </g>
                  );
                }

                case 'opamp': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  const w = el.w ?? 64;
                  const h = el.h ?? 56;
                  const lx = cx - w / 2;
                  const rx = cx + w / 2;
                  return (
                    <g key={idx}>
                      <polygon points={`${lx},${cy - h / 2} ${lx},${cy + h / 2} ${rx},${cy}`} fill="#ffffff" stroke={color} strokeWidth="2" />
                      <text x={lx + 10} y={cy - h * 0.22} textAnchor="middle" dominantBaseline="middle" fontSize="13" fontWeight="700" fill="#0f172a">
                        −
                      </text>
                      <text x={lx + 10} y={cy + h * 0.22} textAnchor="middle" dominantBaseline="middle" fontSize="13" fontWeight="700" fill="#0f172a">
                        +
                      </text>
                    </g>
                  );
                }

                case 'transistor': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  const r = el.r ?? 22;
                  return (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r={r} fill="#fff" stroke={color} strokeWidth="2" />
                      <line x1={cx - r * 0.35} y1={cy - r * 0.5} x2={cx - r * 0.35} y2={cy + r * 0.5} stroke={color} strokeWidth="2.4" />
                      <line x1={cx - r} y1={cy} x2={cx - r * 0.35} y2={cy} stroke={color} strokeWidth="2" />
                      <line x1={cx - r * 0.35} y1={cy - r * 0.25} x2={cx + r * 0.55} y2={cy - r * 0.75} stroke={color} strokeWidth="2" />
                      <line x1={cx - r * 0.35} y1={cy + r * 0.25} x2={cx + r * 0.55} y2={cy + r * 0.75} stroke={color} strokeWidth="2" markerEnd={markerId} />
                    </g>
                  );
                }

                case 'gate':
                case 'block': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  const w = el.w ?? 100;
                  const h = el.h ?? 44;
                  if (el.shape === 'sum' || el.shape === 'circle') {
                    const r = el.r ?? 18;
                    return (
                      <g key={idx}>
                        <circle cx={cx} cy={cy} r={r} fill="#fff" stroke={color} strokeWidth="2" />
                        {el.shape === 'sum' && (
                          <>
                            <line x1={cx - r * 0.7} y1={cy - r * 0.7} x2={cx + r * 0.7} y2={cy + r * 0.7} stroke={color} strokeWidth="1.4" />
                            <line x1={cx - r * 0.7} y1={cy + r * 0.7} x2={cx + r * 0.7} y2={cy - r * 0.7} stroke={color} strokeWidth="1.4" />
                          </>
                        )}
                      </g>
                    );
                  }
                  if (el.shape === 'diamond') {
                    const bLines = wrapBlockLines(el.text || el.label, w * 0.72);
                    const bFont = bLines.length > 2 ? 11 : 12.5;
                    const step = bFont * 1.2;
                    return (
                      <g key={idx}>
                        <polygon
                          points={`${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}`}
                          fill="#fff"
                          stroke={color}
                          strokeWidth="2.4"
                        />
                        <text x={cx} y={cy - ((bLines.length - 1) * step) / 2} textAnchor="middle" dominantBaseline="middle" fontSize={bFont} fontWeight="600" fontFamily="DM Sans, sans-serif" fill="#0f172a">
                          {bLines.map((ln, lIdx) => (
                            <tspan key={lIdx} x={cx} dy={lIdx === 0 ? 0 : step}>
                              {ln}
                            </tspan>
                          ))}
                        </text>
                      </g>
                    );
                  }
                  const rectText = el.gateType || el.text || el.label;
                  const bLines = wrapBlockLines(rectText, w - 10);
                  const bFont = bLines.length > 2 ? 11 : 12.5;
                  const step = bFont * 1.22;
                  return (
                    <g key={idx}>
                      <rect
                        x={cx - w / 2}
                        y={cy - h / 2}
                        width={w}
                        height={h}
                        rx={el.shape === 'rounded' ? 10 : 4}
                        fill="#ffffff"
                        stroke={color}
                        strokeWidth="2.4"
                      />
                      <text x={cx} y={cy - ((bLines.length - 1) * step) / 2} textAnchor="middle" dominantBaseline="middle" fontSize={bFont} fontWeight="600" fontFamily="IBM Plex Mono, monospace" fill="#0f172a">
                        {bLines.map((ln, lIdx) => (
                          <tspan key={lIdx} x={cx} dy={lIdx === 0 ? 0 : step}>
                            {ln}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  );
                }

                case 'force_arrow': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  return (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={color}
                      strokeWidth="2.4"
                      markerEnd={markerId}
                    />
                  );
                }

                case 'support': {
                  const cx = el.x ?? 0;
                  const cy = el.y ?? 0;
                  if (el.kind === 'fixed_left' || el.kind === 'fixed_right') {
                    const rx = el.kind === 'fixed_left' ? cx - 12 : cx;
                    return (
                      <g key={idx}>
                        <rect x={rx} y={cy - 28} width="12" height="56" fill="url(#diag-hatch)" />
                        <line x1={cx} y1={cy - 28} x2={cx} y2={cy + 28} stroke="#0f172a" strokeWidth="2.5" />
                      </g>
                    );
                  }
                  return (
                    <g key={idx}>
                      <polygon points={`${cx},${cy} ${cx - 12},${cy + 18} ${cx + 12},${cy + 18}`} fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
                      {el.kind === 'roller' ? (
                        <>
                          <circle cx={cx - 6} cy={cy + 22} r="3.5" fill="#fff" stroke="#0f172a" strokeWidth="1.8" />
                          <circle cx={cx + 6} cy={cy + 22} r="3.5" fill="#fff" stroke="#0f172a" strokeWidth="1.8" />
                          <line x1={cx - 16} y1={cy + 26} x2={cx + 16} y2={cy + 26} stroke="#0f172a" strokeWidth="2" />
                        </>
                      ) : (
                        <line x1={cx - 16} y1={cy + 19} x2={cx + 16} y2={cy + 19} stroke="#0f172a" strokeWidth="2" />
                      )}
                    </g>
                  );
                }

                case 'udl': {
                  const x1 = el.x1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y = el.y ?? 0;
                  const h = el.height ?? 26;
                  const topY = y - h;
                  const count = Math.max(4, Math.floor(Math.abs(x2 - x1) / 26));
                  const arrows = Array.from({ length: count + 1 }, (_, i) => x1 + ((x2 - x1) * i) / count);
                  return (
                    <g key={idx}>
                      <line x1={x1} y1={topY} x2={x2} y2={topY} stroke="#b91c1c" strokeWidth="2" />
                      {arrows.map((ax, aIdx) => (
                        <line key={aIdx} x1={ax} y1={topY} x2={ax} y2={y - 3} stroke="#b91c1c" strokeWidth="1.6" markerEnd="url(#arrow-red)" />
                      ))}
                    </g>
                  );
                }

                case 'curve': {
                  const pts = el.points || [];
                  if (pts.length < 2) return null;
                  const ptsStr = pts.map((p) => `${p.x},${p.y}`).join(' ');
                  return el.closed || el.fill ? (
                    <polygon
                      key={idx}
                      points={ptsStr}
                      fill={el.fill ? (el.color === 'moment' ? 'rgba(185,28,28,0.1)' : 'rgba(29,78,216,0.1)') : 'none'}
                      stroke={color}
                      strokeWidth="2"
                      strokeDasharray={el.dashed ? '6 4' : undefined}
                    />
                  ) : (
                    <polyline
                      key={idx}
                      points={ptsStr}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.2"
                      strokeDasharray={el.dashed ? '6 4' : undefined}
                    />
                  );
                }

                case 'dimension': {
                  const x1 = el.x1 ?? 0;
                  const y1 = el.y1 ?? 0;
                  const x2 = el.x2 ?? 0;
                  const y2 = el.y2 ?? 0;
                  const off = el.offset ?? 24;
                  const dy = y1 + off - (off > 0 ? 4 : -4);
                  return (
                    <g key={idx}>
                      <line x1={x1} y1={y1} x2={x1} y2={y1 + off} stroke="#64748b" strokeWidth="1" />
                      <line x1={x2} y1={y2} x2={x2} y2={y2 + off} stroke="#64748b" strokeWidth="1" />
                      <line x1={x1} y1={dy} x2={x2} y2={dy} stroke="#64748b" strokeWidth="1.2" markerStart="url(#arrow-dark)" markerEnd="url(#arrow-dark)" />
                    </g>
                  );
                }

                case 'hatch_rect': {
                  const x = el.x ?? 0;
                  const y = el.y ?? 0;
                  const w = el.w ?? 60;
                  const h = el.h ?? 40;
                  return <rect key={idx} x={x} y={y} width={w} height={h} fill="url(#diag-hatch)" stroke={color} strokeWidth="2" />;
                }

                default:
                  return null;
              }
            })}
          </g>
          )}

          {/* Pass 2: De-collided Labels Rendered on Top with Crisp White Halo Backing */}
          {!chartScene && (
          <g>
            {Array.from(resolvedLabels.values()).map((lbl) => (
              <text
                key={lbl.id}
                x={lbl.x}
                y={lbl.y}
                textAnchor={lbl.align === 'left' ? 'start' : lbl.align === 'right' ? 'end' : 'middle'}
                dominantBaseline="middle"
                fontSize={lbl.fontSize}
                fontWeight={lbl.bold ? '600' : '500'}
                fontFamily="IBM Plex Mono, monospace"
                fill={getStrokeColor(lbl)}
                stroke="#ffffff"
                strokeWidth="4"
                strokeLinejoin="round"
                style={{ paintOrder: 'stroke fill' }}
              >
                {lbl.text}
              </text>
            ))}
          </g>
          )}
        </svg>
      </div>
      {diagram.caption && (
        <div className="px-4 py-2 border-t border-slate-100 text-xs text-slate-600 bg-slate-50/60">
          <RichMathText text={diagram.caption} />
        </div>
      )}
    </figure>
  );
}
