import { EngineeringDiagram, ExamTable, SolvedQuestion } from '../types/exam';
import { drawEngineeringDiagramOnCanvas } from './diagramRenderer';
import {
  containsStackedMathOrLatex,
  drawWrappedMixedLine,
  WrappedMixedLine,
  wrapMixedContentToLines,
} from './handwrittenMath';
import { latexToReadableUnicode } from './mathText';

export const SHEET_WIDTH = 1240;
export const SHEET_HEIGHT = 1754;

const MARGIN_LEFT = 164;
const MARGIN_RIGHT = 88;
const TEXT_WIDTH = SHEET_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
const TOP_HEADER_Y = 176;
const LINE_HEIGHT = 42;
const LINES_PER_PAGE = 35; // 176 + 35 * 42 = 1646, leaving neat bottom margin

type BlockItem =
  | { kind: 'q_header'; qNum: string; statement: string; marks: number; branch: string }
  | { kind: 'heading'; title: string; marginTag?: string }
  | { kind: 'paragraph'; text: string; underlineTerm?: string; indent?: number; ink?: 'blue' | 'black' | 'red' }
  | { kind: 'bullet'; text: string; ink?: 'blue' | 'black' }
  | { kind: 'formula_box'; label: string; equation: string; note?: string }
  | { kind: 'equation'; equation: string; result?: string }
  | { kind: 'diagram'; diagram: EngineeringDiagram }
  | { kind: 'table'; table: ExamTable; rowStart?: number; rowEnd?: number }
  | { kind: 'final_box'; summary: string; result: string; verification?: string }
  | { kind: 'spacer'; lines: number };

interface PlacedLine {
  yLines: number;
  render: (ctx: CanvasRenderingContext2D, yPx: number, pageSeed: number) => void;
}

interface SheetPage {
  pageNumber: number;
  questionNumber: string;
  marks: number;
  isContinuation: boolean;
  items: Array<{
    startLine: number;
    lineSpan: number;
    item: BlockItem;
    wrappedLines?: string[];
    wrappedMixed?: WrappedMixedLine[];
    wrappedSecondaryMixed?: WrappedMixedLine[];
    wrappedVerificationLines?: string[];
    wrappedVerificationMixed?: WrappedMixedLine[];
  }>;
}

function seededRng(seed: number) {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IMPLIES_ARROW_ADVANCE = 28;

function measureHandwrittenWidth(ctx: CanvasRenderingContext2D, text: string): number {
  const normalized = (text || '').replace(/=>/g, '⇒');
  const tokens = normalized.split(/(⇒)/);
  let width = 0;
  for (const tok of tokens) {
    if (!tok) continue;
    width += tok === '⇒' ? IMPLIES_ARROW_ADVANCE : ctx.measureText(tok).width;
  }
  return width;
}

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string
): string[] {
  ctx.save();
  ctx.font = font;
  const paragraphs = (text || '').replace(/=>/g, '⇒').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureHandwrittenWidth(ctx, candidate) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  ctx.restore();
  return lines;
}

function drawRulerLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 2,
  rng: () => number
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1 + (rng() - 0.5) * 1.2, y1 + (rng() - 0.5) * 0.8);
  ctx.lineTo(x2 + (rng() - 0.5) * 1.2, y2 + (rng() - 0.5) * 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawHandBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  width: number,
  rng: () => number,
  doubleBorder = false
) {
  const over = 4;
  drawRulerLine(ctx, x - over, y, x + w + over, y, color, width, rng);
  drawRulerLine(ctx, x + w, y - over, x + w, y + h + over, color, width, rng);
  drawRulerLine(ctx, x - over, y + h, x + w + over, y + h, color, width, rng);
  drawRulerLine(ctx, x, y - over, x, y + h + over, color, width, rng);
  if (doubleBorder) {
    const pad = 5;
    drawRulerLine(ctx, x + pad, y + pad, x + w - pad, y + pad, color, width * 0.8, rng);
    drawRulerLine(ctx, x + w - pad, y + pad, x + w - pad, y + h - pad, color, width * 0.8, rng);
    drawRulerLine(ctx, x + pad, y + h - pad, x + w - pad, y + h - pad, color, width * 0.8, rng);
    drawRulerLine(ctx, x + pad, y + pad, x + pad, y + h - pad, color, width * 0.8, rng);
  }
}

function drawImpliesArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  baselineY: number,
  color: string,
  rng: () => number
) {
  const cy = baselineY - 8;
  const len = 24;
  drawRulerLine(ctx, x + 2, cy - 3.5, x + len - 6, cy - 3.5, color, 1.85, rng);
  drawRulerLine(ctx, x + 2, cy + 3.5, x + len - 6, cy + 3.5, color, 1.85, rng);
  drawRulerLine(ctx, x + len - 11, cy - 8, x + len, cy, color, 1.9, rng);
  drawRulerLine(ctx, x + len - 11, cy + 8, x + len, cy, color, 1.9, rng);
  return len + 4;
}

function drawHandwrittenLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baselineY: number,
  font: string,
  ink: 'blue' | 'black' | 'red',
  rng: () => number,
  underlineTerm?: string
) {
  // Authentic black ballpoint/gel pen shades (slight variation for headings vs body prose)
  const inkPalette = {
    blue: '#1a1d23',
    black: '#111318',
    red: '#14171d',
  };
  const normalized = (text || '').replace(/=>/g, '⇒');
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = inkPalette[ink];
  ctx.textBaseline = 'alphabetic';

  // Render in slight word-level baseline micro-variations; draw real vector ⇒ arrows
  const tokens = normalized.split(/(⇒|\s+)/);
  let cursorX = x;
  const lowerTerm = underlineTerm?.toLowerCase().trim();

  for (const tok of tokens) {
    if (!tok) continue;
    if (tok === '⇒') {
      ctx.globalAlpha = 0.94;
      cursorX += drawImpliesArrow(ctx, cursorX, baselineY, inkPalette[ink], rng);
      continue;
    }
    const jitterY = (rng() - 0.5) * 1.1;
    const alpha = ink === 'black' ? 0.91 + rng() * 0.08 : 0.86 + rng() * 0.11;
    ctx.globalAlpha = alpha;
    ctx.fillText(tok, cursorX, baselineY + jitterY);
    const w = ctx.measureText(tok).width;

    if (lowerTerm && tok.trim().length > 2 && lowerTerm.includes(tok.trim().toLowerCase())) {
      ctx.globalAlpha = 0.88;
      drawRulerLine(ctx, cursorX, baselineY + 5, cursorX + w, baselineY + 5, '#111318', 1.6, rng);
    }
    cursorX += w;
  }
  ctx.restore();
}

function drawRealisticPaperBackground(
  ctx: CanvasRenderingContext2D,
  pageNumber: number,
  questionNumber: string,
  marks: number,
  isContinuation: boolean,
  rng: () => number
) {
  // 1. Subtle wooden/slate exam desk surround (photographed from above look)
  const deskGrad = ctx.createRadialGradient(
    SHEET_WIDTH * 0.5,
    SHEET_HEIGHT * 0.45,
    SHEET_WIDTH * 0.25,
    SHEET_WIDTH * 0.5,
    SHEET_HEIGHT * 0.5,
    SHEET_HEIGHT * 0.85
  );
  deskGrad.addColorStop(0, '#e2dfd7');
  deskGrad.addColorStop(1, '#c8c3b8');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);

  const pad = 18;
  const sheetX = pad;
  const sheetY = pad;
  const sheetW = SHEET_WIDTH - pad * 2;
  const sheetH = SHEET_HEIGHT - pad * 2;

  // 2. Physical sheet drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(20, 24, 32, 0.22)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#fcf9ef';
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  ctx.restore();

  // 3. Natural off-white exam copy base with soft overhead camera illumination
  const paperGrad = ctx.createLinearGradient(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
  paperGrad.addColorStop(0, '#fefcf4');
  paperGrad.addColorStop(0.55, '#faf6e8');
  paperGrad.addColorStop(1, '#f4efe0');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);

  // 4. Subtle paper fiber grain speckles
  ctx.save();
  for (let i = 0; i < 1800; i++) {
    const gx = sheetX + rng() * sheetW;
    const gy = sheetY + rng() * sheetH;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(120, 110, 90, 0.03)' : 'rgba(255, 255, 255, 0.04)';
    ctx.fillRect(gx, gy, 2, 2);
  }
  ctx.restore();

  // 5. Left booklet spine binding shadow & punch/stitch marks
  const spineGrad = ctx.createLinearGradient(sheetX, 0, sheetX + 44, 0);
  spineGrad.addColorStop(0, 'rgba(60, 52, 38, 0.14)');
  spineGrad.addColorStop(0.4, 'rgba(60, 52, 38, 0.04)');
  spineGrad.addColorStop(1, 'rgba(60, 52, 38, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(sheetX, sheetY, 44, sheetH);

  // 6. Faint blue horizontal ruled lines
  ctx.save();
  ctx.strokeStyle = 'rgba(84, 134, 198, 0.34)';
  ctx.lineWidth = 1.1;
  for (let line = 0; line <= LINES_PER_PAGE; line++) {
    const y = TOP_HEADER_Y + line * LINE_HEIGHT;
    ctx.beginPath();
    ctx.moveTo(sheetX + 8, y);
    ctx.lineTo(sheetX + sheetW - 8, y);
    ctx.stroke();
  }
  ctx.restore();

  // 7. Authentic double red top header line & double vertical left margin
  ctx.save();
  ctx.strokeStyle = 'rgba(185, 45, 52, 0.52)';
  ctx.lineWidth = 1.6;
  // Top double horizontal border
  ctx.beginPath();
  ctx.moveTo(sheetX + 8, TOP_HEADER_Y - 38);
  ctx.lineTo(sheetX + sheetW - 8, TOP_HEADER_Y - 38);
  ctx.moveTo(sheetX + 8, TOP_HEADER_Y - 32);
  ctx.lineTo(sheetX + sheetW - 8, TOP_HEADER_Y - 32);
  ctx.stroke();

  // Left double vertical margin
  ctx.beginPath();
  ctx.moveTo(MARGIN_LEFT - 24, sheetY + 10);
  ctx.lineTo(MARGIN_LEFT - 24, sheetY + sheetH - 10);
  ctx.moveTo(MARGIN_LEFT - 17, sheetY + 10);
  ctx.lineTo(MARGIN_LEFT - 17, sheetY + sheetH - 10);
  ctx.stroke();

  // Right faint margin line
  ctx.strokeStyle = 'rgba(185, 45, 52, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(SHEET_WIDTH - MARGIN_RIGHT + 14, sheetY + 10);
  ctx.lineTo(SHEET_WIDTH - MARGIN_RIGHT + 14, sheetY + sheetH - 10);
  ctx.stroke();
  ctx.restore();

  // 8. Top printed IOE Nepal booklet header + handwritten Page Number & Q.No.
  ctx.save();
  ctx.fillStyle = 'rgba(71, 85, 105, 0.78)';
  ctx.font = '600 14px "IBM Plex Mono", monospace';
  ctx.fillText('TRIBHUVAN UNIVERSITY · INSTITUTE OF ENGINEERING (IOE)', MARGIN_LEFT, 70);
  ctx.font = '500 12px "IBM Plex Mono", monospace';
  ctx.fillText('B.E. EXAMINATION ANSWER BOOKLET', MARGIN_LEFT, 92);
  ctx.fillText(`Q. NO.  ${questionNumber}${isContinuation ? ' (Contd.)' : ''}`, 48, 124);
  ctx.fillText(`MARKS: ${marks}`, MARGIN_LEFT, 124);

  // Page box top-right
  const pageBoxX = SHEET_WIDTH - MARGIN_RIGHT - 150;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(pageBoxX, 52, 146, 70);
  ctx.fillText('PAGE NO.', pageBoxX + 12, 74);
  ctx.fillStyle = '#111318';
  ctx.font = '700 32px "Kalam", cursive';
  ctx.fillText(String(pageNumber).padStart(2, '0'), pageBoxX + 58, 112);
  ctx.restore();

  // 9. Subtle camera lighting vignette across sheet corners
  const vignette = ctx.createRadialGradient(
    SHEET_WIDTH * 0.48,
    SHEET_HEIGHT * 0.42,
    SHEET_WIDTH * 0.35,
    SHEET_WIDTH * 0.5,
    SHEET_HEIGHT * 0.5,
    SHEET_HEIGHT * 0.78
  );
  vignette.addColorStop(0, 'rgba(255,255,255,0)');
  vignette.addColorStop(1, 'rgba(40, 35, 25, 0.08)');
  ctx.fillStyle = vignette;
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
}

function buildBlocksForQuestion(q: SolvedQuestion): BlockItem[] {
  const blocks: BlockItem[] = [];

  blocks.push({
    kind: 'q_header',
    qNum: q.questionNumber || 'Q.1',
    statement: q.questionStatement,
    marks: q.marks,
    branch: q.branch,
  });

  if (q.givenData && q.givenData.length > 0) {
    blocks.push({ kind: 'heading', title: 'Given:' });
    for (const item of q.givenData) {
      blocks.push({
        kind: 'bullet',
        text: `${item.description} (${item.symbol}) = ${item.value} ${item.unit}`.trim(),
      });
    }
    blocks.push({ kind: 'spacer', lines: 0.6 });
  }

  // Start directly with relevant theory content (no "To Find" and no redundant "Relevant Theory:" title)
  if (q.relevantTheory) {
    blocks.push({ kind: 'paragraph', text: q.relevantTheory, ink: 'blue' });
    blocks.push({ kind: 'spacer', lines: 0.5 });
  }

  // Write required formula boxes directly (prefer LaTeX so stacked fractions render natively)
  if (q.requiredFormulas && q.requiredFormulas.length > 0) {
    for (const f of q.requiredFormulas) {
      blocks.push({
        kind: 'formula_box',
        label: f.name,
        equation: f.latex || f.handwrittenText,
        note: f.variablesNote,
      });
    }
    blocks.push({ kind: 'spacer', lines: 0.5 });
  }

  // Draw overview diagram(s) directly (no "Diagram / Engineering Figure:" title)
  if (q.diagrams && q.diagrams.length > 0) {
    for (const d of q.diagrams) {
      blocks.push({ kind: 'diagram', diagram: d });
    }
    blocks.push({ kind: 'spacer', lines: 0.5 });
  }

  // Write step-by-step derivation directly (no "Step-by-Step Solution:" title)
  if (q.solutionSteps && q.solutionSteps.length > 0) {
    q.solutionSteps.forEach((step, idx) => {
      blocks.push({
        kind: 'paragraph',
        text: `Step ${idx + 1}: ${step.stepTitle}`,
        ink: 'black',
        underlineTerm: step.stepTitle,
      });
      blocks.push({
        kind: 'paragraph',
        text: step.explanation,
        ink: 'blue',
        underlineTerm: step.keyTermToUnderline,
        indent: 14,
      });
      if (step.latexEquation || step.handwrittenEquation) {
        blocks.push({
          kind: 'equation',
          equation: step.latexEquation || step.handwrittenEquation || '',
          result: step.intermediateResult,
        });
      }
      if (step.diagram) {
        blocks.push({
          kind: 'diagram',
          diagram: step.diagram,
        });
      }
    });
  }

  if (q.tables && q.tables.length > 0) {
    for (const t of q.tables) {
      blocks.push({ kind: 'table', table: t });
    }
  }

  blocks.push({ kind: 'spacer', lines: 0.4 });
  blocks.push({
    kind: 'final_box',
    summary: q.finalAnswer.summaryText,
    result: q.finalAnswer.latexResult || q.finalAnswer.handwrittenResult,
    verification: q.finalAnswer.verificationNote,
  });

  if (q.conclusion) {
    blocks.push({ kind: 'spacer', lines: 0.4 });
    blocks.push({ kind: 'paragraph', text: q.conclusion, ink: 'blue' });
  }

  return blocks;
}

export function paginateQuestionToSheets(
  question: SolvedQuestion,
  startingPageNumber = 1
): SheetPage[] {
  // Offscreen canvas strictly for accurate text measurement
  const measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d')!;

  const bodyFont = '400 25px "Kalam", cursive';
  const boldFont = '700 26px "Kalam", cursive';
  const mathFont = '600 25px "Kalam", cursive';

  const blocks = buildBlocksForQuestion(question);
  const pages: SheetPage[] = [];

  let currentPage: SheetPage = {
    pageNumber: startingPageNumber,
    questionNumber: question.questionNumber || 'Q.1',
    marks: question.marks,
    isContinuation: false,
    items: [],
  };
  let cursorLine = 1; // start at line 1 below header

  const pushNewPage = () => {
    pages.push(currentPage);
    currentPage = {
      pageNumber: currentPage.pageNumber + 1,
      questionNumber: question.questionNumber || 'Q.1',
      marks: question.marks,
      isContinuation: true,
      items: [],
    };
    cursorLine = 1;
  };

  for (const block of blocks) {
    // Split long paragraphs & bullets across pages so no lines ever clip off the bottom of a sheet
    if (block.kind === 'paragraph') {
      if (containsStackedMathOrLatex(block.text)) {
        const weight = block.ink === 'black' ? '700' : '400';
        const px = block.ink === 'black' ? 26 : 25;
        const mixedAll = wrapMixedContentToLines(
          ctx,
          block.text,
          TEXT_WIDTH - (block.indent || 0) - 10,
          px,
          LINE_HEIGHT,
          false,
          weight
        );
        let idx = 0;
        while (idx < mixedAll.length) {
          let avail = LINES_PER_PAGE - 1 - cursorLine;
          if (avail < mixedAll[idx].lineUnits) {
            pushNewPage();
            avail = LINES_PER_PAGE - 1 - cursorLine;
          }
          const slice: WrappedMixedLine[] = [];
          let used = 0;
          while (idx < mixedAll.length) {
            const need = mixedAll[idx].lineUnits;
            if (used + need > avail && slice.length > 0) break;
            slice.push(mixedAll[idx]);
            used += need;
            idx++;
          }
          const isLast = idx >= mixedAll.length;
          const lineSpan = used + (isLast ? 0.3 : 0);
          currentPage.items.push({
            startLine: cursorLine,
            lineSpan,
            item: block,
            wrappedMixed: slice,
          });
          cursorLine += lineSpan;
          if (!isLast) pushNewPage();
        }
        continue;
      }

      const allLines = wrapTextToLines(
        ctx,
        block.text,
        TEXT_WIDTH - (block.indent || 0) - 10,
        bodyFont
      );
      let idx = 0;
      while (idx < allLines.length) {
        let avail = Math.floor(LINES_PER_PAGE - 1 - cursorLine);
        if (avail < 2) {
          pushNewPage();
          avail = Math.floor(LINES_PER_PAGE - 1 - cursorLine);
        }
        const take = Math.max(1, Math.min(allLines.length - idx, avail));
        const slice = allLines.slice(idx, idx + take);
        const isLast = idx + take >= allLines.length;
        const lineSpan = slice.length + (isLast ? 0.3 : 0);
        currentPage.items.push({
          startLine: cursorLine,
          lineSpan,
          item: block,
          wrappedLines: slice,
        });
        cursorLine += lineSpan;
        idx += take;
        if (!isLast) {
          pushNewPage();
        }
      }
      continue;
    }

    if (block.kind === 'bullet') {
      const bulletText = `• ${block.text}`;
      if (containsStackedMathOrLatex(bulletText)) {
        const mixedAll = wrapMixedContentToLines(ctx, bulletText, TEXT_WIDTH - 24, 25, LINE_HEIGHT, false, '400');
        let idx = 0;
        while (idx < mixedAll.length) {
          let avail = LINES_PER_PAGE - 1 - cursorLine;
          if (avail < mixedAll[idx].lineUnits) {
            pushNewPage();
            avail = LINES_PER_PAGE - 1 - cursorLine;
          }
          const slice: WrappedMixedLine[] = [];
          let used = 0;
          while (idx < mixedAll.length) {
            const need = mixedAll[idx].lineUnits;
            if (used + need > avail && slice.length > 0) break;
            slice.push(mixedAll[idx]);
            used += need;
            idx++;
          }
          currentPage.items.push({
            startLine: cursorLine,
            lineSpan: used,
            item: block,
            wrappedMixed: slice,
          });
          cursorLine += used;
          if (idx < mixedAll.length) pushNewPage();
        }
        continue;
      }

      const allLines = wrapTextToLines(ctx, bulletText, TEXT_WIDTH - 24, bodyFont);
      let idx = 0;
      while (idx < allLines.length) {
        let avail = Math.floor(LINES_PER_PAGE - 1 - cursorLine);
        if (avail < 1) {
          pushNewPage();
          avail = Math.floor(LINES_PER_PAGE - 1 - cursorLine);
        }
        const take = Math.max(1, Math.min(allLines.length - idx, avail));
        const slice = allLines.slice(idx, idx + take);
        currentPage.items.push({
          startLine: cursorLine,
          lineSpan: slice.length,
          item: block,
          wrappedLines: slice,
        });
        cursorLine += slice.length;
        idx += take;
        if (idx < allLines.length) {
          pushNewPage();
        }
      }
      continue;
    }

    if (block.kind === 'table') {
      const tblW = TEXT_WIDTH - 24;
      const colCount = Math.max(1, block.table.headers.length);
      const colW = tblW / colCount;
      const tableFont = '400 20px "Kalam", cursive';
      const headerFont = '700 20px "Kalam", cursive';
      const cellMaxW = Math.max(40, colW - 16);
      const subLineH = Math.round(LINE_HEIGHT * 0.84);

      const measureCellUnits = (raw: string, fontStr: string, weight: string): number => {
        if (containsStackedMathOrLatex(raw)) {
          return Math.max(
            1,
            wrapMixedContentToLines(ctx, raw, cellMaxW, 20, subLineH, false, weight).reduce(
              (sum, ln) => sum + ln.lineUnits,
              0
            )
          );
        }
        return Math.max(1, wrapTextToLines(ctx, raw, cellMaxW, fontStr).length);
      };

      const headerUnits = Math.max(
        1,
        ...block.table.headers.map((h) => measureCellUnits(String(h ?? ''), headerFont, '700'))
      );
      const headerH = Math.max(LINE_HEIGHT, headerUnits * subLineH + 12);
      const headerAndTitleLines = headerH / LINE_HEIGHT + 0.45;

      const totalRows = block.table.rows.length;
      let rStart = 0;
      while (rStart < totalRows || totalRows === 0) {
        let avail = Math.floor(LINES_PER_PAGE - 1.5 - cursorLine);
        if (avail < headerAndTitleLines + 1.5) {
          pushNewPage();
          avail = Math.floor(LINES_PER_PAGE - 1.5 - cursorLine);
        }
        let usedLines = headerAndTitleLines;
        let rEnd = rStart;
        while (rEnd < totalRows) {
          const row = block.table.rows[rEnd] || [];
          const maxRowUnits = Math.max(
            1,
            ...row.map((cell) => measureCellUnits(String(cell ?? ''), tableFont, '400'))
          );
          const rowH = Math.max(LINE_HEIGHT * 0.92, maxRowUnits * subLineH + 10);
          const rowSpan = rowH / LINE_HEIGHT;
          if (usedLines + rowSpan > avail && rEnd > rStart) break;
          usedLines += rowSpan;
          rEnd++;
        }
        const tableSlice: BlockItem = {
          kind: 'table',
          table: block.table,
          rowStart: rStart,
          rowEnd: rEnd,
        };
        currentPage.items.push({
          startLine: cursorLine,
          lineSpan: usedLines + 0.65,
          item: tableSlice,
        });
        cursorLine += usedLines + 0.65;
        if (totalRows === 0 || rEnd >= totalRows) break;
        rStart = rEnd;
        pushNewPage();
      }
      continue;
    }

    let lineSpan = 1;
    let wrappedLines: string[] | undefined;
    let wrappedMixed: WrappedMixedLine[] | undefined;
    let wrappedSecondaryMixed: WrappedMixedLine[] | undefined;
    let wrappedVerificationLines: string[] | undefined;
    let wrappedVerificationMixed: WrappedMixedLine[] | undefined;

    switch (block.kind) {
      case 'q_header': {
        const stmt = `Q: ${block.statement}`;
        if (containsStackedMathOrLatex(stmt)) {
          wrappedMixed = wrapMixedContentToLines(ctx, stmt, TEXT_WIDTH - 10, 26, LINE_HEIGHT, false, '700');
          lineSpan = wrappedMixed.reduce((a, b) => a + b.lineUnits, 0) + 1.1;
        } else {
          wrappedLines = wrapTextToLines(ctx, stmt, TEXT_WIDTH - 10, boldFont);
          lineSpan = wrappedLines.length + 1.0;
        }
        break;
      }
      case 'heading': {
        lineSpan = 1.5;
        break;
      }
      case 'formula_box': {
        wrappedMixed = wrapMixedContentToLines(ctx, block.equation, TEXT_WIDTH - 64, 25, LINE_HEIGHT, true, '600');
        const eqUnits = wrappedMixed.reduce((a, b) => a + b.lineUnits, 0);
        let noteUnits = 0;
        if (block.note) {
          const noteText = `where ${block.note}`;
          if (containsStackedMathOrLatex(noteText)) {
            wrappedSecondaryMixed = wrapMixedContentToLines(ctx, noteText, TEXT_WIDTH - 48, 21, LINE_HEIGHT, false, '400');
            noteUnits = wrappedSecondaryMixed.reduce((a, b) => a + b.lineUnits, 0);
            wrappedLines = [block.label];
          } else {
            const noteLines = wrapTextToLines(ctx, noteText, TEXT_WIDTH - 48, '400 21px "Kalam", cursive');
            noteUnits = noteLines.length;
            wrappedLines = [block.label, ...noteLines];
          }
        } else {
          wrappedLines = [block.label];
        }
        lineSpan = eqUnits + noteUnits + 2.15;
        break;
      }
      case 'equation': {
        wrappedMixed = wrapMixedContentToLines(ctx, block.equation, TEXT_WIDTH - 54, 25, LINE_HEIGHT, true, '600');
        const eqUnits = wrappedMixed.reduce((a, b) => a + b.lineUnits, 0);
        let resUnits = 0.4;
        if (block.result) {
          const resStr = `⇒  ${block.result}`;
          wrappedSecondaryMixed = wrapMixedContentToLines(ctx, resStr, TEXT_WIDTH - 64, 24, LINE_HEIGHT, containsStackedMathOrLatex(block.result), '600');
          resUnits = wrappedSecondaryMixed.reduce((a, b) => a + b.lineUnits, 0) + 0.25;
        }
        lineSpan = eqUnits + resUnits;
        break;
      }
      case 'diagram': {
        const capLinesCount = block.diagram.caption
          ? wrapTextToLines(ctx, latexToReadableUnicode(block.diagram.caption), TEXT_WIDTH - 32, '400 21px "Kalam", cursive').length
          : 0;
        lineSpan = 13.5 + Math.max(0, capLinesCount - 1) * 0.85;
        break;
      }
      case 'final_box': {
        wrappedMixed = wrapMixedContentToLines(ctx, block.result, TEXT_WIDTH - 56, 26, LINE_HEIGHT, true, '700');
        const resUnits = wrappedMixed.reduce((a, b) => a + b.lineUnits, 0);
        let sumUnits = 0;
        if (block.summary) {
          if (containsStackedMathOrLatex(block.summary)) {
            wrappedSecondaryMixed = wrapMixedContentToLines(ctx, block.summary, TEXT_WIDTH - 44, 25, LINE_HEIGHT, false, '400');
            sumUnits = wrappedSecondaryMixed.reduce((a, b) => a + b.lineUnits, 0);
          } else {
            const sumLines = wrapTextToLines(ctx, block.summary, TEXT_WIDTH - 44, bodyFont);
            wrappedLines = sumLines;
            sumUnits = sumLines.length;
          }
        }
        let verUnits = 0;
        if (block.verification) {
          const verStr = `Check: ${block.verification}`;
          if (containsStackedMathOrLatex(verStr)) {
            wrappedVerificationMixed = wrapMixedContentToLines(ctx, verStr, TEXT_WIDTH - 36, 21, LINE_HEIGHT, false, '400');
            verUnits = wrappedVerificationMixed.reduce((a, b) => a + b.lineUnits, 0) + 0.35;
          } else {
            wrappedVerificationLines = wrapTextToLines(ctx, verStr, TEXT_WIDTH - 36, '400 21px "Kalam", cursive');
            verUnits = wrappedVerificationLines.length * 0.88 + 0.35;
          }
        }
        lineSpan = resUnits + sumUnits + verUnits + wrappedMixed.length * 0.28 + 2.35;
        break;
      }
      case 'spacer': {
        lineSpan = block.lines;
        break;
      }
    }

    if (cursorLine + lineSpan > LINES_PER_PAGE - 1) {
      pushNewPage();
    }

    currentPage.items.push({
      startLine: cursorLine,
      lineSpan,
      item: block,
      wrappedLines,
      wrappedMixed,
      wrappedSecondaryMixed,
      wrappedVerificationLines,
      wrappedVerificationMixed,
    });
    cursorLine += lineSpan;
  }

  if (currentPage.items.length > 0) {
    pages.push(currentPage);
  }

  return pages;
}

export function renderSheetPageToCanvas(canvas: HTMLCanvasElement, page: SheetPage) {
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  const rng = seededRng(page.pageNumber * 9173 + (page.questionNumber?.length || 1) * 131);

  drawRealisticPaperBackground(
    ctx,
    page.pageNumber,
    page.questionNumber,
    page.marks,
    page.isContinuation,
    rng
  );

  const bodyFont = '400 25px "Kalam", cursive';
  const boldFont = '700 26px "Kalam", cursive';
  const headingFont = '700 27px "Kalam", cursive';
  const mathFont = '600 25px "Kalam", cursive';
  const smallFont = '400 21px "Kalam", cursive';

  const lineY = (lineIdx: number) => TOP_HEADER_Y + lineIdx * LINE_HEIGHT - 9;

  for (const placed of page.items) {
    const {
      item,
      startLine,
      lineSpan,
      wrappedLines = [],
      wrappedMixed,
      wrappedSecondaryMixed,
      wrappedVerificationLines,
      wrappedVerificationMixed,
    } = placed;
    const baseY = lineY(startLine);

    const drawMixedBlock = (
      mixed: WrappedMixedLine[],
      xPos: number,
      startLineOffset: number,
      fontPx: number,
      colorHex: string,
      weight: string
    ): number => {
      let curL = startLineOffset;
      for (const ln of mixed) {
        const slotTopPx = lineY(curL) - LINE_HEIGHT * 0.72;
        const slotH = ln.lineUnits * LINE_HEIGHT;
        const contentH = ln.ascent + ln.descent;
        const baseline = slotTopPx + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
        drawWrappedMixedLine(ctx, ln, xPos, baseline, fontPx, colorHex, rng, weight);
        curL += ln.lineUnits;
      }
      return curL;
    };

    switch (item.kind) {
      case 'q_header': {
        // Fit Q.No. cleanly inside left margin (x=32..132) without crossing red margin line
        let qFontPx = 26;
        ctx.save();
        while (qFontPx > 18) {
          ctx.font = `700 ${qFontPx}px "Kalam", cursive`;
          if (ctx.measureText(item.qNum).width <= 96) break;
          qFontPx -= 1;
        }
        ctx.restore();
        drawHandwrittenLine(ctx, item.qNum, 34, baseY, `700 ${qFontPx}px "Kalam", cursive`, 'black', rng);
        drawRulerLine(ctx, 34, baseY + 6, 128, baseY + 6, '#111318', 2.2, rng);

        let endLineNum = startLine + Math.max(1, wrappedLines.length) - 1;
        if (wrappedMixed && wrappedMixed.length > 0) {
          endLineNum = drawMixedBlock(wrappedMixed, MARGIN_LEFT, startLine, 26, '#111318', '700') - 0.35;
        } else {
          wrappedLines.forEach((line, i) => {
            drawHandwrittenLine(ctx, line, MARGIN_LEFT, lineY(startLine + i), boldFont, 'black', rng);
          });
        }
        const endLineY = lineY(endLineNum);
        drawRulerLine(ctx, MARGIN_LEFT, endLineY + 12, SHEET_WIDTH - MARGIN_RIGHT, endLineY + 12, 'rgba(17,19,24,0.45)', 1.2, rng);
        break;
      }

      case 'heading': {
        const y = lineY(startLine + 0.3);
        drawHandwrittenLine(ctx, item.title, MARGIN_LEFT, y, headingFont, 'black', rng);
        ctx.save();
        ctx.font = headingFont;
        const tw = ctx.measureText(item.title).width;
        ctx.restore();
        // Ruler-underlined heading in black pen
        drawRulerLine(ctx, MARGIN_LEFT - 2, y + 6, MARGIN_LEFT + tw + 8, y + 6, '#111318', 2.4, rng);
        drawRulerLine(ctx, MARGIN_LEFT - 2, y + 10, MARGIN_LEFT + tw + 8, y + 10, '#111318', 1.1, rng);
        break;
      }

      case 'paragraph': {
        const x = MARGIN_LEFT + (item.indent || 0);
        if (wrappedMixed && wrappedMixed.length > 0) {
          drawMixedBlock(
            wrappedMixed,
            x,
            startLine,
            item.ink === 'black' ? 26 : 25,
            item.ink === 'black' ? '#111318' : '#1a1d23',
            item.ink === 'black' ? '700' : '400'
          );
        } else {
          wrappedLines.forEach((line, i) => {
            drawHandwrittenLine(
              ctx,
              line,
              x,
              lineY(startLine + i),
              item.ink === 'black' ? boldFont : bodyFont,
              item.ink || 'black',
              rng,
              item.underlineTerm
            );
          });
        }
        break;
      }

      case 'bullet': {
        if (wrappedMixed && wrappedMixed.length > 0) {
          drawMixedBlock(wrappedMixed, MARGIN_LEFT + 14, startLine, 25, '#111318', '400');
        } else {
          wrappedLines.forEach((line, i) => {
            drawHandwrittenLine(ctx, line, MARGIN_LEFT + 14, lineY(startLine + i), bodyFont, 'black', rng);
          });
        }
        break;
      }

      case 'formula_box': {
        const eqLinesMixed =
          wrappedMixed && wrappedMixed.length > 0
            ? wrappedMixed
            : wrapMixedContentToLines(ctx, item.equation, TEXT_WIDTH - 64, 25, LINE_HEIGHT, true, '600');
        const eqUnits = eqLinesMixed.reduce((a, b) => a + b.lineUnits, 0);
        const boxX = MARGIN_LEFT + 14;
        const boxY = lineY(startLine) - 24;
        const boxW = TEXT_WIDTH - 28;
        const boxH = Math.max(68, eqUnits * LINE_HEIGHT + 46);

        // Very subtle graphite-tint box interior
        ctx.save();
        ctx.fillStyle = 'rgba(17, 19, 24, 0.03)';
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.restore();

        drawHandBox(ctx, boxX, boxY, boxW, boxH, '#111318', 2.1, rng, false);
        drawHandwrittenLine(ctx, `${latexToReadableUnicode(item.label)}:`, boxX + 14, boxY + 24, smallFont, 'black', rng);

        let curPy = boxY + 36;
        for (const ln of eqLinesMixed) {
          const slotH = ln.lineUnits * LINE_HEIGHT;
          const contentH = ln.ascent + ln.descent;
          const baseline = curPy + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
          drawWrappedMixedLine(ctx, ln, boxX + 24, baseline, 25, '#111318', rng, '600');
          curPy += slotH;
        }
        if (item.note) {
          if (wrappedSecondaryMixed && wrappedSecondaryMixed.length > 0) {
            let noteY = boxY + boxH + 14;
            for (const ln of wrappedSecondaryMixed) {
              const slotH = ln.lineUnits * LINE_HEIGHT;
              const contentH = ln.ascent + ln.descent;
              const baseline = noteY + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
              drawWrappedMixedLine(ctx, ln, boxX + 8, baseline, 21, '#111318', rng, '400');
              noteY += slotH;
            }
          } else {
            const plainNoteLines =
              wrappedLines.length > 1
                ? wrappedLines.slice(1)
                : wrapTextToLines(ctx, `where ${item.note}`, TEXT_WIDTH - 48, smallFont);
            plainNoteLines.forEach((nl, i) => {
              drawHandwrittenLine(ctx, nl, boxX + 8, boxY + boxH + 26 + i * LINE_HEIGHT, smallFont, 'black', rng);
            });
          }
        }
        break;
      }

      case 'equation': {
        let nextLine = startLine;
        if (wrappedMixed && wrappedMixed.length > 0) {
          nextLine = drawMixedBlock(wrappedMixed, MARGIN_LEFT + 34, startLine, 25, '#111318', '600');
        } else {
          wrappedLines.forEach((line, i) => {
            drawHandwrittenLine(ctx, line, MARGIN_LEFT + 34, lineY(startLine + i), mathFont, 'black', rng);
          });
          nextLine = startLine + wrappedLines.length;
        }
        if (item.result) {
          if (wrappedSecondaryMixed && wrappedSecondaryMixed.length > 0) {
            drawMixedBlock(wrappedSecondaryMixed, MARGIN_LEFT + 44, nextLine, 24, '#111318', '600');
          } else {
            const ry = lineY(nextLine);
            drawHandwrittenLine(ctx, `⇒  ${item.result}`, MARGIN_LEFT + 44, ry, mathFont, 'black', rng);
          }
        }
        break;
      }

      case 'diagram': {
        const boxTop = lineY(startLine) - 22;
        const capLines = item.diagram.caption
          ? wrapTextToLines(ctx, latexToReadableUnicode(item.diagram.caption), TEXT_WIDTH - 32, smallFont)
          : [];
        const extraCapH = Math.max(0, capLines.length - 1) * (LINE_HEIGHT * 0.85);
        const boxH = (lineSpan - 1.1) * LINE_HEIGHT - extraCapH;
        const diagW = TEXT_WIDTH - 24;
        const diagX = MARGIN_LEFT + (TEXT_WIDTH - diagW) / 2;

        // Fit diagram title inside available width
        const cleanDiagTitle = latexToReadableUnicode(item.diagram.title);
        let tPx = 25;
        ctx.save();
        while (tPx > 19) {
          ctx.font = `400 ${tPx}px "Kalam", cursive`;
          if (ctx.measureText(cleanDiagTitle).width <= TEXT_WIDTH - 24) break;
          tPx -= 1;
        }
        ctx.restore();
        drawHandwrittenLine(ctx, cleanDiagTitle, MARGIN_LEFT + 10, boxTop + 18, `400 ${tPx}px "Kalam", cursive`, 'black', rng);
        drawEngineeringDiagramOnCanvas(
          ctx,
          item.diagram,
          diagX,
          boxTop + 30,
          diagW,
          boxH - 48,
          page.pageNumber * 53 + Math.round(startLine * 17)
        );
        capLines.forEach((cl, ci) => {
          drawHandwrittenLine(ctx, cl, MARGIN_LEFT + 16, boxTop + boxH + 10 + ci * 30, smallFont, 'blue', rng);
        });
        break;
      }

      case 'table': {
        const { table, rowStart = 0, rowEnd = table.rows.length } = item;
        const colCount = Math.max(1, table.headers.length);
        const tblX = MARGIN_LEFT + 10;
        const tblY = lineY(startLine) - 18;
        const tblW = TEXT_WIDTH - 24;
        const colW = tblW / colCount;
        const cellMaxW = Math.max(40, colW - 16);
        const tableFont = '400 20px "Kalam", cursive';
        const headerFont = '700 20px "Kalam", cursive';
        const subLineH = Math.round(LINE_HEIGHT * 0.84);

        type CellRender =
          | { kind: 'mixed'; lines: WrappedMixedLine[]; totalUnits: number }
          | { kind: 'plain'; lines: string[]; totalUnits: number };

        const measureCell = (raw: string, fontStr: string, fontPx: number, weight: string): CellRender => {
          if (containsStackedMathOrLatex(raw)) {
            const lines = wrapMixedContentToLines(ctx, raw, cellMaxW, fontPx, subLineH, false, weight);
            const totalUnits = Math.max(1, lines.reduce((s, ln) => s + ln.lineUnits, 0));
            return { kind: 'mixed', lines, totalUnits };
          }
          const lines = wrapTextToLines(ctx, raw, cellMaxW, fontStr);
          return { kind: 'plain', lines, totalUnits: Math.max(1, lines.length) };
        };

        const headerCells = table.headers.map((h) => measureCell(String(h), headerFont, 20, '700'));
        const headerUnits = Math.max(1, ...headerCells.map((c) => c.totalUnits));
        const headerH = Math.max(LINE_HEIGHT, headerUnits * subLineH + 12);

        const rowsToShow = table.rows.slice(rowStart, rowEnd);
        const rowsMeta = rowsToShow.map((row) => {
          const cells = Array.from({ length: colCount }, (_, c) =>
            measureCell(String(row[c] ?? ''), tableFont, 20, '400')
          );
          const maxU = Math.max(1, ...cells.map((c) => c.totalUnits));
          return { cells, rowH: Math.max(LINE_HEIGHT * 0.92, maxU * subLineH + 10) };
        });

        const totalHeight = headerH + rowsMeta.reduce((sum, r) => sum + r.rowH, 0);

        drawHandwrittenLine(
          ctx,
          latexToReadableUnicode(rowStart > 0 ? `${table.title} (contd.)` : table.title),
          tblX,
          tblY - 6,
          smallFont,
          'black',
          rng
        );
        drawHandBox(ctx, tblX, tblY + 6, tblW, totalHeight, '#1c1f26', 1.8, rng);

        // Column dividers
        for (let c = 1; c < colCount; c++) {
          drawRulerLine(
            ctx,
            tblX + c * colW,
            tblY + 6,
            tblX + c * colW,
            tblY + 6 + totalHeight,
            '#1c1f26',
            1.3,
            rng
          );
        }
        // Header row divider
        drawRulerLine(
          ctx,
          tblX,
          tblY + 6 + headerH,
          tblX + tblW,
          tblY + 6 + headerH,
          '#1c1f26',
          1.8,
          rng
        );

        const drawCellContent = (
          cell: CellRender,
          cellX: number,
          topY: number,
          fontStr: string,
          fontPx: number,
          ink: 'blue' | 'black',
          weight: string
        ) => {
          if (cell.kind === 'mixed') {
            let cy = topY;
            for (const ln of cell.lines) {
              const slotH = ln.lineUnits * subLineH;
              const contentH = ln.ascent + ln.descent;
              const baseline = cy + Math.max(ln.ascent + 1, (slotH - contentH) / 2 + ln.ascent);
              drawWrappedMixedLine(ctx, ln, cellX, baseline, fontPx, ink === 'black' ? '#111318' : '#1a1d23', rng, weight);
              cy += slotH;
            }
          } else {
            cell.lines.forEach((ln, li) => {
              drawHandwrittenLine(ctx, ln, cellX, topY + 22 + li * subLineH, fontStr, ink, rng);
            });
          }
        };

        headerCells.forEach((cell, c) => {
          drawCellContent(cell, tblX + c * colW + 8, tblY + 10, headerFont, 20, 'black', '700');
        });

        let curY = tblY + 6 + headerH;
        rowsMeta.forEach((rm, rIdx) => {
          if (rIdx > 0) {
            drawRulerLine(ctx, tblX, curY, tblX + tblW, curY, 'rgba(28,31,38,0.4)', 1, rng);
          }
          rm.cells.forEach((cell, c) => {
            drawCellContent(cell, tblX + c * colW + 8, curY + 4, tableFont, 20, 'blue', '400');
          });
          curY += rm.rowH;
        });
        break;
      }

      case 'final_box': {
        const resMixed =
          wrappedMixed && wrappedMixed.length > 0
            ? wrappedMixed
            : wrapMixedContentToLines(ctx, item.result, TEXT_WIDTH - 56, 26, LINE_HEIGHT, true, '700');
        const resUnits = resMixed.reduce((a, b) => a + b.lineUnits, 0);
        const sumMixed =
          wrappedSecondaryMixed && wrappedSecondaryMixed.length > 0
            ? wrappedSecondaryMixed
            : item.summary && containsStackedMathOrLatex(item.summary)
            ? wrapMixedContentToLines(ctx, item.summary, TEXT_WIDTH - 44, 25, LINE_HEIGHT, false, '400')
            : undefined;
        const sumLines = !sumMixed && item.summary ? wrapTextToLines(ctx, item.summary, TEXT_WIDTH - 44, bodyFont) : [];
        const sumUnits = sumMixed ? sumMixed.reduce((a, b) => a + b.lineUnits, 0) : sumLines.length;
        const boxX = MARGIN_LEFT + 12;
        const boxY = lineY(startLine) - 20;
        const boxW = TEXT_WIDTH - 24;
        const boxH = Math.max(82, (resUnits + sumUnits) * LINE_HEIGHT + resMixed.length * 10 + 34);

        ctx.save();
        ctx.fillStyle = 'rgba(17, 19, 24, 0.035)';
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.restore();

        // Double-lined black pen answer box
        drawHandBox(ctx, boxX, boxY, boxW, boxH, '#111318', 2.4, rng, true);

        let curPy = boxY + 14;
        for (const ln of resMixed) {
          const slotH = ln.lineUnits * LINE_HEIGHT;
          const contentH = ln.ascent + ln.descent;
          const baseline = curPy + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
          drawWrappedMixedLine(ctx, ln, boxX + 20, baseline, 26, '#111318', rng, '700');
          // Double underline final answer in black pen
          drawRulerLine(ctx, boxX + 20, baseline + ln.descent + 4, boxX + 20 + ln.width, baseline + ln.descent + 4, '#111318', 2.1, rng);
          drawRulerLine(ctx, boxX + 20, baseline + ln.descent + 9, boxX + 20 + ln.width, baseline + ln.descent + 9, '#111318', 1.4, rng);
          curPy += slotH + 10;
        }

        if (sumMixed) {
          for (const ln of sumMixed) {
            const slotH = ln.lineUnits * LINE_HEIGHT;
            const contentH = ln.ascent + ln.descent;
            const baseline = curPy + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
            drawWrappedMixedLine(ctx, ln, boxX + 20, baseline, 25, '#111318', rng, '400');
            curPy += slotH;
          }
        } else {
          sumLines.forEach((line, i) => {
            drawHandwrittenLine(ctx, line, boxX + 20, curPy + 22 + i * LINE_HEIGHT, bodyFont, 'black', rng);
          });
        }

        if (item.verification) {
          const verStr = `Check: ${item.verification}`;
          if (wrappedVerificationMixed && wrappedVerificationMixed.length > 0) {
            let vy = boxY + boxH + 12;
            for (const ln of wrappedVerificationMixed) {
              const slotH = ln.lineUnits * LINE_HEIGHT;
              const contentH = ln.ascent + ln.descent;
              const baseline = vy + Math.max(ln.ascent + 2, (slotH - contentH) / 2 + ln.ascent);
              drawWrappedMixedLine(ctx, ln, boxX + 8, baseline, 21, '#111318', rng, '400');
              vy += slotH;
            }
          } else {
            const verLines =
              wrappedVerificationLines && wrappedVerificationLines.length > 0
                ? wrappedVerificationLines
                : wrapTextToLines(ctx, verStr, TEXT_WIDTH - 36, smallFont);
            verLines.forEach((vl, vi) => {
              drawHandwrittenLine(ctx, vl, boxX + 8, boxY + boxH + 28 + vi * Math.round(LINE_HEIGHT * 0.88), smallFont, 'black', rng);
            });
          }
        }
        break;
      }

      case 'spacer':
        break;
    }
  }
}

export function renderAllQuestionsToPages(questions: SolvedQuestion[]): SheetPage[] {
  const allPages: SheetPage[] = [];
  let pageCounter = 1;
  for (const q of questions) {
    const qPages = paginateQuestionToSheets(q, pageCounter);
    allPages.push(...qPages);
    pageCounter += qPages.length;
  }
  return allPages;
}

export type { SheetPage };
