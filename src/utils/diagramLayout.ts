import { DiagramElement } from '../types/exam';
import { latexToReadableUnicode } from './mathText';

export interface PlacedLabel {
  id: number;
  text: string;
  x: number;
  y: number;
  align: 'left' | 'center' | 'right';
  fontSize: number;
  bold: boolean;
  color: DiagramElement['color'];
  width: number;
  height: number;
}

export interface LabelRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function estimateTextWidth(text: string, fontSize: number): number {
  return Math.max(14, text.length * fontSize * 0.68 + 10);
}

function toRect(label: PlacedLabel): LabelRect {
  const halfH = label.height / 2;
  if (label.align === 'left') {
    return {
      left: label.x,
      right: label.x + label.width,
      top: label.y - halfH,
      bottom: label.y + halfH,
    };
  }
  if (label.align === 'right') {
    return {
      left: label.x - label.width,
      right: label.x,
      top: label.y - halfH,
      bottom: label.y + halfH,
    };
  }
  return {
    left: label.x - label.width / 2,
    right: label.x + label.width / 2,
    top: label.y - halfH,
    bottom: label.y + halfH,
  };
}

function rectsOverlap(a: LabelRect, b: LabelRect, pad = 4): boolean {
  return !(
    a.right + pad <= b.left ||
    b.right + pad <= a.left ||
    a.bottom + pad <= b.top ||
    b.bottom + pad <= a.top
  );
}

function formatComponentLabel(el: DiagramElement): string {
  const parts = [el.label, el.value].map((s) => (s || '').trim()).filter(Boolean);
  if (parts.length === 2 && !parts[0].includes('=') && !parts[0].includes(parts[1])) {
    return `${parts[0]} = ${parts[1]}`;
  }
  return parts.join(' ');
}

function clampToCanvas(label: PlacedLabel) {
  const padX = 12;
  const padY = 14;
  const minX = 0 + padX;
  const maxX = 600 - padX;
  const minY = 0 + padY;
  const maxY = 340 - padY;

  if (label.align === 'left') {
    if (label.x + label.width > maxX) label.x = maxX - label.width;
    if (label.x < minX) label.x = minX;
  } else if (label.align === 'right') {
    if (label.x - label.width < minX) label.x = minX + label.width;
    if (label.x > maxX) label.x = maxX;
  } else {
    if (label.x - label.width / 2 < minX) label.x = minX + label.width / 2;
    if (label.x + label.width / 2 > maxX) label.x = maxX - label.width / 2;
  }

  label.y = Math.max(minY, Math.min(maxY, label.y));
}

/**
 * Computes clean, non-overlapping label positions for every element in the 600x340 diagram space.
 * Standard textbook/IOE conventions:
 * - Horizontal resistors/inductors/capacitors: centered ABOVE the body.
 * - Vertical resistors/inductors/capacitors: left-aligned to the RIGHT of the body (or right-aligned if near edge).
 * - Voltage/current sources: beside the circle with clean clearance.
 * - Nodes: tucked cleanly above/away from branches.
 * - Iterative collision resolver nudges any remaining overlapping labels apart.
 */
export function computeResolvedDiagramLabels(elements: DiagramElement[]): Map<number, PlacedLabel> {
  const labels: PlacedLabel[] = [];

  elements.forEach((el, idx) => {
    let text = '';
    let x = 0;
    let y = 0;
    let align: 'left' | 'center' | 'right' = 'center';
    let fontSize = 11.5;
    let bold = false;

    switch (el.type) {
      case 'line': {
        if (!el.label) return;
        text = el.label;
        const x1 = el.x1 ?? 0;
        const y1 = el.y1 ?? 0;
        const x2 = el.x2 ?? 0;
        const y2 = el.y2 ?? 0;
        const isVertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        if (isVertical) {
          align = mx > 505 ? 'right' : 'left';
          x = mx > 505 ? mx - 12 : mx + 12;
          y = my;
        } else {
          align = 'center';
          x = mx;
          y = my - 13;
        }
        fontSize = 13;
        break;
      }

      case 'resistor':
      case 'capacitor':
      case 'inductor':
      case 'diode': {
        text = formatComponentLabel(el);
        if (!text) return;
        const x1 = el.x1 ?? 0;
        const y1 = el.y1 ?? 0;
        const x2 = el.x2 ?? 0;
        const y2 = el.y2 ?? 0;
        const isVertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        fontSize = 13.5;

        if (isVertical) {
          const estW = estimateTextWidth(text, fontSize);
          // Place cleanly to the right unless too close to right edge
          if (mx + 16 + estW > 588) {
            align = 'right';
            x = mx - 16;
          } else {
            align = 'left';
            x = mx + 16;
          }
          y = my;
        } else {
          // Horizontal: place cleanly ABOVE component body
          align = 'center';
          x = mx;
          y = my - 20;
        }
        break;
      }

      case 'voltage_source':
      case 'current_source': {
        text = formatComponentLabel(el);
        if (!text) return;
        const cx = el.x ?? 0;
        const cy = el.y ?? 0;
        const r = el.r ?? 22;
        fontSize = 13.5;
        const estW = estimateTextWidth(text, fontSize);
        // If near left margin or spacious left, prefer left; if squeezed between two circuits, prefer right when open
        if (cx - r - 10 - estW >= 10 && cx < 200) {
          align = 'right';
          x = cx - r - 10;
        } else if (cx + r + 10 + estW <= 590) {
          align = 'left';
          x = cx + r + 10;
        } else {
          align = 'right';
          x = cx - r - 10;
        }
        y = cy;
        break;
      }

      case 'node': {
        if (!el.label) return;
        text = el.label;
        const cx = el.x ?? 0;
        const cy = el.y ?? 0;
        fontSize = 13.5;
        bold = true;
        // Bottom nodes go below; top/middle nodes go above
        align = 'center';
        x = cx;
        y = cy > 210 ? cy + 18 : cy - 16;
        break;
      }

      case 'opamp': {
        if (!el.label) return;
        text = el.label;
        const cx = el.x ?? 0;
        const cy = el.y ?? 0;
        const h = el.h ?? 56;
        align = 'center';
        x = cx - 4;
        y = cy - h * 0.72;
        fontSize = 13;
        break;
      }

      case 'transistor': {
        if (!el.label) return;
        text = el.label;
        const cx = el.x ?? 0;
        const cy = el.y ?? 0;
        const r = el.r ?? 22;
        align = 'left';
        x = cx + r + 10;
        y = cy;
        fontSize = 13;
        break;
      }

      case 'force_arrow': {
        if (!el.label) return;
        text = el.label;
        const x1 = el.x1 ?? 0;
        const y1 = el.y1 ?? 0;
        const x2 = el.x2 ?? 0;
        const y2 = el.y2 ?? 0;
        const isVertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
        fontSize = 13.5;
        bold = true;
        if (isVertical) {
          const estW = estimateTextWidth(text, fontSize);
          if (x1 + 10 + estW > 588) {
            align = 'right';
            x = x1 - 10;
          } else {
            align = 'left';
            x = x1 + 10;
          }
          y = (y1 + y2) / 2;
        } else {
          align = 'center';
          x = (x1 + x2) / 2;
          y = y1 - 13;
        }
        break;
      }

      case 'support': {
        if (!el.label) return;
        text = el.label;
        align = 'center';
        x = el.x ?? 0;
        y = (el.y ?? 0) + 42;
        fontSize = 13;
        break;
      }

      case 'udl': {
        if (!el.label) return;
        text = el.label;
        const x1 = el.x1 ?? 0;
        const x2 = el.x2 ?? 0;
        const y0 = el.y ?? 0;
        const h = el.height ?? 26;
        align = 'center';
        x = (x1 + x2) / 2;
        y = y0 - h - 14;
        fontSize = 13.5;
        bold = true;
        break;
      }

      case 'curve': {
        if (!el.label || !el.points || el.points.length < 2) return;
        text = el.label;
        const mid = el.points[Math.floor(el.points.length / 2)];
        align = 'center';
        x = mid.x;
        y = mid.y - 14;
        fontSize = 13;
        break;
      }

      case 'dimension': {
        if (!el.label) return;
        text = el.label;
        const x1 = el.x1 ?? 0;
        const x2 = el.x2 ?? 0;
        const y1 = el.y1 ?? 0;
        const off = el.offset ?? 24;
        const dy = y1 + off - (off > 0 ? 4 : -4);
        align = 'center';
        x = (x1 + x2) / 2;
        y = dy + (off >= 0 ? 15 : -13);
        fontSize = 13;
        break;
      }

      case 'hatch_rect': {
        if (!el.label) return;
        text = el.label;
        align = 'center';
        x = (el.x ?? 0) + (el.w ?? 60) / 2;
        y = (el.y ?? 0) + (el.h ?? 40) + 17;
        fontSize = 13;
        break;
      }

      case 'text': {
        text = el.text || el.label || '';
        if (!text) return;
        align = el.align || 'center';
        x = el.x ?? 0;
        y = el.y ?? 0;
        fontSize = el.bold ? 14.5 : 13;
        bold = !!el.bold;
        break;
      }

      default:
        return;
    }

    const cleanText = latexToReadableUnicode(text);
    if (!cleanText) return;

    const placed: PlacedLabel = {
      id: idx,
      text: cleanText,
      x,
      y,
      align,
      fontSize,
      bold,
      color: el.color,
      width: estimateTextWidth(cleanText, fontSize),
      height: fontSize + 6,
    };
    clampToCanvas(placed);
    labels.push(placed);
  });

  // Iterative 2D collision resolution: nudge overlapping labels apart vertically (or horizontally if edge-clamped)
  for (let pass = 0; pass < 28; pass++) {
    let moved = false;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        const ra = toRect(a);
        const rb = toRect(b);
        if (rectsOverlap(ra, rb, 6)) {
          moved = true;
          const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) + 7;
          const pushY = Math.max(9, overlapY / 2 + 1.5);
          const prevAY = a.y;
          const prevBY = b.y;
          if (a.y <= b.y) {
            a.y -= pushY;
            b.y += pushY;
          } else {
            a.y += pushY;
            b.y -= pushY;
          }
          clampToCanvas(a);
          clampToCanvas(b);

          // If edge clamping prevented vertical separation, nudge horizontally apart
          if (Math.abs(a.y - prevAY) < 1 && Math.abs(b.y - prevBY) < 1) {
            const pushX = 18;
            if (a.x <= b.x) {
              a.x -= pushX;
              b.x += pushX;
            } else {
              a.x += pushX;
              b.x -= pushX;
            }
            clampToCanvas(a);
            clampToCanvas(b);
          }
        }
      }
    }
    if (!moved) break;
  }

  const map = new Map<number, PlacedLabel>();
  for (const l of labels) map.set(l.id, l);
  return map;
}
