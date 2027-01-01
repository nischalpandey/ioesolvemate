import {
  latexToReadableUnicode,
  normalizeLatexExpression,
  normalizeMixedMathText,
} from './mathText';

export type MathNode =
  | { kind: 'text'; text: string }
  | { kind: 'frac'; num: MathNode[]; den: MathNode[]; noBar?: boolean }
  | { kind: 'sqrt'; inner: MathNode[]; index?: MathNode[] }
  | { kind: 'overline'; inner: MathNode[] }
  | { kind: 'script'; base: MathNode[]; sub?: MathNode[]; sup?: MathNode[] };

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  approx: '≈',
  simeq: '≃',
  cong: '≅',
  equiv: '≡',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  ll: '≪',
  gg: '≫',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  sum: 'Σ',
  prod: 'Π',
  int: '∫',
  iint: '∬',
  oint: '∮',
  forall: '∀',
  exists: '∃',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  Rightarrow: '⇒',
  implies: '⇒',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Leftrightarrow: '⇔',
  iff: '⇔',
  angle: '∠',
  circ: '°',
  degree: '°',
  therefore: '∴',
  because: '∵',
  parallel: '∥',
  perp: '⊥',
  star: '⋆',
  bullet: '•',
  prime: '′',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  cot: 'cot',
  sec: 'sec',
  csc: 'csc',
  arcsin: 'sin⁻¹',
  arccos: 'cos⁻¹',
  arctan: 'tan⁻¹',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  log: 'log',
  ln: 'ln',
  exp: 'exp',
  lim: 'lim',
  max: 'max',
  min: 'min',
  det: 'det',
  Re: 'Re',
  Im: 'Im',
  arg: 'arg',
  quad: '  ',
  qquad: '    ',
  ldots: '…',
  cdots: '⋯',
  dots: '…',
  vdots: '⋮',
  ddots: '⋱',
  longrightarrow: '→',
  longleftarrow: '←',
  longleftrightarrow: '↔',
  Longrightarrow: '⇒',
  Longleftrightarrow: '⇔',
  mapsto: '↦',
  ast: '*',
  ell: 'ℓ',
  hbar: 'ℏ',
  emptyset: '∅',
  varnothing: '∅',
  wedge: '∧',
  vee: '∨',
  oplus: '⊕',
  otimes: '⊗',
  sim: '~',
  doteq: '≐',
  triangle: '△',
  triangledown: '▽',
  measuredangle: '∡',
  langle: '⟨',
  rangle: '⟩',
  lfloor: '⌊',
  rfloor: '⌋',
  lceil: '⌈',
  rceil: '⌉',
  deg: '°',
  mod: 'mod',
};

function cleanDelimiters(raw: string): string {
  return normalizeLatexExpression(raw)
    .replace(/\\left\s*([()[\]|.]|\\{|\\}|\\\|?|\\langle)/g, (_m, d) => {
      if (d === '.') return '';
      if (d === '\\|' || d === '|') return '|';
      if (d === '\\langle') return '⟨';
      return d.replace('\\', '');
    })
    .replace(/\\right\s*([()[\]|.]|\\{|\\}|\\\|?|\\rangle)/g, (_m, d) => {
      if (d === '.') return '';
      if (d === '\\|' || d === '|') return '|';
      if (d === '\\rangle') return '⟩';
      return d.replace('\\', '');
    })
    .replace(/\\begin\s*\{([^}]*)\}(?:\[[^\]]*\])?(?:\{[^}]*\})?/g, (_m, env: string) =>
      env.includes('matrix') || env === 'pmatrix' || env === 'bmatrix' ? '[' : ''
    )
    .replace(/\\end\s*\{([^}]*)\}/g, (_m, env: string) =>
      env.includes('matrix') || env === 'pmatrix' || env === 'bmatrix' ? ']' : ''
    )
    .replace(/&/g, '  ')
    .replace(/\\[,;:!]/g, ' ')
    .trim();
}

export function parseLatexToAst(rawInput: string): MathNode[] {
  const src = cleanDelimiters(rawInput);
  let pos = 0;

  const skipSpaces = () => {
    while (pos < src.length && src[pos] === ' ') pos++;
  };

  const readGroup = (): MathNode[] => {
    skipSpaces();
    if (pos >= src.length) return [];
    if (src[pos] === '{') {
      pos++;
      const nodes = parseSequence('}');
      if (pos < src.length && src[pos] === '}') pos++;
      return nodes;
    }
    if (src[pos] === '\\') {
      const single = parseCommand();
      return single;
    }
    const ch = src[pos++];
    return [{ kind: 'text', text: ch }];
  };

  const readOptionalBracket = (): MathNode[] | undefined => {
    skipSpaces();
    if (pos < src.length && src[pos] === '[') {
      pos++;
      const nodes = parseSequence(']');
      if (pos < src.length && src[pos] === ']') pos++;
      return nodes;
    }
    return undefined;
  };

  const readRawBracedText = (): string => {
    skipSpaces();
    if (pos < src.length && src[pos] === '{') {
      pos++;
      let depth = 1;
      let out = '';
      while (pos < src.length && depth > 0) {
        const ch = src[pos++];
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) break;
        }
        if (depth > 0) out += ch;
      }
      return out;
    }
    return '';
  };

  const parseCommand = (): MathNode[] => {
    pos++; // skip '\'
    if (pos >= src.length) return [];
    if (!/[a-zA-Z]/.test(src[pos])) {
      const sym = src[pos++];
      if (sym === '\\') return [{ kind: 'text', text: ' ' }];
      return [{ kind: 'text', text: sym }];
    }
    let cmd = '';
    while (pos < src.length && /[a-zA-Z]/.test(src[pos])) {
      cmd += src[pos++];
    }

    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
      const num = readGroup();
      const den = readGroup();
      return [{ kind: 'frac', num, den }];
    }
    if (cmd === 'binom') {
      const num = readGroup();
      const den = readGroup();
      return [{ kind: 'frac', num, den, noBar: true }];
    }
    if (cmd === 'sqrt') {
      const index = readOptionalBracket();
      const inner = readGroup();
      return [{ kind: 'sqrt', inner, index }];
    }
    if (
      cmd === 'overline' ||
      cmd === 'bar' ||
      cmd === 'hat' ||
      cmd === 'vec' ||
      cmd === 'tilde' ||
      cmd === 'widetilde' ||
      cmd === 'widehat' ||
      cmd === 'dot' ||
      cmd === 'ddot'
    ) {
      const inner = readGroup();
      return [{ kind: 'overline', inner }];
    }
    if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox') {
      const txt = readRawBracedText();
      return txt ? [{ kind: 'text', text: txt }] : [];
    }
    if (
      cmd === 'mathrm' ||
      cmd === 'mathbf' ||
      cmd === 'mathit' ||
      cmd === 'boldsymbol' ||
      cmd === 'bm' ||
      cmd === 'mathcal' ||
      cmd === 'mathbb' ||
      cmd === 'operatorname' ||
      cmd === 'boxed' ||
      cmd === 'cancel' ||
      cmd === 'underline'
    ) {
      return readGroup();
    }
    if (cmd === 'hspace' || cmd === 'vspace' || cmd === 'phantom' || cmd === 'hphantom' || cmd === 'vphantom') {
      readRawBracedText();
      return cmd === 'hspace' || cmd === 'phantom' || cmd === 'hphantom' ? [{ kind: 'text', text: ' ' }] : [];
    }
    if (
      cmd === 'displaystyle' ||
      cmd === 'textstyle' ||
      cmd === 'scriptstyle' ||
      cmd === 'scriptscriptstyle' ||
      cmd === 'limits' ||
      cmd === 'nolimits' ||
      cmd === 'big' ||
      cmd === 'Big' ||
      cmd === 'bigg' ||
      cmd === 'Bigg' ||
      cmd === 'bigl' ||
      cmd === 'Bigl' ||
      cmd === 'biggl' ||
      cmd === 'Biggl' ||
      cmd === 'bigr' ||
      cmd === 'Bigr' ||
      cmd === 'biggr' ||
      cmd === 'Biggr' ||
      cmd === 'nonumber' ||
      cmd === 'notag' ||
      cmd === 'hline'
    ) {
      return [];
    }
    if (LATEX_SYMBOLS[cmd] !== undefined) {
      return [{ kind: 'text', text: LATEX_SYMBOLS[cmd] }];
    }
    return [{ kind: 'text', text: cmd }];
  };

  const parseSequence = (stopChar?: string): MathNode[] => {
    const items: MathNode[] = [];
    const pushText = (t: string) => {
      if (!t) return;
      const last = items[items.length - 1];
      if (last && last.kind === 'text') {
        last.text += t;
      } else {
        items.push({ kind: 'text', text: t });
      }
    };

    while (pos < src.length) {
      const ch = src[pos];
      if (stopChar && ch === stopChar) break;

      if (ch === '{') {
        const inner = readGroup();
        items.push(...inner);
        continue;
      }

      if (ch === '\\') {
        const cmdNodes = parseCommand();
        for (const n of cmdNodes) {
          if (n.kind === 'text') pushText(n.text);
          else items.push(n);
        }
        continue;
      }

      if (ch === '^' || ch === '_') {
        let base: MathNode[] = [];
        const prev = items[items.length - 1];
        if (prev) {
          if (prev.kind === 'text' && prev.text.length > 0) {
            // Attach to trailing identifier/Greek/paren token if possible, else last node
            const m = prev.text.match(/([a-zA-Z0-9\u0370-\u03FF]+|\))$/);
            if (m && m[1]) {
              const tail = m[1];
              prev.text = prev.text.slice(0, prev.text.length - tail.length);
              if (!prev.text) items.pop();
              base = [{ kind: 'text', text: tail }];
            } else {
              items.pop();
              base = [prev];
            }
          } else {
            items.pop();
            base = [prev];
          }
        }

        let sub: MathNode[] | undefined;
        let sup: MathNode[] | undefined;
        while (pos < src.length && (src[pos] === '^' || src[pos] === '_')) {
          const op = src[pos++];
          const arg = readGroup();
          if (op === '_') sub = sub ? [...sub, ...arg] : arg;
          else sup = sup ? [...sup, ...arg] : arg;
          skipSpaces();
        }
        // Check if sup is purely degree symbol '°'
        if (!sub && sup && sup.length === 1 && sup[0].kind === 'text' && sup[0].text === '°') {
          items.push(...base);
          pushText('°');
        } else {
          items.push({ kind: 'script', base, sub, sup });
        }
        continue;
      }

      pos++;
      if (ch === '*') pushText('·');
      else pushText(ch);
    }
    return items;
  };

  return parseSequence();
}

export interface MathMetrics {
  width: number;
  ascent: number;
  descent: number;
}

export function measureMathNodes(
  ctx: CanvasRenderingContext2D,
  nodes: MathNode[],
  fontPx: number,
  fontWeight = '600',
  fontFamily = '"Kalam", cursive'
): MathMetrics {
  let width = 0;
  let ascent = fontPx * 0.72;
  let descent = fontPx * 0.28;

  ctx.save();
  for (const node of nodes) {
    switch (node.kind) {
      case 'text': {
        ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
        width += ctx.measureText(node.text).width;
        break;
      }
      case 'frac': {
        const subPx = Math.max(13, Math.round(fontPx * 0.84));
        const numM = measureMathNodes(ctx, node.num, subPx, fontWeight, fontFamily);
        const denM = measureMathNodes(ctx, node.den, subPx, fontWeight, fontFamily);
        width += Math.max(numM.width, denM.width) + 12;
        const barOffset = fontPx * 0.28;
        const needAscent = barOffset + 6 + numM.ascent + numM.descent;
        const needDescent = 6 + denM.ascent + denM.descent - barOffset;
        ascent = Math.max(ascent, needAscent);
        descent = Math.max(descent, Math.max(fontPx * 0.35, needDescent));
        break;
      }
      case 'sqrt': {
        const innerM = measureMathNodes(ctx, node.inner, fontPx, fontWeight, fontFamily);
        const idxW = node.index ? measureMathNodes(ctx, node.index, Math.round(fontPx * 0.58), fontWeight, fontFamily).width : 0;
        width += Math.max(14, idxW + 12) + innerM.width + 6;
        ascent = Math.max(ascent, innerM.ascent + 7);
        descent = Math.max(descent, innerM.descent + 3);
        break;
      }
      case 'overline': {
        const innerM = measureMathNodes(ctx, node.inner, fontPx, fontWeight, fontFamily);
        width += innerM.width + 2;
        ascent = Math.max(ascent, innerM.ascent + 6);
        descent = Math.max(descent, innerM.descent);
        break;
      }
      case 'script': {
        const baseM = measureMathNodes(ctx, node.base, fontPx, fontWeight, fontFamily);
        const scrPx = Math.max(12, Math.round(fontPx * 0.68));
        const subM = node.sub ? measureMathNodes(ctx, node.sub, scrPx, fontWeight, fontFamily) : null;
        const supM = node.sup ? measureMathNodes(ctx, node.sup, scrPx, fontWeight, fontFamily) : null;
        width += baseM.width + Math.max(subM?.width || 0, supM?.width || 0) + 2;
        const supRaise = fontPx * 0.42;
        const subDrop = fontPx * 0.24;
        if (supM) {
          ascent = Math.max(ascent, supRaise + supM.ascent);
          descent = Math.max(descent, Math.max(0, supM.descent - supRaise));
        }
        if (subM) {
          descent = Math.max(descent, subDrop + subM.descent);
          ascent = Math.max(ascent, Math.max(0, subM.ascent - subDrop));
        }
        ascent = Math.max(ascent, baseM.ascent);
        descent = Math.max(descent, baseM.descent);
        break;
      }
    }
  }
  ctx.restore();

  return { width, ascent, descent };
}

export function drawMathNodes(
  ctx: CanvasRenderingContext2D,
  nodes: MathNode[],
  startX: number,
  baselineY: number,
  fontPx: number,
  color: string,
  rng: () => number,
  fontWeight = '600',
  fontFamily = '"Kalam", cursive'
): number {
  let cursorX = startX;

  for (const node of nodes) {
    switch (node.kind) {
      case 'text': {
        ctx.save();
        ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillText(node.text, cursorX, baselineY + (rng() - 0.5) * 0.5);
        cursorX += ctx.measureText(node.text).width;
        ctx.restore();
        break;
      }
      case 'frac': {
        const subPx = Math.max(13, Math.round(fontPx * 0.84));
        const numM = measureMathNodes(ctx, node.num, subPx, fontWeight, fontFamily);
        const denM = measureMathNodes(ctx, node.den, subPx, fontWeight, fontFamily);
        const boxW = Math.max(numM.width, denM.width) + 12;
        const barY = baselineY - fontPx * 0.28;

        // Numerator centered above bar
        const numX = cursorX + (boxW - numM.width) / 2;
        const numBaseY = barY - 5 - numM.descent;
        drawMathNodes(ctx, node.num, numX, numBaseY, subPx, color, rng, fontWeight, fontFamily);

        // Hand-drawn horizontal fraction vinculum (omitted for \binom)
        if (!node.noBar) {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5, fontPx * 0.08);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cursorX + 2, barY);
          ctx.quadraticCurveTo(cursorX + boxW / 2, barY + (rng() - 0.5) * 1.1, cursorX + boxW - 2, barY);
          ctx.stroke();
          ctx.restore();
        }

        // Denominator centered below bar
        const denX = cursorX + (boxW - denM.width) / 2;
        const denBaseY = barY + 5 + denM.ascent;
        drawMathNodes(ctx, node.den, denX, denBaseY, subPx, color, rng, fontWeight, fontFamily);

        cursorX += boxW;
        break;
      }
      case 'sqrt': {
        const innerM = measureMathNodes(ctx, node.inner, fontPx, fontWeight, fontFamily);
        const idxPx = Math.max(11, Math.round(fontPx * 0.58));
        const idxM = node.index ? measureMathNodes(ctx, node.index, idxPx, fontWeight, fontFamily) : null;
        const leadW = Math.max(14, (idxM?.width || 0) + 12);

        if (node.index && idxM) {
          drawMathNodes(
            ctx,
            node.index,
            cursorX,
            baselineY - fontPx * 0.42,
            idxPx,
            color,
            rng,
            fontWeight,
            fontFamily
          );
        }

        const topY = baselineY - innerM.ascent - 4;
        const botY = baselineY + innerM.descent * 0.55;
        const rx = cursorX + leadW - 10;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.6, fontPx * 0.075);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rx - 3, baselineY - fontPx * 0.25);
        ctx.lineTo(rx + 2, botY);
        ctx.lineTo(rx + 8, topY);
        ctx.lineTo(cursorX + leadW + innerM.width + 4, topY);
        ctx.stroke();
        ctx.restore();

        drawMathNodes(ctx, node.inner, cursorX + leadW, baselineY, fontPx, color, rng, fontWeight, fontFamily);
        cursorX += leadW + innerM.width + 6;
        break;
      }
      case 'overline': {
        const innerM = measureMathNodes(ctx, node.inner, fontPx, fontWeight, fontFamily);
        const topY = baselineY - innerM.ascent - 3;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.4, fontPx * 0.07);
        ctx.beginPath();
        ctx.moveTo(cursorX, topY);
        ctx.lineTo(cursorX + innerM.width, topY);
        ctx.stroke();
        ctx.restore();
        drawMathNodes(ctx, node.inner, cursorX, baselineY, fontPx, color, rng, fontWeight, fontFamily);
        cursorX += innerM.width + 2;
        break;
      }
      case 'script': {
        const baseM = measureMathNodes(ctx, node.base, fontPx, fontWeight, fontFamily);
        const scrPx = Math.max(12, Math.round(fontPx * 0.68));
        drawMathNodes(ctx, node.base, cursorX, baselineY, fontPx, color, rng, fontWeight, fontFamily);
        const sx = cursorX + baseM.width + 1;
        let maxW = 0;
        if (node.sup) {
          const supM = measureMathNodes(ctx, node.sup, scrPx, fontWeight, fontFamily);
          drawMathNodes(ctx, node.sup, sx, baselineY - fontPx * 0.42, scrPx, color, rng, fontWeight, fontFamily);
          maxW = Math.max(maxW, supM.width);
        }
        if (node.sub) {
          const subM = measureMathNodes(ctx, node.sub, scrPx, fontWeight, fontFamily);
          drawMathNodes(ctx, node.sub, sx, baselineY + fontPx * 0.24, scrPx, color, rng, fontWeight, fontFamily);
          maxW = Math.max(maxW, subM.width);
        }
        cursorX = sx + maxW + 1;
        break;
      }
    }
  }
  return cursorX;
}

export interface MixedSegment {
  isMath: boolean;
  raw: string;
  nodes?: MathNode[];
  metrics: MathMetrics;
}

export interface WrappedMixedLine {
  segments: MixedSegment[];
  width: number;
  ascent: number;
  descent: number;
  lineUnits: number; // relative to standard ruled line height (1 = normal line, >= 1.75 if stacked fractions)
}

const INLINE_OR_BLOCK_REGEX = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$])+\$)/g;

export function containsStackedMathOrLatex(text: string): boolean {
  if (!text) return false;
  if (
    /(\$\$?|\\(?:[a-zA-Z]{2,}|\(|\[|;|,)|[A-Za-z0-9)]\^\{?[A-Za-z0-9+-]|(?:^|[^a-zA-Z])[A-Za-z]{1,3}_\{?[A-Za-z0-9+-])/.test(
      text
    )
  ) {
    return true;
  }
  if (text.includes('/')) {
    return normalizeMixedMathText(text).includes('$');
  }
  return false;
}

export function wrapMixedContentToLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  fontPx: number,
  lineHeightPx: number,
  treatWholeAsMath = false,
  fontWeight = '600',
  fontFamily = '"Kalam", cursive'
): WrappedMixedLine[] {
  const rawNormalized = (rawText || '').replace(/=>/g, '⇒').trim();
  if (!rawNormalized) return [];

  const input = treatWholeAsMath ? rawNormalized : normalizeMixedMathText(rawNormalized);

  const hasWrappedMathTokens = (() => {
    INLINE_OR_BLOCK_REGEX.lastIndex = 0;
    const m = INLINE_OR_BLOCK_REGEX.exec(input);
    if (!m) return false;
    // If the entire string is NOT just a single delimited math expression, treat it as mixed prose + $...$
    return m[0].length < input.length;
  })();

  const calcLineUnits = (asc: number, desc: number, minMathUnits: number) => {
    const totalH = asc + desc + 10;
    if (totalH <= lineHeightPx * 0.96) return minMathUnits;
    return Math.max(minMathUnits, Math.ceil((totalH / lineHeightPx) * 2) / 2);
  };

  if (treatWholeAsMath && !hasWrappedMathTokens) {
    // Split on explicit '=' / '⇒' or spaces when too wide
    const wholeNodes = parseLatexToAst(input);
    const wholeM = measureMathNodes(ctx, wholeNodes, fontPx, fontWeight, fontFamily);
    if (wholeM.width <= maxWidth) {
      return [
        {
          segments: [{ isMath: true, raw: input, nodes: wholeNodes, metrics: wholeM }],
          width: wholeM.width,
          ascent: wholeM.ascent,
          descent: wholeM.descent,
          lineUnits: calcLineUnits(wholeM.ascent, wholeM.descent, 1.25),
        },
      ];
    }
    // Split cleanly around top-level '=', '⇒', '+' / '-' at depth 0
    const chunks: string[] = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < input.length; i++) {
      const c = input[i];
      if (c === '{' || c === '(') depth++;
      else if (c === '}' || c === ')') depth = Math.max(0, depth - 1);
      cur += c;
      if (depth === 0 && (c === '=' || c === ',' || (c === ' ' && cur.length > 18))) {
        chunks.push(cur.trim());
        cur = '';
      }
    }
    if (cur.trim()) chunks.push(cur.trim());

    const lines: WrappedMixedLine[] = [];
    let lineStr = '';
    for (const ch of chunks) {
      const cand = lineStr ? `${lineStr} ${ch}` : ch;
      const candNodes = parseLatexToAst(cand);
      const candM = measureMathNodes(ctx, candNodes, fontPx, fontWeight, fontFamily);
      if (candM.width <= maxWidth || !lineStr) {
        lineStr = cand;
      } else {
        const lNodes = parseLatexToAst(lineStr);
        const lM = measureMathNodes(ctx, lNodes, fontPx, fontWeight, fontFamily);
        lines.push({
          segments: [{ isMath: true, raw: lineStr, nodes: lNodes, metrics: lM }],
          width: lM.width,
          ascent: lM.ascent,
          descent: lM.descent,
          lineUnits: calcLineUnits(lM.ascent, lM.descent, 1.25),
        });
        lineStr = ch;
      }
    }
    if (lineStr) {
      const lNodes = parseLatexToAst(lineStr);
      const lM = measureMathNodes(ctx, lNodes, fontPx, fontWeight, fontFamily);
      lines.push({
        segments: [{ isMath: true, raw: lineStr, nodes: lNodes, metrics: lM }],
        width: lM.width,
        ascent: lM.ascent,
        descent: lM.descent,
        lineUnits: calcLineUnits(lM.ascent, lM.descent, 1.25),
      });
    }
    return lines;
  }

  // Mixed prose + $...$ tokens
  const atoms: Array<{ isMath: boolean; text: string }> = [];
  let lastIdx = 0;
  INLINE_OR_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_OR_BLOCK_REGEX.exec(input)) !== null) {
    if (match.index > lastIdx) {
      const prose = input.slice(lastIdx, match.index);
      for (const word of prose.split(/(\s+)/)) {
        if (word) atoms.push({ isMath: false, text: word });
      }
    }
    atoms.push({ isMath: true, text: match[0] });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < input.length) {
    const rest = input.slice(lastIdx);
    for (const word of rest.split(/(\s+)/)) {
      if (word) atoms.push({ isMath: false, text: word });
    }
  }

  const lines: WrappedMixedLine[] = [];
  let curSegs: MixedSegment[] = [];
  let curWidth = 0;
  let curAsc = fontPx * 0.72;
  let curDesc = fontPx * 0.28;

  const flush = () => {
    if (curSegs.length === 0) return;
    const hasTallMath = curSegs.some((s) => s.isMath && (s.metrics.ascent + s.metrics.descent) > lineHeightPx * 0.85);
    const units = calcLineUnits(curAsc, curDesc, hasTallMath ? 1.25 : 1);
    lines.push({
      segments: curSegs,
      width: curWidth,
      ascent: curAsc,
      descent: curDesc,
      lineUnits: units,
    });
    curSegs = [];
    curWidth = 0;
    curAsc = fontPx * 0.72;
    curDesc = fontPx * 0.28;
  };

  ctx.save();
  for (const atom of atoms) {
    if (!atom.isMath && atom.text.includes('\n')) {
      const parts = atom.text.split('\n');
      parts.forEach((p, idx) => {
        if (p) {
          ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
          const w = ctx.measureText(p).width;
          if (curWidth + w > maxWidth && curSegs.length > 0) flush();
          curSegs.push({ isMath: false, raw: p, metrics: { width: w, ascent: fontPx * 0.72, descent: fontPx * 0.28 } });
          curWidth += w;
        }
        if (idx < parts.length - 1) flush();
      });
      continue;
    }

    if (atom.isMath) {
      const nodes = parseLatexToAst(atom.text);
      const m = measureMathNodes(ctx, nodes, fontPx, fontWeight, fontFamily);
      if (curWidth + m.width > maxWidth && curSegs.length > 0) {
        flush();
      }
      curSegs.push({ isMath: true, raw: atom.text, nodes, metrics: m });
      curWidth += m.width;
      curAsc = Math.max(curAsc, m.ascent);
      curDesc = Math.max(curDesc, m.descent);
    } else {
      if (/^\s+$/.test(atom.text) && curSegs.length === 0) continue;
      ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
      const w = ctx.measureText(atom.text).width;
      if (curWidth + w > maxWidth && curSegs.length > 0 && !/^\s+$/.test(atom.text)) {
        flush();
      }
      if (/^\s+$/.test(atom.text) && curSegs.length === 0) continue;
      curSegs.push({
        isMath: false,
        raw: atom.text,
        metrics: { width: w, ascent: fontPx * 0.72, descent: fontPx * 0.28 },
      });
      curWidth += w;
    }
  }
  ctx.restore();
  flush();

  return lines;
}

export function drawWrappedMixedLine(
  ctx: CanvasRenderingContext2D,
  line: WrappedMixedLine,
  startX: number,
  baselineY: number,
  fontPx: number,
  color: string,
  rng: () => number,
  fontWeight = '600',
  fontFamily = '"Kalam", cursive'
) {
  let x = startX;
  for (const seg of line.segments) {
    if (seg.isMath && seg.nodes) {
      x = drawMathNodes(ctx, seg.nodes, x, baselineY, fontPx, color, rng, fontWeight, fontFamily);
    } else {
      const safeText = seg.raw.includes('$') || seg.raw.includes('\\') ? latexToReadableUnicode(seg.raw) : seg.raw;
      ctx.save();
      ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(safeText, x, baselineY + (rng() - 0.5) * 0.5);
      x += seg.metrics.width;
      ctx.restore();
    }
  }
}
